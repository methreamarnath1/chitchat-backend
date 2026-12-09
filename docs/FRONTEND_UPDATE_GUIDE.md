# ChitChat Frontend Update Guide (v2)

This guide is for a frontend that was already built from `FRONTEND_API_GUIDE.md` (v1).
It lists **only what changed**: breaking changes first, then every new feature with the exact
endpoints, socket events, response shapes and example code. Everything not mentioned here works as before.

All JSON samples below were recorded from the running backend.

---

## 0. Summary of what is new

| Feature | Backend | Frontend work |
|---|---|---|
| Unique phone number at sign-up, login by phone | Done | Change register + login forms, add phone to profile |
| Cloudinary storage for images and media | Done (set keys in `.env`) | Small URL helper (section 2) |
| Voice messages | Done | Recorder + audio player |
| Video messages | Done | Video picker + video player |
| GIFs (search + send) | Done (needs a free Giphy key) | GIF picker |
| Voice and video calls (1 to 1) | Done (signalling, history, call log in chat) | WebRTC call UI (section 7) |
| Status updates (24h stories) | Done | Status tab + viewer + composer |
| Dark mode | Preference saved on the server | CSS themes + toggle |
| Group chat | Already existed in v1. Added group description and Cloudinary group picture | Show description |

New environment variables are **backend only**. Your frontend `.env` does not change
(`VITE_API_URL`, `VITE_SOCKET_URL` stay the same).

---

## 1. Breaking changes (do these first)

### 1.1 Registration now requires a phone number

`POST /auth/register` body:

```json
{ "name": "Amar", "email": "amar@example.com", "phone": "+919876543210", "password": "Password123" }
```

Accepted phone formats (the server converts all of them to the same stored value, so one number can only ever own one account):

| You send | Stored as |
|---|---|
| `"phone": "+91 98765-43210"` | `+919876543210` |
| `"phone": "09876543210", "countryCode": "+91"` | `+919876543210` |
| `"phone": "0044 7911 123456"` | `+447911123456` |

Recommended UI: a country-code dropdown plus a number field. Send `phone` and `countryCode` separately, or join them yourself into `+<code><number>`.

Errors (show them under the phone field):

```json
// 400: not a valid number
{ "success": false, "message": "Validation failed",
  "errors": [ { "field": "phone", "message": "Enter a valid phone number with country code, for example +919876543210" } ] }

// 409: number already used by another account
{ "success": false, "message": "An account with this phone number already exists" }
```

The self user object now has two new fields:

```json
{ "id": "...", "name": "Amar", "email": "amar@example.com", "phone": "+919876543210",
  "preferences": { "theme": "system" }, "...": "everything else as before" }
```

**Accounts created before this update** have `phone: ""`. If `user.phone === ""`, show a banner or a one-time screen asking for it and save it with `PUT /users/profile` `{ "phone": "..." }` (409 if the number is taken). Public users (search, contacts, participants) never include a phone number.

### 1.2 Login accepts email or phone

```js
POST /auth/login   { "identifier": "+919876543210", "password": "Password123" }
POST /auth/login   { "identifier": "amar@example.com", "password": "Password123" }
```

- If `identifier` contains `@` it is treated as an email, otherwise as a phone number (add `countryCode` when it is a local number).
- The old `{ "email", "password" }` body still works, so nothing breaks, but switch to `identifier` and label the field "Email or phone number".
- The wrong-credentials message changed to `Invalid email, phone number or password`. Show `message` as-is, as before.

### 1.3 Image URLs may now be absolute (Cloudinary)

With Cloudinary on, `profileImage` and group `image` become full `https://res.cloudinary.com/...` URLs. Without it they stay `/uploads/images/...`. Replace every `SOCKET_URL + profileImage` with one helper:

```js
export const assetUrl = (path) =>
  !path ? "" : /^https?:\/\//i.test(path) ? path : `${import.meta.env.VITE_SOCKET_URL}${path}`;

// <img src={assetUrl(user.profileImage) || defaultAvatar} />
```

Chat media is unchanged: `message.media.url` is still `/api/media/<messageId>` and is still used as
`SOCKET_URL + media.url + "?token=" + token`. The server checks that you are in the conversation and then redirects to the file, so `<img>`, `<audio>`, `<video>` and download links all work with the token in the URL. **Exception:** GIF messages have an absolute `media.url` (see 3.3). Use `assetUrl()` on every `media.url`; it handles both.

### 1.4 New message types: handle them or the chat will look broken

`message.messageType` was `text | image | file`. It is now:

