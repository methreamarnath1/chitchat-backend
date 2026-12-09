const Contact = require('../models/Contact');
const User = require('../models/User');
const AppError = require('../utils/AppError');
const { normalizePhone } = require('../utils/phone');
const { presenceView, publicUser } = require('../utils/serializers');
const { resolveUserRef } = require('../services/userLookup');

exports.list = async (req, res) => {
  const rows = await Contact.find({ userId: req.user._id })
    .populate('contactUserId', 'name profileImage statusMessage lastSeen privacy isActive')
    .sort({ createdAt: -1 })
    .lean();

  const contacts = rows
    .filter((c) => c.contactUserId && c.contactUserId.isActive)
    .map((c) => ({
      contactId: String(c._id),
      user: publicUser(c.contactUserId, presenceView(c.contactUserId)),
      addedAt: c.createdAt,
    }));

  res.json({ success: true, data: { contacts } });
};

// Body: { userId } or { phone, countryCode? }
exports.add = async (req, res) => {
  const me = String(req.user._id);
  const target = await resolveUserRef(req.body);
  if (target === me) throw new AppError(400, 'You cannot add yourself as a contact');
  if (await Contact.exists({ userId: me, contactUserId: target })) {
    throw new AppError(409, 'This user is already in your contacts');
  }

  const contact = await Contact.create({ userId: me, contactUserId: target });
  res.status(201).json({
    success: true,
    message: 'Contact added',
    data: { contact: { contactId: String(contact._id), userId: target, addedAt: contact.createdAt } },
  });
};

// :contactId is the contact record id returned by GET /api/contacts (not the user id).
exports.remove = async (req, res) => {
  const removed = await Contact.findOneAndDelete({ _id: req.params.contactId, userId: req.user._id });
  if (!removed) throw new AppError(404, 'Contact not found');
  res.json({ success: true, message: 'Contact removed' });
};

// Contact sync: send the phone numbers from the device address book, get back the ones
// that have a ChitChat account. Numbers are matched, never stored.
exports.match = async (req, res) => {
  const { phones, countryCode } = req.body;
  const normalized = [...new Set(phones.map((p) => normalizePhone(p, countryCode)).filter(Boolean))];

  const users = normalized.length
    ? await User.find({ phone: { $in: normalized }, isActive: true, _id: { $ne: req.user._id } })
        .select('name phone profileImage statusMessage lastSeen privacy')
        .lean()
    : [];
  const saved = new Set(
    (await Contact.find({ userId: req.user._id }).select('contactUserId').lean()).map((c) => String(c.contactUserId))
  );

  res.json({
    success: true,
    data: {
      matches: users.map((u) => ({
        phone: u.phone,
        isContact: saved.has(String(u._id)),
        user: publicUser(u, presenceView(u)),
      })),
    },
  });
};
