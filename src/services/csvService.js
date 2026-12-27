const crypto = require('crypto');
const config = require('../config/env');
const { getDb } = require('../database/db');
const { parseAmountToMinor, minorToDecimalString } = require('../utils/money');
const { parseDateWithFormat, parseFlexibleDate } = require('../utils/dates');
const { guessCategory } = require('./statementParser');
const { AppError } = require('../utils/errors');

const COLUMN_SYNONYMS = {
  date: [
    'date', 'transaction_date', 'txn_date', 'txndate', 'value_date',
    'posting_date', 'trans_date', 'payment_date', 'booked_date', 'timestamp'
  ],
  title: [
    'title', 'narration', 'merchant', 'name', 'particulars', 'transaction_details',
    'paid_to', 'counterparty', 'payee', 'beneficiary', 'description', 'details', 'memo'
  ],
  type: [
    'type', 'transaction_type', 'txn_type', 'txntype', 'dr_cr', 'drcr',
    'cr_dr', 'crdr', 'debit_credit', 'flow', 'direction'
  ],
  category: ['category', 'expense_category', 'category_name', 'cat', 'group', 'tag'],
  amount: [
    'amount', 'amt', 'value', 'transaction_amount', 'txn_amount',
    'amount_inr', 'inr', 'rs', 'total', 'net_amount'
  ],
  debit: [
    'debit', 'withdrawal', 'withdrawal_amt', 'withdrawal_amount', 'dr',
    'debit_amount', 'debit_amt', 'paid', 'outflow', 'expense', 'money_out'
  ],
  credit: [
    'credit', 'deposit', 'deposit_amt', 'deposit_amount', 'cr',
    'credit_amount', 'credit_amt', 'received', 'inflow', 'income', 'money_in'
  ],
  description: [
    'description', 'details', 'transaction_details', 'remarks',
    'narration', 'particulars', 'memo', 'recipient'
  ],
  notes: [
    'notes', 'note', 'comment', 'comments', 'extra',
    'utr', 'upi_ref', 'ref_no', 'chq_ref_no', 'transaction_id', 'reference'
  ]
};

/**
 * Validate uploaded buffer to ensure it is text/CSV and not binary or oversized.
 */
function validateCsvBuffer(file) {
  if (!file || !file.buffer) {
    throw new AppError('Please upload a CSV file.', 400, 'CSV_MISSING');
  }
  if (file.size > config.CSV_MAX_BYTES || file.buffer.length > config.CSV_MAX_BYTES) {
    throw new AppError('CSV file exceeds the maximum allowed size of 5 MB.', 400, 'CSV_TOO_LARGE');
  }
  if (file.buffer.length === 0) {
    throw new AppError('The uploaded CSV file is empty.', 400, 'CSV_EMPTY');
  }

  const ext = String(file.originalname || '').toLowerCase();
  if (!ext.endsWith('.csv')) {
    throw new AppError('Only .csv files are accepted.', 400, 'INVALID_FILE_TYPE');
  }

  // Inspect bytes to reject binary files masquerading as .csv
  const sampleLen = Math.min(file.buffer.length, 8192);
  for (let i = 0; i < sampleLen; i++) {
    if (file.buffer[i] === 0x00) {
      throw new AppError('Invalid file content. Please upload a plain UTF-8 CSV file.', 400, 'INVALID_CSV_CONTENT');
    }
  }

  // Reject ZIP/PDF/PNG magic headers explicitly
  const hexHead = file.buffer.subarray(0, 4).toString('hex');
  if (
    hexHead.startsWith('504b0304') || // zip/xlsx
    hexHead.startsWith('25504446') || // pdf
    hexHead.startsWith('89504e47') || // png
    hexHead.startsWith('ffd8ff')      // jpeg
  ) {
    throw new AppError('Invalid file content. Please upload a valid CSV text file.', 400, 'INVALID_CSV_CONTENT');
  }

  let text = file.buffer.toString('utf8');
  if (text.charCodeAt(0) === 0xfeff) {
    text = text.slice(1); // Strip UTF-8 BOM
  }
  if (!text.trim()) {
    throw new AppError('The uploaded CSV file contains no data.', 400, 'CSV_EMPTY');
  }
  return text;
}

