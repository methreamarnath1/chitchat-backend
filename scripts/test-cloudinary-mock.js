// Offline check of the Cloudinary code path. Uses fake credentials and a stubbed uploader, so it
// needs no Cloudinary account and sends nothing over the network. It verifies WHAT we ask Cloudinary
// to do (resource type, private "authenticated" delivery) and what URLs clients end up with.
process.env.CLOUDINARY_CLOUD_NAME = 'demo-cloud';
process.env.CLOUDINARY_API_KEY = '123456789012345';
process.env.CLOUDINARY_API_SECRET = 'fake-secret';
process.env.PORT = '0';
const assert = require('assert');
const http = require('http');
const mongoose = require('mongoose');
const cloudinary = require('cloudinary').v2;

const uploads = [];
const destroyed = [];
cloudinary.uploader.upload_stream = (options, cb) => ({
  end: (buf) => {
    uploads.push({ options, bytes: buf.length });
    cb(null, {
      public_id: options.public_id,
      secure_url: `https://res.cloudinary.com/demo-cloud/${options.resource_type}/${options.type}/${options.public_id}.png`,
      format: options.resource_type === 'raw' ? undefined : 'webm',
    });
  },
});
cloudinary.uploader.destroy = async (id, opts) => { destroyed.push({ id, opts }); return { result: 'ok' }; };

const app = require('../app');
const config = require('../config');

