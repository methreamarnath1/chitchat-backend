# ChitChat API & Realtime Guide v2 (for frontend development)

This document describes everything a frontend needs to talk to the ChitChat backend:
REST endpoints, Socket.IO realtime events, data shapes, error handling, and the behaviour
the UI must implement. It is written so it can be handed to an AI coding tool or a developer
as the single source of truth for the client.

**This is version 2.** It replaces the original guide and adds: unique phone numbers, login by phone,
Cloudinary media, voice messages, video messages, GIFs, voice and video calls, status updates (stories),
dark-mode preference, and group descriptions. Section 14 lists the **changes an existing v1 frontend must make**.
Recorded request and response examples for every endpoint are in `API_SAMPLES.md`.

---

## 1. Quick start

| Item | Value (local development) |
|---|---|
| REST base URL | `http://localhost:5000/api` |
| Socket.IO URL | `http://localhost:5000` (same origin as the API) |
| Chat media | `http://localhost:5000/api/media/<messageId>?token=<jwt>` (private, checked per request) |
| Avatars and group pictures | Full `https://res.cloudinary.com/...` URL when Cloudinary is on, otherwise `http://localhost:5000/uploads/images/<file>` |
| Auth | `Authorization: Bearer <token>` for REST, `io(url, { auth: { token } })` for sockets |
| Content type | JSON (`application/json`), except file uploads (`multipart/form-data`) |

Recommended frontend environment variables (Vite). **Unchanged from v1:**

```env
VITE_API_URL=http://localhost:5000/api
VITE_SOCKET_URL=http://localhost:5000
```

Cloudinary, Giphy and TURN keys live in the **backend** `.env` only. The frontend never sees them.

The backend allows the origin set in its `CLIENT_URL` setting (default `http://localhost:5173`).
If the frontend runs on another origin, the backend's `CLIENT_URL` must include it.

Always build image and media URLs with this helper (it handles both local paths and absolute URLs):

```js
export const assetUrl = (path) =>
  !path ? "" : /^https?:\/\//i.test(path) ? path : `${import.meta.env.VITE_SOCKET_URL}${path}`;
```

---

## 2. Conventions

### 2.1 Response envelope
Every REST response is JSON with this shape:

```json
// success
{ "success": true, "message": "optional human-readable text", "data": { ... } }

// failure
{ "success": false, "message": "Conversation not found", "errors": [ { "field": "email", "message": "..." } ] }
```

`errors` is present only for validation failures (HTTP 400). `field` is the input name (for example `phone`), so show each message next to that field.

### 2.2 Status codes

| Code | Meaning | Typical cause |
|---|---|---|
| 200 | OK | Read or update succeeded, or a duplicate message was returned |
| 201 | Created | Account, contact, group, conversation, message or status created |
| 206 | Partial content | Audio/video `Range` request (the browser does this when seeking) |
| 302 | Redirect | `/api/media/...` redirecting to a signed Cloudinary URL (browsers follow it automatically) |
| 400 | Bad request | Validation failed, malformed JSON, invalid id, invalid phone, group rule violated, calling in a group |
| 401 | Unauthenticated | Missing, invalid, or expired token. Log the user out and show the login screen. (A wrong password on the login form is also 401, so do not log out on a 401 from `/auth/login`.) |
| 403 | Forbidden | Authenticated, but not allowed (for example, a non-admin managing a group, or a disabled account) |
| 404 | Not found | Resource missing, or the user is not allowed to see it (intentionally the same response) |
| 409 | Conflict | Duplicate email, duplicate **phone number**, duplicate contact, user offline or busy on a call |
| 413 | Payload too large | File exceeds the size limit for its type |
| 415 | Unsupported media type | File type not allowed |
| 429 | Too many requests | Rate limit hit. Show a "slow down" message and retry later |
| 502 | Storage unavailable | Cloudinary could not be reached. Show "Try again later" and offer Retry |
| 503 | Not configured | GIF search without a Giphy key on the server. Hide the GIF button |
| 500 | Server error | Unexpected failure. Show a generic error |

### 2.3 Identifiers and dates
- All ids are 24-character hex strings (`"665f1c2b9a1e4b0012ab34cd"`). Treat them as opaque strings.
- All timestamps are ISO 8601 UTC strings (`"2026-12-08T10:15:30.123Z"`). Format them in the user's local time in the UI.
- Phone numbers are E.164 strings (`"+919876543210"`).

### 2.4 Enumerations

| Field | Values |
|---|---|
| `conversation.type` | `private`, `group` |
| `message.messageType` | `text`, `image`, `file`, `gif`, `audio`, `video`, `call` |
| `message.status` | `sent` (stored on server), `delivered` (recipient was online), `read` (all other participants read it) |
| `notification.type` | `message`, `group_message` |
| `user.role` | `user`, `admin` |
| `user.preferences.theme` | `light`, `dark`, `system` |
| `status.type` | `text`, `image`, `video` |
| `call.type` | `audio`, `video` |
| `call.status` | `ringing`, `active`, `ended`, `rejected`, `missed`, `cancelled` |

---

## 3. Data shapes

### 3.1 Self user (returned by login, register, /auth/me, profile update, preferences, privacy)
```json
{
  "id": "665f1c2b9a1e4b0012ab34cd",
  "name": "Amar",
  "email": "amar@example.com",
  "phone": "+919876543210",
  "profileImage": "https://res.cloudinary.com/demo/image/upload/chitchat/images/9f2c.jpg",
  "statusMessage": "Hey there! I am using ChitChat",
  "role": "user",
  "notificationPreferences": { "messages": true, "groupMessages": true },
  "privacy": { "showLastSeen": true },
  "preferences": { "theme": "system" },
  "createdAt": "2026-12-01T09:00:00.000Z",
  "updatedAt": "2026-12-05T11:20:00.000Z"
}
```

`profileImage` is an empty string when no picture is set; otherwise it is an absolute URL (Cloudinary) or a relative `/uploads/images/...` path. Always pass it through `assetUrl()`.
`phone` is an empty string for accounts created before phone numbers were required; ask those users to add one (section 6.9).

### 3.2 Public user (used in lists, search, participants, senders)
```json
{
  "id": "665f1c2b9a1e4b0012ab34ce",
  "name": "Rohan",
  "profileImage": "",
  "statusMessage": "Busy",
  "online": true,
  "lastSeen": null
}
```
`lastSeen` is `null` while `online` is `true`. It is also `null` when that user has turned off `privacy.showLastSeen`.
Public users never include email or phone.

