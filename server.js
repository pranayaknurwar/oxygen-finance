require('dotenv').config();

const config = require('./src/config/env');
const { initDatabase, closeDb } = require('./src/database/db');
const { createApp } = require('./src/app');

async function startServer() {
  if (config.SESSION_SECRET_ERROR) {
    console.error(`[OXYGEN] Configuration error: ${config.SESSION_SECRET_ERROR}`);
    process.exit(1);
  }

  await initDatabase();

  const app = createApp();
  const server = app.listen(config.PORT, config.HOST, () => {
    console.log(`[OXYGEN] Server running at http://localhost:${config.PORT} (${config.NODE_ENV})`);
    console.log(
      `[OXYGEN] Database storage: ${config.DATABASE_STORAGE} (${config.IS_REMOTE_DB ? config.TURSO_DATABASE_URL : config.DATABASE_PATH})`
    );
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

    server.close(async () => {
      try {
        if (app.locals.sessionStore) {
          app.locals.sessionStore.close();
        }
        await closeDb();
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
}

if (require.main === module) {
  startServer().catch((err) => {
    console.error('[OXYGEN] Fatal: Could not start server:', err);
    process.exit(1);
  });
}

module.exports = { startServer };
