> **v2 update:** phone numbers, voice/video calls, voice and video messages, GIFs, statuses, Cloudinary and dark-mode preference were added after this guide was written. Read `FRONTEND_UPDATE_GUIDE.md` together with this file; it lists the breaking changes (register needs `phone`, new message types, image URLs may be absolute).

# ChitChat API & Realtime Guide (for frontend development)

This document describes everything a frontend needs to talk to the ChitChat backend:
REST endpoints, Socket.IO realtime events, data shapes, error handling, and the behaviour
the UI must implement. It is written so it can be handed to an AI coding tool or a developer
as the single source of truth for the client.

---

## 1. Quick start

| Item | Value (local development) |
|---|---|
| REST base URL | `http://localhost:5000/api` |
| Socket.IO URL | `http://localhost:5000` (same origin as the API) |
| Static images | `http://localhost:5000/uploads/images/<file>` |
| Auth | `Authorization: Bearer <token>` for REST, `io(url, { auth: { token } })` for sockets |
| Content type | JSON (`application/json`), except file uploads (`multipart/form-data`) |

Recommended frontend environment variables (Vite):

```env
VITE_API_URL=http://localhost:5000/api
VITE_SOCKET_URL=http://localhost:5000
```

The backend allows the origin set in its `CLIENT_URL` setting (default `http://localhost:5173`).
If the frontend runs on another origin, the backend's `CLIENT_URL` must include it.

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

`errors` is present only for validation failures (HTTP 400).

### 2.2 Status codes

| Code | Meaning | Typical cause |
|---|---|---|
| 200 | OK | Read or update succeeded, or a duplicate message was returned |
| 201 | Created | Account, contact, group, conversation, or message created |
| 400 | Bad request | Validation failed, malformed JSON, invalid id, group rule violated |
| 401 | Unauthenticated | Missing, invalid, or expired token. Log the user out and show the login screen |
| 403 | Forbidden | Authenticated, but not allowed (for example, a non-admin managing a group) |
| 404 | Not found | Resource missing, or the user is not a participant (intentionally the same response) |
| 409 | Conflict | Duplicate email, duplicate contact, or duplicate private conversation |
| 413 | Payload too large | File exceeds the size limit |
| 415 | Unsupported media type | File type not allowed |
| 429 | Too many requests | Rate limit hit. Show a "slow down" message and retry later |
| 500 | Server error | Unexpected failure. Show a generic error |

### 2.3 Identifiers and dates
- All ids are 24-character hex strings (`"665f1c2b9a1e4b0012ab34cd"`). Treat them as opaque strings.
- All timestamps are ISO 8601 UTC strings (`"2026-12-08T10:15:30.123Z"`). Format them in the user's local time in the UI.

### 2.4 Enumerations

| Field | Values |
|---|---|
| `conversation.type` | `private`, `group` |
| `message.messageType` | `text`, `image`, `file` |
| `message.status` | `sent` (stored on server), `delivered` (recipient was online), `read` (all other participants read it) |
| `notification.type` | `message`, `group_message` |
| `user.role` | `user`, `admin` |

---

## 3. Data shapes

### 3.1 Self user (returned by login, register, /auth/me, profile update)
```json
{
  "id": "665f1c2b9a1e4b0012ab34cd",
  "name": "Amar",
  "email": "amar@example.com",
  "profileImage": "/uploads/images/9f2c...jpg",
  "statusMessage": "Hey there! I am using ChitChat",
  "role": "user",
  "notificationPreferences": { "messages": true, "groupMessages": true },
  "privacy": { "showLastSeen": true },
  "createdAt": "2026-12-01T09:00:00.000Z",
  "updatedAt": "2026-12-05T11:20:00.000Z"
}
```

`profileImage` is an empty string when no picture is set. Relative paths must be prefixed with the server origin (`VITE_SOCKET_URL + profileImage`).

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