/**
 * RFC-4180 compliant CSV parser supporting quotes, escaped quotes (""), commas, and CRLF/LF.
 */
function parseCsvText(text) {
  const rows = [];
  let row = [];
  let field = '';
  let inQuotes = false;

  for (let i = 0; i < text.length; i++) {
    const ch = text[i];

    if (inQuotes) {
      if (ch === '"') {
        if (text[i + 1] === '"') {
          field += '"';
          i++;
        } else {
          inQuotes = false;
        }
      } else {
        field += ch;
      }
      continue;
    }

    if (ch === '"') {
      if (field.length === 0) {
        inQuotes = true;
      } else {
        field += ch;
      }
    } else if (ch === ',') {
      row.push(field);
      field = '';
    } else if (ch === '\r') {
      if (text[i + 1] === '\n') i++;
      row.push(field);
      rows.push(row);
      row = [];
      field = '';
    } else if (ch === '\n') {
      row.push(field);
      rows.push(row);
      row = [];
      field = '';
    } else {
      field += ch;
    }
  }

  if (inQuotes) {
    throw new AppError('Malformed CSV: unclosed quotation mark detected.', 400, 'CSV_MALFORMED');
  }

  if (field.length > 0 || row.length > 0) {
    row.push(field);
    rows.push(row);
  }

  // Filter out completely blank rows
  const nonEmptyRows = rows.filter((r) => r.some((cell) => String(cell).trim() !== ''));
  if (nonEmptyRows.length === 0) {
    throw new AppError('The uploaded CSV file contains no readable rows.', 400, 'CSV_EMPTY');
  }

  const headers = nonEmptyRows[0].map((h) => String(h).trim());
  if (headers.every((h) => !h)) {
    throw new AppError('CSV header row is empty or invalid.', 400, 'CSV_INVALID_HEADER');
  }

  const dataRows = nonEmptyRows.slice(1);
  if (dataRows.length > config.CSV_MAX_ROWS) {
    throw new AppError(
      `CSV exceeds the maximum limit of ${config.CSV_MAX_ROWS.toLocaleString()} records per import.`,
      400,
      'CSV_ROW_LIMIT'
    );
  }

  return { headers, rows: dataRows };
}

function normalizeHeader(h) {
  return String(h || '')
    .trim()
    .toLowerCase()
    .replace(/[\s\-]+/g, '_')
    .replace(/[^a-z0-9_]/g, '');
}

/**
 * Automatically detect standard OXYGEN fields from arbitrary CSV headers.
 */
function detectColumnMapping(headers) {
  const normalized = headers.map(normalizeHeader);
  const mapping = {
    date: null,
    title: null,
    type: null,
    category: null,
    amount: null,
    debit: null,
    credit: null,
    description: null,
    notes: null
  };

  const usedIndices = new Set();

  // First pass: exact priority matches across synonym lists
  for (const field of ['date', 'title', 'type', 'category', 'amount', 'debit', 'credit', 'description', 'notes']) {
    const synonyms = COLUMN_SYNONYMS[field];
    for (const syn of synonyms) {
      const idx = normalized.findIndex((h, i) => h === syn && !usedIndices.has(i));
      if (idx !== -1) {
        mapping[field] = headers[idx];
        // Allow description/title sharing only if no separate column exists
        if (field !== 'title' || syn !== 'description') {
          usedIndices.add(idx);
        }
        break;
      }
    }
  }

  // Second pass: substring matching for unmapped fields
  for (const field of ['date', 'title', 'type', 'category', 'amount', 'debit', 'credit', 'description', 'notes']) {
    if (mapping[field]) continue;
    const synonyms = COLUMN_SYNONYMS[field];
    const idx = normalized.findIndex(
      (h, i) => !usedIndices.has(i) && synonyms.some((syn) => h.includes(syn))
    );
    if (idx !== -1) {
      mapping[field] = headers[idx];
      usedIndices.add(idx);
    }
  }

  return mapping;
}

function sanitizeImportedText(val, maxLen = 250) {
  const cleaned = String(val || '')
    // eslint-disable-next-line no-control-regex
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, '')
    .trim();
  return cleaned.length > maxLen ? cleaned.slice(0, maxLen) : cleaned;
}

