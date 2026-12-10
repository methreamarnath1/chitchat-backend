const callService = require('../services/callService');
const groupCallService = require('../services/groupCallService');

exports.iceServers = async (req, res) => {
  res.json({ success: true, data: await callService.iceServers(String(req.user._id)) });
};

exports.history = async (req, res) => {
  const data = await callService.history(req.user._id, req.query);
  res.json({ success: true, data });
};

// The group call running in this chat right now, or null. Lets a member show a "Join" button.
exports.activeGroupCall = async (req, res) => {
  const data = await groupCallService.activeForConversation(req.params.id, req.user._id);
  res.json({ success: true, data });
};
