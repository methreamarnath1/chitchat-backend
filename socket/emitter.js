// Lets REST controllers and services push realtime events without importing the socket layer.
let io = null;

const userRoom = (userId) => `user:${userId}`;
const conversationRoom = (conversationId) => `conversation:${conversationId}`;

function bind(server) {
  io = server;
}

// Every user joins a private room on connect, so events reach all their devices.
function toUsers(userIds, event, payload) {
  if (!io) return;
  const rooms = [...new Set((userIds || []).map(String))].map(userRoom);
  if (rooms.length) io.to(rooms).emit(event, payload);
}

const toUser = (userId, event, payload) => toUsers([userId], event, payload);

// One specific connection (used for calls, so a second open tab does not receive the media signalling).
function toSocket(socketId, event, payload) {
  if (io && socketId) io.to(socketId).emit(event, payload);
}

function removeUserFromConversation(userId, conversationId) {
  if (!io) return;
  io.in(userRoom(userId)).socketsLeave(conversationRoom(conversationId));
}

function disconnectUser(userId) {
  if (!io) return;
  io.in(userRoom(userId)).disconnectSockets(true);
}

module.exports = {
  bind,
  toUsers,
  toUser,
  toSocket,
  userRoom,
  conversationRoom,
  removeUserFromConversation,
  disconnectUser,
};
