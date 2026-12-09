const Conversation = require('../models/Conversation');
const AppError = require('../utils/AppError');
const { serializeConversation } = require('../utils/serializers');

const USER_FIELDS = 'name profileImage statusMessage lastSeen privacy';
const LAST_MESSAGE_FIELDS = 'content messageType senderId createdAt status';

// Returns the conversation only if the user is a participant. Non-participants get 404,
// so the API does not reveal whether a conversation exists.
async function getConversationForUser(conversationId, userId) {
  const conv = await Conversation.findOne({ _id: conversationId, participants: userId });
  if (!conv) throw new AppError(404, 'Conversation not found');
  return conv;
}

function withPopulate(query) {
  return query
    .populate('participants', USER_FIELDS)
    .populate('lastMessage', LAST_MESSAGE_FIELDS)
    .lean();
}

async function getConversationView(conversationId, viewerId) {
  const conv = await withPopulate(Conversation.findOne({ _id: conversationId, participants: viewerId }));
  if (!conv) throw new AppError(404, 'Conversation not found');
  return serializeConversation(conv, viewerId);
}

async function listConversationsForUser(userId) {
  const rows = await withPopulate(
    Conversation.find({ participants: userId }).sort({ lastMessageAt: -1, updatedAt: -1 })
  );
  return rows.map((c) => serializeConversation(c, userId));
}

module.exports = {
  getConversationForUser,
  getConversationView,
  listConversationsForUser,
  USER_FIELDS,
};
