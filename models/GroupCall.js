const mongoose = require('mongoose');
const { transformDoc } = require('../utils/transform');

// A voice or video call inside a group chat (WebRTC mesh: every participant connects to every other).
//   ringing -> only the starter has joined; the other members are being rung
//   active  -> at least one more member joined
//   ended   -> finished after being answered
//   missed  -> nobody else joined
const groupCallSchema = new mongoose.Schema(
  {
    conversationId: { type: mongoose.Schema.Types.ObjectId, ref: 'Conversation', required: true },
    startedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
    type: { type: String, enum: ['audio', 'video'], required: true },
    status: { type: String, enum: ['ringing', 'active', 'ended', 'missed'], default: 'ringing' },
    endReason: { type: String, default: '' },
    participants: [
      {
        _id: false,
        userId: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
        joinedAt: Date,
        leftAt: { type: Date, default: null },
      },
    ],
    answeredAt: { type: Date, default: null },
    endedAt: { type: Date, default: null },
    duration: { type: Number, default: 0 },
    logged: { type: Boolean, default: false },
  },
  { timestamps: true, toJSON: { transform: transformDoc } }
);

groupCallSchema.index({ conversationId: 1, status: 1 });

module.exports = mongoose.model('GroupCall', groupCallSchema);
