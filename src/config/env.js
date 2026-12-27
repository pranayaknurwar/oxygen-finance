const os = require('os');
const path = require('path');
const crypto = require('crypto');

const isVercel = process.env.VERCEL === '1' || Boolean(process.env.VERCEL_ENV);
const env = process.env.NODE_ENV || (process.env.VERCEL_ENV === 'production' ? 'production' : 'development');
const isProduction = env === 'production';

let sessionSecret = process.env.SESSION_SECRET;
if (!sessionSecret || sessionSecret.trim().length < 16) {
  if (isProduction) {
    throw new Error(
      'SESSION_SECRET environment variable must be set and at least 16 characters long in production. ' +
      'Set it in your Vercel Project Environment Variables.'
    );
  }
  sessionSecret = crypto.createHash('sha256').update(`oxygen-dev-${process.cwd()}`).digest('hex');
}

const defaultDbPath = isVercel
  ? path.join(os.tmpdir(), 'oxygen.db')
  : path.join(process.cwd(), 'data', 'oxygen.db');

const databasePath = path.resolve(process.env.DATABASE_PATH || defaultDbPath);

const port = Number.parseInt(process.env.PORT || '3000', 10);
if (!Number.isInteger(port) || port < 1 || port > 65535) {
  throw new Error(`Invalid PORT value: ${process.env.PORT}`);
}

const bcryptRoundsRaw = Number.parseInt(
  process.env.BCRYPT_ROUNDS || (isProduction ? '12' : '10'),
  10
);
const bcryptRounds = Number.isInteger(bcryptRoundsRaw)
  ? Math.min(Math.max(bcryptRoundsRaw, 4), 14)
  : isProduction
    ? 12
    : 10;

const sessionMaxAgeDaysRaw = Number.parseInt(process.env.SESSION_MAX_AGE_DAYS || '7', 10);
const sessionMaxAgeDays = Number.isInteger(sessionMaxAgeDaysRaw) && sessionMaxAgeDaysRaw > 0
  ? Math.min(sessionMaxAgeDaysRaw, 90)
  : 7;

const maxUploadBytes = isVercel ? 4 * 1024 * 1024 : 10 * 1024 * 1024;
const maxUploadMb = Math.round((maxUploadBytes / (1024 * 1024)) * 10) / 10;

const appUrl =
  process.env.APP_URL ||
  (process.env.VERCEL_URL ? `https://${process.env.VERCEL_URL}` : `http://localhost:${port}`);

module.exports = {
  NODE_ENV: env,
  IS_PRODUCTION: isProduction,
  IS_VERCEL: isVercel,
  PORT: port,
  HOST: '0.0.0.0',
  APP_URL: appUrl,
  DATABASE_PATH: databasePath,
  SESSION_SECRET: sessionSecret,
  SESSION_MAX_AGE_MS: sessionMaxAgeDays * 24 * 60 * 60 * 1000,
  BCRYPT_ROUNDS: bcryptRounds,
  CSV_MAX_BYTES: 5 * 1024 * 1024,
  MAX_UPLOAD_BYTES: maxUploadBytes,
  MAX_UPLOAD_MB: maxUploadMb,
  CSV_MAX_ROWS: 10000
};
