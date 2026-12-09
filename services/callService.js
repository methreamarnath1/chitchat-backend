// Voice and video calls (one-to-one, WebRTC).
//
// This server never touches audio or video. It only:
//   1. rings the other person (call:incoming) and tracks the call state,
//   2. relays WebRTC signalling messages (offer, answer, ICE candidates) between the two browsers,
//   3. writes the call history and the "Missed voice call" line in the chat.
// The media itself goes browser to browser (or through a TURN server when a direct path is blocked).
//
// Live state (who is in which call, ring timers) is kept in memory: correct for a single server
// instance, like presence. Use Redis for several instances.
const crypto = require('crypto');
const Call = require('../models/Call');
const Conversation = require('../models/Conversation');
const AppError = require('../utils/AppError');
const config = require('../config');
const logger = require('../utils/logger');
const presence = require('./presence');
const emitter = require('../socket/emitter');
const messageService = require('./messageService');
const { serializeCall } = require('../utils/serializers');

const PARTY_FIELDS = 'name profileImage statusMessage';
const POPULATE = [
  { path: 'callerId', select: PARTY_FIELDS },
  { path: 'calleeId', select: PARTY_FIELDS },
];

const inCall = new Map(); // userId -> callId
const live = new Map(); // callId -> { callerId, calleeId, callerSocket, calleeSocket, ringTimer, graceTimers: Map }

const view = async (callId) => serializeCall(await Call.findById(callId).populate(POPULATE).lean());

function forget(callId) {
  const state = live.get(String(callId));
  if (!state) return;
  clearTimeout(state.ringTimer);
  state.graceTimers.forEach((t) => clearTimeout(t));
  inCall.delete(state.callerId);
  inCall.delete(state.calleeId);
  live.delete(String(callId));
}

// Ends a call exactly once. The conditional update means a hang-up, a timeout and a disconnect
// that all arrive together cannot finish it twice or log it twice.
async function finalize(callId, status, reason) {
  const now = new Date();
  const call = await Call.findOneAndUpdate(
    { _id: callId, status: { $in: ['ringing', 'active'] } },
    { $set: { status, endReason: reason, endedAt: now } },
    { new: true }
  );
  if (!call) return null;

  if (call.answeredAt) {
    call.duration = Math.max(0, Math.round((now - call.answeredAt) / 1000));
    await call.save();
  }
  forget(callId);

  const payload = { call: await view(callId), reason };
  emitter.toUsers([String(call.callerId), String(call.calleeId)], 'call:ended', payload);

  if (!call.logged && (await Call.findOneAndUpdate({ _id: callId, logged: false }, { $set: { logged: true } }))) {
    try {
      await messageService.createCallLogMessage(call);
    } catch (err) {
      logger.error(`Call log message failed: ${err.message}`);
    }
  }
  return call;
}

async function invite({ callerId, socketId, conversationId, type }) {
  callerId = String(callerId);
  const conv = await Conversation.findOne({ _id: conversationId, participants: callerId }).lean();
  if (!conv) throw new AppError(404, 'Conversation not found');
  if (conv.type !== 'private') throw new AppError(400, 'Calls are only available in private chats');

  const calleeId = String(conv.participants.find((p) => String(p) !== callerId));
  if (inCall.has(callerId)) throw new AppError(409, 'You are already in a call');

  const call = await Call.create({ conversationId: conv._id, callerId, calleeId, type });

  // Nobody to ring: record it as missed so the callee sees it later.
  if (!presence.isOnline(calleeId) || inCall.has(calleeId)) {
    const reason = inCall.has(calleeId) ? 'busy' : 'offline';
    inCall.set(callerId, String(call._id)); // so finalize() cleans up consistently
    live.set(String(call._id), { callerId, calleeId, callerSocket: socketId, calleeSocket: null, graceTimers: new Map() });
    await finalize(call._id, 'missed', reason);
    const err = new AppError(409, reason === 'busy' ? 'User is busy on another call' : 'User is offline');
    err.code = reason === 'busy' ? 'BUSY' : 'OFFLINE';
    throw err;
  }

  const state = {
    callerId,
    calleeId,
    callerSocket: socketId,
    calleeSocket: null,
    ringTimer: null,
    graceTimers: new Map(),
  };
  state.ringTimer = setTimeout(() => finalize(call._id, 'missed', 'no_answer').catch(() => {}), config.calls.ringTimeoutMs);
  live.set(String(call._id), state);
  inCall.set(callerId, String(call._id));
  inCall.set(calleeId, String(call._id));

  const payload = await view(call._id);
  emitter.toUser(calleeId, 'call:incoming', { call: payload });
  return { call: payload };
}

