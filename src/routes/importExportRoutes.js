const express = require('express');
const multer = require('multer');
const statementParser = require('../services/statementParser');
const importExportController = require('../controllers/importExportController');
const { requireAuth } = require('../middleware/auth');

const upload = multer({
  storage: multer.memoryStorage(),
  limits: {
    fileSize: statementParser.MAX_FILE_BYTES,
    files: 1
  }
});

const importRouter = express.Router();
importRouter.use(requireAuth);
// Primary universal routes (PDF, Excel, CSV, TSV, TXT, or pasted UPI text)
importRouter.post('/csv/preview', upload.single('file'), importExportController.previewCsv);
importRouter.post('/csv/confirm', importExportController.confirmCsv);
importRouter.post('/statement/preview', upload.single('file'), importExportController.previewCsv);
importRouter.post('/statement/confirm', importExportController.confirmCsv);
importRouter.get('/csv/template', importExportController.downloadTemplate);
importRouter.get('/history', importExportController.getImportHistory);
importRouter.get('/:id/errors', importExportController.downloadErrorReport);

const exportRouter = express.Router();
exportRouter.use(requireAuth);
exportRouter.get('/csv', importExportController.exportTransactionsCsv);

module.exports = {
  importRouter,
  exportRouter
};