| Value | Meaning | Render as |
|---|---|---|
| `text` | Text | Bubble |
| `image` | Photo (JPEG, PNG, GIF file, WebP) | `<img>` |
| `file` | Document | File card with download link |
| `gif` | **New.** GIF chosen from the GIF picker | `<img>` (animated) |
| `audio` | **New.** Voice message | Audio player with duration |
| `video` | **New.** Video message | `<video controls>` |
| `call` | **New.** Automatic chat entry after a call | Centered system line with call icon |

Every message object now also has a `call` field (`null` unless `messageType` is `call`), and `media` has extra fields for some types. Anywhere you show a last-message preview (conversation list, notifications), `lastMessage.messageType` can be any of these values, and for `call` the `content` is already readable text (for example `Missed voice call`). Suggested preview text:

```js
const preview = (m) => ({
  image: "📷 Photo", gif: "GIF", audio: "🎤 Voice message", video: "🎥 Video", file: "📄 File",
}[m.messageType] ?? m.content);   // text and call use content
```

### 1.5 Upload limits changed

| Kind | Types | Max |
|---|---|---|
| Image | JPEG, PNG, GIF, WebP | 5 MB |
| Document | PDF, TXT, DOC(X), XLS(X), PPT(X) | 20 MB |
| Voice message | webm, ogg, mp3, m4a/mp4, aac, wav | 10 MB |
| Video | mp4, webm, mov | 50 MB |

Error responses are the same as before: `413` (too large, message says which limit) and `415` (type not allowed). Show `message`.

### 1.6 Smaller changes

- `GET /conversations` items and `GET /conversations/:id` have a new `description` (group description, empty string for private chats).
- `POST /conversations/private` and `POST /contacts` accept `{ "userId" }` **or** `{ "phone" }`.
- `/users/search?q=` also matches phone numbers when `q` has 4 or more digits (results still never contain the phone).
- Auth rate limit is configurable on the server; the 429 behaviour for you is unchanged.

---

## 2. Dark mode

Dark mode is a frontend job; the backend only **remembers the choice per user** so it follows them across devices.

- `user.preferences.theme` is `"light" | "dark" | "system"` (default `"system"`).
- Save with `PUT /users/preferences` `{ "theme": "dark" }` → returns the updated self user.

```js
// theme.js
const mq = window.matchMedia("(prefers-color-scheme: dark)");
export function applyTheme(theme) {                       // call on login/restore and on change
  const dark = theme === "dark" || (theme === "system" && mq.matches);
  document.documentElement.dataset.theme = dark ? "dark" : "light";
  localStorage.setItem("theme", theme);                   // avoids a white flash on next load
}
mq.addEventListener("change", () => {
  if ((localStorage.getItem("theme") || "system") === "system") applyTheme("system");
});
```

```css
:root                 { --bg:#ffffff; --surface:#f0f2f5; --text:#111b21; --bubble-me:#d9fdd3; --bubble-them:#ffffff; }
[data-theme="dark"]   { --bg:#0b141a; --surface:#202c33; --text:#e9edef; --bubble-me:#005c4b; --bubble-them:#202c33; }
body { background: var(--bg); color: var(--text); }
```

Flow: on `GET /auth/me` or login call `applyTheme(user.preferences.theme)`. In the profile/settings page offer Light, Dark, System; on change call `applyTheme(...)` immediately, then `PUT /users/preferences`. Also check contrast of: status text colours, ticks, call screen, and image placeholders in dark mode.

---

## 3. Messages: voice, video, GIF

### 3.1 Voice messages

Send as `multipart/form-data` to the **same** endpoint as other attachments (`POST /conversations/:id/messages`), with the recording in `file` and the length in `duration` (whole seconds). The server sets `messageType: "audio"` for you.

```js
// useVoiceRecorder.js (core idea)
const pickMime = () =>
  ["audio/webm;codecs=opus", "audio/mp4", "audio/ogg;codecs=opus"].find((t) => MediaRecorder.isTypeSupported(t)) || "";

async function start() {
  const stream = await navigator.mediaDevices.getUserMedia({ audio: true });   // needs HTTPS (localhost is fine)
  const mimeType = pickMime();
  const rec = new MediaRecorder(stream, mimeType ? { mimeType } : undefined);
  const chunks = []; const startedAt = Date.now();
  rec.ondataavailable = (e) => e.data.size && chunks.push(e.data);
  rec.onstop = () => {
    stream.getTracks().forEach((t) => t.stop());                 // release the microphone
    const type = rec.mimeType || "audio/webm";
    const ext = type.includes("mp4") ? "m4a" : type.includes("ogg") ? "ogg" : "webm";
    const blob = new Blob(chunks, { type });
    const duration = Math.round((Date.now() - startedAt) / 1000);
    sendVoice(new File([blob], `voice.${ext}`, { type }), duration);
  };
  rec.start();
  return rec;                                                    // call rec.stop() to finish, or discard the blob to cancel
}

async function sendVoice(file, duration) {
  const form = new FormData();
  form.append("file", file);                                     // name MUST have the right extension
  form.append("duration", String(duration));
  form.append("clientMessageId", crypto.randomUUID());
  await fetch(`${API}/conversations/${conversationId}/messages`, {
    method: "POST", headers: { Authorization: `Bearer ${token}` }, body: form,   // no Content-Type header
  });
}
```

