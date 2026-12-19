import { createApp, logger } from './app.js';
import { config } from './config.js';
import { db } from './db/connection.js';
import { seed } from './db/seed.js';

if (config.SEED_ON_BOOT) {
  seed(false);
}

const app = createApp();
const server = app.listen(config.PORT, () => {
  logger.info(`TaskShop API listening on port ${config.PORT} [${config.NODE_ENV}]`);
});

let isShuttingDown = false;

export async function shutdown(exitCode = 0) {
  if (isShuttingDown) return;
  isShuttingDown = true;
  logger.info('Graceful shutdown initiated. Waiting for active connections to finish...');

  const forceTimeout = setTimeout(() => {
    logger.error('Forced shutdown due to timeout.');
    try {
      db.close();
    } catch {}
    process.exit(1);
  }, 10000);
  forceTimeout.unref();

  server.close(err => {
    clearTimeout(forceTimeout);
    if (err) {
      logger.error('Error closing HTTP server:', err);
    }
    try {
      db.close();
      logger.info('Database connection closed.');
    } catch (dbErr) {
      logger.error('Error closing database:', dbErr);
    }
    process.exit(exitCode);
  });
}

process.on('SIGTERM', () => {
  logger.info('Received SIGTERM.');
  shutdown(0);
});

process.on('SIGINT', () => {
  logger.info('Received SIGINT.');
  shutdown(0);
});

process.on('unhandledRejection', err => {
  logger.error('Unhandled Rejection:', err);
  shutdown(1);
});

process.on('uncaughtException', err => {
  logger.error('Uncaught Exception:', err);
  shutdown(1);
});

export { server };
