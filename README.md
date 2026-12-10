# ChitChat Backend

Real-time messaging backend for ChitChat (a WhatsApp-style app), built from the ChitChat SRS.
Stack: Node.js, Express, MongoDB (Mongoose), Socket.IO, JWT, bcrypt, Cloudinary, WebRTC signalling.

## Features

- Registration, login, JWT sessions with logout that revokes tokens
- Profile management with profile pictures and notification preferences
- User search, contacts (add and remove)
- One-to-one and group conversations
- Real-time messages, typing indicators, presence (online and last seen)
- Delivery and read receipts, unread counters
- Message history with cursor-based pagination
- Image and document sharing with type and size validation, authorized downloads
- In-app notifications
- Group administration (admins, members, leave, rename, group picture)
- Optional admin endpoints (list users, disable accounts)
- **Unique phone number** per account (E.164), login with email or phone, find people and add contacts by phone
- **Cloudinary** storage for avatars, group pictures, chat media and statuses (local disk fallback for development)
- **Voice messages** and **video messages**
- **GIFs**: Giphy search proxy and GIF messages
- **Voice and video calls** (one-to-one): WebRTC signalling over Socket.IO, call history, "missed call" lines in chat, TURN support
- **Status updates**: 24-hour text, photo and video stories with viewers and hide-from lists
- Per-user **theme preference** (light, dark, system) and a last-seen privacy setting
- Rate limiting on auth and message sending, Helmet security headers, input validation on every endpoint

## Requirements

- Node.js 18 or newer
- MongoDB 6 or newer (local, or MongoDB Atlas)

## Setup

```bash
npm install
cp .env.example .env      # then edit the values
npm run dev               # development (auto-restart)
# or
npm start                 # production
```

Check it is running:

```bash
curl http://localhost:5000/api/health
```

### Environment variables

| Variable | Default | Purpose |
|---|---|---|
| `PORT` | `5000` | HTTP and Socket.IO port |
| `NODE_ENV` | `development` | Set to `production` to enforce a strong `JWT_SECRET` |
| `MONGO_URI` | `mongodb://127.0.0.1:27017/chitchat` | MongoDB connection string |
| `JWT_SECRET` | dev placeholder | Signing key, at least 32 characters in production |
| `JWT_EXPIRES_IN` | `7d` | Token lifetime |
| `CLIENT_URL` | `http://localhost:5173` | Allowed frontend origin(s), comma-separated |
| `UPLOAD_DIR` | `uploads` | Local upload folder (used only when Cloudinary is not configured) |
| `CLOUDINARY_CLOUD_NAME`, `CLOUDINARY_API_KEY`, `CLOUDINARY_API_SECRET` | empty | Enables Cloudinary storage. Or set the single `CLOUDINARY_URL` |
| `CLOUDINARY_FOLDER` | `chitchat` | Folder inside your Cloudinary account |
| `GIPHY_API_KEY` | empty | Enables GIF search (free key from developers.giphy.com) |
| `GIF_ALLOWED_HOSTS` | `giphy.com,tenor.com` | Hosts accepted as GIF sources |
| `STUN_URLS` | Google STUN | STUN servers for calls |
| `TURN_URLS`, `TURN_USERNAME`, `TURN_CREDENTIAL` | empty | TURN relay for calls (recommended in production). Or `TURN_SECRET` for coturn time-limited credentials |
| `CALL_RING_TIMEOUT_MS`, `CALL_DISCONNECT_GRACE_MS` | 45000, 10000 | Ring time and reconnect grace |
| `AUTH_RATE_LIMIT_MAX`, `MESSAGE_RATE_LIMIT_MAX` | 20, 60 | Rate limits per window |

### Cloudinary

Put your keys in `.env` and restart. Chat media and statuses are uploaded as private (`authenticated`) assets,
so they are not reachable by guessing a URL: `GET /api/media/:messageId` checks the caller is in the conversation,
then redirects to a signed Cloudinary URL. Avatars and group pictures are public assets. Replacing or deleting
an avatar, group picture or status also deletes the old file from Cloudinary.

## Testing

With the server running and `MONGO_URI` pointing at a test database:

```bash
npm run test:e2e
```

Set `API_ORIGIN` if the server is not on port 5000. The scripts:

| Command | Covers |
|---|---|
| `npm run test:e2e` | auth, contacts, messaging, realtime, pagination, media, notifications, groups, logout (64 checks) |
| `npm run test:advanced` | phone numbers, voice/video/GIF messages, themes, statuses, full call flow (96 checks) |
| `npm run test:cloudinary` | Cloudinary code path with a stubbed uploader (no account needed) |