### 3.3 Conversation
```json
{
  "id": "665f1c2b9a1e4b0012ab3500",
  "type": "private",
  "name": "Rohan",
  "description": "",
  "image": "",
  "participants": [ { "id": "...", "name": "Amar", "profileImage": "", "statusMessage": "", "online": true, "lastSeen": null } ],
  "otherUser": { "id": "...", "name": "Rohan", "profileImage": "", "statusMessage": "", "online": false, "lastSeen": "2026-12-08T10:00:00.000Z" },
  "admins": [],
  "createdBy": "665f1c2b9a1e4b0012ab34cd",
  "lastMessage": {
    "id": "665f1c2b9a1e4b0012ab3600",
    "content": "See you at 6",
    "messageType": "text",
    "senderId": "665f1c2b9a1e4b0012ab34cd",
    "status": "delivered",
    "createdAt": "2026-12-08T10:15:30.123Z"
  },
  "lastMessageAt": "2026-12-08T10:15:30.123Z",
  "unreadCount": 3,
  "createdAt": "2026-12-07T08:00:00.000Z",
  "updatedAt": "2026-12-08T10:15:30.200Z"
}
```

Display rules:
- **Private:** `name` and `image` come from the other person. `otherUser` is the same person. `description` is empty.
- **Group:** `name` is the group name, `description` the group description, `image` is the group picture, `admins` lists admin user ids, and `participants` lists all members.
- `unreadCount` is for the current user only.
- Sort the conversation list by `lastMessageAt` descending. The server already does this.
- `lastMessage.messageType` can be any message type. Preview text for the list:

```js
export const preview = (m) => ({
  image: "📷 Photo", gif: "GIF", audio: "🎤 Voice message", video: "🎥 Video", file: "📄 File",
}[m.messageType] ?? m.content);   // text and call use content (call content is already readable)
```

### 3.4 Message
```json
{
  "id": "665f1c2b9a1e4b0012ab3600",
  "conversationId": "665f1c2b9a1e4b0012ab3500",
  "sender": { "id": "...", "name": "Rohan", "profileImage": "", "statusMessage": "" },
  "messageType": "audio",
  "content": "",
  "media": {
    "url": "/api/media/665f1c2b9a1e4b0012ab3600",
    "name": "voice.webm",
    "size": 24512,
    "mimeType": "audio/webm",
    "duration": 7
  },
  "call": null,
  "status": "read",
  "deliveredTo": ["665f1c2b9a1e4b0012ab34cd"],
  "readBy": ["665f1c2b9a1e4b0012ab34cd"],
  "clientMessageId": "c8a1e0f0-2b1d-4a5e-9d4c-1f2e3a4b5c6d",
  "createdAt": "2026-12-08T10:15:30.123Z",
  "updatedAt": "2026-12-08T10:16:02.000Z"
}
```

What each type contains:

| `messageType` | `content` | `media` | `call` | How to render |
|---|---|---|---|---|
| `text` | the text | `null` | `null` | text bubble |
| `image` | caption or `""` | `{ url, name, size, mimeType }` | `null` | `<img>` (a `.gif` file sent as a photo is also `image`) |
| `file` | caption or `""` | `{ url, name, size, mimeType }` | `null` | file card + download link |
| `gif` | caption or `""` | `{ url, name, size: 0, mimeType: "image/gif", previewUrl }`. **`url` is absolute** (Giphy), no token needed | `null` | animated `<img>` |
| `audio` | caption or `""` | `{ url, name, size, mimeType, duration }` | `null` | audio player, `duration` in seconds |
| `video` | caption or `""` | `{ url, name, size, mimeType, duration }` | `null` | `<video controls>` |
| `call` | readable text, for example `Missed voice call` or `Video call (2:14)` | `null` | `{ callId, callType, status, duration }` | centered system row with call icon (red when missed) |

- `clientMessageId` is echoed back from what the client sent. Use it to match optimistic messages (see section 6.1).
- For media sent as a file (`image`, `file`, `audio`, `video`), the full URL is `assetUrl(media.url) + "?token=" + token`. `assetUrl` adds the server origin to `/api/media/...` and leaves absolute URLs (GIF) unchanged.
- `call.status` is one of `ended`, `rejected`, `missed`, `cancelled`. Call messages are created by the server, never by the client.

### 3.5 Contact
```json
{ "contactId": "665f1c2b9a1e4b0012ab3700", "user": { "id": "...", "name": "Rohan", "profileImage": "", "statusMessage": "", "online": true, "lastSeen": null }, "addedAt": "2026-12-06T10:00:00.000Z" }
```

### 3.6 Notification
```json
{
  "id": "665f1c2b9a1e4b0012ab3800",
  "conversationId": "665f1c2b9a1e4b0012ab3500",
  "messageId": "665f1c2b9a1e4b0012ab3600",
  "type": "message",
  "content": "Rohan: Sent a voice message",
  "isRead": false,
  "createdAt": "2026-12-08T10:15:30.123Z"
}
```
Notification text for new types: `Sent a photo`, `Sent a GIF`, `Sent a voice message`, `Sent a video`, `Sent a file`. Calls do not create bell notifications (the incoming-call screen covers that).

### 3.7 Status (story)
```json
{
  "id": "665f1c2b9a1e4b0012ab3900",
  "userId": "665f1c2b9a1e4b0012ab34cd",
  "type": "image",
  "content": "Sunset",
  "backgroundColor": null,
  "media": { "url": "/api/statuses/665f1c2b9a1e4b0012ab3900/media", "name": "p.jpg", "size": 100, "mimeType": "image/jpeg" },
  "viewed": false,
  "viewCount": null,
  "createdAt": "2026-12-09T00:21:55.619Z",
  "expiresAt": "2026-12-10T00:21:55.615Z"
}
```
- Text statuses: `media` is `null`, `backgroundColor` is a hex colour, `content` is the text.
- Video statuses also have `media.duration`.
- For **other people's** statuses: `viewed` is true/false and `viewCount` is `null`. For **your own**: `viewed` is `null` and `viewCount` is a number.
- Media URL: `assetUrl(media.url) + "?token=" + token`.