function normalizeType(rawType) {
  const val = String(rawType || '').trim().toLowerCase();
  if (!val) return null;
  if (['expense', 'exp', 'debit', 'dr', 'withdrawal', 'outflow', 'payment', 'spend'].includes(val)) {
    return 'expense';
  }
  if (['income', 'inc', 'credit', 'cr', 'deposit', 'inflow', 'salary', 'refund'].includes(val)) {
    return 'income';
  }
  return null;
}

/**
 * Compute deterministic SHA-256 fingerprint for duplicate detection.
 */
function computeFingerprint(userId, txDate, type, amountMinor, title, description, occurrence = 1) {
  const payload = [
    String(userId),
    txDate,
    type,
    String(amountMinor),
    String(title || '').trim().toLowerCase().replace(/\s+/g, ' '),
    String(description || '').trim().toLowerCase().replace(/\s+/g, ' '),
    String(occurrence)
  ].join('|');
  return crypto.createHash('sha256').update(payload).digest('hex');
}

function computeBaseKey(userId, txDate, type, amountMinor, title, description) {
  return [
    String(userId),
    txDate,
    type,
    String(amountMinor),
    String(title || '').trim().toLowerCase().replace(/\s+/g, ' '),
    String(description || '').trim().toLowerCase().replace(/\s+/g, ' ')
  ].join('|');
}

/**
 * Validate parsed CSV rows with explicit mapping & dateFormat, resolving categories and duplicates.
 */