async function getForParty(callId, userId, { callee = false, caller = false } = {}) {
  const call = await Call.findById(callId);
  if (!call) throw new AppError(404, 'Call not found');
  const uid = String(userId);
  const isCaller = String(call.callerId) === uid;
  const isCallee = String(call.calleeId) === uid;
  if (!isCaller && !isCallee) throw new AppError(404, 'Call not found');
  if (callee && !isCallee) throw new AppError(403, 'Only the person being called can do this');
  if (caller && !isCaller) throw new AppError(403, 'Only the caller can do this');
  return { call, isCaller, isCallee };
}

async function accept({ userId, socketId, callId }) {
  const { call } = await getForParty(callId, userId, { callee: true });
  const state = live.get(String(callId));
  if (call.status !== 'ringing' || !state) throw new AppError(409, 'This call is no longer ringing');

  clearTimeout(state.ringTimer);
  state.calleeSocket = socketId;
  call.status = 'active';
  call.answeredAt = new Date();
  await call.save();

  const payload = await view(callId);
  // The caller now creates the WebRTC offer and sends it with call:signal.
  emitter.toSocket(state.callerSocket, 'call:accepted', { call: payload });
  // The callee's other devices stop ringing.
  emitter.toUser(userId, 'call:handled', { callId: String(callId), by: 'accepted' });
  return { call: payload };
}

async function reject({ userId, callId }) {
  const { call } = await getForParty(callId, userId, { callee: true });
  if (call.status !== 'ringing') throw new AppError(409, 'This call is no longer ringing');
  emitter.toUser(userId, 'call:handled', { callId: String(callId), by: 'rejected' });
  await finalize(call._id, 'rejected', 'rejected');
  return { call: await view(callId) };
}

// Either person hanging up. Before it is answered the caller cancels and the callee declines.
async function end({ userId, callId }) {
  const { call, isCaller } = await getForParty(callId, userId);
  if (call.status === 'ringing') {
    if (isCaller) await finalize(call._id, 'cancelled', 'caller_cancelled');
    else await finalize(call._id, 'rejected', 'rejected');
  } else if (call.status === 'active') {
    await finalize(call._id, 'ended', 'hangup');
  }
  return { call: await view(callId) };
}

const MAX_SIGNAL_BYTES = 30000;

// Relays an offer, answer or ICE candidate to the other person's connection.
async function signal({ userId, callId, data }) {
  const state = live.get(String(callId));
  if (!state || ![state.callerId, state.calleeId].includes(String(userId))) {
    throw new AppError(404, 'Call not found');
  }
  if (!data || !['offer', 'answer', 'candidate'].includes(data.type)) throw new AppError(400, 'Invalid signal');
  if (JSON.stringify(data).length > MAX_SIGNAL_BYTES) throw new AppError(413, 'Signal too large');

  const toCaller = String(userId) === state.calleeId;
  const target = toCaller ? state.callerSocket : state.calleeSocket;
  if (!target) throw new AppError(409, 'The other person has not answered yet');
  emitter.toSocket(target, 'call:signal', { callId: String(callId), from: String(userId), data });
  return {};
}

// Mute and camera on/off, so the other side can show an icon.
function mediaState({ userId, callId, audio, video }) {
  const state = live.get(String(callId));
  if (!state || ![state.callerId, state.calleeId].includes(String(userId))) throw new AppError(404, 'Call not found');
  const toCaller = String(userId) === state.calleeId;
  emitter.toSocket(toCaller ? state.callerSocket : state.calleeSocket, 'call:media_state', {
    callId: String(callId),
    userId: String(userId),
    audio: audio !== false,
    video: Boolean(video),
  });
  return {};
}

