require('dotenv').config();
const { initDatabase, closeDb, checkDbHealth } = require('../src/database/db');
const config = require('../src/config/env');

try {
  initDatabase();
  const ok = checkDbHealth();
  if (!ok) {
    throw new Error('Health check query failed.');
  }
  console.log(`[OXYGEN] Database initialized and verified at: ${config.DATABASE_PATH}`);
  closeDb();
  process.exit(0);
} catch (error) {
  console.error('[OXYGEN] Failed to initialize database:', error.message);
  process.exit(1);
}
