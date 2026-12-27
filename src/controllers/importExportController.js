const crypto = require('crypto');
const { getDb } = require('../database/db');
const csvService = require('../services/csvService');
const statementParser = require('../services/statementParser');
const { isValidISODate, isValidDateFormat, getMonthBounds, formatISODate } = require('../utils/dates');
const { AppError } = require('../utils/errors');

const PREVIEW_TTL_MS = 20 * 60 * 1000;

async function prunePreviews(db) {
  await db.run('DELETE FROM import_previews WHERE expires_at <= ?', [Date.now()]);
}

async function savePreview(db, entry) {
  const now = Date.now();
  await db.run(
    `INSERT INTO import_previews
       (id, user_id, filename, size_bytes, source_format, detected_app, parser_note,
        skipped_failed_count, headers_json, raw_rows_json, detected_mapping_json,
        expires_at, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [
      entry.id,
      entry.userId,
      entry.filename,
      entry.sizeBytes,
      entry.sourceFormat,
      entry.detectedApp,
      entry.parserNote || '',
      entry.skippedFailedCount || 0,
      JSON.stringify(entry.headers),
      JSON.stringify(entry.rawRows),
      JSON.stringify(entry.detectedMapping),
      now + PREVIEW_TTL_MS,
      now
    ]
  );
}

async function loadPreview(db, previewId, userId) {
  const row = await db.get(
    'SELECT * FROM import_previews WHERE id = ? AND user_id = ? AND expires_at > ?',
    [previewId, userId, Date.now()]
  );
  if (!row) return null;

  await db.run('UPDATE import_previews SET expires_at = ? WHERE id = ?', [
    Date.now() + PREVIEW_TTL_MS,
    previewId
  ]);

  return {
    id: row.id,
    userId: row.user_id,
    filename: row.filename,
    sizeBytes: row.size_bytes,
    sourceFormat: row.source_format,
    detectedApp: row.detected_app,
    parserNote: row.parser_note,
    skippedFailedCount: row.skipped_failed_count,
    headers: JSON.parse(row.headers_json),
    rawRows: JSON.parse(row.raw_rows_json),
    detectedMapping: JSON.parse(row.detected_mapping_json)
  };
}

async function deletePreview(db, previewId, userId) {
  await db.run('DELETE FROM import_previews WHERE id = ? AND user_id = ?', [previewId, userId]);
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
    const db = getDb();
    await prunePreviews(db);

    const dateFormatRaw = String(req.body.dateFormat || 'AUTO').trim();
    const dateFormat = isValidDateFormat(dateFormatRaw) ? dateFormatRaw : 'AUTO';
    const pdfPassword = String(req.body.pdfPassword || '');

    let entry;
    let previewId;

    if (req.file) {
      const parsed = await statementParser.parseUploadedStatement(req.file, { pdfPassword });
      const detectedMapping = csvService.detectColumnMapping(parsed.headers);

      previewId = crypto.randomBytes(16).toString('hex');
      entry = {
        id: previewId,
        userId: req.user.id,
        filename: req.file.originalname,
        sizeBytes: req.file.size,
        sourceFormat: parsed.sourceFormat,
        detectedApp: parsed.detectedApp,
        parserNote: parsed.note,
        skippedFailedCount: parsed.skippedCount || 0,
        headers: parsed.headers,
        rawRows: parsed.rows,
        detectedMapping
      };
      await savePreview(db, entry);
    } else if (req.body.rawText && String(req.body.rawText).trim()) {
      const rawText = String(req.body.rawText);
      const parsed = statementParser.parsePastedStatementText(rawText);
      const detectedMapping = csvService.detectColumnMapping(parsed.headers);

      previewId = crypto.randomBytes(16).toString('hex');
      entry = {
        id: previewId,
        userId: req.user.id,
        filename: `pasted-${parsed.detectedApp.toLowerCase().replace(/[^a-z0-9]+/g, '-')}.txt`,
        sizeBytes: Buffer.byteLength(rawText, 'utf8'),
        sourceFormat: parsed.sourceFormat,
        detectedApp: parsed.detectedApp,
        parserNote: parsed.note,
        skippedFailedCount: parsed.skippedCount || 0,
        headers: parsed.headers,
        rawRows: parsed.rows,
        detectedMapping
      };
      await savePreview(db, entry);
    } else if (req.body.previewId) {
      previewId = String(req.body.previewId);
      entry = await loadPreview(db, previewId, req.user.id);
      if (!entry) {
        throw new AppError('Preview session expired. Please upload the statement again.', 404, 'PREVIEW_EXPIRED');
      }
    } else {
      throw new AppError(
        'Please upload a statement file (PDF, Excel, CSV, TSV, TXT) or paste statement text.',
        400,
        'CSV_MISSING'
      );
    }

    const mapping = parseMappingInput(req.body.mapping, entry.detectedMapping);

    const effectiveDateFormat =
      dateFormatRaw === 'AUTO' || !req.body.dateFormat
        ? (entry.sourceFormat === 'pdf' || entry.sourceFormat === 'text' ? 'AUTO' : dateFormat)
        : dateFormat;

    let validation = null;
    let mappingError = null;
    try {
      validation = await csvService.validateAndPrepareRows({
        userId: req.user.id,
        headers: entry.headers,
        rawRows: entry.rawRows,
        mapping,
        dateFormat: effectiveDateFormat
      });
    } catch (err) {
      mappingError = err.message;
    }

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

async function confirmCsv(req, res, next) {
  try {
    const db = getDb();
    await prunePreviews(db);

    const previewId = String(req.body.previewId || '').trim();
    if (!previewId) {
      throw new AppError('Missing preview session ID. Please upload your statement file again.', 400, 'PREVIEW_MISSING');
    }

    const entry = await loadPreview(db, previewId, req.user.id);
    if (!entry) {
      throw new AppError('Preview session expired. Please upload the statement again.', 404, 'PREVIEW_EXPIRED');
    }

    const dateFormatRaw = String(req.body.dateFormat || 'AUTO').trim();
    if (!isValidDateFormat(dateFormatRaw)) {
      throw new AppError('Invalid date format specified.', 400, 'VALIDATION_ERROR');
    }

    const mapping = parseMappingInput(req.body.mapping, entry.detectedMapping);
    const skipDuplicates = req.body.skipDuplicates !== false;

    const validation = await csvService.validateAndPrepareRows({
      userId: req.user.id,
      headers: entry.headers,
      rawRows: entry.rawRows,
      mapping,
      dateFormat: dateFormatRaw
    });

    const result = await csvService.commitCsvImport({
      userId: req.user.id,
      filename: entry.filename,
      totalRows: validation.totalRows,
      rowsToImport: validation.validRows,
      duplicateRows: validation.duplicateRows,
      invalidRows: validation.invalidRows,
      skipDuplicates
    });

    await deletePreview(db, previewId, req.user.id);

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

async function getImportHistory(req, res, next) {
  try {
    const db = getDb();
    const rows = await db.all(
      `SELECT id, filename, total_rows, imported_rows, skipped_rows, duplicate_rows, failed_rows, status, created_at
       FROM import_history
       WHERE user_id = ?
       ORDER BY created_at DESC, id DESC
       LIMIT 50`,
      [req.user.id]
    );

    return res.json({ success: true, data: rows });
  } catch (err) {
    return next(err);
  }
}

async function downloadErrorReport(req, res, next) {
  try {
    const id = Number.parseInt(req.params.id, 10);
    if (!Number.isInteger(id) || id <= 0) {
      throw new AppError('Invalid import history ID.', 400, 'VALIDATION_ERROR');
    }

    const db = getDb();
    const row = await db.get(
      'SELECT id, filename, error_report_json FROM import_history WHERE id = ? AND user_id = ?',
      [id, req.user.id]
    );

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
    const safeName = row.filename
      .replace(/[^a-zA-Z0-9._-]/g, '_')
      .replace(/\.(csv|pdf|xlsx|xls|ods|tsv|txt)$/i, '');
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

async function exportTransactionsCsv(req, res, next) {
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
        const bounds = getMonthBounds(year, month);
        where.push('t.transaction_date BETWEEN ? AND ?');
        params.push(bounds.startDate, bounds.endDate);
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

    const rows = await db.all(
      `SELECT
         t.transaction_date, t.title, t.type,
         COALESCE(c.name, 'Other') AS category_name,
         t.amount, t.description, t.notes
       FROM transactions t
       LEFT JOIN categories c ON c.id = t.category_id
       WHERE ${where.join(' AND ')}
       ORDER BY t.transaction_date DESC, t.id DESC`,
      params
    );

    const csv = csvService.buildTransactionsCsv(rows);
    const stamp = formatISODate(new Date());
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
