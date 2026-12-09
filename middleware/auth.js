const AppError = require('../utils/AppError');
const { authenticateToken } = require('../utils/auth');

// Reads "Authorization: Bearer <token>". Media URLs (used in <img> tags) may pass ?token= instead.
function authenticate({ allowQueryToken = false } = {}) {
  return async (req, res, next) => {
    try {
      const header = req.headers.authorization || '';
      let token = header.startsWith('Bearer ') ? header.slice(7).trim() : null;
      if (!token && allowQueryToken && typeof req.query.token === 'string') {
        token = req.query.token;
      }
      req.user = await authenticateToken(token);
      next();
    } catch (err) {
      next(err);
    }
  };
}

const requireAdmin = (req, res, next) =>
  req.user?.role === 'admin' ? next() : next(new AppError(403, 'Admin access required'));

module.exports = { authenticate, requireAdmin };