Response (`201`): 

```json
{ "id": "...", "messageType": "audio", "content": "",
  "media": { "url": "/api/media/6b18...", "name": "voice.webm", "size": 100, "mimeType": "audio/webm", "duration": 7 },
  "call": null, "status": "sent", "...": "..." }
```

Playback: `<audio controls preload="none" src={assetUrl(m.media.url) + "?token=" + token} />`. Seeking works. Show `media.duration` as `0:07` before the file loads. For a nicer UI use a custom play button with a progress bar, but the native control is fine to start with.

UI to build: hold-or-tap microphone button next to the send button (shown when the text box is empty), recording timer, cancel, and optimistic "sending" state with retry (voice messages go over REST, not the socket, because they are files). Minimum 1 second recordings are sensible; discard shorter ones.

### 3.2 Video messages

Same as voice but `file` is a video and `messageType` becomes `video`. Allow it in the attachment picker (`accept="image/*,video/*,.pdf,..."`).

```js
form.append("file", videoFile);
form.append("duration", String(Math.round(videoElement.duration)));   // optional, read from a hidden <video> before upload
form.append("content", caption);                                       // optional
```

Show with `<video controls preload="metadata" playsInline src={assetUrl(m.media.url) + "?token=" + token} />`. Warn the user before uploading anything over 50 MB (check `file.size`).

### 3.3 GIFs

Two ways a GIF can appear in chat:

1. **Picked from the GIF library** → `messageType: "gif"`. Not uploaded to your storage; the message stores a link to Giphy.
2. **A `.gif` file uploaded as a photo** → `messageType: "image"`, as before. It already animates in `<img>`.

**Search endpoints** (Giphy proxy; the API key stays on the server):

```
GET /gifs/trending?limit=24&offset=0
GET /gifs/search?q=happy&limit=24&offset=0
```

```json
{ "success": true, "data": {
    "gifs": [ { "id": "a1", "title": "wave", "url": "https://media1.giphy.com/.../giphy.gif",
                "previewUrl": "https://media1.giphy.com/.../200_s.gif", "width": 320, "height": 240 } ],
    "pagination": { "offset": 0, "count": 1, "total": 99 } } }
```

If the server has no Giphy key you get `503` `GIF search is not configured on the server`: hide the GIF button or show that message.

**Sending** (socket or REST, JSON). Use the fields exactly as returned by search:

```js
socket.emit("send_message", {
  conversationId,
  messageType: "gif",
  gifUrl: g.url, gifPreviewUrl: g.previewUrl, gifTitle: g.title,
  clientMessageId: crypto.randomUUID(),
}, (res) => { /* res.ok, res.message */ });
```

Received message:

```json
{ "messageType": "gif", "content": "",
  "media": { "url": "https://media1.giphy.com/media/abc123/giphy.gif", "name": "waving", "size": 0,
             "mimeType": "image/gif", "previewUrl": "https://media1.giphy.com/media/abc123/200_s.gif" } }
```

- Render with `<img src={m.media.url}>` (it is already absolute; **do not** add `?token=`). Use `previewUrl` as a placeholder or for "reduce motion" users.
- Only `https` links on `giphy.com` or `tenor.com` are accepted; anything else returns `400` `GIFs can only come from Giphy or Tenor`.
- Giphy asks apps to show "Powered by GIPHY" in the picker. Add it.
- Picker UI: panel above the input, search box with 300 ms debounce, masonry grid, infinite scroll via `offset`.

### 3.4 Call log entries in chat

After every call the server adds a message with `messageType: "call"` (this arrives through the normal `new_message` event and in history):

```json
{ "messageType": "call", "content": "Video call (0:01)", "media": null,
  "call": { "callId": "6b18...", "callType": "video", "status": "ended", "duration": 1 },
  "sender": { "id": "<the caller>", "name": "Amar" } }
```

`call.status` is one of `ended`, `rejected`, `missed`, `cancelled`. `content` is ready to display (`Missed voice call`, `Declined video call`, `Voice call (2:14)`). Render it as a centered system row with a phone/camera icon; make it red for missed calls. Add a "Call back" button if you like. It counts as unread for the callee only when missed.

---

## 4. Status updates (24-hour stories)

A status is a text card, a photo or a video that disappears after 24 hours.

