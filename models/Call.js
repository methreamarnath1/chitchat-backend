const mongoose = require('mongoose');
const { transformDoc } = require('../utils/transform');

// One voice or video call between two people in a private conversation.
//   ringing   -> callee is being rung
//   active    -> callee accepted, media is flowing
//   ended     -> finished after being answered
//   rejected  -> callee declined
//   missed    -> nobody answered, callee offline, or callee busy
//   cancelled -> caller hung up before it was answered
const callSchema = new mongoose.Schema(
  {
    conversationId: { type: mongoose.Schema.Types.ObjectId, ref: 'Conversation', required: true },
    callerId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
    calleeId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
    type: { type: String, enum: ['audio', 'video'], required: true },
    status: {
      type: String,
      enum: ['ringing', 'active', 'ended', 'rejected', 'missed', 'cancelled'],
      default: 'ringing',
    },
    endReason: { type: String, default: '' },
    answeredAt: { type: Date, default: null },
    endedAt: { type: Date, default: null },
    duration: { type: Number, default: 0 }, // seconds of talk time
    logged: { type: Boolean, default: false }, // chat log message already written
  },
  { timestamps: true, toJSON: { transform: transformDoc } }
);

callSchema.index({ callerId: 1, createdAt: -1 });
callSchema.index({ calleeId: 1, createdAt: -1 });
callSchema.index({ status: 1 });

module.exports = mongoose.model('Call', callSchema);
