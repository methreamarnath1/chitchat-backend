const Status = require('../models/Status');
const User = require('../models/User');
const AppError = require('../utils/AppError');
const config = require('../config');
const emitter = require('../socket/emitter');
const storage = require('../services/storage');
const statusService = require('../services/statusService');
const { deliver } = require('../services/mediaDelivery');
const { kindOf, baseMime, LIMITS, LIMIT_MESSAGES } = require('../utils/files');
const { presenceView, publicUser, serializeStatus } = require('../utils/serializers');

const USER_FIELDS = 'name profileImage statusMessage lastSeen privacy';
const live = () => ({ expiresAt: { $gt: new Date() } });

// POST /statuses
//   JSON:      { type: 'text', content, backgroundColor? }
//   multipart: file (photo or video) + optional content (caption), duration (video seconds)
//   both:      hiddenFrom: [userIds] to hide this update from specific people
exports.create = async (req, res) => {
  const me = req.user._id;
  const { content, backgroundColor, duration, hiddenFrom = [] } = req.body;
  const file = req.file;

  if (await Status.countDocuments({ userId: me, ...live() }) >= config.status.maxPerUser) {
    throw new AppError(400, `You can have at most ${config.status.maxPerUser} active status updates`);
  }

  let type = 'text';
  if (file) type = kindOf(file.mimetype) === 'video' ? 'video' : 'image';
  if (type === 'text' && !content) throw new AppError(400, 'A text status needs some text');
  if (type === 'text' && content.length > config.status.maxTextLength) {
    throw new AppError(400, `Text status can be at most ${config.status.maxTextLength} characters`);
  }
  if (file && file.size > LIMITS()[type]) throw new AppError(413, LIMIT_MESSAGES[type]);

  const doc = {
    userId: me,
    type,
    content,
    expiresAt: new Date(Date.now() + config.status.ttlMs),
    hiddenFrom: [...new Set(hiddenFrom)].filter((id) => id !== String(me)),
  };
  if (type === 'text' && backgroundColor) doc.backgroundColor = backgroundColor;

  let stored = null;
  if (file) {
    stored = await storage.save(file, { folder: 'statuses', kind: type, access: 'private' });
    Object.assign(doc, {
      mediaName: file.originalname,
      mediaMimeType: baseMime(file.mimetype),
      mediaSize: file.size,
      mediaDuration: type === 'video' ? Math.round(Number(duration) || 0) : 0,
      storage: {
        provider: stored.provider,
        name: stored.name,
        publicId: stored.publicId,
        resourceType: stored.resourceType,
        format: stored.format,
      },
    });
  }

  let status;
  try {
    status = await Status.create(doc);
  } catch (err) {
    if (stored) storage.remove(stored, 'statuses');
    throw err;
  }

  const audience = await statusService.audienceFor(me, doc.hiddenFrom);
  emitter.toUsers(audience, 'status_posted', {
    userId: String(me),
    statusId: String(status._id),
    type,
    createdAt: status.createdAt,
  });

  res.status(201).json({
    success: true,
    message: 'Status posted',
    data: { status: serializeStatus(status.toObject(), me) },
  });
};

// GET /statuses  ->  the feed: one entry per person who has active updates, unseen ones first.
exports.feed = async (req, res) => {
  const me = String(req.user._id);
  const owners = await statusService.connectionsOf(me);

  const rows = owners.length
    ? await Status.find({ userId: { $in: owners }, hiddenFrom: { $ne: req.user._id }, ...live() })
        .sort({ createdAt: 1 })
        .lean()
    : [];

  const byUser = new Map();
  for (const st of rows) {
    const key = String(st.userId);
    if (!byUser.has(key)) byUser.set(key, []);
    byUser.get(key).push(serializeStatus(st, me));
  }

  const users = await User.find({ _id: { $in: [...byUser.keys()] }, isActive: true }).select(USER_FIELDS).lean();
  const items = users.map((u) => {
    const statuses = byUser.get(String(u._id));
    return {
      user: publicUser(u, presenceView(u)),
      statuses,
      hasUnviewed: statuses.some((s) => !s.viewed),
      latestAt: statuses[statuses.length - 1].createdAt,
    };
  });
  items.sort((a, b) => Number(b.hasUnviewed) - Number(a.hasUnviewed) || new Date(b.latestAt) - new Date(a.latestAt));

  res.json({ success: true, data: { feed: items } });
};