### 3.8 Call
```json
{
  "id": "665f1c2b9a1e4b0012ab3a00",
  "conversationId": "665f1c2b9a1e4b0012ab3500",
  "type": "video",
  "status": "active",
  "endReason": "",
  "caller": { "id": "...", "name": "Amar", "profileImage": "", "statusMessage": "" },
  "callee": { "id": "...", "name": "Rohan", "profileImage": "", "statusMessage": "" },
  "startedAt": "2026-12-09T00:21:55.750Z",
  "answeredAt": "2026-12-09T00:21:55.770Z",
  "endedAt": null,
  "duration": 0
}
```
`duration` is talk time in seconds (set when the call ends). Items in the history list also have `direction` (`outgoing` | `incoming`) and `missed` (boolean) from the viewer's point of view.

---

## 4. REST endpoints

Unless marked **Public**, every endpoint requires `Authorization: Bearer <token>`.

### 4.1 Health

| Method | Path | Notes |
|---|---|---|
| GET | `/health` | Public. Returns `{ status, database, onlineUsers, uptimeSeconds }`. Use it for a status indicator. |

### 4.2 Authentication

| Method | Path | Body | Success |
|---|---|---|---|
| POST | `/auth/register` | `{ name, email, phone, password }` (optional `countryCode`) | 201, `data.user` (self user). Public. |
| POST | `/auth/login` | `{ identifier, password }` (optional `countryCode`). `identifier` is an email or a phone number. `{ email, password }` still works | 200, `data.token` and `data.user`. Public. |
| GET | `/auth/me` | none | 200, `data.user`. Use it on app start to restore the session. |
| POST | `/auth/logout` | none | 200. Also invalidates the token and closes the user's sockets. Clear the stored token on the client regardless of the response. |

Validation rules:
- `name`: 2 to 50 characters.
- `email`: valid format, stored lowercase.
- `phone`: required, unique per account. Any common format is accepted and converted to E.164 (`+<country code><number>`):

| You send | Stored as |
|---|---|
| `"phone": "+91 98765-43210"` | `+919876543210` |
| `"phone": "09876543210", "countryCode": "+91"` | `+919876543210` |
| `"phone": "0044 7911 123456"` | `+447911123456` |

  A number with no `+` and no `countryCode` is rejected. Total length 8 to 15 digits.
- `password`: 8 to 100 characters.

Errors to show: `400` with `errors[].field === "phone"` (`Enter a valid phone number with country code, for example +919876543210`), `409` `An account with this phone number already exists`, `409` `An account with this email already exists`.

Login response:
```json
{ "success": true, "message": "Login successful", "data": { "token": "eyJhbGciOi...", "user": { "...": "self user" } } }
```
Wrong credentials: `401` `Invalid email, phone number or password`. Disabled account: `403`.

Token lifetime is 7 days by default. Expiry or revocation returns 401 on any protected call.

### 4.3 Users

| Method | Path | Body or query | Success |
|---|---|---|---|
| GET | `/users/search?q=ro` | `q`: 2 to 60 characters. Matches name and email, and phone numbers when `q` has 4 or more digits | `data.users`: public users, max 20, excludes the current user |
| GET | `/users/:userId` | none | `data.user`: public user with presence |
| GET | `/users/by-phone/:phone` | encode the `+` as `%2B` (or send digits plus `?countryCode=`) | `data.user`. 404 if nobody has this number, or it is yours |
| PUT | `/users/profile` | JSON `{ name?, statusMessage?, phone?, countryCode? }` **or** multipart with optional `image` file (plus the same text fields) | `data.user` (self user). `409` if `phone` belongs to another account |
| PUT | `/users/notification-preferences` | `{ messages?, groupMessages? }` (booleans) | `data.user` (self user) |
| PUT | `/users/preferences` | `{ theme: "light" \| "dark" \| "system" }` | `data.user` (self user) |
| PUT | `/users/privacy` | `{ showLastSeen: boolean }` | `data.user` (self user) |

Profile picture upload: send `multipart/form-data` with the file in a field named `image`. Only image types are accepted, and the size limit is 5 MB. Don't send empty strings for `name`; omit the field if it is unchanged. The old picture is deleted from storage automatically.

### 4.4 Contacts

| Method | Path | Body | Success |
|---|---|---|---|
| GET | `/contacts` | none | `data.contacts`: list of contacts with presence |
| POST | `/contacts` | `{ userId }` **or** `{ phone, countryCode? }` | 201, `data.contact`. 409 if already a contact. 404 if no such user |
| DELETE | `/contacts/:contactId` | none | 200. `contactId` is the **contact record id** from `GET /contacts`, not the user id. |
| POST | `/contacts/match` | `{ phones: [up to 500 numbers], countryCode? }` | `data.matches`: `[{ phone, isContact, user }]` for numbers that have an account. Numbers are not stored |

A web page cannot read a phone's address book. Offer "Add by phone number" (type or paste) and use `/contacts/match` for a pasted or imported list. Do not promise automatic address-book sync on the web.

### 4.5 Conversations

| Method | Path | Body or query | Success |
|---|---|---|---|
| GET | `/conversations` | none | `data.conversations`: sorted by latest activity, includes `unreadCount` |
| POST | `/conversations/private` | `{ userId }` **or** `{ phone, countryCode? }` | 201 when newly created, 200 when it already exists. `data.conversation`. |
| GET | `/conversations/:id` | none | `data.conversation`. 404 if not a participant. |
| PUT | `/conversations/:id/read` | none | Marks all messages in this conversation as read. `data.readCount`, `data.messageIds`. |

Private chats can be started with any active registered user. No contact entry is required.

### 4.6 Messages

| Method | Path | Body or query | Success |
|---|---|---|---|
| GET | `/conversations/:id/messages?limit=30&before=<messageId>` | `limit`: 1 to 100, default 30. `before`: optional message id cursor. | `data.messages` (oldest to newest), `data.hasMore`, `data.nextCursor` |
| POST | `/conversations/:id/messages` | **JSON** `{ content, clientMessageId? }` for text, or `{ messageType: "gif", gifUrl, gifPreviewUrl?, gifTitle?, content?, clientMessageId? }` for a GIF. **Multipart** with `file` plus optional `content`, `duration`, `clientMessageId` for photos, documents, voice messages and videos | 201 new, or 200 if `clientMessageId` was already stored. `data.message`, `data.duplicate` |
| GET | `/messages/:id` | none | `data.message` |
| PUT | `/messages/:id/read` | none | Marks this message and all earlier unread messages from others as read. |

How the server picks `messageType` for a multipart upload (you never send it):

