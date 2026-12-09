const User = require('../models/User');
const AppError = require('../utils/AppError');
const storage = require('../services/storage');
const { escapeRegex } = require('../utils/text');
const { normalizePhone } = require('../utils/phone');
const { presenceView, publicUser, selfUser } = require('../utils/serializers');
const { duplicateError } = require('./authController');

// updateOne + findById (instead of findOneAndUpdate) keeps this working on every MongoDB-compatible server.
async function updateUser(id, set) {
  await User.updateOne({ _id: id }, { $set: set }, { runValidators: true });
  return User.findById(id);
}

const PUBLIC_FIELDS = 'name profileImage statusMessage lastSeen privacy';

exports.search = async (req, res) => {
  const q = req.query.q;
  const rx = new RegExp(escapeRegex(q), 'i');
  const or = [{ name: rx }, { email: rx }];

  // Typing digits (or a +number) also searches phone numbers.
  const digits = q.replace(/[\s\-().+]/g, '');
  if (/^\d{4,}$/.test(digits)) or.push({ phone: new RegExp(escapeRegex(digits) + '$') });

  const users = await User.find({ _id: { $ne: req.user._id }, isActive: true, $or: or })
    .select(PUBLIC_FIELDS)
    .limit(20)
    .lean();

  res.json({ success: true, data: { users: users.map((u) => publicUser(u, presenceView(u))) } });
};

exports.getUser = async (req, res) => {
  const user = await User.findOne({ _id: req.params.userId, isActive: true }).select(PUBLIC_FIELDS).lean();
  if (!user) throw new AppError(404, 'User not found');
  res.json({ success: true, data: { user: publicUser(user, presenceView(user)) } });
};

// GET /users/by-phone/:phone  (use %2B for the + sign, or send the number without it plus ?countryCode=)
exports.getByPhone = async (req, res) => {
  const phone = normalizePhone(req.params.phone, req.query.countryCode);
  if (!phone) throw new AppError(400, 'Enter a valid phone number with country code');
  const user = await User.findOne({ phone, isActive: true }).select(PUBLIC_FIELDS).lean();
  if (!user || String(user._id) === String(req.user._id)) throw new AppError(404, 'No ChitChat user with this phone number');
  res.json({ success: true, data: { user: publicUser(user, presenceView(user)) } });
};

exports.updateProfile = async (req, res) => {
  const updates = {};
  if (req.body.name !== undefined) updates.name = req.body.name;
  if (req.body.statusMessage !== undefined) updates.statusMessage = req.body.statusMessage;
  if (req.body.phone !== undefined) updates.phone = req.body.phone;

  if (updates.phone && (await User.exists({ phone: updates.phone, _id: { $ne: req.user._id } }))) {
    throw new AppError(409, 'An account with this phone number already exists');
  }

  const previous = { url: req.user.profileImage, publicId: req.user.profileImagePublicId };
  if (req.file) {
    const saved = await storage.save(req.file, { folder: 'images', kind: 'image', access: 'public' });
    updates.profileImage = saved.url;
    updates.profileImagePublicId = saved.publicId;
  }

  let user;
  try {
    user = await updateUser(req.user._id, updates);
  } catch (err) {
    if (req.file) storage.removePublicImage(updates.profileImage, updates.profileImagePublicId);
    throw duplicateError(err);
  }
  if (req.file) storage.removePublicImage(previous.url, previous.publicId);

  res.json({ success: true, message: 'Profile updated', data: { user: selfUser(user) } });
};

exports.updateNotificationPreferences = async (req, res) => {
  const updates = {};
  if (req.body.messages !== undefined) updates['notificationPreferences.messages'] = req.body.messages;
  if (req.body.groupMessages !== undefined) updates['notificationPreferences.groupMessages'] = req.body.groupMessages;

  const user = await updateUser(req.user._id, updates);
  res.json({ success: true, message: 'Preferences updated', data: { user: selfUser(user) } });
};

// PUT /users/preferences  { theme: 'light' | 'dark' | 'system' }
exports.updatePreferences = async (req, res) => {
  const user = await updateUser(req.user._id, { 'preferences.theme': req.body.theme });
  res.json({ success: true, message: 'Preferences updated', data: { user: selfUser(user) } });
};

// PUT /users/privacy  { showLastSeen: boolean }
exports.updatePrivacy = async (req, res) => {
  const updates = {};
  if (req.body.showLastSeen !== undefined) updates['privacy.showLastSeen'] = req.body.showLastSeen;
  const user = await updateUser(req.user._id, updates);
  res.json({ success: true, message: 'Privacy updated', data: { user: selfUser(user) } });
};
