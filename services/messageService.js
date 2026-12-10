const mongoose = require('mongoose');
const Message = require('../models/Message');
const Conversation = require('../models/Conversation');
const Notification = require('../models/Notification');
const User = require('../models/User');
const AppError = require('../utils/AppError');
const config = require('../config');
const { serializeMessage } = require('../utils/serializers');
const { kindOf, baseMime, LIMITS, LIMIT_MESSAGES } = require('../utils/files');
const storageService = require('./storage');
const presence = require('./presence');
const emitter = require('../socket/emitter');
const { getConversationForUser, visibleFilter } = require('./conversationService');

const SENDER_POPULATE = { path: 'senderId', select: 'name profileImage statusMessage' };

const previewText = (messageType, text) => {
  if (messageType === 'image') return 'Sent a photo';
  if (messageType === 'gif') return 'Sent a GIF';
  if (messageType === 'audio') return 'Sent a voice message';
  if (messageType === 'video') return 'Sent a video';
  if (messageType === 'file') return 'Sent a file';
  if (messageType === 'call') return text;
  return text.length > 80 ? `${text.slice(0, 77)}...` : text;
};

const findByClientId = (senderId, clientMessageId) =>
  Message.findOne({ senderId, clientMessageId }).populate(SENDER_POPULATE).lean();

// A GIF is not uploaded: it is a link to a GIF library (Giphy/Tenor). Only https links on the
// allow-list are accepted, so a message cannot point at arbitrary tracking or malware hosts.
function assertGifUrl(url) {
  let host;
  try {
    const u = new URL(url);
    if (u.protocol !== 'https:') throw new Error('not https');
    host = u.hostname.toLowerCase();
  } catch (e) {
    throw new AppError(400, 'Invalid GIF link');
  }
  const ok = config.gif.allowedHosts.some((h) => host === h || host.endsWith(`.${h}`));
  if (!ok) throw new AppError(400, 'GIFs can only come from Giphy or Tenor');
}