**Who can see a status:** the owner's *connections*: people in the owner's contacts, people who have the owner in their contacts, and people the owner has a private chat with. The owner may also hide a status from specific people. Strangers cannot see it or load its media.

### 4.1 Endpoints

| Method | Path | Purpose |
|---|---|---|
| `POST` | `/statuses` | Post a status (JSON for text, multipart for photo/video) |
| `GET` | `/statuses` | **Feed**: other people's active statuses, grouped by person |
| `GET` | `/statuses/mine` | My active statuses, with view counts |
| `POST` | `/statuses/:id/view` | Tell the server I watched it (owner gets a live event) |
| `GET` | `/statuses/:id/viewers` | Who viewed it (owner only, `403` for others) |
| `DELETE` | `/statuses/:id` | Delete my status (owner only) |
| `GET` | `/statuses/:id/media?token=` | The photo/video file (use in `<img>` / `<video>`) |

**Post a text status** (JSON):

```json
POST /statuses
{ "type": "text", "content": "Out of office", "backgroundColor": "#6A1B9A" }
```

**Post a photo or video** (multipart): field `file`, optional `content` (caption), `duration` (video seconds), `hiddenFrom` (comma-separated user ids):

```js
const form = new FormData();
form.append("file", file);
form.append("content", "Sunset");
form.append("hiddenFrom", ids.join(","));        // optional
await fetch(`${API}/statuses`, { method: "POST", headers: { Authorization: `Bearer ${token}` }, body: form });
```

Limits: text up to 700 characters; image 5 MB; video 50 MB; at most 30 active statuses per user. `backgroundColor` must be a 6-digit hex colour (default `#128C7E`).

### 4.2 Shapes

Status:

```json
{ "id": "6b18...", "userId": "6b18...", "type": "image", "content": "Sunset",
  "backgroundColor": null,
  "media": { "url": "/api/statuses/6b18.../media", "name": "p.jpg", "size": 100, "mimeType": "image/jpeg" },
  "viewed": false, "viewCount": null,
  "createdAt": "2026-12-09T00:21:55.619Z", "expiresAt": "2026-12-10T00:21:55.615Z" }
```

- For other people's statuses: `viewed` is true/false and `viewCount` is `null`.
- For your own: `viewed` is `null` and `viewCount` is a number.
- Text statuses have `media: null` and a `backgroundColor`. Videos also have `media.duration`.
- Media URL usage: `<img src={assetUrl(s.media.url) + "?token=" + token}>`.

Feed (`GET /statuses`), people with unseen updates first, each person's statuses oldest to newest:

```json
{ "success": true, "data": { "feed": [
  { "user": { "id": "6b18...", "name": "Amar", "profileImage": "", "statusMessage": "...", "online": false, "lastSeen": null },
    "statuses": [ { "...": "status objects" } ],
    "hasUnviewed": true,
    "latestAt": "2026-12-09T00:21:55.619Z" } ] } }
```

Viewers (`GET /statuses/:id/viewers`): `{ "viewers": [ { "user": { "id", "name", "profileImage", ... }, "viewedAt": "..." } ] }`, newest first.

### 4.3 Realtime events (server to client)

| Event | Payload | Do this |
|---|---|---|
| `status_posted` | `{ userId, statusId, type, createdAt }` | Re-fetch `GET /statuses` (or add a ring to that person) |
| `status_viewed` | `{ statusId, viewer: {id,name,...}, viewedAt }` | To the **owner**: increase the view count / viewer list live |
| `status_deleted` | `{ userId, statusId }` | Remove it from the feed; close the viewer if it is open |

### 4.4 UI to build

1. **Status tab** (or a row above the chat list): "My status" with a "+" button, then people with a coloured ring if `hasUnviewed`, grey ring if all viewed.
2. **Composer**: choose Text (type text, pick background colour) or Photo/Video (file picker, optional caption). Optionally "Hide from…" using the contacts list (`hiddenFrom`).
3. **Full-screen viewer**: progress bars at the top (one per status), tap right/left to move, hold to pause. Show 5 s per text/photo status and the video length for videos. **Call `POST /statuses/:id/view` once when a status is first shown** (the server de-duplicates).
4. **My status screen**: your statuses with eye icon and `viewCount`; tap to open the viewer list (`GET /statuses/:id/viewers`), delete button.
5. Clean up expired items on the client: hide anything with `expiresAt` in the past. The server also stops returning them and deletes the files.

---

## 5. Contacts and finding people by phone

```
GET  /users/by-phone/:phone        -> { user }   (encodeURIComponent the +; 404 if no account, or it is you)
POST /contacts                     { "phone": "+919876543210" }   or { "userId": "..." }
POST /conversations/private        { "phone": "+919876543210" }   or { "userId": "..." }
POST /contacts/match               { "phones": ["+91...", "98765 43210", "..."], "countryCode": "+91" }
```

