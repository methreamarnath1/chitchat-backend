const callService = require('../services/callService');

exports.iceServers = async (req, res) => {
  res.json({ success: true, data: callService.iceServers(String(req.user._id)) });
};

exports.history = async (req, res) => {
  const data = await callService.history(req.user._id, req.query);
  res.json({ success: true, data });
};
