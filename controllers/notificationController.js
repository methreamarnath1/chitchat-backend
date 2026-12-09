const Notification = require('../models/Notification');
const AppError = require('../utils/AppError');
const { serializeNotification } = require('../utils/serializers');

exports.list = async (req, res) => {
  const { unreadOnly, limit } = req.query;
  const filter = { userId: req.user._id };
  if (unreadOnly) filter.isRead = false;

  const [items, unreadCount] = await Promise.all([
    Notification.find(filter).sort({ createdAt: -1 }).limit(limit).lean(),
    Notification.countDocuments({ userId: req.user._id, isRead: false }),
  ]);

  res.json({
    success: true,
    data: { notifications: items.map(serializeNotification), unreadCount },
  });
};

exports.markRead = async (req, res) => {
  const updated = await Notification.findOneAndUpdate(
    { _id: req.params.id, userId: req.user._id },
    { $set: { isRead: true } },
    { new: true }
  ).lean();
  if (!updated) throw new AppError(404, 'Notification not found');
  res.json({ success: true, data: { notification: serializeNotification(updated) } });
};

exports.markAllRead = async (req, res) => {
  const result = await Notification.updateMany({ userId: req.user._id, isRead: false }, { $set: { isRead: true } });
  res.json({ success: true, data: { updated: result.modifiedCount } });
};
