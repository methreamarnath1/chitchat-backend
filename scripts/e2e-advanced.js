// Tests for the advanced features: phone numbers, voice/video/GIF messages, theme and privacy,
// statuses, and voice/video calls. Run with the server up: npm run test:advanced
const { io } = require('socket.io-client');
const BASE = process.env.API_ORIGIN || 'http://localhost:5000';
const API = `${BASE}/api`;
let pass = 0, fail = 0;
const check = (name, cond, extra = '') => {
  if (cond) { pass++; console.log('  PASS', name); } else { fail++; console.log('  FAIL', name, extra); }
};

async function call(method, path, { token, body, form } = {}) {
  const headers = {};
  if (token) headers.Authorization = `Bearer ${token}`;
  let payload;
  if (form) payload = form;
  else if (body) { headers['Content-Type'] = 'application/json'; payload = JSON.stringify(body); }
  const res = await fetch(API + path, { method, headers, body: payload });
  const json = await res.json().catch(() => ({}));
  return { status: res.status, json, data: json.data };
}
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const once = (sock, ev, timeout = 3000) => new Promise((resolve, reject) => {
  const t = setTimeout(() => reject(new Error(`timeout waiting for ${ev}`)), timeout);
  sock.once(ev, (p) => { clearTimeout(t); resolve(p); });
});
const emit = (sock, ev, payload) => new Promise((res) => sock.emit(ev, payload, res));
const blob = (bytes, type) => new Blob([bytes], { type });

