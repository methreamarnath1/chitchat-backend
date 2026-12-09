const Conversation = require('../models/Conversation');
const AppError = require('../utils/AppError');
const { resolveUserRef } = require('../services/userLookup');
const { getConversationView, listConversationsForUser } = require('../services/conversationService');

exports.list = async (req, res) => {
  const conversations = await listConversationsForUser(req.user._id);
  res.json({ success: true, data: { conversations } });
};

exports.get = async (req, res) => {
  const conversation = await getConversationView(req.params.id, req.user._id);
  res.json({ success: true, data: { conversation } });
};

// Returns the existing private conversation with this user, or creates it (201).
exports.createPrivate = async (req, res) => {
  const me = String(req.user._id);
  const other = await resolveUserRef(req.body); // { userId } or { phone }
  if (other === me) throw new AppError(400, 'You cannot start a conversation with yourself');

  const privateKey = [me, other].sort().join(':');
  let conv = await Conversation.findOne({ privateKey }).select('_id').lean();
  let created = false;
  if (!conv) {
    conv = await Conversation.create({ type: 'private', participants: [me, other], privateKey, createdBy: me });
    created = true;
  }

  const conversation = await getConversationView(conv._id, me);
  res.status(created ? 201 : 200).json({ success: true, data: { conversation } });
};
