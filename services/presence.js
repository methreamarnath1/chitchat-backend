// Tracks which users have at least one live socket connection.
// Kept in memory: correct for a single server instance. For several instances,
// move this to Redis (see README, "Scaling").
const connections = new Map(); // userId -> Set<socketId>

function connect(userId, socketId) {
  const key = String(userId);
  const sockets = connections.get(key) || new Set();
  const becameOnline = sockets.size === 0;
  sockets.add(socketId);
  connections.set(key, sockets);
  return { becameOnline };
}

function disconnect(userId, socketId) {
  const key = String(userId);
  const sockets = connections.get(key);
  if (!sockets) return { becameOffline: false };
  sockets.delete(socketId);
  if (sockets.size === 0) {
    connections.delete(key);
    return { becameOffline: true };
  }
  return { becameOffline: false };
}

const isOnline = (userId) => connections.has(String(userId));
const onlineCount = () => connections.size;

module.exports = { connect, disconnect, isOnline, onlineCount };