`/contacts/match` is "find friends": send up to 500 numbers (for example from a number the user typed or an imported contact file) and get back only the ones who have an account. The server does not store the numbers you send.

```json
{ "success": true, "data": { "matches": [
  { "phone": "+918812345672", "isContact": false,
    "user": { "id": "...", "name": "Rohan", "profileImage": "", "statusMessage": "...", "online": false, "lastSeen": null } } ] } }
```

Browsers cannot read a phone's address book. A normal website can only offer manual entry or file import; reading the address book needs a native app. Do not promise automatic address-book sync on the web.

Add an "Add by phone number" field next to name search in the contacts screen, and a "Start chat" button on a match.

---

## 6. Profile and settings

New or changed calls:

| Call | Purpose |
|---|---|
| `PUT /users/profile` | now also accepts `phone` (and `countryCode`). Same JSON or multipart rules as before. `409` if the number is taken |
| `PUT /users/preferences` | `{ "theme": "light" \| "dark" \| "system" }` |
| `PUT /users/privacy` | `{ "showLastSeen": true \| false }`. **v1 had no endpoint for this**, so the toggle can now work |

All return `{ data: { user } }` (the self user). Add to the settings page: phone (editable), theme selector, last-seen privacy toggle.

Group info panel: show `conversation.description`. Admins can edit it with `PUT /groups/:id` `{ "description": "..." }` (max 250 chars) and set it at creation with `POST /groups` `{ name, description, participantIds }`. Group chat itself (create, add/remove members, admins, leave, picture) was already in v1 and is unchanged; voice messages, videos and GIFs work in groups automatically.

---

## 7. Voice and video calls

### 7.1 What the backend does and does not do

- It **rings** the other person, **tracks** the call, **relays WebRTC signalling** and **records** history plus the chat entry.
- Audio and video go **directly between the two browsers** (WebRTC), never through this server.
- **One-to-one calls only.** Calling in a group chat returns `400 Calls are only available in private chats`.
- Calls ring **only while the callee has the app open** (their socket is connected). There is no push notification to a closed tab or phone. If the callee is offline the call is recorded as missed and they see it in chat later.
- Browsers require **HTTPS** for camera and microphone (except on `localhost`).
- For reliable calls on mobile data and strict Wi-Fi the backend needs a **TURN server** (see 7.7). STUN alone fails on a noticeable share of networks.

### 7.2 REST endpoints

```
GET /calls/ice-servers      -> { iceServers: [...], ttlSeconds, hasTurn }
GET /calls?limit=30&before=<callId>   -> { calls: [...], hasMore, nextCursor }   (call history)
```

Fetch ICE servers right before each call and pass them to `new RTCPeerConnection({ iceServers })`:

```json
{ "success": true, "data": { "iceServers": [ { "urls": ["stun:stun.l.google.com:19302"] } ], "ttlSeconds": 3600, "hasTurn": false } }
```

History item (`direction` and `missed` are from the point of view of the logged-in user):

```json
{ "id": "...", "conversationId": "...", "type": "video", "status": "ended", "endReason": "hangup",
  "caller": { "id": "...", "name": "Amar", "profileImage": "", "statusMessage": "" },
  "callee": { "id": "...", "name": "Rohan", "profileImage": "", "statusMessage": "" },
  "startedAt": "...", "answeredAt": "...", "endedAt": "...", "duration": 134,
  "direction": "outgoing", "missed": false }
```

`status` values: `ringing`, `active`, `ended`, `rejected`, `missed` (not answered, offline or busy), `cancelled` (caller hung up before answer). Build a **Calls tab** from this list: direction arrow, name, time, duration, red for `missed`, tap to call back.

### 7.3 Socket events

Client to server (all take an acknowledgement callback and reply `{ ok: true, ... }` or `{ ok: false, error: { status, message, code? } }`):

| Event | Payload | Ack | Who |
|---|---|---|---|
| `call:invite` | `{ conversationId, type: "audio" \| "video" }` | `{ ok, call }` | caller |
| `call:accept` | `{ callId }` | `{ ok, call }` | callee |
| `call:reject` | `{ callId }` | `{ ok, call }` | callee |
| `call:end` | `{ callId }` | `{ ok, call }` | either (before answer: caller cancels, callee declines) |
| `call:signal` | `{ callId, data }` where `data` is `{type:"offer",sdp}`, `{type:"answer",sdp}` or `{type:"candidate",candidate}` | `{ ok }` | either |
| `call:media_state` | `{ callId, audio: boolean, video: boolean }` | `{ ok }` | either (mute / camera toggle) |
| `call:rejoin` | `{ callId }` | `{ ok }` | either, after a page reload or socket reconnect during a call |