// Used by both REST and Socket.IO. Persists first, then emits, so a message is never
// announced before it is stored (SRS 5.3 / R-08).
// Text and GIF messages need no file. Photos, documents, voice messages and videos come as `file`.
async function sendMessage({
  senderId,
  conversationId,
  content = '',
  clientMessageId = null,
  file = null,
  messageType: requestedType = null,
  gifUrl = null,
  gifPreviewUrl = null,
  gifTitle = '',
  duration = 0,
}) {
  const conv = await getConversationForUser(conversationId, senderId);

  // Idempotency: a retry with the same clientMessageId returns the stored message.
  const existing = clientMessageId ? await findByClientId(senderId, clientMessageId) : null;
  if (existing) return { message: serializeMessage(existing), duplicate: true };

  const text = String(content || '').trim();
  const isGif = requestedType === 'gif';
  if (!text && !file && !isGif) throw new AppError(400, 'A message needs text or a file');
  if (isGif) {
    if (file) throw new AppError(400, 'Send either a GIF link or a file, not both');
    assertGifUrl(gifUrl);
    if (gifPreviewUrl) assertGifUrl(gifPreviewUrl);
  }

  const kind = file ? kindOf(file.mimetype) : null; // image | audio | video | file
  if (file && file.size > LIMITS()[kind]) throw new AppError(413, LIMIT_MESSAGES[kind]);
  const messageType = isGif ? 'gif' : file ? kind : 'text';

  const _id = new mongoose.Types.ObjectId();

  // Upload only after every check passed, so rejected requests never create orphan files.
  let stored = null;
  if (file) {
    stored = await storageService.save(file, { folder: 'messages', kind, access: 'private' });
  }

  const doc = {
    _id,
    conversationId: conv._id,
    senderId,
    messageType,
    content: text,
    clientMessageId,
  };
  if (file) {
    Object.assign(doc, {
      mediaUrl: `/api/media/${_id}`,
      mediaName: file.originalname,
      mediaSize: file.size,
      mediaMimeType: baseMime(file.mimetype),
      mediaDuration: kind === 'audio' || kind === 'video' ? Math.round(Number(duration) || 0) : 0,
      storage: {
        provider: stored.provider,
        name: stored.name,
        publicId: stored.publicId,
        resourceType: stored.resourceType,
        format: stored.format,
      },
    });
  } else if (isGif) {
    Object.assign(doc, {
      mediaUrl: gifUrl,
      mediaPreviewUrl: gifPreviewUrl || '',
      mediaName: gifTitle || 'GIF',
      mediaMimeType: 'image/gif',
      storage: { provider: 'external' },
    });
  }

  try {
    await Message.create(doc);
  } catch (err) {
    if (stored) storageService.remove({ ...stored }, 'messages');
    if (err.code === 11000 && clientMessageId) {
      const dup = await findByClientId(senderId, clientMessageId);
      if (dup) return { message: serializeMessage(dup), duplicate: true };
    }
    throw err;
  }

  const participantIds = conv.participants.map(String);
  const senderKey = String(senderId);
  const recipientIds = participantIds.filter((id) => id !== senderKey);

  const update = { $set: { lastMessage: _id, lastMessageAt: new Date(), hiddenFor: [] } };
  if (recipientIds.length) {
    update.$inc = Object.fromEntries(recipientIds.map((id) => [`unreadCounts.${id}`, 1]));
  }
  await Conversation.updateOne({ _id: conv._id }, update);

  const [full, after, recipients] = await Promise.all([
    Message.findById(_id).populate(SENDER_POPULATE).lean(),
    Conversation.findById(conv._id).select('unreadCounts groupName type').lean(),
    User.find({ _id: { $in: recipientIds } }).select('notificationPreferences').lean(),
  ]);

  const payload = serializeMessage(full);
  emitter.toUsers(participantIds, 'new_message', payload);

  // In-app notifications: one unread notification per user per conversation, updated in place.
  const isGroup = conv.type === 'group';
  const senderName = full.senderId?.name || 'Someone';
  const label = isGroup ? `${senderName} in ${conv.groupName}` : senderName;
  const notificationText = `${label}: ${previewText(messageType, text)}`;
  const type = isGroup ? 'group_message' : 'message';

  const notifyIds = recipients
    .filter((r) => (isGroup ? r.notificationPreferences?.groupMessages : r.notificationPreferences?.messages) !== false)
    .map((r) => String(r._id));

  if (notifyIds.length) {
    await Notification.bulkWrite(
      notifyIds.map((uid) => ({
        updateOne: {
          filter: { userId: uid, conversationId: conv._id, isRead: false },
          update: { $set: { messageId: _id, type, content: notificationText } },
          upsert: true,
        },
      }))
    );
    emitter.toUsers(notifyIds, 'notification', {
      conversationId: String(conv._id),
      messageId: String(_id),
      type,
      content: notificationText,
    });
  }

  recipientIds.forEach((rid) =>
    emitter.toUser(rid, 'unread_updated', {
      conversationId: String(conv._id),
      unreadCount: Number(after?.unreadCounts?.[rid] ?? 0),
    })
  );

  // "Delivered" means the recipient had at least one live connection when the message was sent.
  const onlineRecipients = recipientIds.filter((rid) => presence.isOnline(rid));
  if (onlineRecipients.length) {
    const allDelivered = onlineRecipients.length === recipientIds.length;
    await Message.updateOne(
      { _id },
      {
        $addToSet: { deliveredTo: { $each: onlineRecipients } },
        ...(allDelivered ? { $set: { status: 'delivered' } } : {}),
      }
    );
    emitter.toUser(senderKey, 'message_delivered', {
      messageId: String(_id),
      conversationId: String(conv._id),
      deliveredTo: onlineRecipients,
      status: allDelivered ? 'delivered' : 'sent',
    });
  }

  return { message: payload, duplicate: false };
}

