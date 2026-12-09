const bcrypt = require('bcryptjs');
const User = require('../models/User');
const AppError = require('../utils/AppError');
const config = require('../config');
const { signToken } = require('../utils/auth');
const { normalizePhone } = require('../utils/phone');
const { selfUser } = require('../utils/serializers');
const emitter = require('../socket/emitter');

// Turns a MongoDB duplicate-key error into a clear 409.
function duplicateError(err) {
  if (err.code !== 11000) return err;
  if (err.keyPattern?.phone || /phone/.test(err.message)) {
    return new AppError(409, 'An account with this phone number already exists');
  }
  return new AppError(409, 'An account with this email already exists');
}

exports.duplicateError = duplicateError;

exports.register = async (req, res) => {
  const { name, email, phone, password } = req.body;
  if (await User.exists({ email })) throw new AppError(409, 'An account with this email already exists');
  if (await User.exists({ phone })) throw new AppError(409, 'An account with this phone number already exists');

  const hash = await bcrypt.hash(password, config.bcryptRounds);
  let user;
  try {
    user = await User.create({ name, email, phone, password: hash });
  } catch (err) {
    throw duplicateError(err); // two people registering the same number at the same moment
  }
  res.status(201).json({
    success: true,
    message: 'Registration successful',
    data: { user: selfUser(user) },
  });
};

// identifier is an email address or a phone number.
exports.login = async (req, res) => {
  const { password, countryCode } = req.body;
  const identifier = String(req.body.identifier || req.body.email).trim();

  let query;
  if (identifier.includes('@')) {
    query = { email: identifier.toLowerCase() };
  } else {
    const phone = normalizePhone(identifier, countryCode);
    query = phone ? { phone } : null;
  }

  const user = query ? await User.findOne(query).select('+password') : null;
  const valid = user && (await bcrypt.compare(password, user.password));
  if (!valid) throw new AppError(401, 'Invalid email, phone number or password');
  if (!user.isActive) throw new AppError(403, 'This account has been disabled');

  res.json({
    success: true,
    message: 'Login successful',
    data: { token: signToken(user), user: selfUser(user) },
  });
};

exports.me = async (req, res) => {
  res.json({ success: true, data: { user: selfUser(req.user) } });
};

// Stateless JWTs cannot be deleted server-side, so logout bumps tokenVersion, which
// invalidates every token issued before it, and disconnects open sockets.
exports.logout = async (req, res) => {
  await User.updateOne({ _id: req.user._id }, { $inc: { tokenVersion: 1 } });
  emitter.disconnectUser(String(req.user._id));
  res.json({ success: true, message: 'Logged out' });
};