| File | Becomes |
|---|---|
| `image/jpeg`, `png`, `gif`, `webp` | `image` |
| `audio/webm`, `ogg`, `mpeg`, `mp4`, `x-m4a`, `aac`, `wav` | `audio` (voice message) |
| `video/mp4`, `webm`, `quicktime` | `video` |
| PDF, TXT, DOC(X), XLS(X), PPT(X) | `file` |

`duration` (whole seconds) is only used for `audio` and `video`.

Loading history:
1. Open a conversation: call `GET /conversations/:id/messages`, which returns the latest 30 messages.
2. When the user scrolls to the top: call it again with `before=<nextCursor>`, and prepend the results.
3. Continue while `hasMore` is `true`.

Text limit: 4000 characters. A message needs text, a file, or a GIF.

### 4.7 Groups

| Method | Path | Body | Who can call | Success |
|---|---|---|---|---|
| POST | `/groups` | `{ name, description?, participantIds: [ids] }` | any user | 201, `data.conversation`. The creator becomes admin. |
| PUT | `/groups/:id` | JSON `{ name?, description? }` **or** multipart with `image` | admins | `data.conversation` |
| POST | `/groups/:id/members` | `{ userIds: [ids] }` | admins | `data.conversation`, `data.added` |
| DELETE | `/groups/:id/members/:userId` | none | admins (remove anyone) or the member themselves (leave) | 200 |
| PUT | `/groups/:id/admins/:userId` | none | admins | `data.conversation` |
| DELETE | `/groups/:id/admins/:userId` | none | admins | `data.conversation`. The last admin cannot be removed. |

Group rules:
- A group needs at least 2 members including the creator.
- When the last admin leaves, the server promotes the earliest remaining member.
- When the last member leaves, the group is deleted.
- Groups support text, photos, documents, voice messages, videos and GIFs. **Calls are one-to-one only.**
- `description` is up to 250 characters.

### 4.8 Media

| Method | Path | Notes |
|---|---|---|
| GET | `/media/:messageId` | Downloads or streams an attachment (photo, document, voice message, video). Only participants can access it. Accepts either the `Authorization` header or `?token=<jwt>`. Photos, audio and video play inline; documents download. Supports `Range` requests. May answer `302` to a signed Cloudinary URL, which browsers follow automatically |

Attachments are served only through this endpoint. The `media.url` field holds the path (for example `/api/media/<id>`). GIF messages are the exception (their `media.url` is an absolute Giphy link).

### 4.9 Notifications

| Method | Path | Query or body | Success |
|---|---|---|---|
| GET | `/notifications?unreadOnly=true&limit=50` | optional | `data.notifications`, `data.unreadCount` |
| PUT | `/notifications/:id/read` | none | `data.notification` |
| PUT | `/notifications/read-all` | none | `data.updated` |

The server keeps one unread notification per user per conversation and updates it with each new message.

### 4.10 GIF library

| Method | Path | Query | Success |
|---|---|---|---|
| GET | `/gifs/trending` | `limit` (1 to 50, default 24), `offset` | `data.gifs`, `data.pagination` |
| GET | `/gifs/search` | `q` (required, up to 60), `limit`, `offset` | `data.gifs`, `data.pagination` |

Each GIF: `{ id, title, url, previewUrl, width, height }`. Send a chosen one with the GIF message fields (section 8.3). `503` means the server has no Giphy key: hide the GIF button.

### 4.11 Status updates

| Method | Path | Body | Success |
|---|---|---|---|
| POST | `/statuses` | JSON `{ type: "text", content, backgroundColor? }` **or** multipart `file` (photo or video) + optional `content`, `duration`, `hiddenFrom` | 201, `data.status` |
| GET | `/statuses` | none | `data.feed` (grouped by person) |
| GET | `/statuses/mine` | none | `data.statuses` with view counts |
| POST | `/statuses/:id/view` | none | 200. Call once when first shown |
| GET | `/statuses/:id/viewers` | none | `data.viewers` (owner only, 403 otherwise) |
| DELETE | `/statuses/:id` | none | 200 (owner only) |
| GET | `/statuses/:id/media` | `?token=` allowed | The photo or video |

Details and UI: section 9.

### 4.12 Calls

| Method | Path | Query | Success |
|---|---|---|---|
| GET | `/calls/ice-servers` | none | `data.iceServers`, `data.ttlSeconds`, `data.hasTurn` |
| GET | `/calls` | `limit` (1 to 100, default 30), `before=<callId>` | `data.calls`, `data.hasMore`, `data.nextCursor` |

The live part of a call (ringing, signalling) runs over Socket.IO, see 5.2 and section 10.

### 4.13 Admin (optional)

| Method | Path | Notes |
|---|---|---|
| GET | `/admin/users?page=1&limit=20&q=` | Admin role required. Returns users with `online` and pagination. |
| PUT | `/admin/users/:userId/status` | Body `{ isActive: boolean }`. Disabling a user revokes their session immediately. |

Show the admin area only when `user.role === "admin"`.

---

## 5. Realtime (Socket.IO)

### 5.1 Connecting

```js
import { io } from "socket.io-client";

const socket = io(import.meta.env.VITE_SOCKET_URL, {
  auth: { token },            // the same JWT used for REST
  transports: ["websocket"],  // optional: skip the HTTP long-polling fallback
  reconnection: true,
  reconnectionDelay: 1000,
  reconnectionDelayMax: 10000,
});

socket.on("connect_error", (err) => {
  if (err.message === "UNAUTHORIZED") {
    // token is invalid or expired: log out, do not keep retrying
    socket.disconnect();
  }
});
```

On connect, the server automatically:
- joins the socket to the user's private room, so events reach every device the user has open;
- marks the user online, and notifies their conversation partners with `user_online`;
- if someone is calling you right now, sends `call:incoming` again (so a page reload while ringing still rings).

### 5.2 Client to server events

Events that accept an acknowledgement callback reply with:
```js
{ ok: true, ...data }                              // success
{ ok: false, error: { status: 404, message: "Conversation not found", code: "OFFLINE" } }   // code only on some call errors
```