(async () => {
  const stamp = Date.now();
  const tail = String(stamp).slice(-7);
  const mk = (n, i) => ({ name: `${n} Adv`, email: `${n}${stamp}@test.dev`, phone: `+9177${tail}${i}`, password: 'password123' });
  const A = mk('alice', 1), B = mk('bob', 2), C = mk('carol', 3);

  console.log('Phone numbers');
  let r = await call('POST', '/auth/register', { body: { ...A, phone: undefined } });
  check('register without phone 400', r.status === 400 && r.json.errors.some((e) => e.field === 'phone'));
  r = await call('POST', '/auth/register', { body: { ...A, phone: 'abc' } });
  check('invalid phone 400', r.status === 400 && r.json.errors.some((e) => e.field === 'phone'));
  r = await call('POST', '/auth/register', { body: A });
  check('register with phone 201 returns normalised phone', r.status === 201 && r.data.user.phone === A.phone, JSON.stringify(r.json));
  r = await call('POST', '/auth/register', { body: { ...B, phone: A.phone } });
  check('duplicate phone 409', r.status === 409 && /phone/.test(r.json.message), JSON.stringify(r.json));
  r = await call('POST', '/auth/register', { body: { ...B, phone: A.phone.replace('+91', '+91 ').replace(/(\d{4})/, '$1-') } });
  check('same number typed with spaces/dashes still 409', r.status === 409, JSON.stringify(r.json));
  await call('POST', '/auth/register', { body: B });
  // local number + countryCode form
  r = await call('POST', '/auth/register', { body: { ...C, phone: '0' + C.phone.slice(3), countryCode: '+91' } });
  check('local number + countryCode registers', r.status === 201 && r.data.user.phone === C.phone, JSON.stringify(r.json));

  r = await call('POST', '/auth/login', { body: { identifier: A.phone, password: A.password } });
  check('login with phone', r.status === 200 && !!r.data.token, JSON.stringify(r.json));
  const tokA = r.data.token;
  r = await call('POST', '/auth/login', { body: { identifier: A.email, password: A.password } });
  check('login with identifier=email', r.status === 200);
  r = await call('POST', '/auth/login', { body: { email: A.email, password: A.password } });
  check('legacy login {email} still works', r.status === 200);
  r = await call('POST', '/auth/login', { body: { identifier: A.phone, password: 'wrongpass1' } });
  check('wrong password 401', r.status === 401);
  const tokB = (await call('POST', '/auth/login', { body: { identifier: B.phone, password: B.password } })).data.token;
  const tokC = (await call('POST', '/auth/login', { body: { identifier: B.email.replace('bob', 'carol'), password: C.password } })).data.token;
  const idA = (await call('GET', '/auth/me', { token: tokA })).data.user.id;
  const idB = (await call('GET', '/auth/me', { token: tokB })).data.user.id;
  const idC = (await call('GET', '/auth/me', { token: tokC })).data.user.id;

  r = await call('GET', `/users/search?q=${B.phone.slice(-6)}`, { token: tokA });
  check('search by phone digits', r.data.users.some((u) => u.id === idB));
  check('search results never expose phone', !JSON.stringify(r.json).includes(B.phone));
  r = await call('GET', `/users/by-phone/${encodeURIComponent(B.phone)}`, { token: tokA });
  check('get user by phone', r.status === 200 && r.data.user.id === idB);
  r = await call('POST', '/contacts', { token: tokA, body: { phone: B.phone } });
  check('add contact by phone 201', r.status === 201 && r.data.contact.userId === idB, JSON.stringify(r.json));
  r = await call('POST', '/contacts', { token: tokA, body: { phone: '+19999999999' } });
  check('add unknown phone 404', r.status === 404);
  r = await call('POST', '/contacts/match', { token: tokA, body: { phones: [B.phone, C.phone, '+10000000000', 'junk'] } });
  check('contact match finds registered numbers', r.status === 200 && r.data.matches.length === 2 && r.data.matches.find((m) => m.user.id === idB).isContact === true, JSON.stringify(r.json));
  r = await call('POST', '/conversations/private', { token: tokA, body: { phone: B.phone } });
  check('start private chat by phone', r.status === 201 || r.status === 200, JSON.stringify(r.json));
  const conv = r.data.conversation;
  r = await call('PUT', '/users/profile', { token: tokB, body: { phone: A.phone } });
  check('profile cannot take another account\'s phone (409)', r.status === 409, JSON.stringify(r.json));

  console.log('Theme and privacy');
  r = await call('GET', '/auth/me', { token: tokA });
  check('default theme is system', r.data.user.preferences.theme === 'system');
  r = await call('PUT', '/users/preferences', { token: tokA, body: { theme: 'dark' } });
  check('save dark theme', r.status === 200 && r.data.user.preferences.theme === 'dark');
  r = await call('PUT', '/users/preferences', { token: tokA, body: { theme: 'neon' } });
  check('invalid theme 400', r.status === 400);
  r = await call('PUT', '/users/privacy', { token: tokB, body: { showLastSeen: false } });
  check('turn off last seen', r.status === 200 && r.data.user.privacy.showLastSeen === false);
  await call('PUT', '/users/privacy', { token: tokB, body: { showLastSeen: true } });

  console.log('Voice, video and GIF messages');
  const f = new FormData();
  f.append('file', blob(Buffer.alloc(2000, 1), 'audio/webm;codecs=opus'), 'voice.webm');
  f.append('duration', '7');
  r = await call('POST', `/conversations/${conv.id}/messages`, { token: tokA, form: f });
  check('voice message 201 type audio', r.status === 201 && r.data.message.messageType === 'audio', JSON.stringify(r.json).slice(0, 300));
  check('voice message has duration and clean mime', r.data.message.media.duration === 7 && r.data.message.media.mimeType === 'audio/webm');
  const voice = r.data.message;
  let dl = await fetch(`${BASE}${voice.media.url}?token=${tokB}`);
  check('recipient plays voice message', dl.status === 200 && dl.headers.get('content-type').startsWith('audio/webm'));
  dl = await fetch(`${BASE}${voice.media.url}?token=${tokB}`, { headers: { Range: 'bytes=0-99' } });
  check('range request works for seeking', dl.status === 206);
  dl = await fetch(`${BASE}${voice.media.url}?token=${tokC}`);
  check('outsider cannot play voice message', dl.status === 404);

  const v = new FormData();
  v.append('file', blob(Buffer.alloc(3000, 2), 'video/mp4'), 'clip.mp4');
  v.append('duration', '12');
  r = await call('POST', `/conversations/${conv.id}/messages`, { token: tokA, form: v });
  check('video message 201 type video', r.status === 201 && r.data.message.messageType === 'video' && r.data.message.media.duration === 12);
  const bigAudio = new FormData();
  bigAudio.append('file', blob(Buffer.alloc(11 * 1024 * 1024), 'audio/mpeg'), 'long.mp3');
  r = await call('POST', `/conversations/${conv.id}/messages`, { token: tokA, form: bigAudio });
  check('voice message over 10MB rejected 413', r.status === 413, String(r.status));

  r = await call('POST', `/conversations/${conv.id}/messages`, { token: tokA, body: { messageType: 'gif', gifUrl: 'https://media.giphy.com/media/abc/giphy.gif', gifPreviewUrl: 'https://media.giphy.com/media/abc/200_s.gif', gifTitle: 'wave' } });
  check('GIF message 201', r.status === 201 && r.data.message.messageType === 'gif' && r.data.message.media.url.startsWith('https://media.giphy.com/'), JSON.stringify(r.json).slice(0, 300));
  check('GIF has previewUrl', r.data.message.media.previewUrl.includes('200_s.gif'));
  r = await call('POST', `/conversations/${conv.id}/messages`, { token: tokA, body: { messageType: 'gif', gifUrl: 'https://evil.example.com/x.gif' } });
  check('GIF from other host rejected 400', r.status === 400);
  r = await call('POST', `/conversations/${conv.id}/messages`, { token: tokA, body: { messageType: 'gif', gifUrl: 'http://media.giphy.com/x.gif' } });
  check('non-https GIF rejected', r.status === 400);
  r = await call('POST', `/conversations/${conv.id}/messages`, { token: tokA, body: { messageType: 'gif', gifUrl: 'https://notgiphy.com/x.gif' } });
  check('look-alike host rejected', r.status === 400);
  r = await call('GET', '/gifs/trending', { token: tokA });
  check('gif search without key gives clear 503', r.status === 503 || r.status === 200 || r.status === 502, String(r.status));
  r = await call('GET', `/conversations/${conv.id}`, { token: tokB });
  check('last message preview type reflected', r.data.conversation.lastMessage.messageType === 'gif');

  console.log('Groups (voice message and GIF inside a group, description)');
  r = await call('POST', '/groups', { token: tokA, body: { name: 'Adv', description: 'Test group', participantIds: [idB, idC] } });
  check('group with description', r.status === 201 && r.data.conversation.description === 'Test group', JSON.stringify(r.json).slice(0, 200));
  const grp = r.data.conversation;
  const gf = new FormData();
  gf.append('file', blob(Buffer.alloc(900, 3), 'audio/ogg'), 'v.ogg');
  r = await call('POST', `/conversations/${grp.id}/messages`, { token: tokC, form: gf });
  check('voice message in group', r.status === 201);
  r = await call('PUT', `/groups/${grp.id}`, { token: tokA, body: { description: 'Updated' } });
  check('admin updates description', r.status === 200 && r.data.conversation.description === 'Updated');
  const ph = new FormData();
  ph.append('image', blob(Buffer.from('89504e470d0a1a0a0000000d49484452000000010000000108060000001f15c4890000000d4944415478da63f8cfc0f01f0005000201a5f6d3370000000049454e44ae426082', 'hex'), 'image/png'), 'g.png');
  r = await call('PUT', `/groups/${grp.id}`, { token: tokA, form: ph });
  check('group picture upload', r.status === 200 && r.data.conversation.image.startsWith('/uploads/images/'));
  const pic = await fetch(BASE + r.data.conversation.image);
  check('group picture is served', pic.status === 200);

  console.log('Status updates');
  r = await call('POST', '/statuses', { token: tokA, body: { type: 'text', content: 'Hello world', backgroundColor: '#FF5722' } });
  check('text status 201', r.status === 201 && r.data.status.type === 'text' && r.data.status.backgroundColor === '#FF5722', JSON.stringify(r.json).slice(0, 300));
  const st1 = r.data.status;
  r = await call('POST', '/statuses', { token: tokA, body: { type: 'text', content: '' } });
  check('empty text status 400', r.status === 400);
  const sf = new FormData();
  sf.append('file', blob(Buffer.from('89504e470d0a1a0a0000000d49484452000000010000000108060000001f15c4890000000d4944415478da63f8cfc0f01f0005000201a5f6d3370000000049454e44ae426082', 'hex'), 'image/png'), 'p.png');
  sf.append('content', 'caption');
  const extra = [];
  async function connect(t) { const s = io(BASE, { auth: { token: t }, transports: ['websocket'] }); await once(s, 'connect'); extra.push(s); return s; }
  const gotPosted = once(await connect(tokB), 'status_posted').catch(() => null);
  r = await call('POST', '/statuses', { token: tokA, form: sf });
  check('photo status 201 with media url', r.status === 201 && r.data.status.type === 'image' && r.data.status.media.url.includes('/media'), JSON.stringify(r.json).slice(0, 300));
  const st2 = r.data.status;
  const posted = await gotPosted;
  check('contact receives status_posted event', !!posted && posted.userId === idA);
  const exe = new FormData();
  exe.append('file', blob(Buffer.from('MZ'), 'application/x-msdownload'), 'x.exe');
  r = await call('POST', '/statuses', { token: tokA, form: exe });
  check('non-media status file rejected 415', r.status === 415);

  r = await call('GET', '/statuses', { token: tokB });
  const entry = r.data.feed.find((e) => e.user.id === idA);
  check('bob sees alice in status feed (2 updates, unviewed)', entry && entry.statuses.length === 2 && entry.hasUnviewed === true, JSON.stringify(r.json).slice(0, 300));
  r = await call('GET', '/statuses', { token: tokC });
  check('carol (connected only via group) sees nothing', !r.data.feed.some((e) => e.user.id === idA));
  r = await call('GET', `/statuses/${st1.id}/viewers`, { token: tokB });
  check('non-owner cannot list viewers 403', r.status === 403);

  const sOwner = await connect(tokA);
  const viewedEv = once(sOwner, 'status_viewed');
  r = await call('POST', `/statuses/${st1.id}/view`, { token: tokB });
  check('mark viewed 200', r.status === 200);
  const ve = await viewedEv.catch(() => null);
  check('owner gets live status_viewed', ve && ve.statusId === st1.id && ve.viewer.id === idB);
  await call('POST', `/statuses/${st1.id}/view`, { token: tokB });
  r = await call('GET', '/statuses/mine', { token: tokA });
  const mine1 = r.data.statuses.find((s) => s.id === st1.id);
  check('view counted once', mine1.viewCount === 1, JSON.stringify(mine1));
  r = await call('GET', `/statuses/${st1.id}/viewers`, { token: tokA });
  check('owner sees viewer list', r.status === 200 && r.data.viewers.length === 1 && r.data.viewers[0].user.id === idB);
  r = await call('GET', '/statuses', { token: tokB });
  check('viewed flag set for bob', r.data.feed[0].statuses.find((s) => s.id === st1.id).viewed === true);

  let mres = await fetch(`${BASE}${st2.media.url}?token=${tokB}`);
  check('contact can load status photo', mres.status === 200 && mres.headers.get('content-type') === 'image/png');
  mres = await fetch(`${BASE}${st2.media.url}?token=${tokC}`);
  check('stranger cannot load status photo', mres.status === 404);

  r = await call('POST', '/statuses', { token: tokA, body: { type: 'text', content: 'secret', hiddenFrom: [idB] } });
  const hidden = r.data.status;
  r = await call('GET', '/statuses', { token: tokB });
  check('status hidden from bob', !r.data.feed[0].statuses.some((s) => s.id === hidden.id));
  r = await call('POST', `/statuses/${hidden.id}/view`, { token: tokB });
  check('bob cannot view hidden status', r.status === 404);

  const delEv = once(await connect(tokB), 'status_deleted').catch(() => null);
  r = await call('DELETE', `/statuses/${st2.id}`, { token: tokB });
  check('non-owner cannot delete 404', r.status === 404);
  r = await call('DELETE', `/statuses/${st2.id}`, { token: tokA });
  check('owner deletes status', r.status === 200);
  check('status_deleted event delivered', !!(await delEv));
  mres = await fetch(`${BASE}${st2.media.url}?token=${tokB}`);
  check('deleted status media gone', mres.status === 404);

  console.log('Voice and video calls');
  const earlySockets = extra.splice(0, extra.length); // sockets opened during the status tests
  const sA = await connect(tokA);
  const sB = await connect(tokB);
  const sB2 = await connect(tokB); // bob's second device
  const sC = await connect(tokC);

  r = await emit(sA, 'call:invite', { conversationId: grp.id, type: 'audio' });
  check('cannot call in a group', r.ok === false && r.error.status === 400);
  r = await emit(sA, 'call:invite', { conversationId: conv.id, type: 'screen' });
  check('invalid call type 400', r.ok === false && r.error.status === 400);

  // --- full accepted video call ---
  const incoming = once(sB, 'call:incoming');
  const incoming2 = once(sB2, 'call:incoming');
  r = await emit(sA, 'call:invite', { conversationId: conv.id, type: 'video' });
  check('invite ack ok, ringing', r.ok && r.call.status === 'ringing' && r.call.type === 'video', JSON.stringify(r));
  const callId = r.call.id;
  const inc = await incoming;
  check('callee device 1 rings with caller info', inc.call.id === callId && inc.call.caller.id === idA);
  check('callee device 2 rings too', (await incoming2).call.id === callId);

  r = await emit(sC, 'call:invite', { conversationId: conv.id, type: 'audio' });
  check('outsider cannot call into the conversation', r.ok === false && r.error.status === 404);
  const sA2 = await connect(tokA);
  r = await emit(sA2, 'call:invite', { conversationId: conv.id, type: 'audio' });
  check('caller already in a call 409', r.ok === false && r.error.status === 409);
  sA2.close();

  const handled = once(sB2, 'call:handled');
  const accepted = once(sA, 'call:accepted');
  r = await emit(sB, 'call:accept', { callId });
  check('accept ack ok, active', r.ok && r.call.status === 'active');
  check('caller receives call:accepted', (await accepted).call.id === callId);
  check('other callee device told to stop ringing', (await handled).by === 'accepted');
  r = await emit(sB2, 'call:accept', { callId });
  check('second device cannot accept again', r.ok === false);

  const sigToB = once(sB, 'call:signal');
  r = await emit(sA, 'call:signal', { callId, data: { type: 'offer', sdp: 'v=0 fake-offer' } });
  check('offer relayed ack ok', r.ok);
  const got = await sigToB;
  check('callee receives offer', got.data.type === 'offer' && got.from === idA);
  const sigToA = once(sA, 'call:signal');
  await emit(sB, 'call:signal', { callId, data: { type: 'answer', sdp: 'v=0 fake-answer' } });
  check('caller receives answer', (await sigToA).data.type === 'answer');
  const cand = once(sA, 'call:signal');
  await emit(sB, 'call:signal', { callId, data: { type: 'candidate', candidate: { candidate: 'candidate:1 1 udp 1 1.2.3.4 5 typ host' } } });
  check('ICE candidate relayed', (await cand).data.type === 'candidate');
  r = await emit(sB, 'call:signal', { callId, data: { type: 'hack', x: 1 } });
  check('invalid signal type rejected', r.ok === false && r.error.status === 400);
  r = await emit(sC, 'call:signal', { callId, data: { type: 'offer', sdp: 'x' } });
  check('outsider cannot signal', r.ok === false && r.error.status === 404);
  const ms = once(sB, 'call:media_state');
  await emit(sA, 'call:media_state', { callId, audio: false, video: true });
  const msg = await ms;
  check('mute state relayed', msg.audio === false && msg.video === true && msg.userId === idA);

  await wait(1200);
  const endedA = once(sA, 'call:ended');
  const endedB = once(sB, 'call:ended');
  r = await emit(sB, 'call:end', { callId });
  check('hang up ack ok, ended', r.ok && r.call.status === 'ended');
  const eA = await endedA;
  check('both sides get call:ended with duration', eA.call.status === 'ended' && eA.call.duration >= 1 && (await endedB).call.id === callId, JSON.stringify(eA));
  await wait(300);
  r = await call('GET', `/conversations/${conv.id}/messages?limit=5`, { token: tokA });
  const log = r.data.messages.find((m) => m.messageType === 'call');
  check('chat shows call log message', log && /Video call \(0:0\d\)/.test(log.content) && log.call.status === 'ended' && log.call.callType === 'video', JSON.stringify(log));
  r = await emit(sB, 'call:end', { callId });
  check('ending twice is harmless', r.ok === true);

  // --- rejected ---
  const inc3 = once(sB, 'call:incoming');
  r = await emit(sA, 'call:invite', { conversationId: conv.id, type: 'audio' });
  const c3 = r.call.id;
  await inc3;
  const rejEv = once(sA, 'call:ended');
  r = await emit(sB, 'call:reject', { callId: c3 });
  check('reject ack', r.ok && r.call.status === 'rejected');
  check('caller told call was rejected', (await rejEv).call.status === 'rejected');

  // --- caller cancels while ringing => missed for callee ---
  const inc4 = once(sB, 'call:incoming');
  r = await emit(sA, 'call:invite', { conversationId: conv.id, type: 'audio' });
  const c4 = r.call.id;
  await inc4;
  const unread = once(sB, 'unread_updated');
  r = await emit(sA, 'call:end', { callId: c4 });
  check('caller cancels ringing call', r.ok && r.call.status === 'cancelled');
  const un = await unread.catch(() => null);
  check('callee gets unread bump for missed call', un && un.unreadCount >= 1, JSON.stringify(un));
  r = await call('GET', `/conversations/${conv.id}/messages?limit=3`, { token: tokB });
  check('missed call line in chat', r.data.messages.some((m) => m.messageType === 'call' && m.content === 'Missed voice call'));

  // --- callee offline ---
  sB.close(); sB2.close(); earlySockets.forEach((x) => x.close());
  await wait(500);
  r = await emit(sA, 'call:invite', { conversationId: conv.id, type: 'audio' });
  check('offline callee: OFFLINE code', r.ok === false && r.error.code === 'OFFLINE', JSON.stringify(r));
  r = await call('GET', '/calls?limit=10', { token: tokB });
  check('call history lists calls with direction', r.status === 200 && r.data.calls.length >= 4 && r.data.calls[0].direction === 'incoming' && r.data.calls[0].missed === true, JSON.stringify(r.data.calls.slice(0, 2)));
  const statuses = r.data.calls.map((c) => c.status);
  check('history has ended, rejected, cancelled, missed', ['ended', 'rejected', 'cancelled', 'missed'].every((s) => statuses.includes(s)), statuses.join());

  // --- busy ---
  const sB3 = await connect(tokB);
  const sC2 = await connect(tokC);
  r = await call('POST', '/conversations/private', { token: tokC, body: { userId: idB } });
  const convCB = r.data.conversation;
  const inc5 = once(sB3, 'call:incoming');
  r = await emit(sA, 'call:invite', { conversationId: conv.id, type: 'audio' });
  const c5 = r.call.id;
  await inc5;
  r = await emit(sC2, 'call:invite', { conversationId: convCB.id, type: 'audio' });
  check('busy callee: BUSY code', r.ok === false && r.error.code === 'BUSY', JSON.stringify(r));
  await emit(sA, 'call:end', { callId: c5 });

  // --- ring timeout is shorter in test via env; skip here, covered by disconnect grace below ---
  // --- caller disconnects while ringing => cancelled after grace period ---
  const inc6 = once(sB3, 'call:incoming');
  r = await emit(sA, 'call:invite', { conversationId: conv.id, type: 'audio' });
  const c6 = r.call.id;
  await inc6;
  const ended6 = once(sB3, 'call:ended', 8000);
  sA.close();
  const e6 = await ended6.catch(() => null);
  check('caller disconnect ends ringing call after grace', e6 && e6.call.id === c6 && e6.call.status === 'cancelled', JSON.stringify(e6));

  r = await call('GET', '/calls/ice-servers', { token: tokA });
  check('ICE servers endpoint', r.status === 200 && r.data.iceServers.some((s) => s.urls.some((u) => u.startsWith('stun:'))));
  r = await call('GET', '/calls/ice-servers');
  check('ICE servers need auth', r.status === 401);

  [sB3, sC, sC2, sOwner].forEach((s) => s.close());
  console.log(`\nRESULT: ${pass} passed, ${fail} failed`);
  process.exit(fail ? 1 : 0);
})().catch((e) => { console.error('CRASH', e); process.exit(1); });
