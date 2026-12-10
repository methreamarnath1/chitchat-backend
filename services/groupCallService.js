// Group voice and video calls (WebRTC mesh).
//
// Every participant opens one peer connection to each other participant. That is simple and needs
// no media server, and works well for small groups (default max 6; video gets heavy beyond that
// because each phone uploads its video once per peer). For bigger calls use an SFU (LiveKit, mediasoup).
//
// The server only rings the group, tracks who is in the call, relays signalling, and writes history.
// Live state is in memory (single server instance, like presence and 1:1 calls).
const GroupCall = require('../models/GroupCall');
const Conversation = require('../models/Conversation');
const AppError = require('../utils/AppError');
const config = require('../config');
const logger = require('../utils/logger');
const emitter = require('../socket/emitter');
const inCall = require('./callRegistry');
const messageService = require('./messageService');

// callId -> { conversationId, members[], joined: Map(userId -> socketId), ringTimer, aloneTimer, graceTimers: Map }
const live = new Map();

const MAX_SIGNAL_BYTES = 30000;

const serialize = (call) => {
  const state = live.get(String(call._id));
  return {
    id: String(call._id),
    conversationId: String(call.conversationId),
    isGroup: true,
    type: call.type,
    status: call.status,
    endReason: call.endReason || '',
    startedBy: String(call.startedBy),
    joined: state ? [...state.joined.keys()] : [],
    participants: (call.participants || []).map((p) => ({
      userId: String(p.userId),
      joinedAt: p.joinedAt,
      leftAt: p.leftAt || null,
    })),
    maxParticipants: config.calls.groupMaxParticipants,
    startedAt: call.createdAt,
    answeredAt: call.answeredAt || null,
    endedAt: call.endedAt || null,
    duration: call.duration || 0,
  };
};

const view = async (callId) => serialize(await GroupCall.findById(callId).lean());

function forget(callId) {
  const st = live.get(String(callId));
  if (!st) return;
  clearTimeout(st.ringTimer);
  clearTimeout(st.aloneTimer);
  st.graceTimers.forEach((t) => clearTimeout(t));
  for (const uid of st.joined.keys()) if (inCall.get(uid) === String(callId)) inCall.delete(uid);
  live.delete(String(callId));
}

async function finalize(callId, reason) {
  const now = new Date();
  const existing = await GroupCall.findById(callId).select('status answeredAt').lean();
  if (!existing || !['ringing', 'active'].includes(existing.status)) return null;
  const status = existing.answeredAt ? 'ended' : 'missed';
  const call = await GroupCall.findOneAndUpdate(
    { _id: callId, status: { $in: ['ringing', 'active'] } },
    { $set: { status, endReason: reason, endedAt: now } },
    { new: true }
  );
  if (!call) return null;
  if (call.answeredAt) {
    call.duration = Math.max(0, Math.round((now - call.answeredAt) / 1000));
  }
  // Close the leftover participant entries.
  call.participants.forEach((p) => {
    if (!p.leftAt) p.leftAt = now;
  });
  await call.save();

  const st = live.get(String(callId));
  const members = st ? st.members : [];
  const joinedEver = new Set(call.participants.map((p) => String(p.userId)));
  forget(callId);

  const payload = { call: serialize(call), reason };
  emitter.toUsers(members, 'gcall:ended', payload);

  if (await GroupCall.findOneAndUpdate({ _id: callId, logged: false }, { $set: { logged: true } })) {
    try {
      await messageService.createGroupCallLogMessage(call, members, joinedEver);
    } catch (err) {
      logger.error(`Group call log failed: ${err.message}`);
    }
  }
  return call;
}

