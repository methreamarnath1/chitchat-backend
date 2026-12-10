const Conversation = require('../models/Conversation');
const User = require('../models/User');
const AppError = require('../utils/AppError');
const logger = require('../utils/logger');
const { authenticateToken } = require('../utils/auth');
const { assertObjectId, parseOrThrow } = require('../middleware/validate');
const schemas = require('../validators/schemas');
const presence = require('../services/presence');
const messageService = require('../services/messageService');
const callService = require('../services/callService');
const groupCallService = require('../services/groupCallService');
const emitter = require('./emitter');

function describeError(err) {
  if (err instanceof AppError) {
    return { status: err.statusCode, message: err.message, ...(err.code ? { code: err.code } : {}) };
  }
  if (err.name === 'CastError') return { status: 400, message: 'Invalid id' };
  if (err.name === 'ValidationError') return { status: 400, message: 'Validation failed' };
  logger.error(err.stack || err.message);
  return { status: 500, message: 'Internal server error' };
}

// Every client event that expects a reply calls ack({ ok, ...data }) or ack({ ok: false, error }).
async function runAck(ack, fn) {
  let response;
  try {
    response = { ok: true, ...(await fn()) };
  } catch (err) {
    response = { ok: false, error: describeError(err) };
  }
  if (typeof ack === 'function') ack(response);
}

async function broadcastPresence(userId, online, lastSeen = null) {
  try {
    const convs = await Conversation.find({ participants: userId }).select('participants').lean();
    const peers = [...new Set(convs.flatMap((c) => c.participants.map(String)))].filter((id) => id !== userId);
    if (!peers.length) return;

    if (online) {
      emitter.toUsers(peers, 'user_online', { userId });
      return;
    }
    const user = await User.findById(userId).select('privacy').lean();
    const visibleLastSeen = user?.privacy?.showLastSeen === false ? null : lastSeen;
    emitter.toUsers(peers, 'user_offline', { userId, lastSeen: visibleLastSeen });
  } catch (err) {
    logger.error(`Presence broadcast failed: ${err.message}`);
  }
}

