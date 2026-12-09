const jwt = require('jsonwebtoken');
const config = require('../config');
const User = require('../models/User');
const AppError = require('./AppError');

// Tokens carry a tokenVersion; bumping it on logout or deactivation revokes them.
function signToken(user) {
  return jwt.sign({ sub: String(user._id), tv: user.tokenVersion }, config.jwt.secret, {
    expiresIn: config.jwt.expiresIn,
  });
}

async function authenticateToken(token) {
  if (!token) throw new AppError(401, 'Authentication required');

  let payload;
  try {
    payload = jwt.verify(token, config.jwt.secret);
  } catch (err) {
    throw new AppError(401, 'Invalid or expired token');
  }

  const user = await User.findById(payload.sub);
  if (!user || !user.isActive || user.tokenVersion !== payload.tv) {
    throw new AppError(401, 'Invalid or expired token');
  }
  return user;
}

module.exports = { signToken, authenticateToken };