function validateAndPrepareRows({ userId, headers, rawRows, mapping, dateFormat = 'YYYY-MM-DD' }) {
  const db = getDb();
  const headerIndex = new Map(headers.map((h, i) => [h, i]));

  const getCell = (row, colName) => {
    if (!colName) return '';
    const idx = headerIndex.get(colName);
    if (idx === undefined || idx >= row.length) return '';
    return String(row[idx] ?? '').trim();
  };

  // Validate required column mapping
  if (!mapping.date) {
    throw new AppError('Required column mapping missing: Date.', 400, 'MAPPING_MISSING_DATE');
  }
  if (!mapping.title && !mapping.description) {
    throw new AppError('Required column mapping missing: Title (or Description).', 400, 'MAPPING_MISSING_TITLE');
  }
  if (!mapping.amount && !mapping.debit && !mapping.credit) {
    throw new AppError(
      'Required column mapping missing: Amount (or Debit / Credit columns).',
      400,
      'MAPPING_MISSING_AMOUNT'
    );
  }

  // Load user categories for matching
  const categories = db
    .prepare('SELECT id, name, type FROM categories WHERE user_id = ?')
    .all(userId);
  const categoryMap = new Map();
  const fallbackCategory = { expense: null, income: null };

  for (const cat of categories) {
    const key = `${cat.type}:${cat.name.trim().toLowerCase()}`;
    categoryMap.set(key, cat);
    if (cat.name.trim().toLowerCase() === 'other') {
      fallbackCategory[cat.type] = cat;
    }
  }

  // Existing fingerprints and base keys for accurate duplicate detection
  const existingRows = db
    .prepare(
      'SELECT transaction_date, type, amount, title, description, import_fingerprint FROM transactions WHERE user_id = ?'
    )
    .all(userId);

  const existingFingerprints = new Set();
  const existingBaseCounts = new Map();
  for (const r of existingRows) {
    if (r.import_fingerprint) {
      existingFingerprints.add(r.import_fingerprint);
    }
    const baseKey = computeBaseKey(
      userId,
      r.transaction_date,
      r.type,
      r.amount,
      r.title,
      r.description
    );
    existingBaseCounts.set(baseKey, (existingBaseCounts.get(baseKey) || 0) + 1);
  }

  const fileBaseCounts = new Map();
  const validRows = [];
  const invalidRows = [];
  const duplicateRows = [];

  for (let i = 0; i < rawRows.length; i++) {
    const rowNumber = i + 2; // 1-based accounting for header row
    const row = rawRows[i];
    const errors = [];

    const rawDate = getCell(row, mapping.date);
    const rawTitle = getCell(row, mapping.title) || getCell(row, mapping.description);
    const rawDesc = getCell(row, mapping.description);
    const rawNotes = getCell(row, mapping.notes);
    const rawCat = getCell(row, mapping.category);
    const rawType = getCell(row, mapping.type);
    const rawAmount = getCell(row, mapping.amount);
    const rawDebit = getCell(row, mapping.debit);
    const rawCredit = getCell(row, mapping.credit);

    const parsedDate =
      dateFormat === 'AUTO'
        ? parseFlexibleDate(rawDate, 'DD/MM/YYYY')
        : parseDateWithFormat(rawDate, dateFormat);
    if (!parsedDate) {
      errors.push(`Invalid date "${rawDate}" for format ${dateFormat}`);
    }

    const title = sanitizeImportedText(rawTitle, 140);
    if (!title) {
      errors.push('Title is required');
    }

    let type = null;
    let amountMinor = null;

    if (mapping.debit || mapping.credit) {
      const debitVal = rawDebit ? parseAmountToMinor(rawDebit) : 0;
      const creditVal = rawCredit ? parseAmountToMinor(rawCredit) : 0;

      if (rawDebit && debitVal === null) errors.push(`Invalid debit amount "${rawDebit}"`);
      if (rawCredit && creditVal === null) errors.push(`Invalid credit amount "${rawCredit}"`);

      if (debitVal !== null && creditVal !== null) {
        if (Math.abs(debitVal) > 0 && Math.abs(creditVal) > 0) {
          errors.push('Both debit and credit contain non-zero values');
        } else if (Math.abs(debitVal) > 0) {
          type = 'expense';
          amountMinor = Math.abs(debitVal);
        } else if (Math.abs(creditVal) > 0) {
          type = 'income';
          amountMinor = Math.abs(creditVal);
        } else if (mapping.amount && rawAmount) {
          const parsedAmt = parseAmountToMinor(rawAmount);
          if (parsedAmt === null || parsedAmt === 0) {
            errors.push(`Amount must be a positive number (got "${rawAmount}")`);
          } else {
            amountMinor = Math.abs(parsedAmt);
            type = normalizeType(rawType) || (parsedAmt < 0 ? 'expense' : null);
          }
        } else {
          errors.push('Row has zero or missing debit/credit amount');
        }
      }
    } else {
      const parsedAmt = parseAmountToMinor(rawAmount);
      if (parsedAmt === null || parsedAmt === 0) {
        errors.push(`Amount must be a positive number (got "${rawAmount}")`);
      } else if (parsedAmt < 0 && !rawType) {
        amountMinor = Math.abs(parsedAmt);
        type = 'expense';
      } else if (parsedAmt < 0) {
        errors.push(`Amount must be positive (got "${rawAmount}")`);
      } else {
        amountMinor = parsedAmt;
      }

      if (!type && rawType) {
        type = normalizeType(rawType);
        if (!type) {
          errors.push(`Invalid transaction type "${rawType}" (expected income or expense)`);
        }
      }

      // Check Dr/Cr suffix embedded in rawAmount cell (e.g. "450.00 DR", "12,000.00 CR")
      if (!type && rawAmount) {
        if (/\b(DR|DEBIT)\.?$/i.test(rawAmount)) type = 'expense';
        else if (/\b(CR|CREDIT)\.?$/i.test(rawAmount)) type = 'income';
      }
    }

    if (!type) {
      errors.push('Transaction type is required (income or expense)');
    }

    // Category resolution (auto-categorize UPI / bank narrations when category cell is blank)
    let categoryId = null;
    let categoryName = 'Other';
    let categoryWarning = null;
    let effectiveRawCat = rawCat;

    if (type) {
      if (!effectiveRawCat) {
        const guessed = guessCategory(title, rawDesc, type);
        if (guessed && guessed !== 'Other') {
          effectiveRawCat = guessed;
        }
      }

      if (effectiveRawCat) {
        const cleanCat = sanitizeImportedText(effectiveRawCat, 60);
        const match = categoryMap.get(`${type}:${cleanCat.toLowerCase()}`);
        if (match) {
          categoryId = match.id;
          categoryName = match.name;
        } else {
          categoryName = cleanCat;
          if (fallbackCategory[type]) {
            categoryId = fallbackCategory[type].id;
            categoryWarning = `New category "${cleanCat}" will be created`;
          } else {
            categoryWarning = `New category "${cleanCat}" will be created`;
          }
        }
      } else if (fallbackCategory[type]) {
        categoryId = fallbackCategory[type].id;
        categoryName = fallbackCategory[type].name;
      }
    }

    if (errors.length > 0) {
      invalidRows.push({
        rowNumber,
        raw: {
          date: rawDate,
          title: rawTitle,
          type: rawType,
          category: rawCat,
          amount: rawAmount || rawDebit || rawCredit,
          description: rawDesc,
          notes: rawNotes
        },
        errors
      });
      continue;
    }

    const description = sanitizeImportedText(rawDesc, 500);
    const notes = sanitizeImportedText(rawNotes, 500);

    const baseKey = computeBaseKey(userId, parsedDate, type, amountMinor, title, description);
    const occurrence = (fileBaseCounts.get(baseKey) || 0) + 1;
    fileBaseCounts.set(baseKey, occurrence);

    const fingerprint = computeFingerprint(
      userId,
      parsedDate,
      type,
      amountMinor,
      title,
      description,
      occurrence
    );

    const existingCount = existingBaseCounts.get(baseKey) || 0;
    const isDuplicate =
      existingFingerprints.has(fingerprint) ||
      occurrence <= existingCount;

    const record = {
      rowNumber,
      transaction_date: parsedDate,
      title,
      type,
      category_id: categoryId,
      category_name: categoryName,
      raw_category: sanitizeImportedText(effectiveRawCat, 60),
      createCategory: Boolean(effectiveRawCat && !categoryMap.has(`${type}:${sanitizeImportedText(effectiveRawCat, 60).toLowerCase()}`)),
      amount: amountMinor,
      description,
      notes,
      fingerprint,
      isDuplicate,
      duplicateReason: existingFingerprints.has(fingerprint)
        ? 'Already imported previously'
        : occurrence <= existingCount
          ? 'Matches an existing transaction'
          : null,
      warning: categoryWarning
    };

    if (isDuplicate) {
      duplicateRows.push(record);
    } else {
      validRows.push(record);
    }
  }

  return {
    totalRows: rawRows.length,
    validRows,
    duplicateRows,
    invalidRows
  };
}

