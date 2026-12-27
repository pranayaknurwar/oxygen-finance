require('dotenv').config();

const config = require('./src/config/env');
const { initDatabase, closeDb } = require('./src/database/db');
const { createApp } = require('./src/app');

try {
  initDatabase();
} catch (err) {
  console.error('[OXYGEN] Fatal: Could not initialize database:', err);
  process.exit(1);
}

const app = createApp();
const server = app.listen(config.PORT, config.HOST, () => {
  console.log(
    `[OXYGEN] Server running at http://localhost:${config.PORT} (${config.NODE_ENV})`
  );
  console.log(`[OXYGEN] Database path: ${config.DATABASE_PATH}`);
});

server.on('error', (err) => {
  if (err && err.code === 'EADDRINUSE') {
    console.error(
      `[OXYGEN] Port ${config.PORT} is already in use. Open http://localhost:${config.PORT} or stop the other process first.`
    );
    process.exit(1);
  }
  console.error('[OXYGEN] Server error:', err);
  process.exit(1);
});

let shuttingDown = false;
function gracefulShutdown(signal) {
  if (shuttingDown) return;
  shuttingDown = true;
  console.log(`[OXYGEN] Received ${signal}. Shutting down gracefully...`);

  const forceTimer = setTimeout(() => {
    console.error('[OXYGEN] Forced exit after shutdown timeout.');
    process.exit(1);
  }, 10000);
  forceTimer.unref();

  server.close(() => {
    try {
      if (app.locals.sessionStore) {
        app.locals.sessionStore.close();
      }
      closeDb();
      console.log('[OXYGEN] Server and database closed cleanly.');
      process.exit(0);
    } catch (err) {
      console.error('[OXYGEN] Error during shutdown:', err);
      process.exit(1);
    }
  });
}

process.on('SIGTERM', () => gracefulShutdown('SIGTERM'));
process.on('SIGINT', () => gracefulShutdown('SIGINT'));