| Event | Payload | Ack data | Notes |
|---|---|---|---|
| `send_message` | `{ conversationId, content, clientMessageId }` or for a GIF `{ conversationId, messageType: "gif", gifUrl, gifPreviewUrl, gifTitle, clientMessageId }` | `message`, `duplicate` | Same behaviour as the REST send endpoint. **Text and GIF only.** Photos, documents, voice and video are files: send them with REST |
| `join_conversation` | `{ conversationId }` | `conversationId` | Required before typing events are received for that conversation. Call it when a chat is opened. |
| `leave_conversation` | `{ conversationId }` | none | Call when a chat is closed. |
| `mark_read` | `{ conversationId, messageId? }` | `readCount`, `messageIds` | With `messageId`, marks messages up to that point. Without it, marks the whole conversation. |
| `typing` | `{ conversationId, isTyping }` | none (no ack) | Only works after `join_conversation`. Send `isTyping: true` when the user types and `false` after about 2 seconds of inactivity or on send. |
| `call:invite` | `{ conversationId, type: "audio" \| "video" }` | `call` | Caller starts a call (private chats only) |
| `call:accept` | `{ callId }` | `call` | Callee accepts |
| `call:reject` | `{ callId }` | `call` | Callee declines |
| `call:end` | `{ callId }` | `call` | Hang up. Before an answer: the caller cancels, the callee declines |
| `call:signal` | `{ callId, data }`. `data` is `{ type: "offer", sdp }`, `{ type: "answer", sdp }` or `{ type: "candidate", candidate }` | none | Relays WebRTC signalling to the other person |
| `call:media_state` | `{ callId, audio, video }` (booleans) | none | Mute and camera on/off, so the other side can show icons |
| `call:rejoin` | `{ callId }` | none | After a reload or socket reconnect during a call |

Example:
```js
socket.emit("send_message",
  { conversationId, content: text, clientMessageId: crypto.randomUUID() },
  (res) => {
    if (!res.ok) return showError(res.error.message);
    replaceOptimisticMessage(res.message);
  }
);
```

### 5.3 Server to client events

| Event | Payload | When it fires | What the UI should do |
|---|---|---|---|
| `new_message` | `message` (full message object) | Any message in one of the user's conversations, including the user's own messages sent from another device, and call log entries | Append it. If `clientMessageId` matches an optimistic message, replace that message. Ignore it if the id is already in the list. |
| `message_delivered` | `{ messageId, conversationId, deliveredTo: [userIds], status }` | A recipient was online when the message was sent | Update the ticks on the sender's message. |
| `message_read` | `{ conversationId, readerId, messageIds }` | Another participant read messages | Set `status` to `read` for those messages in your sender view. Update the read indicator for the reader. |
| `conversation_read` | `{ conversationId, unreadCount: 0 }` | This user read the conversation on another device | Set the badge to 0. |
| `unread_updated` | `{ conversationId, unreadCount }` | A new message arrived for this user (also a missed call) | Update the badge on that conversation in the list. |
| `notification` | `{ conversationId, messageId, type, content }` | A new message arrived and notifications are enabled | Show an in-app toast or browser notification. |
| `user_typing` | `{ conversationId, userId, isTyping }` | Another participant is typing in an open conversation | Show "typing…" for that user while `isTyping` is true. |
| `user_online` | `{ userId }` | A conversation partner comes online | Set green dot to online. |
| `user_offline` | `{ userId, lastSeen }` | A conversation partner goes offline | Set offline. Show "last seen" when `lastSeen` is not `null`. |
| `group_updated` | `{ conversationId, action, ...details }` | Any group change | Refetch the conversation with `GET /conversations/:id` or update the local state. `action` values: `created`, `updated`, `members_added`, `member_left`, `member_removed`, `admin_added`, `admin_removed`. |
| `removed_from_group` | `{ conversationId }` | The current user was removed or left | Remove the conversation from the list, and leave the chat view if it is open. |
| `status_posted` | `{ userId, statusId, type, createdAt }` | A connection posted a status | Refresh the status feed / show a ring |
| `status_viewed` | `{ statusId, viewer, viewedAt }` | Someone viewed **your** status | Update view count and viewer list |
| `status_deleted` | `{ userId, statusId }` | A connection deleted a status | Remove it from the feed; close the viewer if open |
| `call:incoming` | `{ call }` | Someone is calling you (all your open tabs and devices) | Show the incoming-call overlay and ringtone |
| `call:accepted` | `{ call }` | **Caller only**: the callee accepted | Create the WebRTC offer and send it with `call:signal` |
| `call:signal` | `{ callId, from, data }` | WebRTC offer, answer or ICE candidate from the other person | Feed it to your `RTCPeerConnection` |
| `call:media_state` | `{ callId, userId, audio, video }` | The other person muted or toggled camera | Show or hide the muted / camera-off icon |
| `call:handled` | `{ callId, by }` | One of your other devices accepted or declined | Stop ringing on this device |
| `call:ended` | `{ call, reason }` | The call is over for any reason | Stop tracks, close the peer connection, hide the call screen |
| `call:peer_reconnected` | `{ callId, userId }` | The other person's connection came back | Restart ICE |

### 5.4 Presence on connect
The server does not send a full presence list on connect. To show online status, use the `online` flags from the REST responses (contacts, conversations, search results). Then keep them current with `user_online` and `user_offline`.

---

## 6. Required frontend behaviour

### 6.1 Sending messages (no duplicates, no lost messages)
1. Create the message locally with `status: "pending"` and a fresh `clientMessageId` (`crypto.randomUUID()`). Show it immediately.
2. Send it with `send_message` (text and GIF) or `POST /conversations/:id/messages` (files, or if the socket is down).
3. On success, replace the local message with the server message. Match them by `clientMessageId`.
4. If there is no acknowledgement within about 10 seconds (30 seconds for file uploads), or the request fails, mark it failed and offer a **Retry** button. Retry with the **same** `clientMessageId`. The server returns the stored message instead of creating a duplicate.
5. When `new_message` arrives for a message you already have, ignore it.
6. For file messages, show an upload progress indicator (use `XMLHttpRequest` for upload progress; `fetch` cannot report it) and let the user cancel.

### 6.2 Reconnection and missed messages
- Socket.IO reconnects automatically. After every `connect` event (including reconnects), do the following:
  1. Re-emit `join_conversation` for the open chat.
  2. Fetch the open conversation's latest messages with `GET /conversations/:id/messages`, and merge them with the local list by `id`.
  3. Refresh the conversation list with `GET /conversations`.
  4. Refresh the status feed with `GET /statuses`.
  5. If a call is in progress, emit `call:rejoin` with its `callId`.
- Messages are stored before they are emitted, so a refetch always finds them.