### 3.3 Conversation
```json
{
  "id": "665f1c2b9a1e4b0012ab3500",
  "type": "private",
  "name": "Rohan",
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
- **Private:** `name` and `image` come from the other person. `otherUser` is the same person.
- **Group:** `name` is the group name, `image` is the group picture, `admins` lists admin user ids, and `participants` lists all members.
- `unreadCount` is for the current user only.
- Sort the conversation list by `lastMessageAt` descending. The server already does this.

### 3.4 Message
```json
{
  "id": "665f1c2b9a1e4b0012ab3600",
  "conversationId": "665f1c2b9a1e4b0012ab3500",
  "sender": { "id": "...", "name": "Rohan", "profileImage": "", "statusMessage": "" },
  "messageType": "image",
  "content": "Look at this",
  "media": {
    "url": "/api/media/665f1c2b9a1e4b0012ab3600",
    "name": "beach.jpg",
    "size": 245120,
    "mimeType": "image/jpeg"
  },
  "status": "read",
  "deliveredTo": ["665f1c2b9a1e4b0012ab34cd"],
  "readBy": ["665f1c2b9a1e4b0012ab34cd"],
  "clientMessageId": "c8a1e0f0-2b1d-4a5e-9d4c-1f2e3a4b5c6d",
  "createdAt": "2026-12-08T10:15:30.123Z",
  "updatedAt": "2026-12-08T10:16:02.000Z"
}
```
- For `messageType: "text"`, `media` is `null`.
- `content` can be an empty string for media messages without a caption.
- `clientMessageId` is echoed back from what the client sent. Use it to match optimistic messages (see section 6.1).
- For media, `media.url` already starts with `/api`, so the full download URL is `VITE_SOCKET_URL + media.url`. See section 7.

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
  "content": "Rohan: See you at 6",
  "isRead": false,
  "createdAt": "2026-12-08T10:15:30.123Z"
}
```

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
| POST | `/auth/register` | `{ name, email, password }` | 201, `data.user` (self user). Public. |
| POST | `/auth/login` | `{ email, password }` | 200, `data.token` and `data.user`. Public. |
| GET | `/auth/me` | none | 200, `data.user`. Use it on app start to restore the session. |
| POST | `/auth/logout` | none | 200. Also invalidates the token. Clear the stored token on the client regardless of the response. |

Validation rules:
- `name`: 2 to 50 characters.
- `email`: valid format, stored lowercase.
- `password`: 8 to 100 characters.

Login response:
```json
{ "success": true, "message": "Login successful", "data": { "token": "eyJhbGciOi...", "user": { "...": "self user" } } }
```

Token lifetime is 7 days by default. Expiry or revocation returns 401 on any protected call.

### 4.3 Users

| Method | Path | Body or query | Success |
|---|---|---|---|
| GET | `/users/search?q=ro` | `q`: 2 to 60 characters | `data.users`: public users, max 20, excludes the current user |
| GET | `/users/:userId` | none | `data.user`: public user with presence |
| PUT | `/users/profile` | JSON `{ name?, statusMessage? }` **or** multipart with optional `image` file | `data.user` (self user) |
| PUT | `/users/notification-preferences` | `{ messages?, groupMessages? }` (booleans) | `data.user` (self user) |

Profile picture upload: send `multipart/form-data` with the file in a field named `image`. Only image types are accepted, and the size limit is 5 MB. Don't send empty strings for `name`; omit the field if it is unchanged.

### 4.4 Contacts

| Method | Path | Body | Success |
|---|---|---|---|
| GET | `/contacts` | none | `data.contacts`: list of contacts with presence |
| POST | `/contacts` | `{ userId }` | 201, `data.contact`. 409 if already a contact. |
| DELETE | `/contacts/:contactId` | none | 200. `contactId` is the **contact record id** from `GET /contacts`, not the user id. |

### 4.5 Conversations

| Method | Path | Body or query | Success |
|---|---|---|---|
| GET | `/conversations` | none | `data.conversations`: sorted by latest activity, includes `unreadCount` |
| POST | `/conversations/private` | `{ userId }` | 201 when newly created, 200 when it already exists. `data.conversation`. |
| GET | `/conversations/:id` | none | `data.conversation`. 404 if not a participant. |
| PUT | `/conversations/:id/read` | none | Marks all messages in this conversation as read. `data.readCount`, `data.messageIds`. |

