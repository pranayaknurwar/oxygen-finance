const fs = require('fs');
const path = require('path');
const { pathToFileURL } = require('url');
const config = require('../config/env');

let dbInstance = null;
let initPromise = null;

function normalizeRow(row) {
  if (!row) return null;
  const out = {};
  for (const key of Object.keys(row)) {
    const val = row[key];
    out[key] = typeof val === 'bigint' ? Number(val) : val;
  }
  return out;
}

function normalizeArgs(args) {
  if (!args) return [];
  return args.map((v) => {
    if (v === undefined) return null;
    if (typeof v === 'boolean') return v ? 1 : 0;
    return v;
  });
}

function wrapClient(client, targetLabel, isRemote) {
  return {
    raw: client,
    isRemote,
    target: targetLabel,
    async get(sql, args = []) {
      const res = await client.execute({ sql, args: normalizeArgs(args) });
      return res.rows.length > 0 ? normalizeRow(res.rows[0]) : null;
    },
    async all(sql, args = []) {
      const res = await client.execute({ sql, args: normalizeArgs(args) });
      return res.rows.map(normalizeRow);
    },
    async run(sql, args = []) {
      const res = await client.execute({ sql, args: normalizeArgs(args) });
      return {
        changes: Number(res.rowsAffected || 0),
        lastInsertRowid:
          res.lastInsertRowid !== undefined && res.lastInsertRowid !== null
            ? Number(res.lastInsertRowid)
            : 0
      };
    },
    async batch(statements, mode = 'write') {
      const formatted = statements.map((s) =>
        typeof s === 'string'
          ? { sql: s, args: [] }
          : { sql: s.sql, args: normalizeArgs(s.args || []) }
      );
      const results = await client.batch(formatted, mode);
      return results.map((res) => ({
        rows: (res.rows || []).map(normalizeRow),
        changes: Number(res.rowsAffected || 0),
        lastInsertRowid:
          res.lastInsertRowid !== undefined && res.lastInsertRowid !== null
            ? Number(res.lastInsertRowid)
            : 0
      }));
    },
    async exec(sqlScript) {
      return client.executeMultiple(sqlScript);
    },
    async close() {
      if (typeof client.close === 'function') {
        client.close();
      }
    }
  };
}

function createLibsqlClient(options = {}) {
  const remoteUrl = options.remoteUrl || (!options.databasePath && config.IS_REMOTE_DB ? config.TURSO_DATABASE_URL : '');

  if (remoteUrl) {
    // Use pure-JS HTTP driver for remote Turso/libSQL URLs on serverless so no native addon is loaded.
    const normalizedHttpUrl = remoteUrl.replace(/^libsql:\/\//i, 'https://');
    const { createClient } = require('@libsql/client/http');
    const client = createClient({
      url: normalizedHttpUrl,
      authToken: options.authToken || config.TURSO_AUTH_TOKEN
    });
    return wrapClient(client, remoteUrl, true);
  }

  const targetPath = path.resolve(options.databasePath || config.DATABASE_PATH);
  const dir = path.dirname(targetPath);
  if (!fs.existsSync(dir)) {
    fs.mkdirSync(dir, { recursive: true });
  }

  const { createClient } = require('@libsql/client');
  const fileUrl = pathToFileURL(targetPath).href;
  const client = createClient({ url: fileUrl });
  return wrapClient(client, targetPath, false);
}

async function applySafeMigrations(db) {
  const userCols = (await db.all('PRAGMA table_info(users)')).map((c) => c.name);
  if (userCols.length > 0 && !userCols.includes('date_format')) {
    await db.exec(
      "ALTER TABLE users ADD COLUMN date_format TEXT NOT NULL DEFAULT 'YYYY-MM-DD' CHECK (date_format IN ('YYYY-MM-DD', 'DD/MM/YYYY', 'MM/DD/YYYY'))"
    );
  }

  const importCols = (await db.all('PRAGMA table_info(import_history)')).map((c) => c.name);
  if (importCols.length > 0 && !importCols.includes('duplicate_rows')) {
    await db.exec('ALTER TABLE import_history ADD COLUMN duplicate_rows INTEGER NOT NULL DEFAULT 0');
  }
  if (importCols.length > 0 && !importCols.includes('error_report_json')) {
    await db.exec("ALTER TABLE import_history ADD COLUMN error_report_json TEXT NOT NULL DEFAULT '[]'");
  }
}

async function initDatabase(customPath = null) {
  if (dbInstance && !customPath) {
    return dbInstance;
  }

  if (initPromise && !customPath) {
    return initPromise;
  }

  const runInit = async () => {
    const db = createLibsqlClient(customPath ? { databasePath: customPath } : {});

    if (config.IS_VERCEL && !db.isRemote && !customPath) {
      console.warn(
        '[OXYGEN][DB] Running on Vercel with ephemeral /tmp SQLite storage. ' +
        'Accounts and transactions will NOT persist across cold starts or instances. ' +
        'Set TURSO_DATABASE_URL and TURSO_AUTH_TOKEN in Vercel Environment Variables.'
      );
    }

    try {
      await db.run('PRAGMA foreign_keys = ON');
      if (!db.isRemote) {
        await db.run('PRAGMA journal_mode = WAL');
        await db.run('PRAGMA busy_timeout = 5000');
      }
    } catch (pragmaErr) {
      // Remote HTTP libSQL may ignore certain PRAGMAs (journal_mode/busy_timeout).
      if (!db.isRemote) {
        throw pragmaErr;
      }
    }

    const schemaSql = fs.readFileSync(path.join(__dirname, 'schema.sql'), 'utf8');
    await db.exec(schemaSql);
    await applySafeMigrations(db);

    if (!customPath) {
      dbInstance = db;
    }
    return db;
  };

  if (customPath) {
    return runInit();
  }

  initPromise = runInit().catch((err) => {
    initPromise = null;
    throw err;
  });
  return initPromise;
}

function getDb() {
  if (!dbInstance) {
    throw new Error('Database has not been initialized. Await initDatabase() before querying.');
  }
  return dbInstance;
}

async function closeDb() {
  if (dbInstance) {
    try {
      if (!dbInstance.isRemote) {
        await dbInstance.run('PRAGMA wal_checkpoint(PASSIVE)');
      }
    } catch (_) {
    }
    await dbInstance.close();
    dbInstance = null;
    initPromise = null;
  }
}

async function checkDbHealth() {
  const db = await initDatabase();
  const row = await db.get('SELECT 1 AS ok');
  return Boolean(row && Number(row.ok) === 1);
}

module.exports = {
  initDatabase,
  getDb,
  closeDb,
  checkDbHealth
};
