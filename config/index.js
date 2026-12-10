require('dotenv').config();
const path = require('path');

const MB = 1024 * 1024;
const isProd = process.env.NODE_ENV === 'production';

if (isProd && (!process.env.JWT_SECRET || process.env.JWT_SECRET.length < 32)) {
  throw new Error('JWT_SECRET must be set to at least 32 characters in production');
}

const list = (v) =>
  String(v || '')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);

// Cloudinary is used when CLOUDINARY_URL, or all three CLOUDINARY_* values, are set.
// Otherwise files are stored on local disk (fine for development, not for most hosts).
const cloudinary = {
  cloudName: process.env.CLOUDINARY_CLOUD_NAME || '',
  apiKey: process.env.CLOUDINARY_API_KEY || '',
  apiSecret: process.env.CLOUDINARY_API_SECRET || '',
  url: process.env.CLOUDINARY_URL || '',
  folder: process.env.CLOUDINARY_FOLDER || 'chitchat',
};
cloudinary.enabled = Boolean(
  cloudinary.url || (cloudinary.cloudName && cloudinary.apiKey && cloudinary.apiSecret)
);

module.exports = {
  env: process.env.NODE_ENV || 'development',
  port: Number(process.env.PORT) || 5000,
  mongoUri: process.env.MONGO_URI || 'mongodb://127.0.0.1:27017/chitchat',
  jwt: {
    secret: process.env.JWT_SECRET || 'dev-only-secret-change-me',
    expiresIn: process.env.JWT_EXPIRES_IN || '7d',
  },
  clientUrls: (process.env.CLIENT_URL || 'http://localhost:5173')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean),
  uploadDir: path.resolve(process.env.UPLOAD_DIR || 'uploads'),
  cloudinary,
  upload: {
    maxDocumentBytes: 20 * MB,
    maxImageBytes: 5 * MB,
    maxAudioBytes: 10 * MB, // voice messages
    maxVideoBytes: 50 * MB, // video messages and video statuses
  },
  gif: {
    giphyApiKey: process.env.GIPHY_API_KEY || '',
    // Only these hosts (and their subdomains) are accepted as GIF sources in messages.
    allowedHosts: list(process.env.GIF_ALLOWED_HOSTS || 'giphy.com,tenor.com'),
  },
  calls: {
    ringTimeoutMs: Number(process.env.CALL_RING_TIMEOUT_MS) || 45 * 1000,
    // Mobile browsers drop the socket when the app is backgrounded or the network switches (Wi-Fi <-> 4G),
    // so the grace period is generous.
    disconnectGraceMs: Number(process.env.CALL_DISCONNECT_GRACE_MS) || 30 * 1000,
    groupMaxParticipants: Number(process.env.GROUP_CALL_MAX_PARTICIPANTS) || 6,
    groupAloneTimeoutMs: Number(process.env.GROUP_CALL_ALONE_TIMEOUT_MS) || 60 * 1000,
    stunUrls: list(process.env.STUN_URLS || 'stun:stun.l.google.com:19302,stun:stun1.l.google.com:19302'),
    turnUrls: list(process.env.TURN_URLS),
    turnUsername: process.env.TURN_USERNAME || '',
    turnCredential: process.env.TURN_CREDENTIAL || '',
    // Alternative to a fixed username/credential: coturn "use-auth-secret" (time-limited credentials).
    turnSecret: process.env.TURN_SECRET || '',
    // Managed TURN providers (optional): the server fetches short-lived credentials for the app.
    metered: { domain: process.env.METERED_DOMAIN || '', apiKey: process.env.METERED_API_KEY || '' },
    cloudflare: { keyId: process.env.CLOUDFLARE_TURN_KEY_ID || '', apiToken: process.env.CLOUDFLARE_TURN_API_TOKEN || '' },
    turnTtlSeconds: Number(process.env.TURN_TTL_SECONDS) || 3600,
  },
  messages: {
    // Minutes after sending during which the sender may edit / delete for everyone. 0 = no limit.
    editWindowMinutes: Number(process.env.EDIT_WINDOW_MINUTES ?? 15),
    deleteForEveryoneWindowMinutes: Number(process.env.DELETE_FOR_EVERYONE_WINDOW_MINUTES ?? 2880),
  },
  status: {
    ttlMs: 24 * 60 * 60 * 1000,
    maxTextLength: 700,
    maxPerUser: 30,
  },
  rateLimit: {
    authWindowMs: 15 * 60 * 1000,
    authMax: Number(process.env.AUTH_RATE_LIMIT_MAX) || 20,
    messageWindowMs: 60 * 1000,
    messageMax: Number(process.env.MESSAGE_RATE_LIMIT_MAX) || 60,
  },
  bcryptRounds: 12,
};
