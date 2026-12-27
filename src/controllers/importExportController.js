const crypto = require('crypto');
const { getDb } = require('../database/db');
const csvService = require('../services/csvService');
const statementParser = require('../services/statementParser');
const { isValidISODate, isValidDateFormat } = require('../utils/dates');
const { AppError } = require('../utils/errors');

// Short-lived server-side preview store scoped by userId (TTL: 20 minutes, max 50 cached files)
const PREVIEW_TTL_MS = 20 * 60 * 1000;
const previewCache = new Map();

function prunePreviews() {
  const now = Date.now();
  for (const [id, entry] of previewCache.entries()) {
    if (now - entry.createdAt > PREVIEW_TTL_MS) {
      previewCache.delete(id);
    }
  }
  while (previewCache.size > 50) {
    const oldestKey = previewCache.keys().next().value;
    previewCache.delete(oldestKey);
  }
}

function parseMappingInput(rawMapping, fallbackMapping) {
  if (!rawMapping) return fallbackMapping;
  let obj = rawMapping;
  if (typeof rawMapping === 'string') {
    try {
      obj = JSON.parse(rawMapping);
    } catch (_) {
      throw new AppError('Invalid column mapping format.', 400, 'VALIDATION_ERROR');
    }
  }
  if (!obj || typeof obj !== 'object') return fallbackMapping;
  return {
    date: obj.date ? String(obj.date) : null,
    title: obj.title ? String(obj.title) : null,
    type: obj.type ? String(obj.type) : null,
    category: obj.category ? String(obj.category) : null,
    amount: obj.amount ? String(obj.amount) : null,
    debit: obj.debit ? String(obj.debit) : null,
    credit: obj.credit ? String(obj.credit) : null,
    description: obj.description ? String(obj.description) : null,
    notes: obj.notes ? String(obj.notes) : null
  };
}

async function previewCsv(req, res, next) {
  try {
    prunePreviews();

    const dateFormatRaw = String(req.body.dateFormat || 'AUTO').trim();
    const dateFormat = isValidDateFormat(dateFormatRaw) ? dateFormatRaw : 'AUTO';
    const pdfPassword = String(req.body.pdfPassword || '');

    let entry;
    let previewId;

    if (req.file) {
      // Step 1A: Universal file upload (PDF, Excel, CSV, TSV, TXT)
      const parsed = await statementParser.parseUploadedStatement(req.file, { pdfPassword });
      const detectedMapping = csvService.detectColumnMapping(parsed.headers);

      previewId = crypto.randomBytes(16).toString('hex');
      entry = {
        userId: req.user.id,
        filename: req.file.originalname,
        sizeBytes: req.file.size,
        sourceFormat: parsed.sourceFormat,
        detectedApp: parsed.detectedApp,
        parserNote: parsed.note,
        skippedFailedCount: parsed.skippedCount || 0,
        headers: parsed.headers,
        rawRows: parsed.rows,
        detectedMapping,
        createdAt: Date.now()
      };
      previewCache.set(previewId, entry);
    } else if (req.body.rawText && String(req.body.rawText).trim()) {
      // Step 1B: Raw pasted UPI / SMS / Bank statement text
      const rawText = String(req.body.rawText);
      const parsed = statementParser.parsePastedStatementText(rawText);
      const detectedMapping = csvService.detectColumnMapping(parsed.headers);

      previewId = crypto.randomBytes(16).toString('hex');
      entry = {
        userId: req.user.id,
        filename: `pasted-${parsed.detectedApp.toLowerCase().replace(/[^a-z0-9]+/g, '-')}.txt`,
        sizeBytes: Buffer.byteLength(rawText, 'utf8'),
        sourceFormat: parsed.sourceFormat,
        detectedApp: parsed.detectedApp,
        parserNote: parsed.note,
        skippedFailedCount: parsed.skippedCount || 0,
        headers: parsed.headers,
        rawRows: parsed.rows,
        detectedMapping,
        createdAt: Date.now()
      };
      previewCache.set(previewId, entry);
    } else if (req.body.previewId) {
      // Step 2: Re-preview with updated manual column mapping or date format
      previewId = String(req.body.previewId);
      entry = previewCache.get(previewId);
      if (!entry || entry.userId !== req.user.id) {
        throw new AppError('Preview session expired. Please upload the statement again.', 404, 'PREVIEW_EXPIRED');
      }
      entry.createdAt = Date.now();
    } else {
      throw new AppError('Please upload a statement file (PDF, Excel, CSV, TSV, TXT) or paste statement text.', 400, 'CSV_MISSING');
    }

    const mapping = parseMappingInput(req.body.mapping, entry.detectedMapping);

    // For PDF/text/UPI statements parsed into ISO dates, prefer AUTO when re-validating
    const effectiveDateFormat =
      dateFormatRaw === 'AUTO' || !req.body.dateFormat
        ? (entry.sourceFormat === 'pdf' || entry.sourceFormat === 'text' ? 'AUTO' : dateFormat)
        : dateFormat;

    let validation = null;
    let mappingError = null;
    try {
      validation = csvService.validateAndPrepareRows({
        userId: req.user.id,
        headers: entry.headers,
        rawRows: entry.rawRows,
        mapping,
        dateFormat: effectiveDateFormat
      });
    } catch (err) {
      mappingError = err.message;
    }

    // Raw preview sample (first 8 rows)
    const rawPreview = entry.rawRows.slice(0, 8);

    return res.json({
      success: true,
      previewId,
      filename: entry.filename,
      sizeBytes: entry.sizeBytes,
      sourceFormat: entry.sourceFormat,
      detectedApp: entry.detectedApp,
      parserNote: entry.parserNote,
      skippedFailedCount: entry.skippedFailedCount,
      headers: entry.headers,
      detectedMapping: entry.detectedMapping,
      activeMapping: mapping,
      dateFormat: effectiveDateFormat,
      rawPreview,
      totalRows: entry.rawRows.length,
      mappingError,
      summary: validation
        ? {
            totalRows: validation.totalRows,
            validCount: validation.validRows.length,
            duplicateCount: validation.duplicateRows.length,
            invalidCount: validation.invalidRows.length
          }
        : null,
      validSample: validation ? validation.validRows.slice(0, 15) : [],
      duplicateSample: validation ? validation.duplicateRows.slice(0, 10) : [],
      invalidSample: validation ? validation.invalidRows.slice(0, 20) : []
    });
  } catch (err) {
    return next(err);
  }
}