Server to client:

| Event | Payload | Meaning |
|---|---|---|
| `call:incoming` | `{ call }` | Someone is calling you: show the ringing screen (all your open tabs/devices get it) |
| `call:accepted` | `{ call }` | **Caller only.** Callee accepted: now create and send the WebRTC offer |
| `call:signal` | `{ callId, from, data }` | WebRTC offer, answer or ICE candidate from the other side |
| `call:media_state` | `{ callId, userId, audio, video }` | Other side muted or turned the camera on/off |
| `call:handled` | `{ callId, by: "accepted" \| "rejected" }` | Another device of yours answered: stop ringing on this one |
| `call:ended` | `{ call, reason }` | Call is over (always clean up). `reason`: `hangup`, `rejected`, `caller_cancelled`, `no_answer` (45 s), `offline`, `busy`, `disconnected`, `caller_disconnected`, `callee_disconnected`, `server_restart` |
| `call:peer_reconnected` | `{ callId, userId }` | Other side reconnected mid-call: restart ICE |

Errors on `call:invite` you must handle:

| `error.code` / status | Meaning | Show |
|---|---|---|
| `OFFLINE` (409) | Callee has no open app | "Rohan is offline" (a missed call is recorded for them) |
| `BUSY` (409) | Callee is in another call | "Rohan is busy" |
| 409 `You are already in a call` | You are in a call | Block the button while a call is active |
| 400 | Group chat or bad type | Hide call buttons in groups |

### 7.4 Call sequence (follow this order exactly)

```
Caller                              Server                              Callee
  | getUserMedia (mic/camera)         |                                   |
  | -- call:invite ------------------>|-- call:incoming ----------------->| ringing UI
  |<- ack {call} (status ringing)     |                                   |
  |                                   |<-------------------- call:accept -| (callee: getUserMedia, create
  |<- call:accepted ------------------|                                   |  RTCPeerConnection and attach the
  | create pc, add tracks,            |                                   |  call:signal listener BEFORE emitting accept)
  | createOffer, setLocalDescription  |                                   |
  | -- call:signal {offer} ---------->|-- call:signal {offer} ----------->| setRemoteDescription, createAnswer
  |<- call:signal {answer} -----------|<------------ call:signal {answer}-| setLocalDescription
  |<=== call:signal {candidate} both ways (ICE) ============================>|
  |============== audio / video flows directly between browsers ===========|
  | -- call:end -------------------->|-- call:ended (both) ---------------->|
```

Rules that prevent the usual bugs:

1. **Callee must be ready before accepting.** Create the `RTCPeerConnection`, add local tracks, and register the `call:signal` listener, *then* emit `call:accept`. The caller's offer arrives right after the accept.
2. **Buffer ICE candidates** that arrive before `setRemoteDescription` finishes, and add them afterwards.
3. Only the **caller** creates the offer. The callee only answers.
4. Always handle `call:ended`: stop all tracks (`track.stop()`) and close the peer connection, even if you did not press hang up. Stopping the tracks is what turns off the camera light.
5. Ignore `call:signal` / `call:ended` for a `callId` you are not currently in.
6. The server rings for 45 s, then sends `call:ended` with `reason: "no_answer"`. Stop your ringtone on `call:ended`.

### 7.5 Reference implementation (React hook, trimmed)