async function start({ userId, socketId, conversationId, type }) {
  userId = String(userId);
  const conv = await Conversation.findOne({ _id: conversationId, participants: userId }).lean();
  if (!conv) throw new AppError(404, 'Conversation not found');
  if (conv.type !== 'group') throw new AppError(400, 'Group calls are only available in group chats');
  if (inCall.has(userId)) throw new AppError(409, 'You are already in a call');

  const running = await GroupCall.findOne({ conversationId: conv._id, status: { $in: ['ringing', 'active'] } })
    .select('_id')
    .lean();
  if (running && live.has(String(running._id))) {
    const err = new AppError(409, 'A call is already running in this group. Join it instead.');
    err.code = 'CALL_IN_PROGRESS';
    throw err;
  }

  const members = conv.participants.map(String);
  const now = new Date();
  const call = await GroupCall.create({
    conversationId: conv._id,
    startedBy: userId,
    type,
    participants: [{ userId, joinedAt: now }],
  });
  const id = String(call._id);
  const st = { conversationId: String(conv._id), members, joined: new Map([[userId, socketId]]), graceTimers: new Map() };
  st.ringTimer = setTimeout(() => finalize(id, 'no_answer').catch(() => {}), config.calls.ringTimeoutMs);
  live.set(id, st);
  inCall.set(userId, id);

  const payload = await view(id);
  emitter.toUsers(members.filter((m) => m !== userId), 'gcall:incoming', { call: payload });
  return { call: payload };
}

function stateFor(callId, userId, { mustBeJoined = false } = {}) {
  const st = live.get(String(callId));
  if (!st || !st.members.includes(String(userId))) throw new AppError(404, 'Call not found');
  if (mustBeJoined && !st.joined.has(String(userId))) throw new AppError(403, 'You have not joined this call');
  return st;
}

// Join (or accept) the call. The reply lists who is already in it: the newcomer creates a WebRTC
// offer for each of them and sends it with gcall:signal. Existing participants wait for offers.
async function join({ userId, socketId, callId }) {
  userId = String(userId);
  const st = stateFor(callId, userId);
  if (st.joined.has(userId)) throw new AppError(409, 'You are already in this call');
  if (inCall.has(userId)) throw new AppError(409, 'You are already in a call');
  if (st.joined.size >= config.calls.groupMaxParticipants) {
    const err = new AppError(409, `This call is full (max ${config.calls.groupMaxParticipants} people)`);
    err.code = 'CALL_FULL';
    throw err;
  }

  const existing = [...st.joined.keys()];
  const first = existing.length === 1 && !(await GroupCall.exists({ _id: callId, answeredAt: { $ne: null } }));
  st.joined.set(userId, socketId);
  inCall.set(userId, String(callId));
  clearTimeout(st.ringTimer);
  clearTimeout(st.aloneTimer);

  const now = new Date();
  const set = { status: 'active' };
  if (first) set.answeredAt = now;
  await GroupCall.updateOne({ _id: callId }, { $set: set, $push: { participants: { userId, joinedAt: now } } });

  for (const [uid, sid] of st.joined) {
    if (uid !== userId) emitter.toSocket(sid, 'gcall:participant_joined', { callId: String(callId), userId });
  }
  emitter.toUser(userId, 'gcall:handled', { callId: String(callId), by: 'joined' });
  return { call: await view(callId), participants: existing };
}

function decline({ userId, callId }) {
  stateFor(callId, userId);
  emitter.toUser(userId, 'gcall:handled', { callId: String(callId), by: 'declined' });
  return {};
}

async function leave({ userId, callId, reason = 'left' }) {
  userId = String(userId);
  const st = stateFor(callId, userId, { mustBeJoined: true });
  st.joined.delete(userId);
  clearTimeout(st.graceTimers.get(userId));
  st.graceTimers.delete(userId);
  if (inCall.get(userId) === String(callId)) inCall.delete(userId);

  const doc = await GroupCall.findById(callId);
  if (doc) {
    const p = doc.participants.find((x) => String(x.userId) === userId && !x.leftAt);
    if (p) {
      p.leftAt = new Date();
      await doc.save();
    }
  }
  for (const [, sid] of st.joined) {
    emitter.toSocket(sid, 'gcall:participant_left', { callId: String(callId), userId, reason });
  }
  emitter.toUser(userId, 'gcall:handled', { callId: String(callId), by: 'left' });

  if (st.joined.size === 0) {
    await finalize(callId, 'everyone_left');
  } else if (st.joined.size === 1) {
    // Someone left alone in a call: close it after a while instead of leaving them waiting forever.
    clearTimeout(st.aloneTimer);
    st.aloneTimer = setTimeout(() => finalize(callId, 'alone_timeout').catch(() => {}), config.calls.groupAloneTimeoutMs);
    st.aloneTimer.unref?.();
  }
  return { call: await view(callId) };
}

