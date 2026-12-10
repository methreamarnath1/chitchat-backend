// Tests for v2.1: edit message, delete for me / everyone, clear / delete chat, group calls.
// Run with the server up (GROUP_CALL_ALONE_TIMEOUT_MS=1500 CALL_DISCONNECT_GRACE_MS=1500): npm run test:v21
const { io } = require('socket.io-client');
const BASE = process.env.API_ORIGIN || 'http://localhost:5000';
const API = `${BASE}/api`;
let pass = 0, fail = 0;
const check = (name, cond, extra = '') => { if (cond) { pass++; console.log('  PASS', name); } else { fail++; console.log('  FAIL', name, extra); } };
async function call(method, path, { token, body } = {}) {
  const headers = {};
  if (token) headers.Authorization = `Bearer ${token}`;
  if (body) headers['Content-Type'] = 'application/json';
  const res = await fetch(API + path, { method, headers, body: body ? JSON.stringify(body) : undefined });
  const json = await res.json().catch(() => ({}));
  return { status: res.status, json, data: json.data };
}
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const once = (s, ev, t = 3000) => new Promise((res, rej) => { const x = setTimeout(() => rej(new Error(`timeout ${ev}`)), t); s.once(ev, (p) => { clearTimeout(x); res(p); }); });
const emit = (s, ev, p) => new Promise((r) => s.emit(ev, p, r));
const noEvent = async (s, ev, ms = 400) => { let got = false; const h = () => (got = true); s.on(ev, h); await wait(ms); s.off(ev, h); return !got; };