```js
// useCall.js
import { useRef, useState, useEffect, useCallback } from "react";

export function useCall(socket, api) {
  const [call, setCall] = useState(null);          // server call object
  const [phase, setPhase] = useState("idle");      // idle | calling | ringing | connecting | active
  const [remoteStream, setRemoteStream] = useState(null);
  const [localStream, setLocalStream] = useState(null);
  const [peerMedia, setPeerMedia] = useState({ audio: true, video: true });
  const pc = useRef(null); const callIdRef = useRef(null);
  const pendingIce = useRef([]); const remoteSet = useRef(false);

  const cleanup = useCallback(() => {
    pc.current?.close(); pc.current = null;
    setLocalStream((s) => { s?.getTracks().forEach((t) => t.stop()); return null; });
    setRemoteStream(null); setCall(null); setPhase("idle");
    callIdRef.current = null; pendingIce.current = []; remoteSet.current = false;
  }, []);

  const getMedia = (type) => navigator.mediaDevices.getUserMedia({ audio: true, video: type === "video" });

  async function makePeer(stream, callId) {
    const { iceServers } = await api("/calls/ice-servers");                 // your existing api() helper
    setLocalStream(stream);
    const peer = new RTCPeerConnection({ iceServers });
    stream.getTracks().forEach((t) => peer.addTrack(t, stream));
    peer.ontrack = (e) => setRemoteStream(e.streams[0]);
    peer.onicecandidate = (e) => e.candidate &&
      socket.emit("call:signal", { callId, data: { type: "candidate", candidate: e.candidate.toJSON() } });
    peer.onconnectionstatechange = () => peer.connectionState === "connected" && setPhase("active");
    pc.current = peer; callIdRef.current = callId;
    return peer;
  }

  const addIce = async (c) => {
    if (remoteSet.current) await pc.current.addIceCandidate(c).catch(() => {});
    else pendingIce.current.push(c);
  };
  const flushIce = async () => {
    remoteSet.current = true;
    for (const c of pendingIce.current) await pc.current.addIceCandidate(c).catch(() => {});
    pendingIce.current = [];
  };

  // ---- caller ----
  const start = useCallback(async (conversationId, type) => {
    setPhase("calling");
    let stream;
    try {
      stream = await getMedia(type);            // first: a denied permission must fail BEFORE the other person is rung
      const res = await new Promise((r) => socket.emit("call:invite", { conversationId, type }, r));
      if (!res.ok) throw new Error(res.error.message);                      // OFFLINE / BUSY etc.
      setCall(res.call); callIdRef.current = res.call.id;
      await makePeer(stream, res.call.id);
    } catch (e) { stream?.getTracks().forEach((t) => t.stop()); cleanup(); throw e; }
  }, [socket, cleanup]);

  // ---- callee ----
  const accept = useCallback(async () => {
    setPhase("connecting");
    const stream = await getMedia(call.type);
    await makePeer(stream, call.id);                                         // ready BEFORE accepting
    const res = await new Promise((r) => socket.emit("call:accept", { callId: call.id }, r));
    if (!res.ok) cleanup();
  }, [call, socket, cleanup]);

  const reject = useCallback(() => { socket.emit("call:reject", { callId: call.id }, () => {}); cleanup(); }, [call, socket, cleanup]);
  const hangUp = useCallback(() => { callIdRef.current && socket.emit("call:end", { callId: callIdRef.current }, () => {}); cleanup(); }, [socket, cleanup]);

  const setMuted = (muted) => {                                              // mic toggle
    localStream?.getAudioTracks().forEach((t) => (t.enabled = !muted));
    socket.emit("call:media_state", { callId: callIdRef.current, audio: !muted, video: localStream?.getVideoTracks().some((t) => t.enabled) ?? false });
  };
  const setCameraOff = (off) => {
    localStream?.getVideoTracks().forEach((t) => (t.enabled = !off));
    socket.emit("call:media_state", { callId: callIdRef.current, audio: localStream?.getAudioTracks().some((t) => t.enabled) ?? true, video: !off });
  };

  useEffect(() => {
    const onIncoming = ({ call }) => {
      if (callIdRef.current || phase !== "idle") return;                     // already busy; server also blocks this
      setCall(call); setPhase("ringing");
    };
    const onAccepted = async ({ call }) => {                                 // caller: create the offer now
      setCall(call); setPhase("connecting");
      const offer = await pc.current.createOffer();
      await pc.current.setLocalDescription(offer);
      socket.emit("call:signal", { callId: call.id, data: { type: "offer", sdp: offer.sdp } });
    };
    const onSignal = async ({ callId, data }) => {
      if (callId !== callIdRef.current || !pc.current) return;
      if (data.type === "offer") {
        await pc.current.setRemoteDescription({ type: "offer", sdp: data.sdp }); await flushIce();
        const answer = await pc.current.createAnswer();
        await pc.current.setLocalDescription(answer);
        socket.emit("call:signal", { callId, data: { type: "answer", sdp: answer.sdp } });
      } else if (data.type === "answer") {
        await pc.current.setRemoteDescription({ type: "answer", sdp: data.sdp }); await flushIce();
      } else if (data.type === "candidate") {
        await addIce(data.candidate);
      }
    };
    const onEnded = ({ call: c, reason }) => {
      if (c.id === (callIdRef.current ?? call?.id)) cleanup();               // only our own call; show a toast from `reason`
    };
    const onHandled = ({ callId }) => { if (callId === call?.id && phase === "ringing") cleanup(); };
    const onMedia = ({ audio, video }) => setPeerMedia({ audio, video });

    socket.on("call:incoming", onIncoming); socket.on("call:accepted", onAccepted);
    socket.on("call:signal", onSignal);     socket.on("call:ended", onEnded);
    socket.on("call:handled", onHandled);   socket.on("call:media_state", onMedia);
    return () => {
      socket.off("call:incoming", onIncoming); socket.off("call:accepted", onAccepted);
      socket.off("call:signal", onSignal);     socket.off("call:ended", onEnded);
      socket.off("call:handled", onHandled);   socket.off("call:media_state", onMedia);
    };
  }, [socket, phase, call, cleanup]);

  return { call, phase, localStream, remoteStream, peerMedia, start, accept, reject, hangUp, setMuted, setCameraOff };
}
```

