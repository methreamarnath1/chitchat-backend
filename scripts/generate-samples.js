// Records real request/response pairs from a running backend and writes docs/API_SAMPLES.md.
// Usage: start the server (empty database, high rate limits), then:  node scripts/generate-samples.js
//   API_ORIGIN=http://localhost:5077 node scripts/generate-samples.js
const fs = require('fs');
const path = require('path');
const mongoose = require('mongoose');
const { io } = require('socket.io-client');

const BASE = process.env.API_ORIGIN || 'http://localhost:5000';
const API = `${BASE}/api`;
const OUT = process.env.SAMPLES_OUT || path.join(__dirname, '..', 'docs', 'API_SAMPLES.md');
const MONGO = process.env.MONGO_URI || 'mongodb://127.0.0.1:27017/chitchat';

const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const PNG = Buffer.from('89504e470d0a1a0a0000000d49484452000000010000000108060000001f15c4890000000d4944415478da63f8cfc0f01f0005000201a5f6d3370000000049454e44ae426082', 'hex');

const sections = [];
let cur = null;
let counter = 0;
const section = (title, intro = '') => { cur = { title, intro, items: [] }; sections.push(cur); };
const slug = (t) => t.toLowerCase().replace(/[^a-z0-9 ]/g, '').trim().replace(/\s+/g, '-');
const mask = (o) => JSON.parse(JSON.stringify(o, (k, v) => (k === 'token' && typeof v === 'string' ? '<JWT>' : v)));
const pretty = (o) => '```json\n' + JSON.stringify(mask(o), null, 2) + '\n```';

function addItem(title, lines) {
  counter += 1;
  cur.items.push(`### ${counter}. ${title}\n\n${lines.filter((l) => l !== null && l !== undefined).join('\n\n')}`);
}

// ---------- REST ----------
async function rest(title, method, p, { token, body, form, note, trim, tokenLabel } = {}) {
  const headers = {};
  if (token) headers.Authorization = `Bearer ${token}`;
  let payload; let reqDoc = null; let reqLabel = null;
  if (form) {
    const fd = new FormData(); const doc = {};
    for (const [k, v] of Object.entries(form.files || {})) {
      fd.append(k, new Blob([v.buffer || Buffer.alloc(v.size || 10)], { type: v.type }), v.name);
      doc[k] = `[file] ${v.name} (${v.type}, ${(v.buffer || { length: v.size }).length} bytes)`;
    }
    for (const [k, v] of Object.entries(form.fields || {})) { fd.append(k, v); doc[k] = v; }
    payload = fd; reqDoc = doc; reqLabel = 'Request (multipart/form-data):';
  } else if (body !== undefined) {
    headers['Content-Type'] = 'application/json'; payload = JSON.stringify(body); reqDoc = body; reqLabel = 'Request body:';
  }
  const res = await fetch(API + p, { method, headers, body: payload });
  const json = await res.json().catch(() => ({}));
  const shown = trim ? trim(JSON.parse(JSON.stringify(json))) : json;
  addItem(title, [
    `\`${method} ${p}\` · ${token ? (tokenLabel || 'Bearer token') : 'no token'}`,
    note || null,
    reqDoc ? `${reqLabel}\n${pretty(reqDoc)}` : null,
    `Response: **HTTP ${res.status}**\n\n${pretty(shown)}`,
  ]);
  return { status: res.status, json, data: json.data };
}

// A raw download: shows status and the headers that matter, not the file bytes.
async function download(title, p, { token, query, headers: extra = {}, note, tokenLabel } = {}) {
  const url = `${BASE}${p}${query || ''}`;
  const headers = { ...(token && !query ? { Authorization: `Bearer ${token}` } : {}), ...extra };
  const res = await fetch(url, { headers });
  const keep = ['content-type', 'content-disposition', 'content-range', 'accept-ranges', 'content-length', 'location'];
  const hs = {}; keep.forEach((k) => res.headers.get(k) && (hs[k] = res.headers.get(k)));
  await res.arrayBuffer().catch(() => {});
  addItem(title, [
    `\`GET ${p}${query ? query.replace(/token=[^&]+/, 'token=<JWT>') : ''}\` · ${query ? 'token in query string' : tokenLabel || (token ? 'Bearer token' : 'no token')}`,
    note || null,
    `Response: **HTTP ${res.status}**\n\n${Object.keys(hs).length ? '```json\n' + JSON.stringify(hs, null, 2) + '\n```' : '(no body of interest)'}`,
  ]);
  return res;
}

// ---------- Socket ----------
const events = {}; // first payload seen per event name
function connect(name, token, { reconnection = false } = {}) {
  const s = io(BASE, { auth: { token }, transports: ['websocket'], reconnection });
  s.clientName = name;
  s.onAny((ev, payload) => { if (!events[ev]) events[ev] = { by: name, payload }; });
  return s;
}
const connected = (s) => new Promise((res) => s.once('connect', res));
const once = (s, ev, ms = 4000) => new Promise((res) => { const t = setTimeout(() => res(null), ms); s.once(ev, (p) => { clearTimeout(t); res(p); }); });
const emitAck = (s, ev, p) => new Promise((res) => s.emit(ev, p, res));

