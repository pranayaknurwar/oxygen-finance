const config = require('../config/env');

function requestLogger(req, res, next) {
  if (config.NODE_ENV === 'test') {
    return next();
  }

  const start = Date.now();
  res.on('finish', () => {
    const ms = Date.now() - start;
    if (req.path === '/health' && res.statusCode === 200) {
      return; // Keep logs clean from periodic health checks
    }
    const line = `${new Date().toISOString()} ${req.method} ${req.originalUrl} ${res.statusCode} ${ms}ms`;
    if (res.statusCode >= 500) {
      console.error(line);
    } else {
      console.log(line);
    }
  });
  next();
}

module.exports = { requestLogger };
