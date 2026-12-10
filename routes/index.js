const express = require('express');
const mongoose = require('mongoose');
const { authenticate, requireAdmin } = require('../middleware/auth');
const { validate } = require('../middleware/validate');
const { authLimiter, messageLimiter } = require('../middleware/rateLimit');
const { messageUpload, imageUpload, statusUpload } = require('../middleware/upload');
const schemas = require('../validators/schemas');
const presence = require('../services/presence');

const auth = require('../controllers/authController');
const users = require('../controllers/userController');
const contacts = require('../controllers/contactController');
const conversations = require('../controllers/conversationController');
const messages = require('../controllers/messageController');
const groups = require('../controllers/groupController');
const media = require('../controllers/mediaController');
const notifications = require('../controllers/notificationController');
const admin = require('../controllers/adminController');
const gifs = require('../controllers/gifController');
const statuses = require('../controllers/statusController');
const calls = require('../controllers/callController');

const router = express.Router();
const requireAuth = authenticate();
const requireMediaAuth = authenticate({ allowQueryToken: true });

router.get('/health', (req, res) =>
  res.json({
    success: true,
    status: 'ok',
    database: mongoose.connection.readyState === 1 ? 'connected' : 'disconnected',
    onlineUsers: presence.onlineCount(),
    uptimeSeconds: Math.round(process.uptime()),
  })
);

// Auth
router.post('/auth/register', authLimiter, validate(schemas.register), auth.register);
router.post('/auth/login', authLimiter, validate(schemas.login), auth.login);
router.get('/auth/me', requireAuth, auth.me);
router.post('/auth/logout', requireAuth, auth.logout);

// Users
router.get('/users/search', requireAuth, validate(schemas.userSearch, 'query'), users.search);
router.put('/users/profile', requireAuth, imageUpload, validate(schemas.profile), users.updateProfile);
router.put('/users/preferences', requireAuth, validate(schemas.preferences), users.updatePreferences);
router.put('/users/privacy', requireAuth, validate(schemas.privacy), users.updatePrivacy);
router.get('/users/by-phone/:phone', requireAuth, users.getByPhone);
router.put(
  '/users/notification-preferences',
  requireAuth,
  validate(schemas.notificationPreferences),
  users.updateNotificationPreferences
);
router.get('/users/:userId', requireAuth, users.getUser);

// Contacts
router.get('/contacts', requireAuth, contacts.list);
router.post('/contacts', requireAuth, validate(schemas.userRef), contacts.add);
router.post('/contacts/match', requireAuth, validate(schemas.contactMatch), contacts.match);
router.delete('/contacts/:contactId', requireAuth, contacts.remove);

// Conversations (private and group)
router.get('/conversations', requireAuth, conversations.list);
router.post('/conversations/private', requireAuth, validate(schemas.userRef), conversations.createPrivate);
router.get('/conversations/:id', requireAuth, conversations.get);
router.get('/conversations/:id/messages', requireAuth, validate(schemas.messagesQuery, 'query'), messages.list);
router.post(
  '/conversations/:id/messages',
  requireAuth,
  messageLimiter,
  messageUpload,
  validate(schemas.sendMessage),
  messages.send
);
router.put('/conversations/:id/read', requireAuth, messages.markConversationRead);
router.post('/conversations/:id/clear', requireAuth, messages.clearChat); // clear chat for me
router.delete('/conversations/:id', requireAuth, messages.deleteChat); // delete chat for me (private chats)

// Single messages
router.get('/messages/:id', requireAuth, messages.get);
router.put('/messages/:id/read', requireAuth, messages.markOneRead);
router.put('/messages/:id', requireAuth, validate(schemas.editMessage), messages.edit);
router.delete('/messages/:id', requireAuth, validate(schemas.deleteMessageQuery, 'query'), messages.remove);

// Groups
router.post('/groups', requireAuth, validate(schemas.createGroup), groups.create);
router.put('/groups/:id', requireAuth, imageUpload, validate(schemas.updateGroup), groups.update);
router.post('/groups/:id/members', requireAuth, validate(schemas.addMembers), groups.addMembers);
router.delete('/groups/:id/members/:userId', requireAuth, groups.removeMember);
router.put('/groups/:id/admins/:userId', requireAuth, groups.setAdmin);
router.delete('/groups/:id/admins/:userId', requireAuth, groups.removeAdmin);

// Media (authorized download; accepts ?token= for <img> tags)
router.get('/media/:messageId', requireMediaAuth, media.download);

// GIF library (Giphy proxy)
router.get('/gifs/trending', requireAuth, validate(schemas.gifTrending, 'query'), gifs.trending);
router.get('/gifs/search', requireAuth, validate(schemas.gifQuery, 'query'), gifs.search);

// Status updates (24-hour stories)
router.get('/statuses', requireAuth, statuses.feed);
router.get('/statuses/mine', requireAuth, statuses.mine);
router.post('/statuses', requireAuth, messageLimiter, statusUpload, validate(schemas.createStatus), statuses.create);
router.get('/statuses/:id/media', requireMediaAuth, statuses.media);
router.post('/statuses/:id/view', requireAuth, statuses.markViewed);
router.get('/statuses/:id/viewers', requireAuth, statuses.viewers);
router.delete('/statuses/:id', requireAuth, statuses.remove);

// Calls (the live part runs over Socket.IO; REST gives ICE servers and history)
router.get('/calls/ice-servers', requireAuth, calls.iceServers);
router.get('/conversations/:id/call', requireAuth, calls.activeGroupCall);
router.get('/calls', requireAuth, validate(schemas.callHistoryQuery, 'query'), calls.history);

// Notifications
router.get('/notifications', requireAuth, validate(schemas.notificationsQuery, 'query'), notifications.list);
router.put('/notifications/read-all', requireAuth, notifications.markAllRead);
router.put('/notifications/:id/read', requireAuth, notifications.markRead);

// Admin (optional extension)
router.get('/admin/users', requireAuth, requireAdmin, validate(schemas.adminUsersQuery, 'query'), admin.listUsers);
router.put(
  '/admin/users/:userId/status',
  requireAuth,
  requireAdmin,
  validate(schemas.adminStatus),
  admin.setStatus
);

module.exports = router;
