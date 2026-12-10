const Conversation = require('../models/Conversation');
const AppError = require('../utils/AppError');
const { serializeConversation } = require('../utils/serializers');

const USER_FIELDS = 'name profileImage statusMessage lastSeen privacy';
const Message = require('../models/Message');
const LAST_MESSAGE_FIELDS = 'content messageType senderId createdAt status deleted deletedFor';
const SENDER_ONLY = 'content messageType senderId createdAt status deleted deletedFor';

// Messages this user may see: not "deleted for me" and newer than their "clear chat" time.
function visibleFilter(conv, userId) {
  const f = { conversationId: conv._id, deletedFor: { $ne: userId } };
  const cleared = conv.clearedAt && (conv.clearedAt.get ? conv.clearedAt.get(String(userId)) : conv.clearedAt[String(userId)]);
  if (cleared) f.createdAt = { $gt: new Date(cleared) };
  return f;
}

// The last message can be one this user deleted or cleared; swap in their latest visible one.
async function withViewerLastMessage(conv, userId) {
  const last = conv.lastMessage && conv.lastMessage._id ? conv.lastMessage : null;
  const cleared = conv.clearedAt && conv.clearedAt[String(userId)];
  const hiddenLast = last && ((last.deletedFor || []).some((d) => String(d) === String(userId)) || (cleared && new Date(last.createdAt) <= new Date(cleared)));
  if (!hiddenLast && (last || !cleared)) return conv;
  const found = await Message.findOne(visibleFilter(conv, userId)).sort({ createdAt: -1, _id: -1 }).select(SENDER_ONLY).lean();
  return { ...conv, lastMessage: found || null, lastMessageAt: found ? found.createdAt : null };
}


// Returns the conversation only if the user is a participant. Non-participants get 404,
// so the API does not reveal whether a conversation exists.
async function getConversationForUser(conversationId, userId) {
  const conv = await Conversation.findOne({ _id: conversationId, participants: userId });
  if (!conv) throw new AppError(404, 'Conversation not found');
  return conv;
}

function withPopulate(query) {
  return query
    .populate('participants', USER_FIELDS)
    .populate('lastMessage', LAST_MESSAGE_FIELDS)
    .lean();
}

async function getConversationView(conversationId, viewerId) {
  const conv = await withPopulate(Conversation.findOne({ _id: conversationId, participants: viewerId }));
  if (!conv) throw new AppError(404, 'Conversation not found');
  return serializeConversation(await withViewerLastMessage(conv, viewerId), viewerId);
}

async function listConversationsForUser(userId) {
  const rows = await withPopulate(
    Conversation.find({ participants: userId, hiddenFor: { $ne: userId } }).sort({ lastMessageAt: -1, updatedAt: -1 })
  );
  const views = await Promise.all(rows.map((c) => withViewerLastMessage(c, userId)));
  return views.map((c) => serializeConversation(c, userId));
}

module.exports = {
  getConversationForUser,
  visibleFilter,
  getConversationView,
  listConversationsForUser,
  USER_FIELDS,
};