function setupSocket(io) {
  emitter.bind(io);

  // Authenticate the handshake: client sends { auth: { token } }.
  io.use(async (socket, next) => {
    try {
      const user = await authenticateToken(socket.handshake.auth?.token);
      socket.data.userId = String(user._id);
      next();
    } catch (err) {
      next(new Error('UNAUTHORIZED'));
    }
  });

  io.on('connection', (socket) => {
    const userId = socket.data.userId;
    socket.join(emitter.userRoom(userId));

    const { becameOnline } = presence.connect(userId, socket.id);
    if (becameOnline) broadcastPresence(userId, true);
    callService.onUserOnline(userId, socket.id).catch((e) => logger.error(`onUserOnline: ${e.message}`));
    groupCallService.onUserOnline(userId, socket.id).catch((e) => logger.error(`group onUserOnline: ${e.message}`));

    // Joins the room used for typing indicators. Membership is checked on the server.
    socket.on('join_conversation', (payload, ack) =>
      runAck(ack, async () => {
        const { conversationId } = payload || {};
        assertObjectId(conversationId);
        const exists = await Conversation.exists({ _id: conversationId, participants: userId });
        if (!exists) throw new AppError(404, 'Conversation not found');
        socket.join(emitter.conversationRoom(conversationId));
        return { conversationId };
      })
    );

    socket.on('leave_conversation', (payload, ack) => {
      const { conversationId } = payload || {};
      if (conversationId) socket.leave(emitter.conversationRoom(conversationId));
      if (typeof ack === 'function') ack({ ok: true });
    });

    socket.on('send_message', (payload, ack) =>
      runAck(ack, async () => {
        const body = payload || {};
        assertObjectId(body.conversationId);
        const input = parseOrThrow(schemas.sendMessage, {
          content: body.content,
          clientMessageId: body.clientMessageId,
          messageType: body.messageType,
          gifUrl: body.gifUrl,
          gifPreviewUrl: body.gifPreviewUrl,
          gifTitle: body.gifTitle,
        });
        return messageService.sendMessage({
          senderId: userId,
          conversationId: body.conversationId,
          content: input.content,
          clientMessageId: input.clientMessageId || null,
          messageType: input.messageType,
          gifUrl: input.gifUrl,
          gifPreviewUrl: input.gifPreviewUrl,
          gifTitle: input.gifTitle,
        });
      })
    );

    socket.on('mark_read', (payload, ack) =>
      runAck(ack, async () => {
        const body = payload || {};
        assertObjectId(body.conversationId);
        if (body.messageId) assertObjectId(body.messageId);
        return messageService.markConversationRead({
          userId,
          conversationId: body.conversationId,
          upToMessageId: body.messageId || null,
        });
      })
    );

    socket.on('typing', (payload) => {
      const body = payload || {};
      const room = emitter.conversationRoom(body.conversationId);
      if (!body.conversationId || !socket.rooms.has(room)) return;
      socket.to(room).emit('user_typing', {
        conversationId: body.conversationId,
        userId,
        isTyping: Boolean(body.isTyping),
      });
    });

    // ---- Voice and video calls (see docs: calls) ----
    const callId = (p) => {
      assertObjectId(p?.callId);
      return p.callId;
    };

    socket.on('call:invite', (payload, ack) =>
      runAck(ack, async () => {
        const body = payload || {};
        assertObjectId(body.conversationId);
        if (!['audio', 'video'].includes(body.type)) throw new AppError(400, 'type must be "audio" or "video"');
        return callService.invite({ callerId: userId, socketId: socket.id, conversationId: body.conversationId, type: body.type });
      })
    );
    socket.on('call:accept', (payload, ack) =>
      runAck(ack, () => callService.accept({ userId, socketId: socket.id, callId: callId(payload) }))
    );
    socket.on('call:reject', (payload, ack) =>
      runAck(ack, () => callService.reject({ userId, callId: callId(payload) }))
    );
    socket.on('call:end', (payload, ack) =>
      runAck(ack, () => callService.end({ userId, callId: callId(payload) }))
    );
    socket.on('call:signal', (payload, ack) =>
      runAck(ack, () => callService.signal({ userId, callId: callId(payload), data: payload.data }))
    );
    socket.on('call:media_state', (payload, ack) =>
      runAck(ack, async () =>
        callService.mediaState({ userId, callId: callId(payload), audio: payload.audio, video: payload.video })
      )
    );
    socket.on('call:rejoin', (payload, ack) =>
      runAck(ack, async () => callService.rejoin({ userId, socketId: socket.id, callId: callId(payload) }))
    );

    // ---- Group voice and video calls ----
    socket.on('gcall:start', (payload, ack) =>
      runAck(ack, async () => {
        const body = payload || {};
        assertObjectId(body.conversationId);
        if (!['audio', 'video'].includes(body.type)) throw new AppError(400, 'type must be "audio" or "video"');
        return groupCallService.start({ userId, socketId: socket.id, conversationId: body.conversationId, type: body.type });
      })
    );
    socket.on('gcall:join', (payload, ack) =>
      runAck(ack, () => groupCallService.join({ userId, socketId: socket.id, callId: callId(payload) }))
    );
    socket.on('gcall:decline', (payload, ack) =>
      runAck(ack, async () => groupCallService.decline({ userId, callId: callId(payload) }))
    );
    socket.on('gcall:leave', (payload, ack) =>
      runAck(ack, () => groupCallService.leave({ userId, callId: callId(payload) }))
    );
    socket.on('gcall:signal', (payload, ack) =>
      runAck(ack, async () => {
        assertObjectId(payload?.to);
        return groupCallService.signal({ userId, callId: callId(payload), to: payload.to, data: payload.data });
      })
    );
    socket.on('gcall:media_state', (payload, ack) =>
      runAck(ack, async () =>
        groupCallService.mediaState({ userId, callId: callId(payload), audio: payload.audio, video: payload.video })
      )
    );
    socket.on('gcall:rejoin', (payload, ack) =>
      runAck(ack, () => groupCallService.rejoin({ userId, socketId: socket.id, callId: callId(payload) }))
    );

    socket.on('disconnect', async () => {
      const { becameOffline } = presence.disconnect(userId, socket.id);
      if (becameOffline) {
        callService.onUserOffline(userId);
        groupCallService.onUserOffline(userId);
        const now = new Date();
        await User.updateOne({ _id: userId }, { $set: { lastSeen: now } });
        broadcastPresence(userId, false, now);
      }
    });
  });
}

module.exports = { setupSocket };
