const mongoose = require('mongoose');
const { transformDoc } = require('../utils/transform');

// A 24-hour status update ("story"): text on a coloured background, a photo, or a video.
const statusSchema = new mongoose.Schema(
  {
    userId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
    type: { type: String, enum: ['text', 'image', 'video'], required: true },
    content: { type: String, default: '', maxlength: 700 }, // the text, or a caption for media
    backgroundColor: { type: String, default: '#128C7E' },
    mediaName: { type: String, default: '' },
    mediaMimeType: { type: String, default: '' },
    mediaSize: { type: Number, default: 0 },
    mediaDuration: { type: Number, default: 0 },
    storage: {
      type: {
        provider: { type: String, enum: ['local', 'cloudinary'] },
        name: String,
        publicId: String,
        resourceType: String,
        format: String,
      },
      select: false,
      default: undefined,
    },
    // Users who must not see this status.
    hiddenFrom: [{ type: mongoose.Schema.Types.ObjectId, ref: 'User' }],
    viewers: [
      {
        _id: false,
        userId: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
        viewedAt: { type: Date, default: Date.now },
      },
    ],
    expiresAt: { type: Date, required: true },
  },
  { timestamps: { createdAt: true, updatedAt: false }, toJSON: { transform: transformDoc } }
);

statusSchema.index({ userId: 1, expiresAt: -1 });
statusSchema.index({ expiresAt: 1 });

module.exports = mongoose.model('Status', statusSchema);