async function sock(title, s, ev, payload, { note, expect } = {}) {
  const ack = await emitAck(s, ev, payload);
  addItem(title, [
    `Client \`${s.clientName}\` emits \`${ev}\``,
    note || null,
    `Payload:\n${pretty(payload)}`,
    `Acknowledgement:\n${pretty(ack)}`,
  ]);
  return ack;
}
const ev = (title, who, name, payload, note) => addItem(title, [`Client \`${who}\` receives \`${name}\``, note || null, `Payload:\n${pretty(payload)}`]);

(async () => {
  const stamp = Date.now();
  const tail = String(stamp).slice(-6);
  const U = {
    alice: { name: 'Amar Sample', email: 'alice@example.com', phone: `+9198${tail}01`, password: 'Password123' },
    bob: { name: 'Rohan Sample', email: 'bob@example.com', phone: `+9198${tail}02`, password: 'Password123' },
    carol: { name: 'Priya Sample', email: 'carol@example.com', phone: `+9198${tail}03`, password: 'Password123' },
    dave: { name: 'Kiran Sample', email: 'dave@example.com', phone: `+9198${tail}04`, password: 'Password123' },
  };
  const tok = {}; const id = {};

  // ================= Health =================
  section('Health', 'Public endpoint for status checks. No token needed.');
  await rest('Health check', 'GET', '/health', { note: 'Use this for a connection indicator.' });

  // ================= Authentication =================
  section('Authentication', 'Register, log in and identify the current user. Passwords are never returned. **Every account has a unique phone number** (stored as E.164, for example `+919876543210`).');
  let r = await rest('Register a new user', 'POST', '/auth/register', { body: U.alice });
  id.alice = r.data.user.id;
  await rest('Register with an email that already exists', 'POST', '/auth/register', { body: { ...U.alice, phone: `+9198${tail}99` } });
  await rest('Register with a phone number that already exists', 'POST', '/auth/register', { body: { ...U.alice, email: 'other@example.com' }, note: 'The same number typed with spaces or dashes is also rejected, because it is normalised first.' });
  await rest('Register with invalid fields', 'POST', '/auth/register', { body: { name: 'A', email: 'not-an-email', phone: '123', password: 'short' } });
  await rest('Register with a missing phone number', 'POST', '/auth/register', { body: { name: 'No Phone', email: 'nophone@example.com', password: 'Password123' } });
  r = await rest('Register with a local number plus country code', 'POST', '/auth/register', {
    body: { ...U.bob, phone: '0' + U.bob.phone.slice(3), countryCode: '+91' },
    note: 'The server drops the leading 0 and stores `+91...`. Sending `phone` already in `+<country><number>` form works too.',
  });
  id.bob = r.data.user.id;
  id.carol = (await rest('Register a third user', 'POST', '/auth/register', { body: U.carol })).data.user.id;
  id.dave = (await rest('Register a fourth user', 'POST', '/auth/register', { body: U.dave })).data.user.id;

  r = await rest('Log in with email', 'POST', '/auth/login', { body: { identifier: U.alice.email, password: U.alice.password }, note: '`identifier` is an email or a phone number. The older `{ "email", "password" }` body still works.' });
  tok.alice = r.data.token;
  r = await rest('Log in with phone number', 'POST', '/auth/login', { body: { identifier: U.bob.phone, password: U.bob.password } });
  tok.bob = r.data.token;
  tok.carol = (await (await fetch(`${API}/auth/login`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ identifier: U.carol.email, password: U.carol.password }) })).json()).data.token;
  tok.dave = (await (await fetch(`${API}/auth/login`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ identifier: U.dave.email, password: U.dave.password }) })).json()).data.token;
  await rest('Log in with a wrong password', 'POST', '/auth/login', { body: { identifier: U.alice.email, password: 'WrongPassword1' } });
  await rest('Current user', 'GET', '/auth/me', { token: tok.alice });
  await rest('Current user without a token', 'GET', '/auth/me');
  await rest('Current user with an invalid token', 'GET', '/auth/me', { token: 'invalid-token' });

  // ================= Users and profile =================
  section('Users and profile', 'Search, view and update users. Profile pictures use multipart upload. Public users never contain email or phone.');
  await rest('Search users by name', 'GET', '/users/search?q=rohan', { token: tok.alice });
  await rest('Search users by phone digits', 'GET', `/users/search?q=${U.bob.phone.slice(-6)}`, { token: tok.alice, note: 'Four or more digits also match phone numbers. The result still does not include the phone.' });
  await rest('Search with fewer than 2 characters', 'GET', '/users/search?q=r', { token: tok.alice });
  await rest('Get a user with presence', 'GET', `/users/${id.bob}`, { token: tok.alice });
  await rest('Get a user that does not exist', 'GET', '/users/000000000000000000000000', { token: tok.alice });
  await rest('Get a user by phone number', 'GET', `/users/by-phone/${encodeURIComponent(U.bob.phone)}`, { token: tok.alice, note: 'Encode the `+` as `%2B`. Returns 404 when nobody has this number, or when it is your own.' });
  await rest('Update status message (JSON)', 'PUT', '/users/profile', { token: tok.alice, body: { statusMessage: 'Available for a call after 5' } });
  await rest('Update profile picture (multipart)', 'PUT', '/users/profile', { token: tok.alice, form: { files: { image: { name: 'profile.png', type: 'image/png', buffer: PNG } } }, note: 'With Cloudinary configured, `profileImage` is a full `https://res.cloudinary.com/...` URL instead of `/uploads/images/...`. Use `assetUrl()` to handle both.' });
  await rest('Upload a non-image as profile picture (rejected)', 'PUT', '/users/profile', { token: tok.alice, form: { files: { image: { name: 'notes.txt', type: 'text/plain', size: 12 } } } });
  await rest('Change phone number to one that is taken (rejected)', 'PUT', '/users/profile', { token: tok.bob, body: { phone: U.alice.phone } });
  await rest('Turn off group message notifications', 'PUT', '/users/notification-preferences', { token: tok.bob, body: { groupMessages: false } });
  await rest('Send empty preferences (rejected)', 'PUT', '/users/notification-preferences', { token: tok.bob, body: {} });
  await rest('Save the theme (dark mode)', 'PUT', '/users/preferences', { token: tok.alice, body: { theme: 'dark' }, note: '`theme` is `light`, `dark` or `system`. It is returned as `user.preferences.theme` on every self-user response.' });
  await rest('Save an invalid theme (rejected)', 'PUT', '/users/preferences', { token: tok.alice, body: { theme: 'neon' } });
  await rest('Hide last seen', 'PUT', '/users/privacy', { token: tok.bob, body: { showLastSeen: false } });
  await rest('Show last seen again', 'PUT', '/users/privacy', { token: tok.bob, body: { showLastSeen: true } });

  // ================= Contacts =================
  section('Contacts', 'A contact entry is optional. Private chat works with any active user. Contacts can be added by user id or by phone number.');
  r = await rest('Add a contact by user id', 'POST', '/contacts', { token: tok.alice, body: { userId: id.bob } });
  const contactBob = r.data.contact.contactId;
  await rest('Add the same contact again', 'POST', '/contacts', { token: tok.alice, body: { userId: id.bob } });
  await rest('Add yourself (rejected)', 'POST', '/contacts', { token: tok.alice, body: { userId: id.alice } });
  await rest('Add a contact by phone number', 'POST', '/contacts', { token: tok.alice, body: { phone: U.carol.phone } });
  await rest('Add a phone number nobody has (rejected)', 'POST', '/contacts', { token: tok.alice, body: { phone: '+19999999999' } });
  await rest('List contacts', 'GET', '/contacts', { token: tok.alice });
  await rest('Find which phone numbers have an account', 'POST', '/contacts/match', { token: tok.alice, body: { phones: [U.bob.phone, U.dave.phone, '+10000000000'] }, note: 'Send up to 500 numbers. Only numbers with an account come back. The numbers are not stored.' });
  await rest('Remove a contact (uses the contact record id)', 'DELETE', `/contacts/${contactBob}`, { token: tok.alice });
  await rest('Add the contact back', 'POST', '/contacts', { token: tok.alice, body: { userId: id.bob } });

  // ================= Private conversations =================
  section('Private conversations', 'Creating a private conversation is idempotent for a pair of users. It can be started with a user id or a phone number.');
  r = await rest('Start a private conversation', 'POST', '/conversations/private', { token: tok.alice, body: { userId: id.bob } });
  const conv = r.data.conversation;
  await rest('Start the same conversation again (by phone number)', 'POST', '/conversations/private', { token: tok.alice, body: { phone: U.bob.phone } });
  await rest('List conversations', 'GET', '/conversations', { token: tok.alice });
  await rest('Get one conversation', 'GET', `/conversations/${conv.id}`, { token: tok.bob });
  await rest('Get a conversation you are not part of (404)', 'GET', `/conversations/${conv.id}`, { token: tok.carol });

  // ================= Realtime =================
  section('Realtime (Socket.IO)', 'Clients connect with a token in the handshake. Acknowledgements and events are recorded.');
  const bad = io(BASE, { auth: { token: 'invalid-token' }, transports: ['websocket'], reconnection: false });
  const badErr = await new Promise((res) => { bad.on('connect_error', (e) => res({ message: e.message })); setTimeout(() => res(null), 3000); });
  bad.close();
  addItem('Connect with an invalid token', ['Handshake with token `invalid-token` is refused. The client receives a `connect_error` event:', pretty(badErr)]);
  const sA = connect('alice', tok.alice); await connected(sA);
  const sB = connect('bob', tok.bob);
  const onlineEv = once(sA, 'user_online');
  await connected(sB);
  ev('A conversation partner comes online', 'alice', 'user_online', await onlineEv, 'Rohan connected after Amar.');
  const sC = connect('carol', tok.carol); await connected(sC);
  await sock('Join a conversation you belong to', sA, 'join_conversation', { conversationId: conv.id });
  await sock('Join the same conversation as Rohan', sB, 'join_conversation', { conversationId: conv.id });
  await sock('Join a conversation you are not part of', sC, 'join_conversation', { conversationId: conv.id });

  const gotNew = once(sB, 'new_message'); const gotDel = once(sA, 'message_delivered');
  const sent = await sock('Send a message in realtime', sA, 'send_message', { conversationId: conv.id, content: 'Are we still on for 6 PM?', clientMessageId: crypto.randomUUID() }, { note: 'Rohan receives `new_message`, and Amar receives `message_delivered` because Rohan was online.' });
  ev('Receive a new message', 'bob', 'new_message', await gotNew);
  ev('Message delivered receipt', 'alice', 'message_delivered', await gotDel);
  const unreadEv = events.unread_updated; if (unreadEv) ev('Unread counter changed', unreadEv.by, 'unread_updated', unreadEv.payload);
  if (events.notification) ev('In-app notification', events.notification.by, 'notification', events.notification.payload);

  const gifAck = await sock('Send a GIF in realtime', sA, 'send_message', { conversationId: conv.id, messageType: 'gif', gifUrl: 'https://media1.giphy.com/media/abc123/giphy.gif', gifPreviewUrl: 'https://media1.giphy.com/media/abc123/200_s.gif', gifTitle: 'waving', clientMessageId: crypto.randomUUID() }, { note: 'GIF messages are small JSON and can use the socket. Voice and video messages are files, so they use the REST endpoint.' });

  const typ = once(sB, 'user_typing');
  await sA.emit('typing', { conversationId: conv.id, isTyping: true });
  addItem('Start typing', ['Client `alice` emits `typing`', 'No acknowledgement. Rohan receives `user_typing`.', `Payload:\n${pretty({ conversationId: conv.id, isTyping: true })}`, 'Acknowledgement:\n```json\n"no acknowledgement (fire and forget)"\n```']);
  ev('Typing indicator received', 'bob', 'user_typing', await typ);

  const rd = once(sA, 'message_read'); const cr = once(sB, 'conversation_read');
  await sock('Mark the conversation as read in realtime', sB, 'mark_read', { conversationId: conv.id }, { note: 'Amar receives `message_read`, and Rohan receives `conversation_read` on his other devices.' });
  ev('Read receipt received', 'alice', 'message_read', await rd);
  ev('Conversation read on another device', 'bob', 'conversation_read', await cr);

  // ================= Messages (REST) =================
  section('Messages (REST)', 'Send, validate and load messages over HTTP. The results match the socket path. Message types: `text`, `image`, `file`, `gif`, `audio` (voice message), `video`, `call`.');
  const cid = crypto.randomUUID();
  await rest('Send a text message', 'POST', `/conversations/${conv.id}/messages`, { token: tok.alice, body: { content: 'Bring the project files', clientMessageId: cid } });
  await rest('Retry the same message with the same clientMessageId', 'POST', `/conversations/${conv.id}/messages`, { token: tok.alice, body: { content: 'Bring the project files', clientMessageId: cid }, note: 'The server returns the stored message instead of creating a duplicate.' });
  await rest('Send an empty message (rejected)', 'POST', `/conversations/${conv.id}/messages`, { token: tok.alice, body: { content: '' } });
  r = await rest('Send an image with a caption', 'POST', `/conversations/${conv.id}/messages`, { token: tok.alice, form: { files: { file: { name: 'profile.png', type: 'image/png', buffer: PNG } }, fields: { content: 'Our meeting spot' } } });
  const imgMsg = r.data.message;
  await rest('Send a PDF document (from Rohan)', 'POST', `/conversations/${conv.id}/messages`, { token: tok.bob, form: { files: { file: { name: 'agenda.pdf', type: 'application/pdf', size: 42 } } } });
  r = await rest('Send a voice message', 'POST', `/conversations/${conv.id}/messages`, { token: tok.alice, form: { files: { file: { name: 'voice.webm', type: 'audio/webm;codecs=opus', size: 2048 } }, fields: { duration: '7', clientMessageId: crypto.randomUUID() } }, note: 'Record with `MediaRecorder`, send the blob as `file` and the length in whole seconds as `duration`. The server sets `messageType` to `audio` and strips `;codecs=opus` from the mime type.' });
  const voiceMsg = r.data.message;
  r = await rest('Send a video message with a caption', 'POST', `/conversations/${conv.id}/messages`, { token: tok.bob, form: { files: { file: { name: 'clip.mp4', type: 'video/mp4', size: 4096 } }, fields: { duration: '12', content: 'Look at this' } } });
  await rest('Send a voice message above 10 MB (rejected)', 'POST', `/conversations/${conv.id}/messages`, { token: tok.alice, form: { files: { file: { name: 'long.mp3', type: 'audio/mpeg', size: 11 * 1024 * 1024 } } } });
  await rest('Send a GIF (JSON)', 'POST', `/conversations/${conv.id}/messages`, { token: tok.alice, body: { messageType: 'gif', gifUrl: 'https://media1.giphy.com/media/abc123/giphy.gif', gifPreviewUrl: 'https://media1.giphy.com/media/abc123/200_s.gif', gifTitle: 'waving' }, note: 'A GIF message only stores a link. `media.url` is already absolute, so do not add the server origin or a token.' });
  await rest('Send a GIF from an unknown host (rejected)', 'POST', `/conversations/${conv.id}/messages`, { token: tok.alice, body: { messageType: 'gif', gifUrl: 'https://evil.example.com/x.gif' } });
  await rest('Send an executable (rejected)', 'POST', `/conversations/${conv.id}/messages`, { token: tok.alice, form: { files: { file: { name: 'setup.exe', type: 'application/x-msdownload', size: 2 } } } });
  await rest('Send an image above 5 MB (rejected)', 'POST', `/conversations/${conv.id}/messages`, { token: tok.alice, form: { files: { file: { name: 'camera.png', type: 'image/png', size: 6 * 1024 * 1024 } } } });
  for (let i = 1; i <= 8; i++) await fetch(`${API}/conversations/${conv.id}/messages`, { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${tok.alice}` }, body: JSON.stringify({ content: `Batch message ${i}` }) });
  const cut = (j) => { j.data.messages = j.data.messages.slice(-3); return j; };
  r = await rest('Load the latest messages', 'GET', `/conversations/${conv.id}/messages?limit=5`, { token: tok.alice, note: 'Messages are returned oldest first. Use `nextCursor` to load older messages. (Only the last 3 of the 5 returned messages are shown here to keep this file short.)', trim: cut });
  await rest('Load older messages using the cursor', 'GET', `/conversations/${conv.id}/messages?limit=5&before=${r.data.nextCursor}`, { token: tok.alice, trim: (j) => { j.data.messages = j.data.messages.slice(0, 2); return j; }, note: '(Only the first 2 messages of the page are shown.)' });
  await rest('Get one message', 'GET', `/messages/${sent.message.id}`, { token: tok.alice });
  await rest('Search GIFs (not configured on this server)', 'GET', '/gifs/search?q=happy&limit=2', { token: tok.alice, note: 'This recording was made without a `GIPHY_API_KEY`, so the server answers 503. Hide the GIF button in that case. With a key the response looks like the **Format example** below (not recorded).' });
  cur.items[cur.items.length - 1] += '\n\nFormat example (with a Giphy key), `GET /gifs/search?q=happy&limit=1` → **HTTP 200**:\n\n```json\n{\n  "success": true,\n  "data": {\n    "gifs": [\n      {\n        "id": "xT9IgG50Fb7Mi0prBC",\n        "title": "Happy Dance GIF",\n        "url": "https://media1.giphy.com/media/xT9IgG50Fb7Mi0prBC/giphy.gif",\n        "previewUrl": "https://media1.giphy.com/media/xT9IgG50Fb7Mi0prBC/200_s.gif",\n        "width": 320,\n        "height": 240\n      }\n    ],\n    "pagination": { "offset": 0, "count": 1, "total": 2847 }\n  }\n}\n```';
  await rest('Trending GIFs path', 'GET', '/gifs/trending?limit=24', { token: tok.alice, note: 'Same shape as search. Query: `limit` 1 to 50, `offset`.' });

  // ================= Notifications =================
  section('Notifications', 'One unread notification per user per conversation, updated with each new message.');
  await rest('List unread notifications', 'GET', '/notifications?unreadOnly=true', { token: tok.bob });
  const nl = await (await fetch(`${API}/notifications`, { headers: { Authorization: `Bearer ${tok.bob}` } })).json();
  await rest('Mark one notification as read', 'PUT', `/notifications/${nl.data.notifications[0].id}/read`, { token: tok.bob });

  // ================= Read receipts =================
  section('Read receipts');
  await fetch(`${API}/conversations/${conv.id}/messages`, { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${tok.alice}` }, body: JSON.stringify({ content: 'One more thing' }) });
  r = await rest('Mark the whole conversation as read (REST)', 'PUT', `/conversations/${conv.id}/read`, { token: tok.bob });
  const m2 = await (await fetch(`${API}/conversations/${conv.id}/messages`, { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${tok.alice}` }, body: JSON.stringify({ content: 'Last one' }) })).json();
  await rest('Mark up to one message as read (REST)', 'PUT', `/messages/${m2.data.message.id}/read`, { token: tok.bob });

  // ================= Media =================
  section('Media', 'Attachments are never public. Each download checks that the caller is in the conversation. With Cloudinary configured the server answers **HTTP 302** with a `location` header pointing at a signed Cloudinary URL; browsers follow it automatically in `<img>`, `<audio>`, `<video>` and links. These recordings were made in local-disk mode, so the file is streamed directly.');
  await download('Download an image as a participant (header token)', imgMsg.media.url, { token: tok.bob });
  await download('Display an image in an `<img>` tag (token in query string)', imgMsg.media.url, { query: `?token=${tok.bob}` });
  await download('Play a voice message', voiceMsg.media.url, { query: `?token=${tok.bob}`, note: 'Audio and video play inline.' });
  await download('Seek inside a voice message (Range request)', voiceMsg.media.url, { query: `?token=${tok.bob}`, headers: { Range: 'bytes=0-99' }, note: 'Players send `Range` automatically when the user drags the progress bar.' });
  await download('Download as someone outside the conversation', imgMsg.media.url, { query: `?token=${tok.carol}` });

  // ================= Groups =================
  section('Groups', 'Group chat supports everything private chat does (text, photos, documents, voice, video, GIFs). Calls are one-to-one only.');
  r = await rest('Create a group', 'POST', '/groups', { token: tok.alice, body: { name: 'Team', description: 'Project chat', participantIds: [id.bob, id.carol] } });
  const grp = r.data.conversation;
  await rest('Create a group with only yourself (rejected)', 'POST', '/groups', { token: tok.alice, body: { name: 'Solo', participantIds: [id.alice] } });
  await rest('Send a group message', 'POST', `/conversations/${grp.id}/messages`, { token: tok.bob, body: { content: 'Hello team' } });
  await rest('Send a voice message in a group', 'POST', `/conversations/${grp.id}/messages`, { token: tok.carol, form: { files: { file: { name: 'voice.ogg', type: 'audio/ogg', size: 900 } }, fields: { duration: '3' } } });
  await rest('Non-admin adds a member (rejected)', 'POST', `/groups/${grp.id}/members`, { token: tok.bob, body: { userIds: [id.dave] } });
  await rest('Admin adds a member', 'POST', `/groups/${grp.id}/members`, { token: tok.alice, body: { userIds: [id.dave] } });
  await rest('Admin renames the group and sets a description', 'PUT', `/groups/${grp.id}`, { token: tok.alice, body: { name: 'Team Renamed', description: 'Updated description' } });
  await rest('Admin changes the group picture', 'PUT', `/groups/${grp.id}`, { token: tok.alice, form: { files: { image: { name: 'group.png', type: 'image/png', buffer: PNG } } } });
  await rest('Member renames the group (rejected)', 'PUT', `/groups/${grp.id}`, { token: tok.bob, body: { name: 'Hack' } });
  await rest('Promote a member to admin', 'PUT', `/groups/${grp.id}/admins/${id.bob}`, { token: tok.alice });
  await rest('Demote an admin', 'DELETE', `/groups/${grp.id}/admins/${id.bob}`, { token: tok.alice });
  await rest('Remove the last admin (rejected)', 'DELETE', `/groups/${grp.id}/admins/${id.alice}`, { token: tok.alice });
  await rest('Member removes another member (rejected)', 'DELETE', `/groups/${grp.id}/members/${id.dave}`, { token: tok.bob });
  await rest('Admin removes a member', 'DELETE', `/groups/${grp.id}/members/${id.dave}`, { token: tok.alice });
  await rest('Leave a group', 'DELETE', `/groups/${grp.id}/members/${id.carol}`, { token: tok.carol });
  await rest('Open a group you left (404)', 'GET', `/conversations/${grp.id}`, { token: tok.carol });
  if (events.group_updated) ev('Group changed (realtime)', events.group_updated.by, 'group_updated', events.group_updated.payload, 'Re-fetch the conversation or update local state. `action` is one of `created`, `updated`, `members_added`, `member_left`, `member_removed`, `admin_added`, `admin_removed`.');
  if (events.removed_from_group) ev('You were removed from a group (realtime)', events.removed_from_group.by, 'removed_from_group', events.removed_from_group.payload);

  // ================= Status =================
  section('Status updates (24-hour stories)', 'Visible to the owner\'s connections: contacts, people who have the owner as a contact, and people they have a private chat with. Each status disappears after 24 hours.');
  const gotPosted = once(sB, 'status_posted');
  r = await rest('Post a text status', 'POST', '/statuses', { token: tok.alice, body: { type: 'text', content: 'Out of office until Monday', backgroundColor: '#6A1B9A' } });
  const st1 = r.data.status;
  ev('A contact posted a status (realtime)', 'bob', 'status_posted', await gotPosted);
  r = await rest('Post a photo status with a caption', 'POST', '/statuses', { token: tok.alice, form: { files: { file: { name: 'sunset.png', type: 'image/png', buffer: PNG } }, fields: { content: 'Sunset' } }, note: 'Photos up to 5 MB, videos up to 50 MB (also send `duration` in seconds for videos). `hiddenFrom` (comma-separated user ids) hides it from specific people.' });
  const st2 = r.data.status;
  await rest('Post a text status with no text (rejected)', 'POST', '/statuses', { token: tok.alice, body: { type: 'text', content: '' } });
  await rest('Post an unsupported file as status (rejected)', 'POST', '/statuses', { token: tok.alice, form: { files: { file: { name: 'x.exe', type: 'application/x-msdownload', size: 2 } } } });
  await rest('Status feed (what Rohan sees)', 'GET', '/statuses', { token: tok.bob, note: 'One entry per person with active statuses. People with unseen updates come first.' });
  await rest('Status feed of someone not connected (empty)', 'GET', '/statuses', { token: tok.dave });
  const viewedEv = once(sA, 'status_viewed');
  await rest('Mark a status as viewed', 'POST', `/statuses/${st1.id}/view`, { token: tok.bob, note: 'Call this once when the status is first shown. Repeating it does not double count.' });
  ev('Owner is told someone viewed the status (realtime)', 'alice', 'status_viewed', await viewedEv);
  await rest('My statuses with view counts', 'GET', '/statuses/mine', { token: tok.alice });
  await rest('Who viewed my status', 'GET', `/statuses/${st1.id}/viewers`, { token: tok.alice });
  await rest('Viewer list as a non-owner (rejected)', 'GET', `/statuses/${st1.id}/viewers`, { token: tok.bob });
  await download('Load a status photo (token in query string)', st2.media.url, { query: `?token=${tok.bob}` });
  await download('Load a status photo as a stranger', st2.media.url, { query: `?token=${tok.dave}` });
  r = await rest('Post a status hidden from Rohan', 'POST', '/statuses', { token: tok.alice, body: { type: 'text', content: 'Surprise party plans', hiddenFrom: [id.bob] } });
  await rest('Open a status that is hidden from you', 'POST', `/statuses/${r.data.status.id}/view`, { token: tok.bob });
  const delEv = once(sB, 'status_deleted');
  await rest('Delete my status', 'DELETE', `/statuses/${st2.id}`, { token: tok.alice });
  ev('A status was deleted (realtime)', 'bob', 'status_deleted', await delEv);
  await rest('Delete someone else\'s status (rejected)', 'DELETE', `/statuses/${st1.id}`, { token: tok.bob });

  // ================= Calls =================
  section('Voice and video calls', 'One-to-one calls. The server rings the other person, relays WebRTC signalling and records history. Audio and video travel directly between the two browsers. Calls ring only while the callee has the app open.');
  await rest('Get ICE servers for WebRTC', 'GET', '/calls/ice-servers', { token: tok.alice, note: 'Pass `iceServers` to `new RTCPeerConnection({ iceServers })`. When the backend has TURN configured it is included automatically.' });
  const sB2 = connect('bob (second device)', tok.bob); await connected(sB2);
  const inc = once(sB, 'call:incoming'); const inc2 = once(sB2, 'call:incoming');
  const inv = await sock('Start a video call (caller)', sA, 'call:invite', { conversationId: conv.id, type: 'video' }, { note: 'Get the camera and microphone first (`getUserMedia`), then invite. `type` is `audio` or `video`.' });
  const callId = inv.call.id;
  ev('The call rings on every device of the callee', 'bob', 'call:incoming', await inc, 'Show the full-screen incoming-call overlay. Every open tab or device receives this.');
  await inc2;
  await sock('Start a second call while already calling (rejected)', sA, 'call:invite', { conversationId: conv.id, type: 'audio' });
  await sock('Call inside a group (rejected)', sC, 'call:invite', { conversationId: grp.id, type: 'audio' });
  const handled = once(sB2, 'call:handled'); const accepted = once(sA, 'call:accepted');
  await sock('Accept the call (callee)', sB, 'call:accept', { callId }, { note: 'Create the `RTCPeerConnection` and attach the `call:signal` listener BEFORE emitting this.' });
  ev('Caller is told the call was accepted', 'alice', 'call:accepted', await accepted, 'Now the caller creates the WebRTC offer and sends it with `call:signal`.');
  ev('Other devices stop ringing', 'bob (second device)', 'call:handled', await handled);
  const sOffer = once(sB, 'call:signal');
  await sock('Send the WebRTC offer (caller)', sA, 'call:signal', { callId, data: { type: 'offer', sdp: 'v=0\r\no=- 4611731400430051336 2 IN IP4 127.0.0.1\r\n...' } }, { note: 'The SDP is shortened here. Send the real `offer.sdp`.' });
  ev('Callee receives the offer', 'bob', 'call:signal', await sOffer);
  const sAns = once(sA, 'call:signal');
  await sock('Send the WebRTC answer (callee)', sB, 'call:signal', { callId, data: { type: 'answer', sdp: 'v=0\r\no=- 8240173498231230032 2 IN IP4 127.0.0.1\r\n...' } });
  await sAns;
  const sCand = once(sA, 'call:signal');
  await sock('Send an ICE candidate', sB, 'call:signal', { callId, data: { type: 'candidate', candidate: { candidate: 'candidate:842163049 1 udp 1677729535 203.0.113.7 56143 typ srflx', sdpMid: '0', sdpMLineIndex: 0 } } }, { note: 'Send `event.candidate.toJSON()` for every `icecandidate` event. Buffer incoming candidates until `setRemoteDescription` has finished.' });
  await sCand;
  const ms = once(sB, 'call:media_state');
  await sock('Tell the other side you muted', sA, 'call:media_state', { callId, audio: false, video: true });
  ev('Other side sees the mute icon', 'bob', 'call:media_state', await ms);
  await wait(1500);
  const endedA = once(sA, 'call:ended');
  await sock('Hang up', sB, 'call:end', { callId });
  ev('Call ended (both sides)', 'alice', 'call:ended', await endedA, 'Always stop all tracks and close the peer connection when this arrives. `reason` is one of `hangup`, `rejected`, `caller_cancelled`, `no_answer`, `offline`, `busy`, `disconnected`, `caller_disconnected`, `callee_disconnected`, `server_restart`.');
  await wait(300);
  await rest('The call appears in the chat as a message', 'GET', `/conversations/${conv.id}/messages?limit=1`, { token: tok.alice, note: '`messageType` is `call` and `content` is ready to display. Render it as a centered system row.' });

  const inc3 = once(sB, 'call:incoming');
  const i3 = await emitAck(sA, 'call:invite', { conversationId: conv.id, type: 'audio' }); await inc3;
  const rejEnded = once(sA, 'call:ended');
  await sock('Decline a call (callee)', sB, 'call:reject', { callId: i3.call.id });
  ev('Caller is told the call was declined', 'alice', 'call:ended', await rejEnded);

  const inc4 = once(sB, 'call:incoming');
  const i4 = await emitAck(sA, 'call:invite', { conversationId: conv.id, type: 'audio' }); await inc4;
  const unread = once(sB, 'unread_updated');
  await sock('Cancel a call before it is answered (caller)', sA, 'call:end', { callId: i4.call.id }, { note: 'The callee gets a "Missed voice call" line in the chat and an `unread_updated` event.' });
  await unread;

  const inc5 = once(sB, 'call:incoming');
  const i5 = await emitAck(sA, 'call:invite', { conversationId: conv.id, type: 'audio' }); await inc5;
  const sC2 = connect('carol', tok.carol); await connected(sC2);
  const convCB = (await (await fetch(`${API}/conversations/private`, { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${tok.carol}` }, body: JSON.stringify({ userId: id.bob }) })).json()).data.conversation;
  await sock('Call someone who is already in a call', sC2, 'call:invite', { conversationId: convCB.id, type: 'audio' }, { note: 'Show "Rohan is busy". A missed call is recorded for him.' });
  await emitAck(sA, 'call:end', { callId: i5.call.id });

  sB.close(); sB2.close(); await wait(600);
  await sock('Call someone who is offline', sA, 'call:invite', { conversationId: conv.id, type: 'audio' }, { note: 'Show "Rohan is offline". There is no push notification, so a missed call is recorded and he sees it in the chat later.' });
  await rest('Call history', 'GET', '/calls?limit=3', { token: tok.bob, note: '`direction` and `missed` are from the point of view of the logged-in user. Page with `before=<nextCursor>`.' });

  // ================= Admin =================
  section('Admin (optional)', 'Requires `role: admin`. Amar is promoted directly in the database for this recording.');
  await mongoose.connect(MONGO);
  await mongoose.connection.collection('users').updateOne({ email: U.alice.email }, { $set: { role: 'admin' } });
  await rest('List users (admin)', 'GET', '/admin/users?page=1&limit=3', { token: tok.alice });
  await rest('List users as a normal user (rejected)', 'GET', '/admin/users', { token: tok.carol });
  await rest('Disable an account', 'PUT', `/admin/users/${id.dave}/status`, { token: tok.alice, body: { isActive: false } });
  await rest('Disabled user tries to log in', 'POST', '/auth/login', { body: { identifier: U.dave.email, password: U.dave.password } });
  await rest('Disabled user\'s old token stops working', 'GET', '/auth/me', { token: tok.dave });

  // ================= Logout =================
  section('Logout and disconnect');
  const kicked = once(sC, 'disconnect');
  await rest('Log out', 'POST', '/auth/logout', { token: tok.carol, note: 'Also disconnects the user\'s open sockets.' });
  const why = await kicked;
  addItem('Open sockets are closed on logout', ['Client `carol` receives `disconnect`:', pretty({ reason: why })]);
  await rest('Token is rejected after logout', 'GET', '/auth/me', { token: tok.carol });

  // ================= Events summary =================
  section('Socket.IO events summary', 'The first payload of every server-to-client event seen during this run.');
  for (const [name, { payload }] of Object.entries(events).sort()) {
    cur.items.push(`### \`${name}\`\n\n${pretty(payload)}`);
  }

  // ---------- write ----------
  const toc = sections.map((s, i) => `${i + 1}. [${s.title}](#${slug(s.title)})`).join('\n');
  const body = sections.map((s) => `## ${s.title}\n\n${s.intro ? s.intro + '\n\n' : ''}${s.items.join('\n\n')}`).join('\n\n');
  const md = `# ChitChat API Samples (v2)

Real request and response pairs recorded from a running ChitChat backend. Every example is produced by \`scripts/generate-samples.js\`, so the shapes match the code as it stands. Regenerate the file after backend changes.

- Generated: ${new Date().toISOString()}
- Server: \`${BASE}\`
- Ids and timestamps come from this recorded run. Your ids will differ.
- Tokens are shown as \`<JWT>\`. Replace them with a real token from \`POST /auth/login\`.
- Recorded with local-disk storage. With Cloudinary configured, avatar and group picture URLs are full \`https://res.cloudinary.com/...\` URLs and \`/api/media/...\` answers with a 302 redirect to a signed URL.
- Not recorded: \`429 Too Many Requests\`, because it needs many rapid requests, and \`500\`, because it cannot be triggered safely. Both are described in the main guide. Giphy search success is shown as a format example because it needs a Giphy key.
- Long lists (messages) are cut to a few items for readability, and long WebRTC SDP strings are shortened.

## Test accounts used in this run

| Name | Email | Phone | Password | Id | Role |
|---|---|---|---|---|---|
| Amar Sample (alice) | ${U.alice.email} | ${U.alice.phone} | ${U.alice.password} | ${id.alice} | admin (promoted for this run) |
| Rohan Sample (bob) | ${U.bob.email} | ${U.bob.phone} | ${U.bob.password} | ${id.bob} | user |
| Priya Sample (carol) | ${U.carol.email} | ${U.carol.phone} | ${U.carol.password} | ${id.carol} | user |
| Kiran Sample (dave) | ${U.dave.email} | ${U.dave.phone} | ${U.dave.password} | ${id.dave} | user, disabled during the run |

## Contents

${toc}

${body}
`;
  fs.mkdirSync(path.dirname(OUT), { recursive: true });
  fs.writeFileSync(OUT, md);
  console.log(`Wrote ${OUT} (${counter} numbered examples, ${sections.length} sections)`);
  [sA, sB, sC, sC2].forEach((s) => s.close());
  await mongoose.disconnect();
  process.exit(0);
})().catch((e) => { console.error('GENERATOR FAILED', e); process.exit(1); });