### 6.3 Read receipts
- When a conversation is opened, or a new incoming message appears while it is open and the window is focused, call `mark_read` with the latest message id.
- Show ticks as follows: one grey tick for `sent`, two grey ticks for `delivered`, two blue ticks for `read`. Use `deliveredTo` and `readBy` arrays if you want per-recipient detail in groups.
- Call log rows (`messageType: "call"`) do not need ticks.

### 6.4 Unread badges
- Use `unreadCount` from `GET /conversations`.
- Keep it current with `unread_updated` and `conversation_read`.
- Opening a conversation sets it to 0 (the `mark_read` call does this).

### 6.5 Typing indicator
- Call `join_conversation` when a chat opens and `leave_conversation` when it closes.
- Throttle `typing` events to about one every 2 seconds while the user keeps typing.
- Clear the indicator for a user when `isTyping` is `false`, or after about 4 seconds without an update.

### 6.6 Session handling
- Store the token (localStorage is acceptable for this project; mention the trade-off in the report).
- On app start: call `GET /auth/me`. If it returns 401, clear the token and show login. If it succeeds, apply the saved theme (section 11).
- On any REST 401 (except from the login form): clear the token, disconnect the socket, and show login.
- Logout: call `POST /auth/logout`, disconnect the socket, and clear the token.

### 6.7 Errors and rate limits
- Show `message` from error responses as-is in toasts or inline errors. For 400 responses, show each item in `errors` next to its field.
- 429 on message sending: show "You are sending messages too quickly" and keep the draft.
- 429 on login/register: show "Too many attempts. Try again later."
- 413 / 415 on uploads: show the server `message` (it names the limit, for example `Videos must be 50 MB or smaller`).

### 6.8 Last seen and privacy
- Show "online" when `online` is `true`.
- Otherwise show "last seen <time>" when `lastSeen` is not `null`.
- `lastSeen` is `null` when that user disabled their last-seen privacy setting. Show nothing in that case (not "never").
- The user changes their own setting with `PUT /users/privacy`.

### 6.9 Phone number and login screens
- **Register:** fields name, email, phone (country-code dropdown + number), password. Send `phone` and `countryCode` separately, or join them as `+<code><number>`. Show `errors[].field === "phone"` and the 409 message under the phone field.
- **Login:** one field "Email or phone number" sent as `identifier`. Do not auto-logout on the 401 from this form; show the message.
- **Existing users without a phone** (`user.phone === ""`): show a one-time prompt or banner and save with `PUT /users/profile` `{ phone }`.
- **Profile page:** show the phone number (editable). Never display other people's phone numbers; the API does not return them.
- **Finding people:** search box (name, email, or digits of a phone number), plus "Add by phone number" in the contacts screen using `POST /contacts { phone }` and `POST /conversations/private { phone }`.

---

## 7. Media

### 7.1 Upload limits

| Kind | Allowed types | Max size | Where |
|---|---|---|---|
| Image | JPEG, PNG, GIF, WebP | 5 MB | Chat attachments, profile pictures, group pictures, statuses |
| Document | PDF, TXT, DOC, DOCX, XLS, XLSX, PPT, PPTX | 20 MB | Chat attachments only |
| Voice message | webm, ogg, mp3, m4a / mp4, aac, wav | 10 MB | Chat attachments |
| Video | mp4, webm, mov | 50 MB | Chat attachments, statuses |

The type is checked from both the MIME type and the file extension, so the file name must have the right extension (a recorded blob should be named `voice.webm`, `voice.m4a` or `voice.ogg`). Client-side checks are helpful for UX, but the server is the authority. Show the server's 413 or 415 message when rejected.

### 7.2 Sending an attachment
```js
const form = new FormData();
form.append("file", fileInput.files[0]);
if (caption) form.append("content", caption);
if (isAudioOrVideo) form.append("duration", String(seconds));
form.append("clientMessageId", crypto.randomUUID());

await fetch(`${API}/conversations/${conversationId}/messages`, {
  method: "POST",
  headers: { Authorization: `Bearer ${token}` }, // do NOT set Content-Type manually
  body: form,
});
```
Let the browser set the multipart `Content-Type` header, including the boundary.

### 7.3 Displaying media in a chat
Browsers can't send an `Authorization` header from `<img>`, `<audio>` or `<video>`, so use the `?token=` option:

```jsx
const src = `${assetUrl(message.media.url)}?token=${token}`;

{message.messageType === "image" && <img src={src} alt={message.media.name} />}
{message.messageType === "gif"   && <img src={assetUrl(message.media.url)} alt={message.media.name} />}   {/* absolute URL, no token */}
{message.messageType === "audio" && <audio controls preload="none" src={src} />}
{message.messageType === "video" && <video controls preload="metadata" playsInline src={src} />}
{message.messageType === "file"  && <a href={src} download={message.media.name}>{message.media.name}</a>}
```

Do not cache the `?token=` URL anywhere permanent; it contains the user's token.

### 7.4 Profile and group pictures
These are public files, so use them directly:
```jsx
<img src={assetUrl(user.profileImage) || defaultAvatar} />
```

---

## 8. Voice messages, video messages and GIFs

### 8.1 Voice messages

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

### 8.2 Video messages

Same as voice but `file` is a video and `messageType` becomes `video`. Allow it in the attachment picker (`accept="image/*,video/*,.pdf,..."`).

```js
form.append("file", videoFile);
form.append("duration", String(Math.round(videoElement.duration)));   // optional, read from a hidden <video> before upload
form.append("content", caption);                                       // optional
```

Show with `<video controls preload="metadata" playsInline src={assetUrl(m.media.url) + "?token=" + token} />`. Warn the user before uploading anything over 50 MB (check `file.size`).

### 8.3 GIFs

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

### 8.4 Call log entries in chat

After every call the server adds a message with `messageType: "call"` (this arrives through the normal `new_message` event and in history):

```json
{ "messageType": "call", "content": "Video call (0:01)", "media": null,
  "call": { "callId": "6b18...", "callType": "video", "status": "ended", "duration": 1 },
  "sender": { "id": "<the caller>", "name": "Amar" } }
```

`call.status` is one of `ended`, `rejected`, `missed`, `cancelled`. `content` is ready to display (`Missed voice call`, `Declined video call`, `Voice call (2:14)`). Render it as a centered system row with a phone/camera icon; make it red for missed calls. Add a "Call back" button if you like. It counts as unread for the callee only when missed.

---

---

## 9. Status updates (24-hour stories)

