const mongoose = require('mongoose');

const conversationSchema = new mongoose.Schema(
  {
    type: { type: String, enum: ['private', 'group'], required: true },
    participants: [{ type: mongoose.Schema.Types.ObjectId, ref: 'User' }],
    // Sorted "idA:idB" key that makes private conversations unique per pair.
    privateKey: { type: String, unique: true, sparse: true },
    groupName: { type: String, trim: true, maxlength: 60, default: '' },
    groupImage: { type: String, default: '' },
    groupImagePublicId: { type: String, default: '' },
    groupDescription: { type: String, trim: true, maxlength: 250, default: '' },
    admins: [{ type: mongoose.Schema.Types.ObjectId, ref: 'User' }],
    createdBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
    lastMessage: { type: mongoose.Schema.Types.ObjectId, ref: 'Message', default: null },
    lastMessageAt: { type: Date, default: null },
    // Per-user unread counter, keyed by user id.
    // Per-user "clear chat" time (messages before it are hidden for that user) and
    // per-user "delete chat" flag (hidden from that user's list until a new message arrives).
    clearedAt: { type: Map, of: Date, default: {} },
    hiddenFor: [{ type: mongoose.Schema.Types.ObjectId, ref: 'User' }],
    unreadCounts: { type: Map, of: Number, default: {} },
  },
  { timestamps: true }
);

conversationSchema.index({ participants: 1, lastMessageAt: -1 });

module.exports = mongoose.model('Conversation', conversationSchema);