(async () => {
  const stamp = Date.now(); const tail = String(stamp).slice(-6);
  const users = [];
  for (const [i, n] of ['ann', 'ben', 'cat', 'dan'].entries()) {
    const u = { name: `${n} V21`, email: `${n}${stamp}@t.dev`, phone: `+9166${tail}${i}`, password: 'password123' };
    const r = await call('POST', '/auth/register', { body: u });
    const l = await call('POST', '/auth/login', { body: { identifier: u.email, password: u.password } });
    users.push({ ...u, token: l.data.token, id: r.data.user.id });
  }
  const [A, B, C, D] = users;
  const sock = (u) => new Promise((res) => { const s = io(BASE, { auth: { token: u.token }, transports: ['websocket'] }); s.on('connect', () => res(s)); });
  const sA = await sock(A), sB = await sock(B), sC = await sock(C), sD = await sock(D);
  const all = [sA, sB, sC, sD];

  const pc = (await call('POST', '/conversations/private', { token: A.token, body: { userId: B.id } })).data.conversation;
  const send = async (u, convId, content) => (await call('POST', `/conversations/${convId}/messages`, { token: u.token, body: { content } })).data.message;

  console.log('Edit message');
  const m1 = await send(A, pc.id, 'helo wrold');
  let evP = once(sB, 'message_edited');
  let r = await call('PUT', `/messages/${m1.id}`, { token: A.token, body: { content: 'hello world' } });
  check('sender edits 200, edited flag', r.status === 200 && r.data.message.content === 'hello world' && r.data.message.edited === true && !!r.data.message.editedAt, JSON.stringify(r.json));
  const ev = await evP.catch(() => null);
  check('peer gets message_edited', ev && ev.message.id === m1.id && ev.message.content === 'hello world');
  r = await call('PUT', `/messages/${m1.id}`, { token: B.token, body: { content: 'hacked' } });
  check('other user cannot edit 403', r.status === 403);
  r = await call('PUT', `/messages/${m1.id}`, { token: A.token, body: { content: '   ' } });
  check('empty text edit 400', r.status === 400);
  r = await call('PUT', `/messages/${m1.id}`, { token: A.token, body: { content: 'hello world' } });
  check('unchanged edit 400', r.status === 400);
  r = await call('GET', `/conversations/${pc.id}/messages`, { token: B.token });
  check('history shows edited message', r.data.messages.find((m) => m.id === m1.id).edited === true);
  r = await call('GET', `/conversations/${pc.id}`, { token: B.token });
  check('conversation lastMessage preview updated', r.data.conversation.lastMessage.content === 'hello world');

  console.log('Delete for me');
  const m2 = await send(B, pc.id, 'secret from B');
  evP = once(sA, 'message_deleted', 800).catch(() => null);
  const evOwn = once(sA, 'message_deleted').catch(() => null);
  r = await call('DELETE', `/messages/${m2.id}?scope=me`, { token: A.token });
  check('delete for me 200 (recipient may do it)', r.status === 200 && r.data.scope === 'me', JSON.stringify(r.json));
  check('own device gets message_deleted', !!(await evOwn));
  r = await call('GET', `/conversations/${pc.id}/messages`, { token: A.token });
  check('hidden for me', !r.data.messages.some((m) => m.id === m2.id));
  r = await call('GET', `/conversations/${pc.id}/messages`, { token: B.token });
  check('still visible to sender', r.data.messages.some((m) => m.id === m2.id && !m.deleted));
  r = await call('GET', `/messages/${m2.id}`, { token: A.token });
  check('direct GET 404 for me', r.status === 404);
  r = await call('GET', `/conversations/${pc.id}`, { token: A.token });
  check('my lastMessage skips deleted one', r.data.conversation.lastMessage.id === m1.id, JSON.stringify(r.data.conversation.lastMessage));
  check('unread decremented', r.data.conversation.unreadCount === 0, String(r.data.conversation.unreadCount));

  console.log('Delete for everyone');
  const m3 = await send(A, pc.id, 'oops wrong chat');
  const evB = once(sB, 'message_deleted');
  r = await call('DELETE', `/messages/${m3.id}?scope=everyone`, { token: B.token });
  check('non-sender cannot delete for everyone 403', r.status === 403);
  r = await call('DELETE', `/messages/${m3.id}?scope=everyone`, { token: A.token });
  check('sender deletes for everyone 200', r.status === 200 && r.data.scope === 'everyone', JSON.stringify(r.json));
  const dev = await evB.catch(() => null);
  check('peer gets message_deleted', dev && dev.messageId === m3.id && dev.scope === 'everyone');
  r = await call('GET', `/conversations/${pc.id}/messages`, { token: B.token });
  const tomb = r.data.messages.find((m) => m.id === m3.id);
  check('tombstone for peer: deleted, empty content, no media', tomb && tomb.deleted === true && tomb.content === '' && tomb.media === null);
  r = await call('PUT', `/messages/${m3.id}`, { token: A.token, body: { content: 'x' } });
  check('cannot edit deleted 409', r.status === 409);
  r = await call('DELETE', `/messages/${m3.id}?scope=everyone`, { token: A.token });
  check('delete twice 409', r.status === 409);
  r = await call('GET', `/conversations/${pc.id}`, { token: B.token });
  check('conversation preview shows deleted flag', r.data.conversation.lastMessage.deleted === true && r.data.conversation.lastMessage.content === '');
  r = await call('DELETE', `/messages/${m3.id}?scope=bogus`, { token: A.token });
  check('invalid scope 400', r.status === 400);
  r = await call('DELETE', `/messages/${m1.id}`, { token: C.token });
  check('outsider 404', r.status === 404);

  console.log('Clear / delete chat for me');
  const m4 = await send(B, pc.id, 'after delete');
  r = await call('POST', `/conversations/${pc.id}/clear`, { token: A.token });
  check('clear chat 200', r.status === 200 && r.data.removed === false, JSON.stringify(r.json));
  r = await call('GET', `/conversations/${pc.id}/messages`, { token: A.token });
  check('cleared: no messages for me', r.data.messages.length === 0);
  r = await call('GET', `/conversations/${pc.id}/messages`, { token: B.token });
  check('other side keeps history', r.data.messages.length >= 3);
  r = await call('GET', '/conversations', { token: A.token });
  const row = r.data.conversations.find((c) => c.id === pc.id);
  check('cleared chat stays in list with no lastMessage', row && row.lastMessage === null && row.unreadCount === 0, JSON.stringify(row));
  r = await call('DELETE', `/conversations/${pc.id}`, { token: A.token });
  check('delete chat 200 removed', r.status === 200 && r.data.removed === true);
  r = await call('GET', '/conversations', { token: A.token });
  check('deleted chat hidden from my list', !r.data.conversations.some((c) => c.id === pc.id));
  r = await call('GET', '/conversations', { token: B.token });
  check('still in other list', r.data.conversations.some((c) => c.id === pc.id));
  await send(B, pc.id, 'are you there?');
  r = await call('GET', '/conversations', { token: A.token });
  check('new message revives chat', r.data.conversations.some((c) => c.id === pc.id && c.unreadCount === 1));
  r = await call('GET', `/conversations/${pc.id}/messages`, { token: A.token });
  check('only new message visible after delete', r.data.messages.length === 1 && r.data.messages[0].content === 'are you there?', JSON.stringify(r.data.messages.map((m) => m.content)));

  console.log('Group setup');
  r = await call('POST', '/groups', { token: A.token, body: { name: 'V21 Group', participantIds: [B.id, C.id, D.id] } });
  const g = r.data.conversation;
  check('group created', r.status === 201 && g.participants.length === 4, JSON.stringify(r.json));
  r = await call('DELETE', `/conversations/${g.id}`, { token: A.token });
  check('cannot delete a group chat (leave instead) 400', r.status === 400);
  r = await call('POST', `/conversations/${g.id}/clear`, { token: A.token });
  check('can clear a group chat for me', r.status === 200);

  console.log('Group calls');
  r = await emit(sA, 'gcall:start', { conversationId: pc.id, type: 'audio' });
  check('group call rejected in private chat', r.ok === false && r.error.status === 400);
  const inc = [sB, sC, sD].map((s) => once(s, 'gcall:incoming'));
  r = await emit(sA, 'gcall:start', { conversationId: g.id, type: 'video' });
  check('start ok, only starter joined', r.ok && r.call.status === 'ringing' && r.call.joined.length === 1 && r.call.isGroup, JSON.stringify(r));
  const gid = r.call.id;
  const incoming = await Promise.all(inc).catch(() => []);
  check('B, C, D all ring', incoming.length === 3 && incoming.every((p) => p.call.id === gid));
  r = await emit(sB, 'gcall:start', { conversationId: g.id, type: 'audio' });
  check('second call in same group -> CALL_IN_PROGRESS', r.ok === false && r.error.code === 'CALL_IN_PROGRESS');
  r = await call('GET', `/conversations/${g.id}/call`, { token: D.token });
  check('REST active call visible to member', r.data.call && r.data.call.id === gid);

  let pj = once(sA, 'gcall:participant_joined');
  r = await emit(sB, 'gcall:join', { callId: gid });
  check('B joins, sees A already there', r.ok && r.participants.length === 1 && r.participants[0] === A.id && r.call.status === 'active', JSON.stringify(r));
  check('A notified of B', (await pj).userId === B.id);
  const pjA = once(sA, 'gcall:participant_joined'), pjB = once(sB, 'gcall:participant_joined');
  r = await emit(sC, 'gcall:join', { callId: gid });
  check('C joins, sees A and B', r.ok && r.participants.length === 2);
  check('A and B both notified of C', (await pjA).userId === C.id && (await pjB).userId === C.id);

  // signalling is addressed
  const sigB = once(sB, 'gcall:signal');
  r = await emit(sC, 'gcall:signal', { callId: gid, to: B.id, data: { type: 'offer', sdp: 'x' } });
  const sg = await sigB;
  check('signal routed to target with from', r.ok && sg.from === C.id && sg.data.type === 'offer');
  check('A did not see C->B signal', await noEvent(sA, 'gcall:signal'));
  r = await emit(sD, 'gcall:signal', { callId: gid, to: A.id, data: { type: 'offer', sdp: 'x' } });
  check('non-joined member cannot signal 403', r.ok === false && r.error.status === 403);
  r = await emit(sC, 'gcall:signal', { callId: gid, to: D.id, data: { type: 'offer', sdp: 'x' } });
  check('signal to someone not in call 409', r.ok === false && r.error.status === 409);
  r = await emit(sC, 'gcall:signal', { callId: gid, to: B.id, data: { type: 'evil' } });
  check('invalid signal 400', r.ok === false && r.error.status === 400);
  const ms = once(sA, 'gcall:media_state');
  await emit(sB, 'gcall:media_state', { callId: gid, audio: false, video: true });
  const msp = await ms;
  check('media state broadcast', msp.userId === B.id && msp.audio === false && msp.video === true);

  r = await call('POST', '/conversations/private', { token: C.token, body: { userId: D.id } });
  const cd = r.data.conversation;
  r = await emit(sD, 'gcall:join', { callId: gid });
  check('D joins (4 of max 6)', r.ok && r.participants.length === 3);
  const sE = await sock(users[0]); // same user, second device
  r = await emit(sE, 'gcall:join', { callId: gid });
  check('same user already in call 409', r.ok === false && r.error.status === 409);
  sE.close();

  // busy: 1:1 call to someone in a group call
  r = await emit(sA, 'call:invite', { conversationId: pc.id, type: 'audio' });
  check('A cannot start 1:1 while in group call', r.ok === false && r.error.status === 409);

  const left = once(sA, 'gcall:participant_left');
  r = await emit(sD, 'gcall:leave', { callId: gid });
  check('D leaves', r.ok, JSON.stringify(r));
  check('others told D left', (await left).userId === D.id);
  r = await emit(sD, 'call:invite', { conversationId: cd.id, type: 'audio' });
  check('D is free again (error is C being busy in the group call, not D)', r.ok === false && r.error.code === 'BUSY', JSON.stringify(r));

  // refresh / disconnect grace: C drops and reconnects within grace
  sC.close(); await wait(300);
  const sC2 = await sock(C);
  const pr = once(sA, 'gcall:peer_reconnected');
  r = await emit(sC2, 'gcall:rejoin', { callId: gid });
  check('C rejoin after reconnect ok', r.ok);
  check('A told C reconnected', (await pr).userId === C.id);
  await wait(2200);
  r = await call('GET', `/conversations/${g.id}/call`, { token: A.token });
  check('C survived grace period (call still active, C inside)', r.data.call && r.data.call.joined.includes(C.id), JSON.stringify(r.data));

  // C silently disappears -> removed after grace
  const lostC = once(sA, 'gcall:participant_left', 4000);
  sC2.close();
  const lc = await lostC.catch(() => null);
  check('disconnected member removed after grace', lc && lc.userId === C.id && lc.reason === 'disconnected');

  // B leaves, A alone -> auto end
  await emit(sB, 'gcall:leave', { callId: gid });
  const ended = once(sA, 'gcall:ended', 4000);
  const logMsg = once(sD, 'new_message', 4000);
  const ed = await ended.catch(() => null);
  check('lone participant call auto-ends', ed && ed.call.status === 'ended' && ed.reason === 'alone_timeout', JSON.stringify(ed));
  const lm = await logMsg.catch(() => null);
  check('chat log entry written for group', lm && lm.messageType === 'call' && lm.call.isGroup === true && /Group video call \(/.test(lm.content), JSON.stringify(lm));
  r = await call('GET', `/conversations/${g.id}/call`, { token: B.token });
  check('no active group call afterwards', r.data.call === null);

  // missed group call
  const incM = once(sB, 'gcall:incoming');
  r = await emit(sA, 'gcall:start', { conversationId: g.id, type: 'audio' });
  await incM;
  const endedM = once(sB, 'gcall:ended', 5000);
  await emit(sA, 'gcall:leave', { callId: r.call.id });
  const em = await endedM.catch(() => null);
  check('starter leaves before anyone joins -> missed', em && em.call.status === 'missed', JSON.stringify(em));
  r = await call('GET', `/conversations/${g.id}`, { token: B.token });
  check('missed group call counts as unread for others', r.data.conversation.unreadCount >= 1 && /Missed group voice call/.test(r.data.conversation.lastMessage.content), JSON.stringify(r.data.conversation.lastMessage));

  // late join via REST info: ring again on reconnect
  const sB2old = sB;
  r = await emit(sA, 'gcall:start', { conversationId: g.id, type: 'audio' });
  const gid2 = r.call.id;
  sD.close(); await wait(200);
  const reInc = new Promise((res) => { const s = io(BASE, { auth: { token: D.token }, transports: ['websocket'] }); s.on('gcall:incoming', (p) => res({ p, s })); });
  const got = await Promise.race([reInc, wait(2500).then(() => null)]);
  check('member reconnecting during ringing gets invite again', got && got.p.call.id === gid2);
  const stub = got && got.s;
  r = await emit(sB, 'gcall:decline', { callId: gid2 });
  check('decline ok', r.ok);
  await emit(sA, 'gcall:leave', { callId: gid2 });
  stub && stub.close();

  console.log('ICE servers');
  r = await call('GET', '/calls/ice-servers', { token: A.token });
  check('ice-servers shape', r.status === 200 && Array.isArray(r.data.iceServers) && typeof r.data.hasTurn === 'boolean');

  all.forEach((s) => s.close());
  console.log(`\n${pass} passed, ${fail} failed`);
  process.exit(fail ? 1 : 0);
})().catch((e) => { console.error('Test crashed:', e); process.exit(1); });
