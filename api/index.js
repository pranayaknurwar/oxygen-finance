const { createApp } = require('../src/app');

let app;
try {
  app = createApp();
} catch (err) {
  console.error('[OXYGEN] Failed to initialize serverless Express app:', err);
  app = (_req, res) => {
    res.status(500).json({
      success: false,
      error:
        'OXYGEN server configuration error. Check server logs and ensure SESSION_SECRET (>=16 chars) is set in Vercel Environment Variables.',
      code: 'CONFIG_ERROR'
    });
  };
}

module.exports = app;