Private chats can be started with any active registered user. No contact entry is required.

### 4.6 Messages

| Method | Path | Body or query | Success |
|---|---|---|---|
| GET | `/conversations/:id/messages?limit=30&before=<messageId>` | `limit`: 1 to 100, default 30. `before`: optional message id cursor. | `data.messages` (oldest to newest), `data.hasMore`, `data.nextCursor` |
| POST | `/conversations/:id/messages` | JSON `{ content, clientMessageId? }` **or** multipart with `file` plus optional `content` and `clientMessageId` | 201 new, or 200 if `clientMessageId` was already stored. `data.message`, `data.duplicate` |
| GET | `/messages/:id` | none | `data.message` |
| PUT | `/messages/:id/read` | none | Marks this message and all earlier unread messages from others as read. |

Loading history:
1. Open a conversation: call `GET /conversations/:id/messages`, which returns the latest 30 messages.
2. When the user scrolls to the top: call it again with `before=<nextCursor>`, and prepend the results.
3. Continue while `hasMore` is `true`.

Text limit: 4000 characters. A message needs text or a file.

### 4.7 Groups

| Method | Path | Body | Who can call | Success |
|---|---|---|---|---|
| POST | `/groups` | `{ name, participantIds: [ids] }` | any user | 201, `data.conversation`. The creator becomes admin. |
| PUT | `/groups/:id` | JSON `{ name? }` **or** multipart with `image` | admins | `data.conversation` |
| POST | `/groups/:id/members` | `{ userIds: [ids] }` | admins | `data.conversation`, `data.added` |
| DELETE | `/groups/:id/members/:userId` | none | admins (remove anyone) or the member themselves (leave) | 200 |
| PUT | `/groups/:id/admins/:userId` | none | admins | `data.conversation` |
| DELETE | `/groups/:id/admins/:userId` | none | admins | `data.conversation`. The last admin cannot be removed. |

Group rules:
- A group needs at least 2 members including the creator.
- When the last admin leaves, the server promotes the earliest remaining member.
- When the last member leaves, the group is deleted.

### 4.8 Media

| Method | Path | Notes |
|---|---|---|
| GET | `/media/:messageId` | Downloads an attachment. Only participants can access it. Accepts either the `Authorization` header or `?token=<jwt>`. |

Attachments are served only through this endpoint. The `media.url` field in a message holds the path (for example `/api/media/<id>`). Build the full URL as `VITE_SOCKET_URL + media.url`, because the value already begins with `/api`.

### 4.9 Notifications

| Method | Path | Query or body | Success |
|---|---|---|---|
| GET | `/notifications?unreadOnly=true&limit=50` | optional | `data.notifications`, `data.unreadCount` |
| PUT | `/notifications/:id/read` | none | `data.notification` |
| PUT | `/notifications/read-all` | none | `data.updated` |

The server keeps one unread notification per user per conversation and updates it with each new message.

### 4.10 Admin (optional)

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
- marks the user online, and notifies their conversation partners with `user_online`.

### 5.2 Client to server events

Events that accept an acknowledgement callback reply with:
```js
{ ok: true, ...data }                              // success
{ ok: false, error: { status: 404, message: "Conversation not found" } }
```

