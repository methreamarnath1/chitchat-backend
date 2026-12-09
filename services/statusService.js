const Contact = require('../models/Contact');
const Conversation = require('../models/Conversation');
const Status = require('../models/Status');
const storage = require('./storage');
const logger = require('../utils/logger');

// "Connections" of a user are the people who may see each other's statuses:
// anyone in their contacts, anyone who has them as a contact, and anyone they have a private chat with.
// The relation is symmetric, so the same list answers "who can see my status" and "whose status can I see".
async function connectionsOf(userId) {
  const [mine, theirs, chats] = await Promise.all([
    Contact.find({ userId }).select('contactUserId').lean(),
    Contact.find({ contactUserId: userId }).select('userId').lean(),
    Conversation.find({ type: 'private', participants: userId }).select('participants').lean(),
  ]);
  const ids = new Set([
    ...mine.map((c) => String(c.contactUserId)),
    ...theirs.map((c) => String(c.userId)),
    ...chats.flatMap((c) => c.participants.map(String)),
  ]);
  ids.delete(String(userId));
  return [...ids];
}

async function areConnected(a, b) {
  if (String(a) === String(b)) return true;
  const [contact, chat] = await Promise.all([
    Contact.exists({ $or: [{ userId: a, contactUserId: b }, { userId: b, contactUserId: a }] }),
    Conversation.exists({ type: 'private', participants: { $all: [a, b] } }),
  ]);
  return Boolean(contact || chat);
}

// Users who should be told about a new status: connections minus the people it is hidden from.
async function audienceFor(ownerId, hiddenFrom = []) {
  const hidden = new Set(hiddenFrom.map(String));
  return (await connectionsOf(ownerId)).filter((id) => !hidden.has(id));
}

// Deletes expired statuses and their stored media. Statuses are already invisible once expired
// (every query filters on expiresAt); this just frees the space.
async function purgeExpired() {
  const expired = await Status.find({ expiresAt: { $lte: new Date() } })
    .select('+storage')
    .limit(200)
    .lean();
  for (const st of expired) {
    if (st.storage) await storage.remove(st.storage, 'statuses');
  }
  if (expired.length) {
    await Status.deleteMany({ _id: { $in: expired.map((s) => s._id) } });
    logger.info(`Purged ${expired.length} expired status update(s)`);
  }
}

function startCleanup(intervalMs = 15 * 60 * 1000) {
  const run = () => purgeExpired().catch((e) => logger.error(`Status cleanup failed: ${e.message}`));
  const timer = setInterval(run, intervalMs);
  timer.unref();
  setTimeout(run, 5000).unref();
  return timer;
}

module.exports = { connectionsOf, areConnected, audienceFor, purgeExpired, startCleanup };
