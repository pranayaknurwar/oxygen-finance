const config = require('../config/env');

function notFoundHandler(req, res) {
  if (req.path.startsWith('/api/')) {
    return res.status(404).json({
      success: false,
      error: `API endpoint not found: ${req.method} ${req.path}`,
      code: 'NOT_FOUND'
    });
  }
  return res.status(404).sendFile('index.html', { root: 'public' });
}

// eslint-disable-next-line no-unused-vars
function errorHandler(err, req, res, _next) {
  // Handle multer upload errors cleanly
  if (err && err.name === 'MulterError') {
    const message =
      err.code === 'LIMIT_FILE_SIZE'
        ? 'File exceeds maximum allowed size of 5 MB.'
        : err.message;
    return res.status(400).json({
      success: false,
      error: message,
      code: err.code || 'UPLOAD_ERROR'
    });
  }

  // Handle malformed JSON body
  if (err && err.type === 'entity.parse.failed') {
    return res.status(400).json({
      success: false,
      error: 'Invalid JSON payload.',
      code: 'INVALID_JSON'
    });
  }

  const statusCode = err && err.statusCode ? err.statusCode : 500;
  const code = err && err.code ? err.code : 'INTERNAL_ERROR';
  const isOperational = Boolean(err && err.isOperational);

  if (statusCode >= 500 && config.NODE_ENV !== 'test') {
    console.error(`[ERROR] ${req.method} ${req.originalUrl}:`, err);
  }

  const response = {
    success: false,
    error:
      isOperational || !config.IS_PRODUCTION
        ? err.message || 'An unexpected error occurred.'
        : 'An unexpected server error occurred. Please try again later.',
    code
  };

  if (err && err.details && isOperational) {
    response.details = err.details;
  }

  return res.status(statusCode).json(response);
}

module.exports = {
  notFoundHandler,
  errorHandler
};