| Event | Payload | Ack data | Notes |
|---|---|---|---|
| `send_message` | `{ conversationId, content, clientMessageId }` | `message`, `duplicate` | Same behaviour as the REST send endpoint. Text only. Prefer this for chat input. |
| `join_conversation` | `{ conversationId }` | `conversationId` | Required before typing events are received for that conversation. Call it when a chat is opened. |
| `leave_conversation` | `{ conversationId }` | none | Call when a chat is closed. |
| `mark_read` | `{ conversationId, messageId? }` | `readCount`, `messageIds` | With `messageId`, marks messages up to that point. Without it, marks the whole conversation. |
| `typing` | `{ conversationId, isTyping }` | none (no ack) | Only works after `join_conversation`. Send `isTyping: true` when the user types and `false` after about 2 seconds of inactivity or on send. |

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
| `new_message` | `message` (full message object) | Any message in one of the user's conversations, including the user's own messages sent from another device | Append it. If `clientMessageId` matches an optimistic message, replace that message. Ignore it if the id is already in the list. |
| `message_delivered` | `{ messageId, conversationId, deliveredTo: [userIds], status }` | A recipient was online when the message was sent | Update the ticks on the sender's message. |
| `message_read` | `{ conversationId, readerId, messageIds }` | Another participant read messages | Set `status` to `read` for those messages in your sender view. Update the read indicator for the reader. |
| `conversation_read` | `{ conversationId, unreadCount: 0 }` | This user read the conversation on another device | Set the badge to 0. |
| `unread_updated` | `{ conversationId, unreadCount }` | A new message arrived for this user | Update the badge on that conversation in the list. |
| `notification` | `{ conversationId, messageId, type, content }` | A new message arrived and notifications are enabled | Show an in-app toast or browser notification. |
| `user_typing` | `{ conversationId, userId, isTyping }` | Another participant is typing in an open conversation | Show "typing…" for that user while `isTyping` is true. |
| `user_online` | `{ userId }` | A conversation partner comes online | Set green dot to online. |
| `user_offline` | `{ userId, lastSeen }` | A conversation partner goes offline | Set offline. Show "last seen" when `lastSeen` is not `null`. |
| `group_updated` | `{ conversationId, action, ...details }` | Any group change | Refetch the conversation with `GET /conversations/:id` or update the local state. `action` values: `created`, `updated`, `members_added`, `member_left`, `member_removed`, `admin_added`, `admin_removed`. |
| `removed_from_group` | `{ conversationId }` | The current user was removed or left | Remove the conversation from the list, and leave the chat view if it is open. |

### 5.4 Presence on connect
The server does not send a full presence list on connect. To show online status, use the `online` flags from the REST responses (contacts, conversations, search results). Then keep them current with `user_online` and `user_offline`.

---

## 6. Required frontend behaviour

### 6.1 Sending messages (no duplicates, no lost messages)
1. Create the message locally with `status: "pending"` and a fresh `clientMessageId` (`crypto.randomUUID()`). Show it immediately.
2. Send it with `send_message` (or `POST /conversations/:id/messages` if the socket is down).
3. On success, replace the local message with the server message. Match them by `clientMessageId`.
4. If there is no acknowledgement within about 10 seconds, or the request fails, mark it failed and offer a **Retry** button. Retry with the **same** `clientMessageId`. The server returns the stored message instead of creating a duplicate.
5. When `new_message` arrives for a message you already have, ignore it.

### 6.2 Reconnection and missed messages
- Socket.IO reconnects automatically. After every `connect` event (including reconnects), do the following:
  1. Re-emit `join_conversation` for the open chat.
  2. Fetch the open conversation's latest messages with `GET /conversations/:id/messages`, and merge them with the local list by `id`.
  3. Refresh the conversation list with `GET /conversations`.
- Messages are stored before they are emitted, so a refetch always finds them.

### 6.3 Read receipts
- When a conversation is opened, or a new incoming message appears while it is open and the window is focused, call `mark_read` with the latest message id.
- Show ticks as follows: one grey tick for `sent`, two grey ticks for `delivered`, two blue ticks for `read`. Use `deliveredTo` and `readBy` arrays if you want per-recipient detail in groups.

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
- On app start: call `GET /auth/me`. If it returns 401, clear the token and show login.
- On any REST 401: clear the token, disconnect the socket, and show login.
- Logout: call `POST /auth/logout`, disconnect the socket, and clear the token.

### 6.7 Errors and rate limits
- Show `message` from error responses as-is in toasts or inline errors. For 400 responses, show each item in `errors` next to its field.
- 429 on message sending: show "You are sending messages too quickly" and keep the draft.
- 429 on login/register: show "Too many attempts. Try again later."

### 6.8 Last seen and privacy
- Show "online" when `online` is `true`.
- Otherwise show "last seen <time>" when `lastSeen` is not `null`.
- `lastSeen` is `null` when that user disabled their last-seen privacy setting. Show nothing in that case (not "never").