// Marks messages from others as read by userId, up to an optional anchor message.
async function markConversationRead({ userId, conversationId, upToMessageId = null }) {
  const conv = await getConversationForUser(conversationId, userId);

  const filter = { conversationId: conv._id, senderId: { $ne: userId }, readBy: { $ne: userId } };
  if (upToMessageId) {
    const anchor = await Message.findOne({ _id: upToMessageId, conversationId: conv._id })
      .select('createdAt')
      .lean();
    if (!anchor) throw new AppError(404, 'Message not found');
    filter.$or = [
      { createdAt: { $lt: anchor.createdAt } },
      { createdAt: anchor.createdAt, _id: { $lte: anchor._id } },
    ];
  }

  const targets = await Message.find(filter).select('_id').lean();
  const ids = targets.map((m) => m._id);

  if (ids.length) {
    await Message.updateMany({ _id: { $in: ids } }, { $addToSet: { readBy: userId, deliveredTo: userId } });

    // A message is "read" once every participant other than its sender has read it.
    const everyoneElse = conv.participants.length - 1;
    const refreshed = await Message.find({ _id: { $in: ids } }).select('senderId readBy').lean();
    const ops = refreshed
      .filter((m) => everyoneElse > 0 && m.readBy.filter((r) => String(r) !== String(m.senderId)).length >= everyoneElse)
      .map((m) => ({ updateOne: { filter: { _id: m._id }, update: { $set: { status: 'read' } } } }));
    if (ops.length) await Message.bulkWrite(ops);
  }

  await Conversation.updateOne({ _id: conv._id }, { $set: { [`unreadCounts.${userId}`]: 0 } });
  await Notification.updateMany(
    { userId, conversationId: conv._id, isRead: false },
    { $set: { isRead: true } }
  );

  const messageIds = ids.map(String);
  if (messageIds.length) {
    emitter.toUsers(
      conv.participants.map(String).filter((p) => p !== String(userId)),
      'message_read',
      { conversationId: String(conv._id), readerId: String(userId), messageIds }
    );
  }
  emitter.toUser(userId, 'conversation_read', { conversationId: String(conv._id), unreadCount: 0 });

  return { conversationId: String(conv._id), readCount: messageIds.length, messageIds };
}

// Cursor pagination: `before` is a message id; returns the page in chronological order.
async function listMessages({ userId, conversationId, before = null, limit = 30 }) {
  const conv = await getConversationForUser(conversationId, userId);

  const filter = visibleFilter(conv, userId);
  if (before) {
    const cursor = await Message.findOne({ _id: before, conversationId: conv._id }).select('createdAt').lean();
    if (!cursor) throw new AppError(404, 'Cursor message not found');
    filter.$and = [
      {
        $or: [
          { createdAt: { $lt: cursor.createdAt } },
          { createdAt: cursor.createdAt, _id: { $lt: cursor._id } },
        ],
      },
    ];
  }

  const rows = await Message.find(filter)
    .sort({ createdAt: -1, _id: -1 })
    .limit(limit + 1)
    .populate(SENDER_POPULATE)
    .lean();

  const hasMore = rows.length > limit;
  const page = rows.slice(0, limit).reverse();

  return {
    messages: page.map(serializeMessage),
    hasMore,
    nextCursor: hasMore && page.length ? String(page[0]._id) : null,
  };
}

async function getMessage(messageId, userId) {
  const msg = await Message.findById(messageId).populate(SENDER_POPULATE).lean();
  if (!msg) throw new AppError(404, 'Message not found');
  await getConversationForUser(msg.conversationId, userId);
  if ((msg.deletedFor || []).some((d) => String(d) === String(userId))) throw new AppError(404, 'Message not found');
  return serializeMessage(msg);
}

const callLabel = (callType, status, duration) => {
  const noun = callType === 'video' ? 'video call' : 'voice call';
  if (status === 'missed' || status === 'cancelled') return `Missed ${noun}`;
  if (status === 'rejected') return `Declined ${noun}`;
  const m = Math.floor(duration / 60);
  const sec = String(duration % 60).padStart(2, '0');
  return `${callType === 'video' ? 'Video' : 'Voice'} call (${m}:${sec})`;
};

// Writes the "Missed voice call" / "Video call (2:14)" entry that appears in the chat after a call.
// Sent as the caller. Counts as unread for the callee only when the call was not answered.
async function createCallLogMessage(call) {
  const status = call.status;
  const content = callLabel(call.type, status, call.duration || 0);
  const msg = await Message.create({
    conversationId: call.conversationId,
    senderId: call.callerId,
    messageType: 'call',
    content,
    call: { callId: call._id, callType: call.type, status, duration: call.duration || 0 },
  });

  const unanswered = ['missed', 'cancelled'].includes(status);
  const update = { $set: { lastMessage: msg._id, lastMessageAt: new Date(), hiddenFor: [] } };
  if (unanswered) update.$inc = { [`unreadCounts.${call.calleeId}`]: 1 };
  await Conversation.updateOne({ _id: call.conversationId }, update);

  const full = await Message.findById(msg._id).populate(SENDER_POPULATE).lean();
  emitter.toUsers([String(call.callerId), String(call.calleeId)], 'new_message', serializeMessage(full));

  if (unanswered) {
    const after = await Conversation.findById(call.conversationId).select('unreadCounts').lean();
    emitter.toUser(String(call.calleeId), 'unread_updated', {
      conversationId: String(call.conversationId),
      unreadCount: Number(after?.unreadCounts?.[String(call.calleeId)] ?? 0),
    });
  }
  return serializeMessage(full);
}