function confirmCsv(req, res, next) {
  try {
    prunePreviews();

    const previewId = String(req.body.previewId || '').trim();
    if (!previewId) {
      throw new AppError('Missing preview session ID. Please upload your CSV file again.', 400, 'PREVIEW_MISSING');
    }

    const entry = previewCache.get(previewId);
    if (!entry || entry.userId !== req.user.id) {
      throw new AppError('CSV preview session expired. Please upload the file again.', 404, 'PREVIEW_EXPIRED');
    }

    const dateFormatRaw = String(req.body.dateFormat || req.user.date_format || 'YYYY-MM-DD').trim();
    if (!isValidDateFormat(dateFormatRaw)) {
      throw new AppError('Invalid date format specified.', 400, 'VALIDATION_ERROR');
    }

    const mapping = parseMappingInput(req.body.mapping, entry.detectedMapping);
    const skipDuplicates = req.body.skipDuplicates !== false;

    const validation = csvService.validateAndPrepareRows({
      userId: req.user.id,
      headers: entry.headers,
      rawRows: entry.rawRows,
      mapping,
      dateFormat: dateFormatRaw
    });

    const result = csvService.commitCsvImport({
      userId: req.user.id,
      filename: entry.filename,
      totalRows: validation.totalRows,
      rowsToImport: validation.validRows,
      duplicateRows: validation.duplicateRows,
      invalidRows: validation.invalidRows,
      skipDuplicates
    });

    // Invalidate preview after successful import
    previewCache.delete(previewId);

    return res.status(201).json({
      success: true,
      message: `Import finished: ${result.importedRows} transaction${result.importedRows === 1 ? '' : 's'} imported.`,
      summary: result
    });
  } catch (err) {
    return next(err);
  }
}

function downloadTemplate(_req, res) {
  const csv = csvService.getSampleCsvTemplate();
  res.setHeader('Content-Type', 'text/csv; charset=utf-8');
  res.setHeader('Content-Disposition', 'attachment; filename="oxygen-sample-template.csv"');
  return res.send(csv);
}

