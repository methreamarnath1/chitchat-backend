const User = require('../models/User');
const AppError = require('../utils/AppError');
const emitter = require('../socket/emitter');
const presence = require('../services/presence');
const { escapeRegex } = require('../utils/text');

exports.listUsers = async (req, res) => {
  const { page, limit, q } = req.query;
  const filter = {};
  if (q) {
    const rx = new RegExp(escapeRegex(q), 'i');
    filter.$or = [{ name: rx }, { email: rx }];
  }

  const [users, total] = await Promise.all([
    User.find(filter)
      .select('name email role isActive lastSeen createdAt')
      .sort({ createdAt: -1 })
      .skip((page - 1) * limit)
      .limit(limit)
      .lean(),
    User.countDocuments(filter),
  ]);

  res.json({
    success: true,
    data: {
      users: users.map((u) => ({
        id: String(u._id),
        name: u.name,
        email: u.email,
        role: u.role,
        isActive: u.isActive,
        online: presence.isOnline(u._id),
        lastSeen: u.lastSeen,
        createdAt: u.createdAt,
      })),
      pagination: { page, limit, total, pages: Math.ceil(total / limit) },
    },
  });
};

// Disabling an account revokes its tokens and disconnects its open sockets.
exports.setStatus = async (req, res) => {
  const target = req.params.userId;
  if (target === String(req.user._id)) throw new AppError(400, 'You cannot change your own status');

  const isActive = req.body.isActive;
  const update = { $set: { isActive } };
  if (!isActive) update.$inc = { tokenVersion: 1 };

  // updateOne + findById keeps this working on every MongoDB-compatible server.
  const result = await User.updateOne({ _id: target }, update);
  if (!result.matchedCount) throw new AppError(404, 'User not found');
  const user = await User.findById(target).select('name isActive');
  if (!isActive) emitter.disconnectUser(target);

  res.json({
    success: true,
    message: isActive ? 'Account reactivated' : 'Account disabled',
    data: { user: { id: String(user._id), name: user.name, isActive: user.isActive } },
  });
};