// Chat entry for a finished group call. Sent as the person who started it. Members who never joined
// get it as unread only when the call was missed.
async function createGroupCallLogMessage(call, memberIds, joinedEver) {
  const noun = call.type === 'video' ? 'video' : 'voice';
  const missed = call.status === 'missed';
  const m = Math.floor((call.duration || 0) / 60);
  const sec = String((call.duration || 0) % 60).padStart(2, '0');
  const content = missed ? `Missed group ${noun} call` : `Group ${noun} call (${m}:${sec})`;
  const msg = await Message.create({
    conversationId: call.conversationId,
    senderId: call.startedBy,
    messageType: 'call',
    content,
    call: { callId: call._id, callType: call.type, status: call.status, duration: call.duration || 0, isGroup: true },
  });
  const notJoined = memberIds.filter((id) => !joinedEver.has(id));
  const update = { $set: { lastMessage: msg._id, lastMessageAt: new Date(), hiddenFor: [] } };
  if (missed && notJoined.length) update.$inc = Object.fromEntries(notJoined.map((id) => [`unreadCounts.${id}`, 1]));
  await Conversation.updateOne({ _id: call.conversationId }, update);

  const full = await Message.findById(msg._id).populate(SENDER_POPULATE).lean();
  emitter.toUsers(memberIds, 'new_message', serializeMessage(full));
  if (missed && notJoined.length) {
    const after = await Conversation.findById(call.conversationId).select('unreadCounts').lean();
    notJoined.forEach((id) =>
      emitter.toUser(id, 'unread_updated', {
        conversationId: String(call.conversationId),
        unreadCount: Number(after?.unreadCounts?.[id] ?? 0),
      })
    );
  }
  return serializeMessage(full);
}

const withinWindow = (msg, minutes) =>
  !minutes || Date.now() - new Date(msg.createdAt).getTime() <= minutes * 60 * 1000;

const EDITABLE_TYPES = ['text', 'image', 'gif', 'audio', 'video', 'file']; // call log entries are not editable

async function loadForSender(messageId, userId) {
  const msg = await Message.findById(messageId).select('+storage');
  if (!msg) throw new AppError(404, 'Message not found');
  const conv = await getConversationForUser(msg.conversationId, userId);
  if (msg.deletedFor.some((d) => String(d) === String(userId))) throw new AppError(404, 'Message not found');
  return { msg, conv };
}

// Edit a message you sent. Text messages and captions of media messages can be edited.
async function editMessage({ userId, messageId, content }) {
  const { msg, conv } = await loadForSender(messageId, userId);
  if (String(msg.senderId) !== String(userId)) throw new AppError(403, 'You can only edit your own messages');
  if (msg.deleted) throw new AppError(409, 'This message was deleted');
  if (msg.messageType === 'call') throw new AppError(400, 'Call entries cannot be edited');
  if (!withinWindow(msg, config.messages.editWindowMinutes)) {
    throw new AppError(403, `Messages can only be edited within ${config.messages.editWindowMinutes} minutes of sending`);
  }
  const text = String(content || '').trim();
  if (!text && msg.messageType === 'text') throw new AppError(400, 'A text message cannot be empty');
  if (text === msg.content) throw new AppError(400, 'Nothing changed');

  await Message.updateOne({ _id: msg._id }, { $set: { content: text, editedAt: new Date() } });
  const full = await Message.findById(msg._id).populate(SENDER_POPULATE).lean();
  const message = serializeMessage(full);

  // Keep the notification text in step if it points at this message.
  const isGroup = conv.type === 'group';
  const label = isGroup ? `${full.senderId?.name || 'Someone'} in ${conv.groupName}` : full.senderId?.name || 'Someone';
  await Notification.updateMany(
    { messageId: msg._id },
    { $set: { content: `${label}: ${previewText(msg.messageType, text)}` } }
  );

  emitter.toUsers(conv.participants.map(String), 'message_edited', {
    conversationId: String(conv._id),
    message,
  });
  return { message };
}