The auth rate limit (20 per 15 minutes) can trip when you run several suites in a row. Start the server with
`AUTH_RATE_LIMIT_MAX=1000 MESSAGE_RATE_LIMIT_MAX=1000` for testing. For `test:advanced`, also set
`CALL_DISCONNECT_GRACE_MS=1500` so the disconnect check finishes quickly.

## Project structure

```
server.js              entry point: HTTP server, Socket.IO, graceful shutdown
app.js                 Express app: middleware, routes, error handling
config/                environment settings, MongoDB connection with retry
models/                Mongoose schemas (User, Contact, Conversation, Message, Notification, Status, Call)
routes/index.js        every REST route in one place
controllers/           request handlers, one file per domain
services/              shared logic: messaging, conversations, presence
socket/                Socket.IO auth, events, and the emitter used by REST code
middleware/            auth, validation, uploads, rate limits, error handler
validators/schemas.js  zod schemas for all input
utils/                 errors, serializers (response shapes), file helpers, logger
docs/FRONTEND_API_GUIDE.md   full API and realtime reference (v2)
docs/FRONTEND_UPDATE_GUIDE.md   short list of what changed in v2
docs/API_SAMPLES.md            real request/response pairs for every endpoint (regenerate with `npm run samples`)
docs/FRONTEND_API_GUIDE_WITH_SAMPLES.md   guide + samples in one file for AI coding tools
scripts/generate-samples.js    records the samples from a running server
scripts/e2e.js         end-to-end test
```

## API reference

See `docs/FRONTEND_API_GUIDE.md` for every endpoint, request and response shape, socket event, and the behaviour the frontend must implement.

## Security notes

- Passwords are hashed with bcrypt (12 rounds) and never returned by the API.
- Every protected route checks the JWT and that the account is active.
- Conversations, groups, and media are only accessible to participants. Non-participants get 404, so the API does not reveal whether a conversation exists.
- Group and membership changes are checked on the server for admin rights. Socket events are authenticated during the handshake, and room membership is verified before a client can join.
- Uploads are restricted by MIME type and extension, sized, and stored under random names. Chat attachments are never served as static files.
- Rate limits protect login, register, and message sending.
- Error responses never include stack traces.

## Deviations from the SRS and design decisions

| SRS | Implementation | Reason |
|---|---|---|
| bcrypt | `bcryptjs` (same algorithm, pure JavaScript) | Installs on every platform without native build tools |
| `POST /api/media/upload` plus a separate message call | Attachments are sent with the message (`POST /conversations/:id/messages`, multipart) | One request creates the stored file and its message, avoiding orphaned uploads |
| Media storage via Cloudinary or local storage | Local disk, behind `utils/files.js` and `middleware/upload.js` | Works without an account. Swap in Cloudinary there when deploying |
| Online presence | Tracked in memory per process (`services/presence.js`) | Correct for one server instance. See Scaling below |
| User sessions collection (optional) | Not stored. Multi-device is handled by counting live sockets per user | Avoids stale rows. The SRS marked this as optional |
| Private chat only with contacts | Private chat with any active registered user (FR-11) | Follows FR-11. Contacts remain a separate feature |
| 403 for non-participants | 404 for non-participants | Does not reveal that a conversation exists |
| "Delivered" status | Set when every recipient had a live connection at send time | Approximates delivery without a receipt from each device |
| Admin functions (optional) | Included, minimal: list users and enable or disable accounts | Covers SRS 2.3.3 |

## Scaling

The app runs as one process. To run several instances:
1. Add the Socket.IO Redis adapter (`@socket.io/redis-adapter`) so events reach sockets on other instances.
2. Move `services/presence.js` to Redis so presence is shared across instances.
3. Put uploads on shared storage such as Cloudinary or S3.

## Deployment

- Backend: Render or Railway. Set the environment variables above, and set `NODE_ENV=production` with a long random `JWT_SECRET`.
- Database: MongoDB Atlas. Put the connection string in `MONGO_URI`.
- Frontend: Vercel or Netlify. Set its `VITE_API_URL` and `VITE_SOCKET_URL` to the backend's HTTPS address, and add the frontend URL to `CLIENT_URL`.
- Uploads: local disk is not persistent on most free hosts. Use Cloudinary or a persistent volume for production.

## v2.1
Edit/delete messages, clear/delete chat, group calls, managed TURN. See `docs/FRONTEND_UPDATE_V2_1.md`. Tests: `npm run test:v21`.
