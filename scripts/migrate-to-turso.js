require('dotenv').config();

const fs = require('fs');
const path = require('path');
const { pathToFileURL } = require('url');
const { createClient } = require('@libsql/client');
const { createClient: createHttpClient } = require('@libsql/client/http');

const TABLES_IN_ORDER = [
  'users',
  'categories',
  'transactions',
  'budgets',
  'import_history'
];

function normalizeArgs(row, cols) {
  return cols.map((col) => {
    const val = row[col];
    if (val === undefined) return null;
    if (typeof val === 'boolean') return val ? 1 : 0;
    return val;
  });
}

async function main() {
  const sourcePath = path.resolve(process.env.SOURCE_DB_PATH || path.join(process.cwd(), 'data', 'oxygen.db'));
  const targetUrl = (process.env.TURSO_DATABASE_URL || process.env.TARGET_DB_URL || '').trim();
  const targetToken = (process.env.TURSO_AUTH_TOKEN || process.env.TARGET_AUTH_TOKEN || '').trim() || undefined;

  if (!fs.existsSync(sourcePath)) {
    throw new Error(`Source SQLite database not found at: ${sourcePath}`);
  }

  if (!targetUrl) {
    throw new Error(
      'Missing TURSO_DATABASE_URL (or TARGET_DB_URL). ' +
      'Set TURSO_DATABASE_URL and TURSO_AUTH_TOKEN in your environment or .env file and re-run.'
    );
  }

  const schemaPath = path.join(__dirname, '..', 'src', 'database', 'schema.sql');
  const schemaSql = fs.readFileSync(schemaPath, 'utf8');

  const source = createClient({ url: pathToFileURL(sourcePath).href });
  const isRemote = /^(libsql|https?|wss?):\/\//i.test(targetUrl);
  const target = isRemote
    ? createHttpClient({
        url: targetUrl.replace(/^libsql:\/\//i, 'https://'),
        authToken: targetToken
      })
    : createClient({ url: targetUrl.startsWith('file:') ? targetUrl : pathToFileURL(path.resolve(targetUrl)).href });

  try {
    await target.execute('PRAGMA foreign_keys = OFF');
    await target.executeMultiple(schemaSql);

    const summary = {};
    for (const table of TABLES_IN_ORDER) {
      const res = await source.execute(`SELECT * FROM "${table}"`);
      const cols = res.columns;
      const rows = res.rows;

      if (rows.length === 0) {
        summary[table] = { source: 0, migrated: 0 };
        continue;
      }

      const colList = cols.map((c) => `"${c}"`).join(', ');
      const placeholders = cols.map(() => '?').join(', ');
      const sql = `INSERT OR IGNORE INTO "${table}" (${colList}) VALUES (${placeholders})`;

      // Batch in chunks of 100 to stay well within HTTP payload limits.
      let migrated = 0;
      const chunkSize = 100;
      for (let i = 0; i < rows.length; i += chunkSize) {
        const chunk = rows.slice(i, i + chunkSize).map((row) => ({
          sql,
          args: normalizeArgs(row, cols)
        }));
        const results = await target.batch(chunk, 'write');
        for (const r of results) migrated += Number(r.rowsAffected || 0);
      }

      summary[table] = { source: rows.length, migrated };
    }

    // Keep sqlite_sequence aligned so future AUTOINCREMENT inserts never collide.
    const seqRes = await source.execute("SELECT name, seq FROM sqlite_sequence");
    for (const row of seqRes.rows) {
      const exists = await target.execute({
        sql: 'SELECT seq FROM sqlite_sequence WHERE name = ?',
        args: [row.name]
      });
      if (exists.rows.length > 0) {
        const nextSeq = Math.max(Number(exists.rows[0].seq), Number(row.seq));
        await target.execute({
          sql: 'UPDATE sqlite_sequence SET seq = ? WHERE name = ?',
          args: [nextSeq, row.name]
        });
      }
    }

    await target.execute('PRAGMA foreign_keys = ON');
    const fkCheck = await target.execute('PRAGMA foreign_key_check');

    console.log('[OXYGEN] Migration complete:', JSON.stringify(summary, null, 2));
    console.log('[OXYGEN] Foreign key errors:', fkCheck.rows.length);

    if (fkCheck.rows.length > 0) {
      process.exitCode = 1;
    }
  } finally {
    source.close();
    target.close();
  }
}

main().catch((err) => {
  console.error('[OXYGEN] Migration failed:', err.message);
  process.exit(1);
});
