let app;
let initError = null;

try {
  const { createApp } = require('../src/app');
  app = createApp();
} catch (err) {
  initError = err;
  console.error('[OXYGEN] Failed to initialize serverless Express app:', err);
  app = (_req, res) => {
    const isSecretErr = /SESSION_SECRET/i.test(initError?.message || '');
    const payload = JSON.stringify({
      success: false,
      code: isSecretErr ? 'MISSING_SESSION_SECRET' : 'INIT_ERROR',
      error: isSecretErr
        ? 'SESSION_SECRET is missing or shorter than 16 characters. Add it in Vercel Project Settings -> Environment Variables and redeploy.'
        : `Server initialization failed: ${initError?.message || 'Unknown error'}`
    });
    res.statusCode = 500;
    res.setHeader('Content-Type', 'application/json; charset=utf-8');
    res.end(payload);
  };
}

module.exports = app;
