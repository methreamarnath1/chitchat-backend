const mongoose = require('mongoose');
const { transformDoc } = require('../utils/transform');

const userSchema = new mongoose.Schema(
  {
    name: { type: String, required: true, trim: true, minlength: 2, maxlength: 50 },
    email: { type: String, required: true, unique: true, lowercase: true, trim: true, maxlength: 120 },
    // E.164 ("+919876543210"). Unique, so one phone number can only own one account.
    // Sparse so accounts created before phone numbers were required still load.
    phone: { type: String, unique: true, sparse: true, trim: true, maxlength: 20 },
    password: { type: String, required: true, select: false },
    profileImage: { type: String, default: '' },
    profileImagePublicId: { type: String, default: '' },
    statusMessage: { type: String, default: 'Hey there! I am using ChitChat', maxlength: 140 },
    role: { type: String, enum: ['user', 'admin'], default: 'user' },
    isActive: { type: Boolean, default: true },
    lastSeen: { type: Date, default: null },
    tokenVersion: { type: Number, default: 0 },
    notificationPreferences: {
      messages: { type: Boolean, default: true },
      groupMessages: { type: Boolean, default: true },
    },
    privacy: {
      showLastSeen: { type: Boolean, default: true },
    },
    // Saved on the server so the theme follows the user to every device.
    preferences: {
      theme: { type: String, enum: ['light', 'dark', 'system'], default: 'system' },
    },
  },
  { timestamps: true, toJSON: { transform: transformDoc } }
);

module.exports = mongoose.model('User', userSchema);
