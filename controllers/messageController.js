const Message = require('../models/Message');
const AppError = require('../utils/AppError');
const messageService = require('../services/messageService');

exports.list = async (req, res) => {
  const { before, limit } = req.query;
  const result = await messageService.listMessages({
    userId: req.user._id,
    conversationId: req.params.id,
    before,
    limit,
  });
  res.json({ success: true, data: result });
};

// Accepts JSON (text or GIF) or multipart/form-data (optional caption + "file": photo, document,
// voice message, or video; for voice and video also send "duration" in seconds).
exports.send = async (req, res) => {
  const result = await messageService.sendMessage({
    senderId: req.user._id,
    conversationId: req.params.id,
    content: req.body.content,
    clientMessageId: req.body.clientMessageId || null,
    file: req.file || null,
    messageType: req.body.messageType,
    gifUrl: req.body.gifUrl,
    gifPreviewUrl: req.body.gifPreviewUrl,
    gifTitle: req.body.gifTitle,
    duration: req.body.duration,
  });
  res.status(result.duplicate ? 200 : 201).json({ success: true, data: result });
};

exports.get = async (req, res) => {
  const message = await messageService.getMessage(req.params.id, req.user._id);
  res.json({ success: true, data: { message } });
};

// PUT /api/messages/:id/read marks this message and everything before it as read.
exports.markOneRead = async (req, res) => {
  const msg = await Message.findById(req.params.id).select('conversationId').lean();
  if (!msg) throw new AppError(404, 'Message not found');
  const data = await messageService.markConversationRead({
    userId: req.user._id,
    conversationId: msg.conversationId,
    upToMessageId: req.params.id,
  });
  res.json({ success: true, data });
};

exports.markConversationRead = async (req, res) => {
  const data = await messageService.markConversationRead({
    userId: req.user._id,
    conversationId: req.params.id,
  });
  res.json({ success: true, data });
};

exports.edit = async (req, res) => {
  const data = await messageService.editMessage({
    userId: req.user._id,
    messageId: req.params.id,
    content: req.body.content,
  });
  res.json({ success: true, data });
};

// DELETE /api/messages/:id?scope=me|everyone  (default: me)
exports.remove = async (req, res) => {
  const data = await messageService.deleteMessage({
    userId: req.user._id,
    messageId: req.params.id,
    scope: req.query.scope,
  });
  res.json({ success: true, data });
};

exports.clearChat = async (req, res) => {
  const data = await messageService.clearChat({ userId: req.user._id, conversationId: req.params.id });
  res.json({ success: true, data });
};

exports.deleteChat = async (req, res) => {
  const data = await messageService.clearChat({ userId: req.user._id, conversationId: req.params.id, remove: true });
  res.json({ success: true, data });
};