Attach streams to elements:

```jsx
<video ref={(el) => el && (el.srcObject = remoteStream)} autoPlay playsInline />      {/* the other person */}
<video ref={(el) => el && (el.srcObject = localStream)} autoPlay playsInline muted />  {/* you: MUST be muted to avoid echo */}
```

For a **voice call** render only an avatar and a timer, but still use an element to play the remote audio: `<audio ref={(el) => el && (el.srcObject = remoteStream)} autoPlay />`. Browsers block autoplay with sound until the user has interacted with the page; accepting or starting a call counts as interaction.

### 7.6 Screens to build

- **Call buttons** (phone, camera) in the header of **private** chats only. Disable while `phase !== "idle"`.
- **Outgoing screen**: avatar, name, "Calling…", cancel button (`hangUp`).
- **Incoming screen** (full-screen overlay on any page): avatar, name, "Voice call" or "Video call", Accept / Decline, ringtone. Use `call:incoming` so it shows wherever the user is.
- **Active screen**: remote video full size, small local preview, timer, mute, camera on/off (video calls), hang up, an icon when `peerMedia.audio === false`.
- **Calls tab** from `GET /calls`.
- Permission denied (`NotAllowedError`) or no device (`NotFoundError`): show a clear message and do not send the invite.

### 7.7 Reconnects and TURN

- If the socket reconnects while `phase` is `connecting` or `active`, emit `call:rejoin` `{ callId }`. The other side receives `call:peer_reconnected`; whoever is the caller should then restart ICE (`pc.restartIce()` and send a new offer with `iceRestart: true`). If the user does not reconnect within about 10 seconds the server ends the call (`reason: "disconnected"`).
- If a call connects on Wi-Fi but fails on mobile data or office networks, the backend has no TURN server. Ask the backend owner to set `TURN_URLS` (and credentials) in `.env`. `GET /calls/ice-servers` then includes them automatically and **your code does not change**.

---

## 8. Notes on realtime and notifications

- Existing events (`new_message`, `message_delivered`, `message_read`, `typing`, presence, group events) are unchanged. `new_message` now also carries `gif`, `audio`, `video` and `call` messages.
- Notification text for the new types: `Sent a GIF`, `Sent a voice message`, `Sent a video`. Call entries do not create bell notifications (the incoming-call screen covers that), but a missed call raises `unread_updated` for the callee.
- Voice and video messages are files, so send them over REST with `clientMessageId` and retry the same way as documents. GIF messages are small JSON and can use the socket like text.

---

## 9. Frontend checklist

**Must do (existing screens break without these)**
- [ ] Register form: phone number field (+ country code), show `errors[].field === "phone"` and the 409 message
- [ ] Login form: "Email or phone", send `identifier`
- [ ] `assetUrl()` helper on every avatar, group picture and `media.url`
- [ ] Render `gif`, `audio`, `video` and `call` messages, and update last-message previews
- [ ] Update attachment limits and the `accept` list (audio and video)
- [ ] Legacy users with `phone === ""` get a prompt to add one

**New features**
- [ ] Voice recorder and audio player
- [ ] Video message picker and player
- [ ] GIF picker (`/gifs/trending`, `/gifs/search`), "Powered by GIPHY"
- [ ] Status: tab, composer, viewer, my status with viewers, 3 socket events
- [ ] Calls: ringing overlay, outgoing, active screen, Calls tab, `useCall` hook, `call:*` events
- [ ] Dark mode: CSS variables, `applyTheme`, theme selector saved with `PUT /users/preferences`
- [ ] Settings: last-seen privacy toggle (`PUT /users/privacy`), phone edit
- [ ] Contacts: add by phone, `/contacts/match`
- [ ] Group info: description

**Test manually before demo**
- [ ] Two different browsers (or one normal window and one private window), two accounts
- [ ] Voice and video call on the same Wi-Fi, then with one device on mobile data
- [ ] Decline, cancel, no answer for 45 s, callee offline, callee busy
- [ ] Record a voice message in Chrome and in Safari (different formats: both are accepted)
- [ ] Status posted by A is visible to B only after they are connected (contact or private chat)
- [ ] Refresh the page during ringing and during a call

---

## 10. Not included (so you do not build UI for it)

- Calls in group chats (one-to-one only)
- Push notifications when the app is closed, so incoming calls only ring while the app is open
- Phone-number verification by SMS or OTP: numbers are unique but not proven to belong to the user
- Replying to or reacting to statuses
- GIF search from Tenor (Tenor links are accepted if you ever add it, search uses Giphy)