function getImportHistory(req, res, next) {
  try {
    const db = getDb();
    const rows = db
      .prepare(
        `SELECT id, filename, total_rows, imported_rows, skipped_rows, duplicate_rows, failed_rows, status, created_at
         FROM import_history
         WHERE user_id = ?
         ORDER BY created_at DESC, id DESC
         LIMIT 50`
      )
      .all(req.user.id);

    return res.json({ success: true, data: rows });
  } catch (err) {
    return next(err);
  }
}

function downloadErrorReport(req, res, next) {
  try {
    const id = Number.parseInt(req.params.id, 10);
    if (!Number.isInteger(id) || id <= 0) {
      throw new AppError('Invalid import history ID.', 400, 'VALIDATION_ERROR');
    }

    const db = getDb();
    const row = db
      .prepare('SELECT id, filename, error_report_json FROM import_history WHERE id = ? AND user_id = ?')
      .get(id, req.user.id);

    if (!row) {
      throw new AppError('Import record not found.', 404, 'NOT_FOUND');
    }

    let invalidRows = [];
    try {
      invalidRows = JSON.parse(row.error_report_json || '[]');
    } catch (_) {
      invalidRows = [];
    }

    const csv = csvService.buildErrorReportCsv(invalidRows);
    const safeName = row.filename.replace(/[^a-zA-Z0-9._-]/g, '_').replace(/\.csv$/i, '');
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader(
      'Content-Disposition',
      `attachment; filename="oxygen-import-errors-${safeName}-${id}.csv"`
    );
    return res.send(csv);
  } catch (err) {
    return next(err);
  }
}

function exportTransactionsCsv(req, res, next) {
  try {
    const db = getDb();
    const where = ['t.user_id = ?'];
    const params = [req.user.id];

    const type = String(req.query.type || '').trim().toLowerCase();
    if (type === 'income' || type === 'expense') {
      where.push('t.type = ?');
      params.push(type);
    }

    if (req.query.category_id && String(req.query.category_id).trim() !== '') {
      const catId = Number.parseInt(req.query.category_id, 10);
      if (!Number.isInteger(catId) || catId <= 0) {
        throw new AppError('Invalid category filter.', 400, 'VALIDATION_ERROR');
      }
      where.push('t.category_id = ?');
      params.push(catId);
    }

    if (req.query.month && req.query.year) {
      const month = Number.parseInt(req.query.month, 10);
      const year = Number.parseInt(req.query.year, 10);
      if (month >= 1 && month <= 12 && year >= 2000 && year <= 2100) {
        const start = `${year}-${String(month).padStart(2, '0')}-01`;
        const end = new Date(year, month, 0).toISOString().slice(0, 10);
        where.push('t.transaction_date BETWEEN ? AND ?');
        params.push(start, end);
      }
    } else {
      if (req.query.start_date) {
        if (!isValidISODate(req.query.start_date)) {
          throw new AppError('Invalid start_date format (expected YYYY-MM-DD).', 400, 'VALIDATION_ERROR');
        }
        where.push('t.transaction_date >= ?');
        params.push(req.query.start_date.trim());
      }
      if (req.query.end_date) {
        if (!isValidISODate(req.query.end_date)) {
          throw new AppError('Invalid end_date format (expected YYYY-MM-DD).', 400, 'VALIDATION_ERROR');
        }
        where.push('t.transaction_date <= ?');
        params.push(req.query.end_date.trim());
      }
    }

    const rows = db
      .prepare(
        `SELECT
           t.transaction_date, t.title, t.type,
           COALESCE(c.name, 'Other') AS category_name,
           t.amount, t.description, t.notes
         FROM transactions t
         LEFT JOIN categories c ON c.id = t.category_id
         WHERE ${where.join(' AND ')}
         ORDER BY t.transaction_date DESC, t.id DESC`
      )
      .all(...params);

    const csv = csvService.buildTransactionsCsv(rows);
    const stamp = new Date().toISOString().slice(0, 10);
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', `attachment; filename="oxygen-transactions-${stamp}.csv"`);
    return res.send(csv);
  } catch (err) {
    return next(err);
  }
}

module.exports = {
  previewCsv,
  confirmCsv,
  downloadTemplate,
  getImportHistory,
  downloadErrorReport,
  exportTransactionsCsv
};
