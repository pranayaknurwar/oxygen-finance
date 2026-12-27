const fs = require('fs');
const path = require('path');
const Database = require('better-sqlite3');
const config = require('../config/env');

let dbInstance = null;

/**
 * Safely apply additive schema migrations on existing databases without data loss.
 */
function applySafeMigrations(db) {
  const userCols = db.prepare('PRAGMA table_info(users)').all().map((c) => c.name);
  if (userCols.length > 0 && !userCols.includes('date_format')) {
    db.exec(
      "ALTER TABLE users ADD COLUMN date_format TEXT NOT NULL DEFAULT 'YYYY-MM-DD' CHECK (date_format IN ('YYYY-MM-DD', 'DD/MM/YYYY', 'MM/DD/YYYY'))"
    );
  }

  const importCols = db.prepare('PRAGMA table_info(import_history)').all().map((c) => c.name);
  if (importCols.length > 0 && !importCols.includes('duplicate_rows')) {
    db.exec('ALTER TABLE import_history ADD COLUMN duplicate_rows INTEGER NOT NULL DEFAULT 0');
  }
  if (importCols.length > 0 && !importCols.includes('error_report_json')) {
    db.exec("ALTER TABLE import_history ADD COLUMN error_report_json TEXT NOT NULL DEFAULT '[]'");
  }
}

/**
 * Initialize SQLite database (creates parent directory if needed, enables WAL & foreign keys,
 * runs idempotent schema creation and safe additive migrations).
 * Never resets or overwrites an existing database.
 */
function initDatabase(customPath = null) {
  if (dbInstance && !customPath) {
    return dbInstance;
  }

  const targetPath = path.resolve(customPath || config.DATABASE_PATH);
  const dir = path.dirname(targetPath);

  if (!fs.existsSync(dir)) {
    fs.mkdirSync(dir, { recursive: true });
  }

  const db = new Database(targetPath);
  db.pragma('journal_mode = WAL');
  db.pragma('synchronous = NORMAL');
  db.pragma('foreign_keys = ON');
  db.pragma('busy_timeout = 5000');

  const schemaSql = fs.readFileSync(path.join(__dirname, 'schema.sql'), 'utf8');
  db.exec(schemaSql);
  applySafeMigrations(db);

  if (!customPath) {
    dbInstance = db;
  }

  return db;
}

function getDb() {
  if (!dbInstance) {
    return initDatabase();
  }
  return dbInstance;
}

function closeDb() {
  if (dbInstance) {
    try {
      dbInstance.pragma('wal_checkpoint(PASSIVE)');
    } catch (_) {
      // ignore checkpoint error on shutdown
    }
    dbInstance.close();
    dbInstance = null;
  }
}

function checkDbHealth() {
  const db = getDb();
  const row = db.prepare('SELECT 1 AS ok').get();
  return row && row.ok === 1;
}

module.exports = {
  initDatabase,
  getDb,
  closeDb,
  checkDbHealth
};
