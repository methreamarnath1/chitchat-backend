const User = require('../models/User');
const AppError = require('../utils/AppError');

// Accepts { userId } or { phone } (already normalised by the validator) and returns an active user's id.
async function resolveUserRef({ userId, phone }) {
  const user = userId
    ? await User.findOne({ _id: userId, isActive: true }).select('_id').lean()
    : await User.findOne({ phone, isActive: true }).select('_id').lean();
  if (!user) throw new AppError(404, 'User not found');
  return String(user._id);
}

module.exports = { resolveUserRef };
