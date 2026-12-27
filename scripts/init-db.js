require('dotenv').config();
const { initDatabase, closeDb, checkDbHealth } = require('../src/database/db');
const config = require('../src/config/env');

(async () => {
  try {
    await initDatabase();
    const ok = await checkDbHealth();
    if (!ok) {
      throw new Error('Health check query failed.');
    }
    console.log(
      `[OXYGEN] Database initialized and verified (${config.DATABASE_STORAGE}): ${config.IS_REMOTE_DB ? config.TURSO_DATABASE_URL : config.DATABASE_PATH}`
    );
    await closeDb();
    process.exit(0);
  } catch (error) {
    console.error('[OXYGEN] Failed to initialize database:', error.message);
    process.exit(1);
  }
})();
