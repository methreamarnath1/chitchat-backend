const { io } = require('socket.io-client');
const BASE = process.env.API_ORIGIN || 'http://localhost:5000';
const API = `${BASE}/api`;
let pass = 0, fail = 0;
const check = (name, cond, extra = '') => {
  if (cond) { pass++; console.log('  PASS', name); }
  else { fail++; console.log('  FAIL', name, extra); }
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

(async () => {
  const stamp = Date.now();
  let phoneSeq = 0;
  const mk = (n) => ({ name: `${n} Tester`, email: `${n}${stamp}@test.dev`, phone: `+9190${String(stamp).slice(-7)}${phoneSeq++}`, password: 'password123' });
  const A = mk('alice'), B = mk('bob'), C = mk('carol'), D = mk('dave');

  console.log('Auth');
  let r = await call('POST', '/auth/register', { body: A });
  check('register 201', r.status === 201, JSON.stringify(r.json));
  check('register does not leak password', !JSON.stringify(r.json).includes('password'));
  r = await call('POST', '/auth/register', { body: A });
  check('duplicate email 409', r.status === 409);
  r = await call('POST', '/auth/register', { body: { name: 'x', email: 'bad', password: '1' } });
  check('invalid register 400 with errors', r.status === 400 && Array.isArray(r.json.errors));
  await call('POST', '/auth/register', { body: B });
  await call('POST', '/auth/register', { body: C });
  await call('POST', '/auth/register', { body: D });
  r = await call('POST', '/auth/login', { body: { email: A.email, password: 'wrongpass' } });
  check('wrong password 401', r.status === 401);
  r = await call('POST', '/auth/login', { body: { email: A.email, password: A.password } });
  check('login 200 returns token', r.status === 200 && !!r.data.token);
  const tokA = r.data.token;
  const tokB = (await call('POST', '/auth/login', { body: { email: B.email, password: B.password } })).data.token;
  const tokC = (await call('POST', '/auth/login', { body: { email: C.email, password: C.password } })).data.token;
  const tokD = (await call('POST', '/auth/login', { body: { email: D.email, password: D.password } })).data.token;
  r = await call('GET', '/auth/me', { token: tokA });
  check('me returns self', r.status === 200 && r.data.user.email === A.email);
  r = await call('GET', '/auth/me', { token: 'garbage' });
  check('bad token 401', r.status === 401);
  r = await call('GET', '/contacts');
  check('no token 401', r.status === 401);

  const idA = (await call('GET', '/auth/me', { token: tokA })).data.user.id;
  const idB = (await call('GET', '/auth/me', { token: tokB })).data.user.id;
  const idC = (await call('GET', '/auth/me', { token: tokC })).data.user.id;
  const idD = (await call('GET', '/auth/me', { token: tokD })).data.user.id;

  console.log('Users and contacts');
  r = await call('GET', `/users/search?q=bob${stamp}`, { token: tokA });
  check('search finds bob', r.status === 200 && r.data.users.some((u) => u.id === idB));
  check('search excludes self', !r.data.users.some((u) => u.id === idA));
  r = await call('POST', '/contacts', { token: tokA, body: { userId: idB } });
  check('add contact 201', r.status === 201);
  r = await call('POST', '/contacts', { token: tokA, body: { userId: idB } });
  check('duplicate contact 409', r.status === 409);
  r = await call('POST', '/contacts', { token: tokA, body: { userId: idA } });
  check('cannot add self 400', r.status === 400);
  r = await call('GET', '/contacts', { token: tokA });
  check('contacts list has bob', r.data.contacts.length === 1 && r.data.contacts[0].user.id === idB);
  const contactId = r.data.contacts[0].contactId;
  r = await call('DELETE', `/contacts/${contactId}`, { token: tokA });
  check('remove contact 200', r.status === 200);
  await call('POST', '/contacts', { token: tokA, body: { userId: idB } });

  console.log('Private conversation and messages (REST)');
  r = await call('POST', '/conversations/private', { token: tokA, body: { userId: idB } });
  check('create private 201', r.status === 201);
  const conv = r.data.conversation;
  r = await call('POST', '/conversations/private', { token: tokB, body: { userId: idA } });
  check('same pair returns existing 200', r.status === 200 && r.data.conversation.id === conv.id);
  r = await call('POST', `/conversations/${conv.id}/messages`, { token: tokA, body: { content: 'hello bob', clientMessageId: 'cid-1' } });
  check('send REST 201', r.status === 201 && r.data.message.content === 'hello bob');
  const msg1 = r.data.message;
  r = await call('POST', `/conversations/${conv.id}/messages`, { token: tokA, body: { content: 'hello bob', clientMessageId: 'cid-1' } });
  check('retry same clientMessageId returns duplicate 200', r.status === 200 && r.data.duplicate === true && r.data.message.id === msg1.id);
  r = await call('POST', `/conversations/${conv.id}/messages`, { token: tokA, body: {} });
  check('empty message 400', r.status === 400);
  r = await call('GET', `/conversations/${conv.id}`, { token: tokC });
  check('non-participant gets 404', r.status === 404);
  r = await call('GET', `/conversations/${conv.id}/messages`, { token: tokC });
  check('non-participant cannot read history', r.status === 404);
  r = await call('GET', `/conversations/${conv.id}`, { token: tokB });
  check('bob sees unread 1', r.data.conversation.unreadCount === 1, JSON.stringify(r.data.conversation.unreadCount));

  console.log('Realtime');
  const sA = io(BASE, { auth: { token: tokA }, transports: ['websocket'] });
  const sB = io(BASE, { auth: { token: tokB }, transports: ['websocket'] });
  await Promise.all([once(sA, 'connect'), once(sB, 'connect')]);
  check('socket connects with token', sA.connected && sB.connected);
  const badSock = io(BASE, { auth: { token: 'nope' }, transports: ['websocket'], reconnection: false });
  const gotErr = await new Promise((res) => {
    badSock.on('connect_error', (e) => res(e.message));
    setTimeout(() => res(null), 3000);
  });
  check('socket rejects bad token', gotErr === 'UNAUTHORIZED', String(gotErr));
  badSock.close();

  await new Promise((res) => sB.emit('join_conversation', { conversationId: conv.id }, res));
  const rcvB = once(sB, 'new_message');
  const deliveredP = once(sA, 'message_delivered').catch(() => null);
  const ackA = await new Promise((res) => sA.emit('send_message', { conversationId: conv.id, content: 'realtime hi', clientMessageId: 'rt-1' }, res));
  check('send_message ack ok', ackA.ok === true && ackA.message.content === 'realtime hi', JSON.stringify(ackA));
  const got = await rcvB;
  check('bob receives new_message in realtime', got.content === 'realtime hi');
  const deliveredEv = await deliveredP;
  check('sender gets message_delivered', !!deliveredEv && deliveredEv.status === 'delivered', JSON.stringify(deliveredEv));

  const readEv = once(sA, 'message_read');
  const ackRead = await new Promise((res) => sB.emit('mark_read', { conversationId: conv.id }, res));
  check('mark_read ack ok', ackRead.ok === true && ackRead.readCount >= 1, JSON.stringify(ackRead));
  const rd = await readEv;
  check('sender gets message_read', rd.readerId === idB);
  r = await call('GET', `/conversations/${conv.id}`, { token: tokB });
  check('unread cleared to 0 after read', r.data.conversation.unreadCount === 0);
  r = await call('GET', `/messages/${ackA.message.id}`, { token: tokA });
  check('sent message status now read', r.data.message.status === 'read', r.data.message.status);

  const typingEv = once(sB, 'user_typing');
  sA.emit('join_conversation', { conversationId: conv.id }, () => sA.emit('typing', { conversationId: conv.id, isTyping: true }));
  const typ = await typingEv;
  check('typing indicator delivered', typ.isTyping === true && typ.userId === idA);

  r = await call('GET', `/users/${idB}`, { token: tokA });
  check('bob shows online', r.data.user.online === true);

  console.log('Pagination');
  for (let i = 0; i < 35; i++) {
    await call('POST', `/conversations/${conv.id}/messages`, { token: tokA, body: { content: `bulk ${i}` } });
  }
  r = await call('GET', `/conversations/${conv.id}/messages?limit=30`, { token: tokB });
  check('first page has 30', r.data.messages.length === 30);
  check('first page chronological', new Date(r.data.messages[0].createdAt) <= new Date(r.data.messages[29].createdAt));
  check('hasMore true', r.data.hasMore === true && !!r.data.nextCursor);
  const r2 = await call('GET', `/conversations/${conv.id}/messages?limit=30&before=${r.data.nextCursor}`, { token: tokB });
  check('older page returned', r2.data.messages.length >= 1 && r2.data.messages.every((m) => !r.data.messages.some((x) => x.id === m.id)));

  console.log('Media');
  const png = Buffer.from('89504e470d0a1a0a0000000d49484452000000010000000108060000001f15c4890000000d4944415478da63f8cfc0f01f0005000201a5f6d3370000000049454e44ae426082', 'hex');
  const form = new FormData();
  form.append('file', new Blob([png], { type: 'image/png' }), 'pixel.png');
  form.append('content', 'a pixel');
  r = await call('POST', `/conversations/${conv.id}/messages`, { token: tokA, form });
  check('image upload 201', r.status === 201 && r.data.message.messageType === 'image', JSON.stringify(r.json).slice(0, 200));
  const imgMsg = r.data.message;
  const dl = await fetch(`${BASE}${imgMsg.media.url}`, { headers: { Authorization: `Bearer ${tokB}` } });
  check('participant downloads image', dl.status === 200 && dl.headers.get('content-type') === 'image/png');
  const dlC = await fetch(`${BASE}${imgMsg.media.url}?token=${tokC}`);
  check('non-participant cannot download', dlC.status === 404);
  const dlQ = await fetch(`${BASE}${imgMsg.media.url}?token=${tokB}`);
  check('query token works for img tags', dlQ.status === 200);
  const exe = new FormData();
  exe.append('file', new Blob([Buffer.from('MZ')], { type: 'application/x-msdownload' }), 'bad.exe');
  r = await call('POST', `/conversations/${conv.id}/messages`, { token: tokA, form: exe });
  check('executable rejected 415', r.status === 415, String(r.status));
  const bigImg = new FormData();
  bigImg.append('file', new Blob([Buffer.alloc(6 * 1024 * 1024)], { type: 'image/png' }), 'big.png');
  r = await call('POST', `/conversations/${conv.id}/messages`, { token: tokA, form: bigImg });
  check('oversized image rejected', r.status === 413 || r.status === 413, String(r.status));

  console.log('Notifications');
  r = await call('GET', '/notifications?unreadOnly=true', { token: tokB });
  check('bob has unread notifications', r.status === 200 && Array.isArray(r.data.notifications));
  const readAll = await call('PUT', '/notifications/read-all', { token: tokB });
  check('read-all 200', readAll.status === 200);
  r = await call('GET', '/notifications', { token: tokB });
  check('unreadCount is 0 after read-all', r.data.unreadCount === 0);

  console.log('Groups');
  r = await call('POST', '/groups', { token: tokA, body: { name: 'Team', participantIds: [idB, idC] } });
  check('create group 201', r.status === 201 && r.data.conversation.type === 'group');
  const grp = r.data.conversation;
  check('creator is admin', grp.admins.includes(idA));
  r = await call('POST', '/groups', { token: tokA, body: { name: 'Solo', participantIds: [idA] } });
  check('group with only self rejected 400', r.status === 400);
  const gMsg = await call('POST', `/conversations/${grp.id}/messages`, { token: tokB, body: { content: 'group hi' } });
  check('member can send group message', gMsg.status === 201);
  r = await call('POST', `/groups/${grp.id}/members`, { token: tokB, body: { userIds: [idD] } });
  check('non-admin cannot add members 403', r.status === 403);
  r = await call('POST', `/groups/${grp.id}/members`, { token: tokA, body: { userIds: [idD] } });
  check('admin adds member', r.status === 200 && r.data.added.includes(idD));
  r = await call('PUT', `/groups/${grp.id}`, { token: tokA, body: { name: 'Team Renamed' } });
  check('admin renames group', r.status === 200 && r.data.conversation.name === 'Team Renamed');
  r = await call('PUT', `/groups/${grp.id}`, { token: tokB, body: { name: 'Hack' } });
  check('member cannot rename 403', r.status === 403);
  r = await call('PUT', `/groups/${grp.id}/admins/${idB}`, { token: tokA });
  check('promote to admin', r.status === 200 && r.data.conversation.admins.includes(idB));
  r = await call('DELETE', `/groups/${grp.id}/admins/${idB}`, { token: tokA });
  check('demote admin', r.status === 200);
  r = await call('DELETE', `/groups/${grp.id}/admins/${idA}`, { token: tokA });
  check('cannot remove last admin 400', r.status === 400);
  r = await call('DELETE', `/groups/${grp.id}/members/${idD}`, { token: tokB });
  check('member cannot remove others 403', r.status === 403);
  r = await call('DELETE', `/groups/${grp.id}/members/${idD}`, { token: tokA });
  check('admin removes member', r.status === 200);
  r = await call('DELETE', `/groups/${grp.id}/members/${idC}`, { token: tokC });
  check('member leaves group', r.status === 200);
  r = await call('GET', `/conversations/${grp.id}`, { token: tokC });
  check('leaver loses access 404', r.status === 404);

  console.log('Logout and admin');
  r = await call('POST', '/auth/logout', { token: tokD });
  r = await call('GET', '/auth/me', { token: tokD });
  check('token revoked after logout 401', r.status === 401);

  sA.close(); sB.close();
  console.log(`\nRESULT: ${pass} passed, ${fail} failed`);
  process.exit(fail ? 1 : 0);
})().catch((e) => { console.error('CRASH', e); process.exit(1); });
