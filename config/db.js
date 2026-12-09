const mongoose = require('mongoose');
const config = require('./index');
const logger = require('../utils/logger');

const RETRY_MS = 5000;

// The server keeps running even when MongoDB is unavailable; connection is retried.
async function connectDB() {
  try {
    await mongoose.connect(config.mongoUri, { serverSelectionTimeoutMS: 5000 });
    logger.info('MongoDB connected');
  } catch (err) {
    logger.error(`MongoDB connection failed (${err.message}). Retrying in ${RETRY_MS / 1000}s`);
    setTimeout(connectDB, RETRY_MS);
  }
}

mongoose.connection.on('disconnected', () => logger.warn('MongoDB disconnected'));
mongoose.connection.on('reconnected', () => logger.info('MongoDB reconnected'));

module.exports = { connectDB };