/**
 * Neutralize spreadsheet formula injection and properly escape RFC-4180 CSV cells.
 */
function escapeCsvCell(value, neutralizeFormulas = true) {
  let str = value === null || value === undefined ? '' : String(value);
  if (neutralizeFormulas && str.length > 0 && /^[=+\-@\t\r]/.test(str)) {
    str = `'${str}`;
  }
  if (/[",\r\n]/.test(str)) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

/**
 * Generate a complete UTF-8 CSV string from rows and headers.
 */
function buildCsvString(headers, rows, neutralizeFormulas = true) {
  const headerLine = headers.map((h) => escapeCsvCell(h, false)).join(',');
  const dataLines = rows.map((r) =>
    r.map((cell) => escapeCsvCell(cell, neutralizeFormulas)).join(',')
  );
  return `\uFEFF${[headerLine, ...dataLines].join('\r\n')}\r\n`;
}

function buildTransactionsCsv(transactions) {
  const headers = ['Date', 'Title', 'Type', 'Category', 'Amount', 'Description', 'Notes'];
  const rows = transactions.map((tx) => [
    tx.transaction_date,
    tx.title,
    tx.type,
    tx.category_name || 'Other',
    minorToDecimalString(tx.amount),
    tx.description || '',
    tx.notes || ''
  ]);
  return buildCsvString(headers, rows, true);
}

function buildErrorReportCsv(invalidRows) {
  const headers = ['Row', 'Date', 'Title', 'Type', 'Category', 'Amount', 'Description', 'Notes', 'Errors'];
  const rows = invalidRows.map((item) => [
    item.rowNumber,
    item.raw?.date || '',
    item.raw?.title || '',
    item.raw?.type || '',
    item.raw?.category || '',
    item.raw?.amount || '',
    item.raw?.description || '',
    item.raw?.notes || '',
    (item.errors || []).join('; ')
  ]);
  return buildCsvString(headers, rows, true);
}

function getSampleCsvTemplate() {
  const headers = ['Date', 'Title', 'Type', 'Category', 'Amount', 'Description', 'Notes'];
  const rows = [
    ['2026-12-01', 'Groceries', 'expense', 'Food & Dining', '450', 'Weekly groceries', 'Supermarket'],
    ['2026-12-02', 'Salary', 'income', 'Salary', '50000', 'Monthly salary', 'December salary'],
    ['2026-12-05', 'Electricity Bill', 'expense', 'Bills & Utilities', '1850.50', 'Monthly power bill', 'Auto-debit'],
    ['2026-12-08', 'Freelance Design', 'income', 'Freelance', '12000', 'UI dashboard project', 'Client invoice #104']
  ];
  return buildCsvString(headers, rows, false);
}

/**
 * Commit validated rows inside a single atomic SQLite transaction.
 * If any unexpected DB error happens, zero records are left partially inserted.
 */
function commitCsvImport({
  userId,
  filename,
  totalRows,
  rowsToImport,
  duplicateRows,
  invalidRows,
  skipDuplicates = true
}) {
  const db = getDb();

  const candidateRows = skipDuplicates
    ? rowsToImport
    : [...rowsToImport, ...duplicateRows];

  const getCategoryStmt = db.prepare(
    'SELECT id FROM categories WHERE user_id = ? AND LOWER(name) = LOWER(?) AND type = ?'
  );
  const insertCategoryStmt = db.prepare(
    'INSERT INTO categories (user_id, name, type, icon) VALUES (?, ?, ?, ?)'
  );
  const insertTxStmt = db.prepare(`
    INSERT INTO transactions
      (user_id, title, amount, type, category_id, transaction_date, description, notes, import_fingerprint)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
  `);
  const insertHistoryStmt = db.prepare(`
    INSERT INTO import_history
      (user_id, filename, total_rows, imported_rows, skipped_rows, duplicate_rows, failed_rows, status, error_report_json)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
  `);

  const runImport = db.transaction(() => {
    let importedCount = 0;
    let skippedDuplicateCount = skipDuplicates ? duplicateRows.length : 0;

    for (const row of candidateRows) {
      let categoryId = row.category_id;

      if (row.createCategory && row.raw_category) {
        const existing = getCategoryStmt.get(userId, row.raw_category, row.type);
        if (existing) {
          categoryId = existing.id;
        } else {
          const created = insertCategoryStmt.run(
            userId,
            row.raw_category,
            row.type,
            row.type === 'income' ? 'coins' : 'tag'
          );
          categoryId = Number(created.lastInsertRowid);
        }
      }

      // If user explicitly chose NOT to skip duplicates, omit fingerprint so unique index allows re-import
      const fpToStore = row.isDuplicate && !skipDuplicates ? null : row.fingerprint;

      try {
        insertTxStmt.run(
          userId,
          row.title,
          row.amount,
          row.type,
          categoryId,
          row.transaction_date,
          row.description || '',
          row.notes || '',
          fpToStore
        );
        importedCount++;
      } catch (err) {
        if (err && err.code === 'SQLITE_CONSTRAINT_UNIQUE') {
          skippedDuplicateCount++;
        } else {
          throw err; // triggers full transaction rollback
        }
      }
    }

    const failedCount = invalidRows.length;
    const status =
      importedCount === 0 && failedCount > 0
        ? 'failed'
        : failedCount > 0
          ? 'partial'
          : 'completed';

    const historyInfo = insertHistoryStmt.run(
      userId,
      sanitizeImportedText(filename || 'import.csv', 180),
      totalRows,
      importedCount,
      skippedDuplicateCount,
      duplicateRows.length,
      failedCount,
      status,
      JSON.stringify(invalidRows)
    );

    return {
      importId: Number(historyInfo.lastInsertRowid),
      totalRows,
      importedRows: importedCount,
      duplicateRows: duplicateRows.length,
      skippedRows: skippedDuplicateCount,
      invalidRows: failedCount,
      failedRows: failedCount,
      status
    };
  });

  return runImport();
}

module.exports = {
  validateCsvBuffer,
  parseCsvText,
  detectColumnMapping,
  validateAndPrepareRows,
  escapeCsvCell,
  buildCsvString,
  buildTransactionsCsv,
  buildErrorReportCsv,
  getSampleCsvTemplate,
  commitCsvImport
};