A status is a text card, a photo or a video that disappears after 24 hours.

**Who can see a status:** the owner's *connections*: people in the owner's contacts, people who have the owner in their contacts, and people the owner has a private chat with. The owner may also hide a status from specific people. Strangers cannot see it or load its media.

### 9.1 Endpoints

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

### 9.2 Shapes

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

### 9.3 Realtime events (server to client)

| Event | Payload | Do this |
|---|---|---|
| `status_posted` | `{ userId, statusId, type, createdAt }` | Re-fetch `GET /statuses` (or add a ring to that person) |
| `status_viewed` | `{ statusId, viewer: {id,name,...}, viewedAt }` | To the **owner**: increase the view count / viewer list live |
| `status_deleted` | `{ userId, statusId }` | Remove it from the feed; close the viewer if it is open |

### 9.4 UI to build

1. **Status tab** (or a row above the chat list): "My status" with a "+" button, then people with a coloured ring if `hasUnviewed`, grey ring if all viewed.
2. **Composer**: choose Text (type text, pick background colour) or Photo/Video (file picker, optional caption). Optionally "Hide from…" using the contacts list (`hiddenFrom`).
3. **Full-screen viewer**: progress bars at the top (one per status), tap right/left to move, hold to pause. Show 5 s per text/photo status and the video length for videos. **Call `POST /statuses/:id/view` once when a status is first shown** (the server de-duplicates).
4. **My status screen**: your statuses with eye icon and `viewCount`; tap to open the viewer list (`GET /statuses/:id/viewers`), delete button.
5. Clean up expired items on the client: hide anything with `expiresAt` in the past. The server also stops returning them and deletes the files.

---

---

## 10. Voice and video calls

### 10.1 What the backend does and does not do

- It **rings** the other person, **tracks** the call, **relays WebRTC signalling** and **records** history plus the chat entry.
- Audio and video go **directly between the two browsers** (WebRTC), never through this server.
- **One-to-one calls only.** Calling in a group chat returns `400 Calls are only available in private chats`.
- Calls ring **only while the callee has the app open** (their socket is connected). There is no push notification to a closed tab or phone. If the callee is offline the call is recorded as missed and they see it in chat later.
- Browsers require **HTTPS** for camera and microphone (except on `localhost`).
- For reliable calls on mobile data and strict Wi-Fi the backend needs a **TURN server** (see 10.7). STUN alone fails on a noticeable share of networks.

### 10.2 REST endpoints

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

### 10.3 Socket events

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

### 10.4 Call sequence (follow this order exactly)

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

### 10.5 Reference implementation (React hook, trimmed)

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

### 10.6 Screens to build

- **Call buttons** (phone, camera) in the header of **private** chats only. Disable while `phase !== "idle"`.
- **Outgoing screen**: avatar, name, "Calling…", cancel button (`hangUp`).
- **Incoming screen** (full-screen overlay on any page): avatar, name, "Voice call" or "Video call", Accept / Decline, ringtone. Use `call:incoming` so it shows wherever the user is.
- **Active screen**: remote video full size, small local preview, timer, mute, camera on/off (video calls), hang up, an icon when `peerMedia.audio === false`.
- **Calls tab** from `GET /calls`.
- Permission denied (`NotAllowedError`) or no device (`NotFoundError`): show a clear message and do not send the invite.

### 10.7 Reconnects and TURN

- If the socket reconnects while `phase` is `connecting` or `active`, emit `call:rejoin` `{ callId }`. The other side receives `call:peer_reconnected`; whoever is the caller should then restart ICE (`pc.restartIce()` and send a new offer with `iceRestart: true`). If the user does not reconnect within about 10 seconds the server ends the call (`reason: "disconnected"`).
- If a call connects on Wi-Fi but fails on mobile data or office networks, the backend has no TURN server. Ask the backend owner to set `TURN_URLS` (and credentials) in `.env`. `GET /calls/ice-servers` then includes them automatically and **your code does not change**.

---

---

## 11. Dark mode (saved preference)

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

---

## 12. Quick reference: sample REST calls

```js
const API = import.meta.env.VITE_API_URL;

async function api(path, { method = "GET", body, token } = {}) {
  const res = await fetch(`${API}${path}`, {
    method,
    headers: {
      ...(body && !(body instanceof FormData) ? { "Content-Type": "application/json" } : {}),
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
    },
    body: body instanceof FormData ? body : body ? JSON.stringify(body) : undefined,
  });
  const json = await res.json();
  if (!res.ok) throw Object.assign(new Error(json.message), { status: res.status, errors: json.errors });
  return json.data;
}

// Examples
await api("/auth/register", { method: "POST", body: { name, email, phone: "+919876543210", password } });
await api("/auth/login", { method: "POST", body: { identifier: emailOrPhone, password } });
await api("/conversations/private", { method: "POST", body: { phone: "+919876543210" }, token });
await api(`/conversations/${id}/messages?limit=30`, { token });
await api("/users/preferences", { method: "PUT", body: { theme: "dark" }, token });
await api("/statuses", { method: "POST", body: { type: "text", content: "Hi", backgroundColor: "#6A1B9A" }, token });
await api("/calls/ice-servers", { token });
```

---

## 13. Frontend build brief (paste this into an AI coding tool)