// A page refresh or network switch gives the user a new socket. They tell us which call they are still in,
// and the other side is told to restart ICE.
function rejoin({ userId, socketId, callId }) {
  const state = live.get(String(callId));
  if (!state || ![state.callerId, state.calleeId].includes(String(userId))) throw new AppError(404, 'Call not found');
  const isCaller = String(userId) === state.callerId;
  if (isCaller) state.callerSocket = socketId;
  else if (state.calleeSocket) state.calleeSocket = socketId;
  clearTimeout(state.graceTimers.get(String(userId)));
  state.graceTimers.delete(String(userId));
  emitter.toSocket(isCaller ? state.calleeSocket : state.callerSocket, 'call:peer_reconnected', {
    callId: String(callId),
    userId: String(userId),
  });
  return {};
}

// Called by the socket layer when a user's LAST connection closes. They get a short grace period to reconnect.
function onUserOffline(userId) {
  const callId = inCall.get(String(userId));
  const state = callId && live.get(callId);
  if (!state) return;
  const timer = setTimeout(async () => {
    const call = await Call.findById(callId).select('status').lean();
    if (!call) return;
    if (call.status === 'active') await finalize(callId, 'ended', 'disconnected');
    else if (String(userId) === state.callerId) await finalize(callId, 'cancelled', 'caller_disconnected');
    else await finalize(callId, 'missed', 'callee_disconnected');
  }, config.calls.disconnectGraceMs);
  timer.unref?.();
  state.graceTimers.set(String(userId), timer);
}

// Called when a user connects again: cancel the grace timer, and ring again if a call is still waiting.
async function onUserOnline(userId, socketId) {
  const callId = inCall.get(String(userId));
  const state = callId && live.get(callId);
  if (!state) return;
  clearTimeout(state.graceTimers.get(String(userId)));
  state.graceTimers.delete(String(userId));
  if (String(userId) === state.calleeId && !state.calleeSocket) {
    const call = await Call.findById(callId).select('status').lean();
    if (call?.status === 'ringing') emitter.toSocket(socketId, 'call:incoming', { call: await view(callId) });
  }
}

// ICE servers for RTCPeerConnection. STUN is enough for many networks; TURN is needed for
// strict firewalls and mobile carriers. With TURN_SECRET, credentials are time-limited (coturn REST auth).
function iceServers(userId) {
  const c = config.calls;
  const servers = [];
  if (c.stunUrls.length) servers.push({ urls: c.stunUrls });
  if (c.turnUrls.length) {
    if (c.turnSecret) {
      const username = `${Math.floor(Date.now() / 1000) + c.turnTtlSeconds}:${userId}`;
      const credential = crypto.createHmac('sha1', c.turnSecret).update(username).digest('base64');
      servers.push({ urls: c.turnUrls, username, credential });
    } else if (c.turnUsername) {
      servers.push({ urls: c.turnUrls, username: c.turnUsername, credential: c.turnCredential });
    }
  }
  return { iceServers: servers, ttlSeconds: c.turnTtlSeconds, hasTurn: c.turnUrls.length > 0 };
}

// After a server restart nothing is really ringing or connected any more.
async function cleanupStale() {
  const res = await Call.updateMany(
    { status: { $in: ['ringing', 'active'] } },
    { $set: { status: 'ended', endReason: 'server_restart', endedAt: new Date() } }
  );
  if (res.modifiedCount) logger.info(`Closed ${res.modifiedCount} stale call(s) from before the restart`);
}

async function history(userId, { limit = 30, before = null } = {}) {
  const filter = { $or: [{ callerId: userId }, { calleeId: userId }] };
  if (before) filter._id = { $lt: before };
  const rows = await Call.find(filter).sort({ _id: -1 }).limit(limit + 1).populate(POPULATE).lean();
  const hasMore = rows.length > limit;
  const page = rows.slice(0, limit);
  return {
    calls: page.map((c) => {
      const outgoing = String(c.callerId._id) === String(userId);
      return {
        ...serializeCall(c),
        direction: outgoing ? 'outgoing' : 'incoming',
        // "Missed" from the point of view of the person who should have answered.
        missed: !outgoing && ['missed', 'cancelled'].includes(c.status),
      };
    }),
    hasMore,
    nextCursor: hasMore ? String(page[page.length - 1]._id) : null,
  };
}

module.exports = {
  invite,
  accept,
  reject,
  end,
  signal,
  mediaState,
  rejoin,
  onUserOffline,
  onUserOnline,
  iceServers,
  cleanupStale,
  history,
};
