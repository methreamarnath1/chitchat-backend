# ChitChat v2.1 — frontend update guide

New: edit message, delete (for me / for everyone), clear / delete chat, group voice & video calls, and mobile call fixes.
All v2 endpoints are unchanged. `Message` objects gained fields; call-log messages gained `call.isGroup`.

## 1. Why video calls failed on phones (do these on the frontend)
1. **HTTPS is mandatory.** `getUserMedia` (camera/mic) only works on `https://` or `localhost`. Opening `http://192.168.x.x:5173` on a phone silently fails. In dev use an HTTPS tunnel (Cloudflare Tunnel / ngrok) and add that origin to `CLIENT_URL` in the backend `.env`.
2. **TURN server.** Phones on mobile data (carrier NAT) usually cannot connect with STUN alone. Set `METERED_*` or `CLOUDFLARE_TURN_*` in `.env` (or `TURN_*`), and **always load ICE servers from `GET /api/calls/ice-servers` right before each call** and pass them to `new RTCPeerConnection({ iceServers })`. `hasTurn:false` in that response means mobile data will likely fail.
3. **Video element attributes** (iOS Safari): `<video autoPlay playsInline muted>` for the local preview, `<video autoPlay playsInline>` for remote. Start playback from a user tap.
4. **Constraints:** `getUserMedia({ audio: true, video: { facingMode: 'user', width: { ideal: 640 }, height: { ideal: 480 } } })`. Call it BEFORE sending `call:invite`/`call:accept`/`gcall:join`.
5. **Network switches / app backgrounding:** the socket drops. The server now waits 30 s (`CALL_DISCONNECT_GRACE_MS`). After reconnecting, emit `call:rejoin {callId}` (1:1) or `gcall:rejoin {callId}` (group), and on `call:peer_reconnected` / `gcall:peer_reconnected` call `pc.restartIce()` (the side that created the offer re-sends an offer with `{iceRestart:true}`).
6. Show `pc.connectionState === 'failed'` to the user and end the call.

## 2. Edit message
`PUT /api/messages/:id` body `{ "content": "new text" }` → `200 { data: { message } }`.
- Sender only (403 otherwise), within `EDIT_WINDOW_MINUTES` (default 15). Text messages and captions of media. 409 if deleted, 400 for call entries / empty text / unchanged.
- Message now has `edited: boolean`, `editedAt`. Show "edited".
- Socket event to all participants: `message_edited { conversationId, message }` → replace the message by id.

## 3. Delete message
`DELETE /api/messages/:id?scope=me|everyone` (default `me`) → `200 { data: { conversationId, messageId, scope, deletedBy, deletedAt } }`
- `me`: any participant, hides it only for you. Event `message_deleted` goes to your own other devices only.
- `everyone`: sender only, within `DELETE_FOR_EVERYONE_WINDOW_MINUTES` (default 2 days). Becomes a tombstone for everyone: `deleted:true`, `content:""`, `media:null`. Render "This message was deleted". Event `message_deleted {scope:'everyone'}` to all participants; replace/mark the message by id. Media is removed from storage.
- On `scope:'me'` events remove the message from the list; on `everyone` keep it as a tombstone.
- `conversation.lastMessage` now also has `deleted`.

## 4. Clear chat / delete chat (for me only)
- `POST /api/conversations/:id/clear` → hides all current messages for you; chat stays in the list, empty.
- `DELETE /api/conversations/:id` → also removes it from your list (**private chats only**; for groups use leave group → 400 otherwise). A new message from the other person brings the chat back, showing only new messages.
- Socket event to your devices: `conversation_cleared { conversationId, removed }`.
- Other people are never affected. "Delete the whole chat for everyone" is intentionally not provided; use delete-for-everyone per message.

## 5. Group calls (group chats only, mesh WebRTC, default max 6 people)
REST: `GET /api/conversations/:id/call` → `{ call }` or `{ call:null }` (show a "Join" banner when a call is running).

Client → server (all with ack `{ok, ...}` / `{ok:false,error:{status,message,code}}`):
| event | payload | notes |
|---|---|---|
| `gcall:start` | `{conversationId,type:'audio'|'video'}` | rings every other member. Error code `CALL_IN_PROGRESS` → join instead |
| `gcall:join` | `{callId}` | ack: `{call, participants:[userIds already in call]}`. Errors: `CALL_FULL`, 409 busy |
| `gcall:decline` | `{callId}` | only silences your own devices |
| `gcall:leave` | `{callId}` | call ends when everyone left; a lone person is dropped after 60 s |
| `gcall:signal` | `{callId,to,data}` | `data.type` = offer/answer/candidate, addressed to one participant |
| `gcall:media_state` | `{callId,audio,video}` | mute / camera icons |
| `gcall:rejoin` | `{callId}` | after reconnect |

Server → client: `gcall:incoming {call}`, `gcall:participant_joined {callId,userId}`, `gcall:participant_left {callId,userId,reason}`, `gcall:signal {callId,from,data}`, `gcall:media_state {callId,userId,audio,video}`, `gcall:peer_reconnected`, `gcall:handled {callId,by}` (stop ringing on other devices), `gcall:ended {call,reason}`.

**Mesh handshake:** the *newcomer* creates one `RTCPeerConnection` per user in the `participants` list from the join ack, creates an offer for each and sends it with `gcall:signal {to}`. Existing members create a peer connection when a `gcall:signal` offer arrives from someone new, and answer. Keep a `Map<userId, RTCPeerConnection>`; close the entry on `gcall:participant_left`. Render one `<video playsInline autoPlay>` per remote stream.

Call-log chat message: `messageType:'call'`, `call.isGroup:true`, content "Group video call (2:14)" or "Missed group voice call".
A user in a 1:1 or group call is "busy" for any other call.

## 6. New env vars
See `.env.example` (v2.1 section). Managed TURN (Metered / Cloudflare) is optional.