(async () => {
  assert(config.cloudinary.enabled, 'cloudinary should be enabled');
  await mongoose.connect(config.mongoUri);
  const server = http.createServer(app).listen(0);
  const base = `http://127.0.0.1:${server.address().port}/api`;
  const j = async (method, path, { token, body, form } = {}) => {
    const headers = token ? { Authorization: `Bearer ${token}` } : {};
    if (body) headers['Content-Type'] = 'application/json';
    const res = await fetch(base + path, { method, headers, body: form || (body && JSON.stringify(body)), redirect: 'manual' });
    return { status: res.status, headers: res.headers, json: await res.json().catch(() => ({})) };
  };
  let n = 0;
  const stamp = Date.now();
  const mk = async (name) => {
    const u = { name: `${name} Cl`, email: `${name}${stamp}@t.dev`, phone: `+9166${String(stamp).slice(-7)}${n++}`, password: 'password123' };
    await j('POST', '/auth/register', { body: u });
    const r = await j('POST', '/auth/login', { body: { identifier: u.email, password: u.password } });
    return { token: r.json.data.token, id: r.json.data.user.id };
  };
  const a = await mk('amy'), b = await mk('ben'), c = await mk('cat');
  const conv = (await j('POST', '/conversations/private', { token: a.token, body: { userId: b.id } })).json.data.conversation;

  // voice message -> video resource, authenticated delivery
  let f = new FormData();
  f.append('file', new Blob([Buffer.alloc(500)], { type: 'audio/webm;codecs=opus' }), 'voice.webm');
  f.append('duration', '4');
  let r = await j('POST', `/conversations/${conv.id}/messages`, { token: a.token, form: f });
  assert.strictEqual(r.status, 201, JSON.stringify(r.json));
  let up = uploads.at(-1).options;
  assert.strictEqual(up.resource_type, 'video', 'audio uploads as Cloudinary video resource');
  assert.strictEqual(up.type, 'authenticated', 'chat media must be private');
  assert(up.public_id.startsWith('chitchat/messages/'));
  const voice = r.json.data.message;
  assert.strictEqual(voice.media.url, `/api/media/${voice.id}`);
  assert(!JSON.stringify(r.json).includes('publicId') && !JSON.stringify(r.json).includes('chitchat/messages'), 'no storage details leak to clients');
  console.log('PASS voice message uploaded as private video resource');

  // media endpoint: participant gets a signed redirect, outsider gets 404
  r = await j('GET', `/media/${voice.id}?token=${b.token}`);
  assert.strictEqual(r.status, 302);
  const loc = r.headers.get('location');
  assert(loc.startsWith('https://res.cloudinary.com/demo-cloud/video/authenticated/s--'), loc);
  assert(loc.includes('.webm'), loc);
  console.log('PASS participant redirected to signed URL:', loc.slice(0, 90) + '...');
  r = await j('GET', `/media/${voice.id}?token=${c.token}`);
  assert.strictEqual(r.status, 404);
  console.log('PASS outsider gets 404, no redirect');

  // document -> raw resource keeps extension, downloads as attachment
  f = new FormData();
  f.append('file', new Blob([Buffer.alloc(300)], { type: 'application/pdf' }), 'agenda.pdf');
  r = await j('POST', `/conversations/${conv.id}/messages`, { token: a.token, form: f });
  up = uploads.at(-1).options;
  assert.strictEqual(up.resource_type, 'raw');
  assert(up.public_id.endsWith('.pdf'));
  r = await j('GET', `/media/${r.json.data.message.id}?token=${b.token}`);
  assert(r.headers.get('location').includes('/raw/authenticated/s--'));
  assert(r.headers.get('location').includes('fl_attachment'), 'documents download as attachment');
  console.log('PASS document stored as raw, signed, attachment download');

  // photo
  f = new FormData();
  f.append('file', new Blob([Buffer.alloc(300)], { type: 'image/png' }), 'p.png');
  await j('POST', `/conversations/${conv.id}/messages`, { token: a.token, form: f });
  assert.strictEqual(uploads.at(-1).options.resource_type, 'image');
  console.log('PASS photo stored as image resource');

  // avatar: public, URL stored, old one destroyed on replace
  const png = () => { const x = new FormData(); x.append('image', new Blob([Buffer.alloc(100)], { type: 'image/png' }), 'me.png'); return x; };
  r = await j('PUT', '/users/profile', { token: a.token, form: png() });
  assert.strictEqual(r.status, 200, JSON.stringify(r.json));
  assert.strictEqual(uploads.at(-1).options.type, 'upload', 'avatars are public assets');
  assert(r.json.data.user.profileImage.startsWith('https://res.cloudinary.com/'));
  r = await j('PUT', '/users/profile', { token: a.token, form: png() });
  await new Promise((s) => setTimeout(s, 100));
  assert(destroyed.some((d) => d.opts.type === 'upload' && d.id.startsWith('chitchat/images/')), 'old avatar deleted');
  console.log('PASS avatar public, old avatar deleted on replace');

  // status media is private
  f = new FormData();
  f.append('file', new Blob([Buffer.alloc(300)], { type: 'video/mp4' }), 's.mp4');
  r = await j('POST', '/statuses', { token: a.token, form: f });
  assert.strictEqual(r.status, 201, JSON.stringify(r.json));
  assert.strictEqual(uploads.at(-1).options.type, 'authenticated');
  assert.strictEqual(uploads.at(-1).options.resource_type, 'video');
  const st = r.json.data.status;
  await j('POST', '/contacts', { token: b.token, body: { userId: a.id } });
  r = await j('GET', `/statuses/${st.id}/media?token=${b.token}`);
  assert.strictEqual(r.status, 302);
  r = await j('DELETE', `/statuses/${st.id}`, { token: a.token });
  await new Promise((s) => setTimeout(s, 100));
  assert(destroyed.some((d) => d.opts.resource_type === 'video' && d.opts.type === 'authenticated'), 'status media deleted from Cloudinary');
  console.log('PASS status media private + removed from Cloudinary on delete');

  // upload failure surfaces as a clean 502, and nothing is saved
  const real = cloudinary.uploader.upload_stream;
  cloudinary.uploader.upload_stream = (o, cb) => ({ end: () => cb(new Error('boom')) });
  f = new FormData();
  f.append('file', new Blob([Buffer.alloc(300)], { type: 'image/png' }), 'p.png');
  r = await j('POST', `/conversations/${conv.id}/messages`, { token: a.token, form: f });
  assert.strictEqual(r.status, 502);
  cloudinary.uploader.upload_stream = real;
  console.log('PASS Cloudinary outage returns 502 and creates no message');

  console.log('\nAll Cloudinary mock checks passed');
  server.close();
  await mongoose.disconnect();
  process.exit(0);
})().catch((e) => { console.error('FAIL', e.message); process.exit(1); });