---

## 7. Media

### 7.1 Upload limits

| Kind | Allowed types | Max size | Where |
|---|---|---|---|
| Image | JPEG, PNG, GIF, WebP | 5 MB | Chat attachments, profile pictures, group pictures |
| Document | PDF, TXT, DOC, DOCX, XLS, XLSX, PPT, PPTX | 20 MB | Chat attachments only |

The type is checked from both the MIME type and the file extension. Client-side checks are helpful for UX, but the server is the authority. Show the server's 413 or 415 message when rejected.

### 7.2 Sending an attachment
```js
const form = new FormData();
form.append("file", fileInput.files[0]);
if (caption) form.append("content", caption);
form.append("clientMessageId", crypto.randomUUID());

await fetch(`${API}/conversations/${conversationId}/messages`, {
  method: "POST",
  headers: { Authorization: `Bearer ${token}` }, // do NOT set Content-Type manually
  body: form,
});
```
Let the browser set the multipart `Content-Type` header, including the boundary.

### 7.3 Displaying an image in a chat
Browsers can't send an `Authorization` header from `<img src>`, so use the `?token=` option:

```jsx
<img src={`${SOCKET_URL}${message.media.url}?token=${token}`} alt={message.media.name} />
```

For documents, use a download link with the same pattern (`<a href="...?token=..." download>`).

### 7.4 Profile and group pictures
These are public static files, so use them directly:
```jsx
<img src={user.profileImage ? `${SOCKET_URL}${user.profileImage}` : defaultAvatar} />
```

---

## 8. Quick reference: sample REST calls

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
await api("/auth/login", { method: "POST", body: { email, password } });
await api("/conversations/private", { method: "POST", body: { userId }, token });
await api(`/conversations/${id}/messages?limit=30`, { token });
```

---

## 9. Frontend build brief (paste this into an AI coding tool)

> Build a responsive React (Vite) single-page app called ChitChat, a WhatsApp-style messaging client, that talks to the backend described in `FRONTEND_API_GUIDE.md`. Use `VITE_API_URL` and `VITE_SOCKET_URL` from the environment. Use `socket.io-client` for realtime and plain `fetch` for REST.
>
> Pages and features:
> 1. **Register and login** with validation messages from the server's `errors` array. Store the JWT, restore the session with `GET /auth/me`, and log out cleanly.
> 2. **Main dashboard** with a left sidebar (search bar, conversation list sorted by latest activity, unread badges, online dots, last message preview and time) and a right chat pane.
> 3. **Contact search and contacts list** (search users with `GET /users/search`, add with `POST /contacts`, remove with `DELETE /contacts/:contactId`). Starting a private chat works with any user from search.
> 4. **Private chat** with message bubbles aligned left and right, timestamps, status ticks (sent, delivered, read), infinite scroll upward using `nextCursor`, a text input, an attachment button (images and documents), and a typing indicator.
> 5. **Group chat** creation (name, pick participants), group info panel showing members with admin badges, add and remove members (admins), leave group, promote or demote admins, and change the group name and picture (admins).
> 6. **Profile page** to edit name, status message and profile picture, to toggle notification preferences, and to show last-seen privacy.
> 7. **Notifications panel** with unread count, mark one or all as read.
> 8. **Admin dashboard** (only for `role === "admin"`): user table with search, pagination, enable and disable buttons.
>
> Behaviour requirements (see section 6 of the guide):
> - Optimistic sending with `clientMessageId`, retry on failure without duplicates.
> - Refetch missed data after every socket reconnect.
> - Mark messages as read when a chat is viewed.
> - Handle 401 by logging out. Show 429 rate-limit messages.
> - Show images inline using `?token=` on media URLs.
>
> Design: clean, modern, mobile-first. Responsive down to 360px wide. Light and dark themes. Accessible labels and keyboard support for sending messages (Enter to send, Shift+Enter for a new line). Use empty states and skeleton loaders. Keep components modular (api client, socket hook, state store, pages, components).