// GET /statuses/mine  ->  my active updates with view counts
exports.mine = async (req, res) => {
  const rows = await Status.find({ userId: req.user._id, ...live() }).sort({ createdAt: 1 }).lean();
  res.json({
    success: true,
    data: { statuses: rows.map((s) => serializeStatus(s, req.user._id)) },
  });
};

async function loadVisible(statusId, viewerId, { select = '' } = {}) {
  const st = await Status.findOne({ _id: statusId, ...live() }).select(select).lean();
  if (!st) throw new AppError(404, 'Status not found');
  const isOwner = String(st.userId) === String(viewerId);
  if (!isOwner) {
    const hidden = (st.hiddenFrom || []).some((h) => String(h) === String(viewerId));
    if (hidden || !(await statusService.areConnected(st.userId, viewerId))) throw new AppError(404, 'Status not found');
  }
  return { st, isOwner };
}

// POST /statuses/:id/view  ->  records that I watched it; the owner gets a live "status_viewed" event
exports.markViewed = async (req, res) => {
  const me = req.user._id;
  const { st, isOwner } = await loadVisible(req.params.id, me);
  if (!isOwner) {
    const result = await Status.updateOne(
      { _id: st._id, 'viewers.userId': { $ne: me } },
      { $push: { viewers: { userId: me, viewedAt: new Date() } } }
    );
    if (result.modifiedCount > 0) {
      emitter.toUser(String(st.userId), 'status_viewed', {
        statusId: String(st._id),
        viewer: publicUser(req.user),
        viewedAt: new Date(),
      });
    }
  }
  res.json({ success: true });
};

// GET /statuses/:id/viewers  (owner only)
exports.viewers = async (req, res) => {
  const { st, isOwner } = await loadVisible(req.params.id, req.user._id);
  if (!isOwner) throw new AppError(403, 'Only the owner can see who viewed a status');
  const ids = (st.viewers || []).map((v) => v.userId);
  const users = await User.find({ _id: { $in: ids } }).select(USER_FIELDS).lean();
  const byId = new Map(users.map((u) => [String(u._id), u]));
  const viewers = (st.viewers || [])
    .filter((v) => byId.has(String(v.userId)))
    .map((v) => ({ user: publicUser(byId.get(String(v.userId))), viewedAt: v.viewedAt }))
    .sort((a, b) => new Date(b.viewedAt) - new Date(a.viewedAt));
  res.json({ success: true, data: { viewers } });
};

// DELETE /statuses/:id  (owner only)
exports.remove = async (req, res) => {
  const st = await Status.findOneAndDelete({ _id: req.params.id, userId: req.user._id }).select('+storage').lean();
  if (!st) throw new AppError(404, 'Status not found');
  if (st.storage) storage.remove(st.storage, 'statuses');
  const audience = await statusService.audienceFor(req.user._id, st.hiddenFrom);
  emitter.toUsers(audience, 'status_deleted', { userId: String(req.user._id), statusId: String(st._id) });
  res.json({ success: true, message: 'Status deleted' });
};

// GET /statuses/:id/media  (same ?token= rule as chat media, so <img>/<video> tags work)
exports.media = async (req, res) => {
  const { st } = await loadVisible(req.params.id, req.user._id, { select: '+storage' });
  if (st.type === 'text') throw new AppError(404, 'Media not found');
  return deliver(res, {
    storage: st.storage,
    folder: 'statuses',
    name: st.mediaName,
    mimeType: st.mediaMimeType,
    inline: true,
  });
};
