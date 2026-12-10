const http = require('http');
const mongoose = require('mongoose');
const { Server } = require('socket.io');
const app = require('./app');
const config = require('./config');
const { connectDB } = require('./config/db');
const { setupSocket } = require('./socket');
const logger = require('./utils/logger');
const statusService = require('./services/statusService');
const callService = require('./services/callService');

const server = http.createServer(app);

const io = new Server(server, {
  cors: { origin: config.clientUrls, credentials: true },
});
setupSocket(io);

server.listen(config.port, () => {
  logger.info(`ChitChat API listening on http://localhost:${config.port}`);
});

connectDB();
mongoose.connection.once('connected', () => {
  require('./services/groupCallService').cleanupStale().catch((e) => logger.error(`Group call cleanup failed: ${e.message}`));
  callService.cleanupStale().catch((e) => logger.error(`Call cleanup failed: ${e.message}`));
  statusService.startCleanup();
});

function shutdown(signal) {
  logger.info(`${signal} received, shutting down`);
  io.close();
  server.close(async () => {
    await mongoose.connection.close(false);
    process.exit(0);
  });
  setTimeout(() => process.exit(1), 10000).unref();
}

process.on('SIGINT', () => shutdown('SIGINT'));
process.on('SIGTERM', () => shutdown('SIGTERM'));
process.on('unhandledRejection', (reason) => {
  logger.error(`Unhandled promise rejection: ${reason?.stack || reason}`);
});
