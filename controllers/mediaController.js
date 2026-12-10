const Message = require('../models/Message');
const Conversation = require('../models/Conversation');
const AppError = require('../utils/AppError');
const { deliver } = require('../services/mediaDelivery');

const INLINE_TYPES = ['image', 'audio', 'video'];

// Files are never public. Each download checks conversation membership first.
// Images, voice messages and videos play inline; documents download.
exports.download = async (req, res) => {
  const message = await Message.findById(req.params.messageId)
    .select('+storageName +storage conversationId messageType mediaName mediaMimeType deleted deletedFor')
    .lean();
  if (!message || message.deleted || (message.deletedFor || []).some((d) => String(d) === String(req.user._id)) || ['text', 'call', 'gif'].includes(message.messageType)) throw new AppError(404, 'Media not found');

  const allowed = await Conversation.exists({ _id: message.conversationId, participants: req.user._id });
  if (!allowed) throw new AppError(404, 'Media not found');

  return deliver(res, {
    storage: message.storage,
    legacyName: message.storageName,
    folder: 'messages',
    name: message.mediaName,
    mimeType: message.mediaMimeType,
    inline: INLINE_TYPES.includes(message.messageType),
  });
};