function signal({ userId, callId, to, data }) {
  userId = String(userId);
  const st = stateFor(callId, userId, { mustBeJoined: true });
  if (!data || !['offer', 'answer', 'candidate'].includes(data.type)) throw new AppError(400, 'Invalid signal');
  if (JSON.stringify(data).length > MAX_SIGNAL_BYTES) throw new AppError(413, 'Signal too large');
  const target = st.joined.get(String(to));
  if (!target) throw new AppError(409, 'That person is not in the call');
  emitter.toSocket(target, 'gcall:signal', { callId: String(callId), from: userId, data });
  return {};
}

function mediaState({ userId, callId, audio, video }) {
  userId = String(userId);
  const st = stateFor(callId, userId, { mustBeJoined: true });
  for (const [uid, sid] of st.joined) {
    if (uid !== userId) {
      emitter.toSocket(sid, 'gcall:media_state', { callId: String(callId), userId, audio: audio !== false, video: Boolean(video) });
    }
  }
  return {};
}

// After a refresh or network switch the user has a new socket; they tell us which call they are still in.
async function rejoin({ userId, socketId, callId }) {
  userId = String(userId);
  const st = stateFor(callId, userId, { mustBeJoined: true });
  st.joined.set(userId, socketId);
  clearTimeout(st.graceTimers.get(userId));
  st.graceTimers.delete(userId);
  for (const [uid, sid] of st.joined) {
    if (uid !== userId) emitter.toSocket(sid, 'gcall:peer_reconnected', { callId: String(callId), userId });
  }
  return { call: await view(callId) };
}

function onUserOffline(userId) {
  userId = String(userId);
  const callId = inCall.get(userId);
  const st = callId && live.get(callId);
  if (!st || !st.joined.has(userId)) return;
  const timer = setTimeout(() => {
    leave({ userId, callId, reason: 'disconnected' }).catch(() => {});
  }, config.calls.disconnectGraceMs);
  timer.unref?.();
  st.graceTimers.set(userId, timer);
}

// A reconnecting member whose group is still ringing gets the invitation again.
async function onUserOnline(userId, socketId) {
  userId = String(userId);
  const callId = inCall.get(userId);
  const own = callId && live.get(callId);
  if (own) {
    clearTimeout(own.graceTimers.get(userId));
    own.graceTimers.delete(userId);
  }
  for (const [id, st] of live) {
    if (st.members.includes(userId) && !st.joined.has(userId)) {
      emitter.toSocket(socketId, 'gcall:incoming', { call: await view(id) });
    }
  }
}

// The call running in a group right now (lets a member who missed the ring show a "Join" button).
async function activeForConversation(conversationId, userId) {
  const conv = await Conversation.findOne({ _id: conversationId, participants: userId }).select('_id').lean();
  if (!conv) throw new AppError(404, 'Conversation not found');
  const call = await GroupCall.findOne({ conversationId, status: { $in: ['ringing', 'active'] } }).lean();
  return { call: call && live.has(String(call._id)) ? serialize(call) : null };
}

async function cleanupStale() {
  const res = await GroupCall.updateMany(
    { status: { $in: ['ringing', 'active'] } },
    { $set: { status: 'ended', endReason: 'server_restart', endedAt: new Date() } }
  );
  if (res.modifiedCount) logger.info(`Closed ${res.modifiedCount} stale group call(s) from before the restart`);
}

module.exports = {
  start,
  join,
  decline,
  leave,
  signal,
  mediaState,
  rejoin,
  onUserOffline,
  onUserOnline,
  activeForConversation,
  cleanupStale,
};
