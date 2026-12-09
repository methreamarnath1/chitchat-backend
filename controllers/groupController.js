const Conversation = require('../models/Conversation');
const User = require('../models/User');
const AppError = require('../utils/AppError');
const emitter = require('../socket/emitter');
const storage = require('../services/storage');
const { getConversationView } = require('../services/conversationService');

const isAdmin = (conv, userId) => conv.admins.some((a) => String(a) === String(userId));

// Loads a group the user belongs to. adminOnly additionally requires admin rights.
async function loadGroup(id, userId, { adminOnly = false } = {}) {
  const conv = await Conversation.findOne({ _id: id, participants: userId });
  if (!conv) throw new AppError(404, 'Group not found');
  if (conv.type !== 'group') throw new AppError(400, 'This conversation is not a group');
  if (adminOnly && !isAdmin(conv, userId)) {
    throw new AppError(403, 'Only group admins can perform this action');
  }
  return conv;
}

// Group events go to every current participant, by user room.
const notifyGroup = (conv, payload) =>
  emitter.toUsers(conv.participants.map(String), 'group_updated', {
    conversationId: String(conv._id),
    ...payload,
  });

exports.create = async (req, res) => {
  const me = String(req.user._id);
  const ids = [...new Set([me, ...req.body.participantIds.map(String)])];
  if (ids.length < 2) throw new AppError(400, 'Add at least one other participant');

  const valid = await User.countDocuments({ _id: { $in: ids }, isActive: true });
  if (valid !== ids.length) throw new AppError(400, 'One or more participants do not exist or are inactive');

  const conv = await Conversation.create({
    type: 'group',
    groupName: req.body.name,
    groupDescription: req.body.description || '',
    participants: ids,
    admins: [me],
    createdBy: me,
  });
  notifyGroup(conv, { action: 'created' });

  const conversation = await getConversationView(conv._id, me);
  res.status(201).json({ success: true, message: 'Group created', data: { conversation } });
};

// Name and/or image (multipart field "image"). Admins only.
exports.update = async (req, res) => {
  const conv = await loadGroup(req.params.id, req.user._id, { adminOnly: true });
  const changes = {};

  if (req.body.name) {
    conv.groupName = req.body.name;
    changes.name = req.body.name;
  }
  if (req.body.description !== undefined) {
    conv.groupDescription = req.body.description;
    changes.description = req.body.description;
  }
  let previousImage = null;
  if (req.file) {
    previousImage = { url: conv.groupImage, publicId: conv.groupImagePublicId };
    const saved = await storage.save(req.file, { folder: 'images', kind: 'image', access: 'public' });
    conv.groupImage = saved.url;
    conv.groupImagePublicId = saved.publicId;
    changes.image = conv.groupImage;
  }

  await conv.save();
  if (previousImage) storage.removePublicImage(previousImage.url, previousImage.publicId);
  notifyGroup(conv, { action: 'updated', changes });

  const conversation = await getConversationView(conv._id, req.user._id);
  res.json({ success: true, message: 'Group updated', data: { conversation } });
};

exports.addMembers = async (req, res) => {
  const me = req.user._id;
  const conv = await loadGroup(req.params.id, me, { adminOnly: true });

  const existing = new Set(conv.participants.map(String));
  const newIds = [...new Set(req.body.userIds.map(String))].filter((id) => !existing.has(id));

  if (newIds.length) {
    const valid = await User.countDocuments({ _id: { $in: newIds }, isActive: true });
    if (valid !== newIds.length) throw new AppError(400, 'One or more users do not exist or are inactive');
    conv.participants.push(...newIds);
    await conv.save();
    notifyGroup(conv, { action: 'members_added', userIds: newIds });
  }

  const conversation = await getConversationView(conv._id, me);
  res.json({
    success: true,
    message: newIds.length ? 'Members added' : 'No new members to add',
    data: { conversation, added: newIds },
  });
};

// Admins can remove anyone. A member can remove only themselves (leave the group).
exports.removeMember = async (req, res) => {
  const me = String(req.user._id);
  const target = req.params.userId;
  const conv = await loadGroup(req.params.id, me);

  if (target !== me && !isAdmin(conv, me)) {
    throw new AppError(403, 'Only group admins can remove other members');
  }
  if (!conv.participants.some((p) => String(p) === target)) {
    throw new AppError(404, 'User is not a member of this group');
  }

  const remaining = conv.participants.map(String).filter((p) => p !== target);

  if (!remaining.length) {
    await Conversation.deleteOne({ _id: conv._id });
    return res.json({ success: true, message: 'Group deleted because it has no members left' });
  }

  let admins = conv.admins.map(String).filter((a) => a !== target);
  if (!admins.length) admins = [remaining[0]]; // keep at least one admin

  conv.participants = remaining;
  conv.admins = admins;
  conv.unreadCounts?.delete(target);
  await conv.save();

  notifyGroup(conv, { action: target === me ? 'member_left' : 'member_removed', userId: target });
  emitter.toUser(target, 'removed_from_group', { conversationId: String(conv._id) });
  emitter.removeUserFromConversation(target, conv._id);

  res.json({
    success: true,
    message: target === me ? 'You left the group' : 'Member removed',
  });
};

exports.setAdmin = async (req, res) => {
  const conv = await loadGroup(req.params.id, req.user._id, { adminOnly: true });
  const target = req.params.userId;

  if (!conv.participants.some((p) => String(p) === target)) {
    throw new AppError(400, 'User is not a member of this group');
  }
  if (!isAdmin(conv, target)) {
    conv.admins.push(target);
    await conv.save();
    notifyGroup(conv, { action: 'admin_added', userId: target });
  }

  const conversation = await getConversationView(conv._id, req.user._id);
  res.json({ success: true, message: 'Admin assigned', data: { conversation } });
};

exports.removeAdmin = async (req, res) => {
  const conv = await loadGroup(req.params.id, req.user._id, { adminOnly: true });
  const target = req.params.userId;

  if (!isAdmin(conv, target)) throw new AppError(404, 'User is not an admin of this group');
  if (conv.admins.length === 1) throw new AppError(400, 'A group must keep at least one admin');

  conv.admins.pull(target);
  await conv.save();
  notifyGroup(conv, { action: 'admin_removed', userId: target });

  const conversation = await getConversationView(conv._id, req.user._id);
  res.json({ success: true, message: 'Admin removed', data: { conversation } });
};