> Build (or update) a responsive React (Vite) single-page app called ChitChat, a WhatsApp-style messaging client, that talks to the backend described in `FRONTEND_API_GUIDE.md` (v2). Use `VITE_API_URL` and `VITE_SOCKET_URL` from the environment. Use `socket.io-client` for realtime, plain `fetch` for REST, and the browser's WebRTC APIs for calls. Always build media URLs with the `assetUrl()` helper.
>
> Pages and features:
> 1. **Register and login.** Register has name, email, phone (country-code dropdown + number) and password, with validation messages from the server's `errors` array (including the `phone` field and the 409 duplicate messages). Login has one "Email or phone number" field sent as `identifier`. Store the JWT, restore the session with `GET /auth/me`, apply the saved theme, and log out cleanly. Users with an empty `phone` are asked to add one.
> 2. **Main dashboard** with a left sidebar (search bar, conversation list sorted by latest activity, unread badges, online dots, last message preview and time using the `preview()` helper) and a right chat pane. Bottom or top tabs: **Chats**, **Status**, **Calls**.
> 3. **Contact search and contacts list** (search users with `GET /users/search` by name, email or phone digits; add with `POST /contacts` by `userId` or `phone`; remove with `DELETE /contacts/:contactId`; "find friends" from a pasted list with `POST /contacts/match`). Starting a private chat works with any user from search.
> 4. **Private chat** with message bubbles aligned left and right, timestamps, status ticks (sent, delivered, read), infinite scroll upward using `nextCursor`, a text input, a typing indicator, and these message types: text, photo, GIF, voice message, video, document, and call log rows. The composer has an emoji-free minimal set of buttons: attachment (photos, videos, documents), GIF picker (search + trending with "Powered by GIPHY"), microphone (record, cancel, send a voice message), and send. Header has voice-call and video-call buttons (private chats only).
> 5. **Group chat** creation (name, description, pick participants), group info panel showing members with admin badges, add and remove members (admins), leave group, promote or demote admins, and change the group name, description and picture (admins). Groups support all message types except calls.
> 6. **Status**: feed of contacts' statuses with rings (unviewed vs viewed), "My status" with an add button, a composer (text with background colour, photo, video, optional caption, optional "hide from"), a full-screen story viewer with progress bars (tap to move, hold to pause, calls `POST /statuses/:id/view`), and a "my status" screen with viewer lists and delete. Update live from `status_posted`, `status_viewed`, `status_deleted`.
> 7. **Calls**: incoming-call full-screen overlay with accept and decline and a ringtone, outgoing "Calling…" screen, active call screen (remote video, local preview, timer, mute, camera toggle, hang up, peer-muted icon), and a Calls tab built from `GET /calls` (direction, duration, missed in red, tap to call back). Implement with the signalling sequence in section 10.
> 8. **Profile and settings page** to edit name, status message, phone and profile picture, to toggle notification preferences, to toggle last-seen privacy (`PUT /users/privacy`), and to choose theme Light / Dark / System (`PUT /users/preferences`).
> 9. **Notifications panel** with unread count, mark one or all as read.
> 10. **Admin dashboard** (only for `role === "admin"`): user table with search, pagination, enable and disable buttons.
>
> Behaviour requirements (see section 6 of the guide):
> - Optimistic sending with `clientMessageId`, retry on failure without duplicates; upload progress for files.
> - Refetch missed data after every socket reconnect, and re-join an active call.
> - Mark messages as read when a chat is viewed.
> - Handle 401 by logging out (except on the login form). Show 429 rate-limit messages and the server's 413/415 upload messages.
> - Show media inline using `?token=` on `/api/media/...` URLs; GIF messages use their absolute URL without a token.
> - Always stop camera and microphone tracks when a call ends or fails.
>
> Design: clean, modern, mobile-first. Responsive down to 360px wide. **Light and dark themes** using CSS variables and a `data-theme` attribute, following the saved `preferences.theme` (and the OS setting when it is `system`). Accessible labels and keyboard support for sending messages (Enter to send, Shift+Enter for a new line). Use empty states and skeleton loaders. Keep components modular (api client, socket hook, call hook, state store, pages, components).

---

## 14. Migration from v1: what an existing frontend must change

Do these first; the existing screens break without them.

| # | Change | Where in this guide |
|---|---|---|
| 1 | Register: add the `phone` field (required, unique). Show `phone` validation and 409 messages | 4.2, 6.9 |
| 2 | Login: send `identifier` (email or phone). Do not log out on the 401 from the login form | 4.2, 6.6 |
| 3 | Replace every `SOCKET_URL + profileImage` / group `image` with `assetUrl(...)` (URLs can be absolute) | 1, 7.4 |
| 4 | Render the new message types `gif`, `audio`, `video`, `call` and update last-message previews | 3.3, 3.4 |
| 5 | Update the attachment picker and limits (audio 10 MB, video 50 MB) | 7.1 |
| 6 | For GIF messages use `media.url` as-is (absolute, no token). Voice and video messages use the same `?token=` rule as photos | 7.3 |
| 7 | Users with `phone === ""` need a way to add one | 6.9 |
| 8 | Show `conversation.description` in the group info panel | 3.3, 4.7 |
| 9 | Settings page: last-seen toggle now works (`PUT /users/privacy`); add theme selector | 4.3, 11 |
| 10 | After socket reconnect also refresh the status feed and rejoin an active call | 6.2 |

New feature checklist:

- [ ] Voice recorder and audio player (section 8.1)
- [ ] Video message picker and player (8.2)
- [ ] GIF picker with "Powered by GIPHY" (8.3)
- [ ] Call log rows in chat (8.4)
- [ ] Status: tab, composer, viewer, my status, 3 socket events (section 9)
- [ ] Calls: ringing overlay, outgoing, active screen, Calls tab, `useCall` hook, `call:*` events (section 10)
- [ ] Dark mode with saved preference (section 11)
- [ ] Contacts: add by phone, `/contacts/match`, search by phone digits (4.4, 6.9)

Manual tests before a demo:

- [ ] Two browsers (or a normal and a private window) with two accounts
- [ ] Voice and video call on the same Wi-Fi, then with one device on mobile data (needs TURN on the server for the second)
- [ ] Decline, cancel, no answer for 45 s, callee offline, callee busy
- [ ] Record a voice message in Chrome and in Safari (different formats, both accepted)
- [ ] Status posted by A is visible to B only after they are connected (contact or private chat)
- [ ] Refresh the page during ringing and during a call
- [ ] Switch theme and reload; log in on another browser and confirm the theme follows

Not included in the backend (do not build UI for it): calls in group chats, push notifications when the app is closed (calls only ring while the app is open), SMS verification of phone numbers, replies or reactions to statuses, Giphy-only search (Tenor links are accepted but there is no Tenor search).

---

## 15. v2.1 additions

Edit / delete messages, clear or delete chats, group voice & video calls, and the mobile call fixes are documented in **FRONTEND_UPDATE_V2_1.md**. Summary of new endpoints:

| Method | Path | Purpose |
|---|---|---|
| PUT | `/api/messages/:id` | edit own message `{content}` |
| DELETE | `/api/messages/:id?scope=me\|everyone` | delete message |
| POST | `/api/conversations/:id/clear` | clear chat for me |
| DELETE | `/api/conversations/:id` | delete private chat for me |
| GET | `/api/conversations/:id/call` | running group call or null |

New message fields: `edited`, `editedAt`, `deleted`, `deletedAt`, `call.isGroup`.
New socket events: `message_edited`, `message_deleted`, `conversation_cleared`, `gcall:*`.
