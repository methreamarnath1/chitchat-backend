const mongoose = require('mongoose');
const { transformDoc } = require('../utils/transform');

const messageSchema = new mongoose.Schema(
  {
    conversationId: { type: mongoose.Schema.Types.ObjectId, ref: 'Conversation', required: true },
    senderId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
    // image: photo | gif: GIF picked from a GIF library | audio: voice message | video | file: document
    // call: automatic entry written when a voice or video call ends
    messageType: { type: String, enum: ['text', 'image', 'file', 'gif', 'audio', 'video', 'call'], default: 'text' },
    content: { type: String, default: '', maxlength: 4000 },
    mediaUrl: { type: String, default: '' },
    mediaName: { type: String, default: '' },
    mediaSize: { type: Number, default: 0 },
    mediaMimeType: { type: String, default: '' },
    mediaDuration: { type: Number, default: 0 }, // seconds, audio and video
    mediaPreviewUrl: { type: String, default: '' }, // still frame for GIFs
    // Where the bytes live. Never sent to clients.
    storageName: { type: String, default: '', select: false }, // legacy local file name
    storage: {
      type: {
        provider: { type: String, enum: ['local', 'cloudinary', 'external'] },
        name: String,
        publicId: String,
        resourceType: String,
        format: String,
      },
      select: false,
      default: undefined,
    },
    call: {
      type: {
        callId: { type: mongoose.Schema.Types.ObjectId, ref: 'Call' },
        callType: { type: String, enum: ['audio', 'video'] },
        isGroup: Boolean,
        status: String,
        duration: Number,
      },
      default: undefined,
    },
    // Edit / delete state
    editedAt: { type: Date, default: null },
    deleted: { type: Boolean, default: false }, // "deleted for everyone" tombstone
    deletedAt: { type: Date, default: null },
    deletedFor: [{ type: mongoose.Schema.Types.ObjectId, ref: 'User' }], // "delete for me"
    status: { type: String, enum: ['sent', 'delivered', 'read'], default: 'sent' },
    deliveredTo: [{ type: mongoose.Schema.Types.ObjectId, ref: 'User' }],
    readBy: [{ type: mongoose.Schema.Types.ObjectId, ref: 'User' }],
    // Client-generated id used to prevent duplicates on retries.
    clientMessageId: { type: String, default: null, maxlength: 100 },
  },
  { timestamps: true, toJSON: { transform: transformDoc } }
);

messageSchema.index({ conversationId: 1, createdAt: -1, _id: -1 });
messageSchema.index(
  { senderId: 1, clientMessageId: 1 },
  { unique: true, partialFilterExpression: { clientMessageId: { $type: 'string' } } }
);

module.exports = mongoose.model('Message', messageSchema);
