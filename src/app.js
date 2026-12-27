const path = require('path');
const express = require('express');
const helmet = require('helmet');
const session = require('express-session');

const config = require('./config/env');
const { initDatabase, checkDbHealth } = require('./database/db');
const { SQLiteSessionStore } = require('./services/sessionStore');
const { attachUser, requirePageAuth } = require('./middleware/auth');
const { csrfProtection } = require('./middleware/csrf');
const { apiLimiter } = require('./middleware/rateLimiter');
const { requestLogger } = require('./middleware/logger');
const { notFoundHandler, errorHandler } = require('./middleware/errorHandler');
const apiRoutes = require('./routes');

function createApp(options = {}) {
  const db = initDatabase(options.databasePath || null);
  const sessionStore = new SQLiteSessionStore(db, {
    ttlMs: config.SESSION_MAX_AGE_MS
  });

  const app = express();
  app.disable('x-powered-by');
  app.set('trust proxy', 1);
  app.locals.sessionStore = sessionStore;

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

  app.use(express.json({ limit: '1mb' }));
  app.use(express.urlencoded({ extended: false, limit: '1mb' }));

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

  app.get('/health', (_req, res) => {
    try {
      const dbOk = checkDbHealth();
      if (!dbOk) {
        return res.status(503).json({
          status: 'error',
          database: 'unreachable',
          timestamp: new Date().toISOString()
        });
      }
      return res.status(200).json({
        status: 'ok',
        service: 'OXYGEN',
        database: 'connected',
        platform: config.IS_VERCEL ? 'vercel' : 'node',
        storage: config.IS_VERCEL ? 'ephemeral-tmp' : 'disk',
        environment: config.NODE_ENV,
        uptimeSeconds: Math.floor(process.uptime()),
        timestamp: new Date().toISOString()
      });
    } catch (err) {
      return res.status(503).json({
        status: 'error',
        database: 'error',
        error: config.IS_PRODUCTION ? 'Database check failed' : err.message,
        timestamp: new Date().toISOString()
      });
    }
  });

  app.use(attachUser);

  const nodeModulesDir = path.join(__dirname, '..', 'node_modules');
  app.use(
    '/vendor/chart.js',
    express.static(path.join(nodeModulesDir, 'chart.js', 'dist'), { maxAge: '7d' })
  );
  app.use(
    '/vendor/lucide',
    express.static(path.join(nodeModulesDir, 'lucide', 'dist', 'umd'), { maxAge: '7d' })
  );

  app.use('/api', apiLimiter, csrfProtection, apiRoutes);

  const publicDir = path.join(__dirname, '..', 'public');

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

  app.use(
    express.static(publicDir, {
      index: false,
      maxAge: config.IS_PRODUCTION ? '1h' : 0
    })
  );

  app.use(notFoundHandler);
  app.use(errorHandler);

  return app;
}

module.exports = { createApp };
