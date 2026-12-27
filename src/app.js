const path = require('path');
const express = require('express');
const helmet = require('helmet');
const session = require('express-session');

const config = require('./config/env');
const { initDatabase, getDb, checkDbHealth } = require('./database/db');
const { SQLiteSessionStore } = require('./services/sessionStore');
const { attachUser, requirePageAuth } = require('./middleware/auth');
const { csrfProtection } = require('./middleware/csrf');
const { apiLimiter } = require('./middleware/rateLimiter');
const { requestLogger } = require('./middleware/logger');
const { notFoundHandler, errorHandler } = require('./middleware/errorHandler');
const apiRoutes = require('./routes');

function createApp(options = {}) {
  const dbPath = options.databasePath || null;
  let readyDb = null;

  async function ensureDb() {
    if (readyDb) return readyDb;
    readyDb = await initDatabase(dbPath);
    return readyDb;
  }

  const sessionStore = new SQLiteSessionStore(
    () => (readyDb ? readyDb : getDb()),
    { ttlMs: config.SESSION_MAX_AGE_MS }
  );

  const app = express();
  app.disable('x-powered-by');
  app.set('trust proxy', 1);
  app.locals.sessionStore = sessionStore;
  app.locals.ensureDb = ensureDb;

  app.use(
    helmet({
      contentSecurityPolicy: {
        directives: {
          defaultSrc: ["'self'"],
          scriptSrc: ["'self'"],
          styleSrc: ["'self'", "'unsafe-inline'", 'https://fonts.googleapis.com'],
          fontSrc: ["'self'", 'https://fonts.gstatic.com', 'data:'],
          imgSrc: ["'self'", 'data:', 'blob:'],
          connectSrc: ["'self'"],
          objectSrc: ["'none'"],
          baseUri: ["'self'"],
          formAction: ["'self'"],
          frameAncestors: ["'none'"]
        }
      },
      crossOriginEmbedderPolicy: false
    })
  );

  app.use(requestLogger);

  const publicDir = path.join(__dirname, '..', 'public');
  const nodeModulesDir = path.join(__dirname, '..', 'node_modules');

  // Serve static assets and vendor libraries first so they never depend on SESSION_SECRET or DB.
  app.use(
    '/vendor/chart.js',
    express.static(path.join(nodeModulesDir, 'chart.js', 'dist'), { maxAge: '7d' })
  );
  app.use(
    '/vendor/lucide',
    express.static(path.join(nodeModulesDir, 'lucide', 'dist', 'umd'), { maxAge: '7d' })
  );
  app.use('/css', express.static(path.join(publicDir, 'css'), { maxAge: config.IS_PRODUCTION ? '1h' : 0 }));
  app.use('/js', express.static(path.join(publicDir, 'js'), { maxAge: config.IS_PRODUCTION ? '1h' : 0 }));
  app.use('/assets', express.static(path.join(publicDir, 'assets'), { maxAge: config.IS_PRODUCTION ? '7d' : 0 }));

  app.get('/health', async (_req, res) => {
    try {
      const dbOk = await checkDbHealth();
      const status = dbOk && !config.SESSION_SECRET_ERROR ? 'ok' : 'degraded';
      return res.status(dbOk ? 200 : 503).json({
        status,
        service: 'OXYGEN',
        database: dbOk ? 'connected' : 'unreachable',
        storage: config.DATABASE_STORAGE,
        platform: config.IS_VERCEL ? 'vercel' : 'node',
        vercelEnv: config.VERCEL_ENV,
        sessionSecretConfigured: !config.SESSION_SECRET_ERROR,
        sessionSecretReason: config.SESSION_SECRET_META.reason,
        sessionSecretMinLength: config.SESSION_SECRET_META.minLength,
        environment: config.NODE_ENV,
        uptimeSeconds: Math.floor(process.uptime()),
        timestamp: new Date().toISOString()
      });
    } catch (err) {
      console.error('[OXYGEN] Health check error:', err);
      return res.status(503).json({
        status: 'error',
        database: 'error',
        storage: config.DATABASE_STORAGE,
        error: err && err.message ? err.message : 'Database check failed',
        timestamp: new Date().toISOString()
      });
    }
  });

  // Surface missing/short production SESSION_SECRET clearly on dynamic/session routes instead of crashing invocation.
  app.use((req, res, next) => {
    if (config.SESSION_SECRET_ERROR) {
      return res.status(500).json({
        success: false,
        code:
          config.SESSION_SECRET_META.reason === 'too_short'
            ? 'INVALID_SESSION_SECRET'
            : 'MISSING_SESSION_SECRET',
        error: config.SESSION_SECRET_ERROR
      });
    }
    return next();
  });

  app.use(async (_req, _res, next) => {
    try {
      await ensureDb();
      return next();
    } catch (err) {
      return next(err);
    }
  });

  app.use(express.json({ limit: '1mb' }));
  app.use(express.urlencoded({ extended: false, limit: '1mb' }));

  // Only mount express-session when a validated SESSION_SECRET is available (no hardcoded fallback string).
  if (!config.SESSION_SECRET_ERROR) {
    app.use(
      session({
        name: 'oxygen.sid',
        secret: config.SESSION_SECRET,
        store: sessionStore,
        resave: false,
        saveUninitialized: false,
        rolling: true,
        cookie: {
          httpOnly: true,
          sameSite: 'lax',
          secure: config.IS_PRODUCTION,
          maxAge: config.SESSION_MAX_AGE_MS,
          path: '/'
        }
      })
    );
  }

  app.use(attachUser);
  app.use('/api', apiLimiter, csrfProtection, apiRoutes);

  app.get(['/', '/index.html', '/login'], (req, res) => {
    if (req.user) return res.redirect('/dashboard.html');
    return res.sendFile(path.join(publicDir, 'index.html'));
  });
  app.get(['/register', '/register.html'], (req, res) => {
    if (req.user) return res.redirect('/dashboard.html');
    return res.sendFile(path.join(publicDir, 'register.html'));
  });

  const protectedPages = [
    'dashboard.html',
    'transactions.html',
    'budgets.html',
    'analytics.html',
    'import-export.html',
    'settings.html'
  ];
  for (const page of protectedPages) {
    const cleanPath = '/' + page.replace('.html', '');
    app.get([`/${page}`, cleanPath], requirePageAuth, (_req, res) => {
      return res.sendFile(path.join(publicDir, page));
    });
  }

  app.use(notFoundHandler);
  app.use(errorHandler);

  return app;
}

module.exports = { createApp };