// scope "me": hide for the caller only (any message in a chat they belong to).
// scope "everyone": sender only; the message becomes a "This message was deleted" tombstone for all.
async function deleteMessage({ userId, messageId, scope }) {
  const { msg, conv } = await loadForSender(messageId, userId);
  const me = String(userId);
  const base = { conversationId: String(conv._id), messageId: String(msg._id), scope };

  if (scope === 'me') {
    await Message.updateOne({ _id: msg._id }, { $addToSet: { deletedFor: userId } });
    const payload = { ...base, deletedBy: me, deletedAt: new Date() };
    emitter.toUser(me, 'message_deleted', payload); // other devices of the same user
    await fixUnreadAfterRemoval(conv, msg, [me]);
    return payload;
  }

  if (String(msg.senderId) !== me) throw new AppError(403, 'Only the sender can delete a message for everyone');
  if (msg.deleted) throw new AppError(409, 'This message is already deleted');
  if (msg.messageType === 'call') throw new AppError(400, 'Call entries can only be deleted for yourself');
  if (!withinWindow(msg, config.messages.deleteForEveryoneWindowMinutes)) {
    throw new AppError(403, 'It is too late to delete this message for everyone');
  }

  const stored = msg.storage && msg.storage.provider !== 'external' ? msg.storage.toObject?.() || msg.storage : null;
  const deletedAt = new Date();
  await Message.updateOne(
    { _id: msg._id },
    {
      $set: { deleted: true, deletedAt, content: '', mediaUrl: '', mediaName: '', mediaPreviewUrl: '', mediaSize: 0 },
      $unset: { storage: '', storageName: '' },
    }
  );
  if (stored) storageService.remove({ ...stored }, 'messages');

  const label = 'This message was deleted';
  await Notification.updateMany({ messageId: msg._id }, { $set: { content: label } });
  await fixUnreadAfterRemoval(conv, msg, conv.participants.map(String));

  const payload = { ...base, deletedBy: me, deletedAt };
  emitter.toUsers(conv.participants.map(String), 'message_deleted', payload);
  return payload;
}

// A removed message that the user had not read must stop counting as unread.
async function fixUnreadAfterRemoval(conv, msg, userIds) {
  const unreadFor = userIds.filter(
    (u) => u !== String(msg.senderId) && !msg.readBy.some((r) => String(r) === u) && msg.messageType !== 'call'
  );
  for (const u of unreadFor) {
    const cur = Number(conv.unreadCounts?.get?.(u) ?? conv.unreadCounts?.[u] ?? 0);
    if (cur > 0) {
      await Conversation.updateOne({ _id: conv._id, [`unreadCounts.${u}`]: { $gt: 0 } }, { $inc: { [`unreadCounts.${u}`]: -1 } });
      const after = await Conversation.findById(conv._id).select('unreadCounts').lean();
      emitter.toUser(u, 'unread_updated', {
        conversationId: String(conv._id),
        unreadCount: Number(after?.unreadCounts?.[u] ?? 0),
      });
    }
  }
}

// Hide all current messages for this user only. The chat stays in the list (empty).
async function clearChat({ userId, conversationId, remove = false }) {
  const conv = await getConversationForUser(conversationId, userId);
  if (remove && conv.type !== 'private') {
    throw new AppError(400, 'To remove a group chat, leave the group instead');
  }
  const set = { [`clearedAt.${userId}`]: new Date(), [`unreadCounts.${userId}`]: 0 };
  const update = { $set: set };
  if (remove) update.$addToSet = { hiddenFor: userId };
  await Conversation.updateOne({ _id: conv._id }, update);
  await Notification.updateMany({ userId, conversationId: conv._id, isRead: false }, { $set: { isRead: true } });
  const payload = { conversationId: String(conv._id), removed: !!remove };
  emitter.toUser(String(userId), 'conversation_cleared', payload);
  return payload;
}

module.exports = { createGroupCallLogMessage, editMessage, deleteMessage, clearChat, sendMessage, markConversationRead, listMessages, getMessage, createCallLogMessage };
