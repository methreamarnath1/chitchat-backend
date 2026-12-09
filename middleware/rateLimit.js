const rateLimit = require('express-rate-limit');
const config = require('../config');

const authLimiter = rateLimit({
  windowMs: config.rateLimit.authWindowMs,
  limit: config.rateLimit.authMax,
  standardHeaders: 'draft-7',
  legacyHeaders: false,
  message: { success: false, message: 'Too many attempts. Please try again later.' },
});

// Keyed by user id when authenticated, so one user cannot flood messages from many IPs.
const messageLimiter = rateLimit({
  windowMs: config.rateLimit.messageWindowMs,
  limit: config.rateLimit.messageMax,
  standardHeaders: 'draft-7',
  legacyHeaders: false,
  keyGenerator: (req) => (req.user ? String(req.user._id) : req.ip),
  message: { success: false, message: 'You are sending messages too quickly. Slow down.' },
});

module.exports = { authLimiter, messageLimiter };
