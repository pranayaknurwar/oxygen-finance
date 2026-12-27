const path = require('path');
const { pathToFileURL } = require('url');
const XLSX = require('xlsx');
const config = require('../config/env');
const { parseAmountToMinor, minorToDecimalString } = require('../utils/money');
const { parseFlexibleDate } = require('../utils/dates');
const { AppError } = require('../utils/errors');

const MAX_FILE_BYTES = Math.max(config.CSV_MAX_BYTES, 10 * 1024 * 1024); // 10 MB for PDFs/Excel

const ALLOWED_EXTENSIONS = ['.csv', '.tsv', '.txt', '.xlsx', '.xls', '.ods', '.pdf'];

// Smart merchant / narration -> default OXYGEN category mapping
const EXPENSE_CATEGORY_RULES = [
  {
    category: 'Food & Dining',
    keywords: [
      'swiggy', 'zomato', 'dominos', 'domino', 'mcdonald', 'kfc', 'burger king',
      'starbucks', 'cafe', 'coffee', 'restaurant', 'dining', 'bakery', 'pizza',
      'biryani', 'hotel food', 'blinkit', 'zepto', 'instamart', 'bigbasket',
      'dmart', 'd-mart', 'grocer', 'supermarket', 'jiomart', 'bbdaily', 'milk',
      'eats', 'chai', 'tea', 'subway', 'haldiram', 'barbeque', 'food'
    ]
  },
  {
    category: 'Transportation',
    keywords: [
      'uber', 'ola', 'rapido', 'namma yatri', 'auto', 'cab', 'taxi', 'metro',
      'dmrc', 'bmrc', 'irctc', 'train', 'railway', 'redbus', 'bus', 'petrol',
      'diesel', 'fuel', 'hpcl', 'bpcl', 'iocl', 'indian oil', 'bharat petroleum',
      'shell', 'fastag', 'toll', 'parking', 'transport', 'commute', 'blusmart'
    ]
  },
  {
    category: 'Shopping',
    keywords: [
      'amazon', 'flipkart', 'myntra', 'ajio', 'meesho', 'nykaa', 'snapdeal',
      'tatacliq', 'tata cliq', 'croma', 'reliance digital', 'vijay sales',
      'zara', 'h&m', 'uniqlo', 'decathlon', 'ikea', 'westside', 'pantaloons',
      'shoppers stop', 'lifestyle', 'lenskart', 'firstcry', 'shopping', 'mall', 'store', 'mart'
    ]
  },
  {
    category: 'Entertainment',
    keywords: [
      'netflix', 'spotify', 'hotstar', 'disney', 'prime video', 'youtube',
      'apple music', 'jiosaavn', 'gaana', 'sonyliv', 'zee5', 'bookmyshow',
      'pvr', 'inox', 'cinema', 'movie', 'theatre', 'steam', 'playstation',
      'xbox', 'gaming', 'concert', 'event', 'subscription', 'club', 'pub', 'bar'
    ]
  },
  {
    category: 'Bills & Utilities',
    keywords: [
      'electricity', 'power bill', 'bescom', 'mseb', 'tata power', 'adani power',
      'bses', 'tangedco', 'kseb', 'water bill', 'gas bill', 'indane', 'hp gas',
      'bharat gas', 'mahanagar gas', 'igl', 'jio', 'airtel', 'vodafone', 'vi ',
      'bsnl', 'broadband', 'act fibernet', 'hathway', 'wifi', 'recharge',
      'mobile bill', 'postpaid', 'prepaid', 'dth', 'tata play', 'dish tv',
      'utility', 'bill payment', 'bbps', 'insurance', 'lic', 'emi', 'loan', 'credit card'
    ]
  },
  {
    category: 'Healthcare',
    keywords: [
      'apollo', 'pharmeasy', '1mg', 'tata 1mg', 'netmeds', 'medplus', 'hospital',
      'clinic', 'doctor', 'dental', 'pharmacy', 'chemist', 'medical', 'diagnostic',
      'pathology', 'lab', 'health', 'practo', 'cult.fit', 'gym', 'fitness'
    ]
  },
  {
    category: 'Education',
    keywords: [
      'udemy', 'coursera', 'edx', 'unacademy', 'byju', 'upgrad', 'school',
      'college', 'university', 'tuition', 'exam', 'fees', 'books', 'kindle',
      'stationery', 'academy', 'coaching', 'education', 'library'
    ]
  },
  {
    category: 'Travel',
    keywords: [
      'makemytrip', 'goibibo', 'cleartrip', 'yatra', 'easemytrip', 'indigo',
      'air india', 'akasa', 'spicejet', 'vistara', 'flight', 'airline', 'airbnb',
      'oyo', 'agoda', 'booking.com', 'resort', 'hotel', 'lodge', 'travel', 'visa', 'holiday'
    ]
  },
  {
    category: 'Housing',
    keywords: [
      'rent', 'nobroker', 'house', 'flat', 'apartment', 'society', 'maintenance',
      'landlord', 'broker', 'lease', 'deposit', 'furniture', 'urban company', 'plumber', 'electrician'
    ]
  }
];

const INCOME_CATEGORY_RULES = [
  {
    category: 'Salary',
    keywords: ['salary', 'payroll', 'stipend', 'wages', 'paycheck', 'bonus']
  },
  {
    category: 'Freelance',
    keywords: ['freelance', 'consulting', 'upwork', 'fiverr', 'invoice', 'client payment']
  },
  {
    category: 'Business',
    keywords: ['business', 'settlement', 'merchant payout', 'sales', 'revenue', 'razorpay', 'stripe']
  },
  {
    category: 'Investments',
    keywords: ['dividend', 'interest', 'int.pd', 'int pd', 'maturity', 'redemption', 'zerodha', 'groww', 'kuvera', 'mutual fund', 'fd ', 'rd ']
  },
  {
    category: 'Gifts',
    keywords: ['gift', 'reward', 'cashback', 'prize', 'birthday', 'bonus']
  }
];

function guessCategory(title, description, type) {
  const haystack = `${title || ''} ${description || ''}`.toLowerCase();
  const rules = type === 'income' ? INCOME_CATEGORY_RULES : EXPENSE_CATEGORY_RULES;
  for (const rule of rules) {
    if (rule.keywords.some((kw) => haystack.includes(kw))) {
      return rule.category;
    }
  }
  return 'Other';
}

function cleanText(val, maxLen = 240) {
  const s = String(val || '')
    // eslint-disable-next-line no-control-regex
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, '')
    .replace(/\s+/g, ' ')
    .trim();
  return s.length > maxLen ? s.slice(0, maxLen) : s;
}

function isFailedStatusText(text) {
  return /\b(failed|declined|cancelled|canceled|pending|reversed|unsuccessful|expired|payment failed)\b/i.test(
    String(text || '')
  );
}

/**
 * Detect file format from extension and magic bytes.
 */
function detectFileType(file) {
  if (!file || !file.buffer || file.buffer.length === 0) {
    throw new AppError('Please upload a valid non-empty statement file.', 400, 'FILE_EMPTY');
  }
  if (file.size > MAX_FILE_BYTES || file.buffer.length > MAX_FILE_BYTES) {
    throw new AppError('File exceeds the maximum allowed size of 10 MB.', 400, 'FILE_TOO_LARGE');
  }

  const name = String(file.originalname || '').toLowerCase();
  const ext = path.extname(name);
  const headHex = file.buffer.subarray(0, 8).toString('hex');
  const headAscii = file.buffer.subarray(0, 8).toString('ascii');

  if (headAscii.startsWith('%PDF-') || ext === '.pdf') {
    if (!headAscii.startsWith('%PDF-')) {
      throw new AppError('File has a .pdf extension but is not a valid PDF document.', 400, 'INVALID_PDF');
    }
    return 'pdf';
  }

  if (headHex.startsWith('504b0304') || headHex.startsWith('d0cf11e0')) {
    if (['.xlsx', '.xls', '.ods'].includes(ext)) {
      return 'excel';
    }
    throw new AppError('Unsupported binary file. Please upload a PDF, Excel (.xlsx/.xls), or CSV/TSV statement.', 400, 'INVALID_FILE_TYPE');
  }

  if (['.xlsx', '.xls', '.ods'].includes(ext)) {
    return 'excel';
  }

  if (!ALLOWED_EXTENSIONS.includes(ext)) {
    throw new AppError(
      'Unsupported file format. Supported: PDF, Excel (.xlsx, .xls, .ods), CSV, TSV, and TXT statements.',
      400,
      'INVALID_FILE_TYPE'
    );
  }

  // Verify text file does not contain NUL bytes
  const sampleLen = Math.min(file.buffer.length, 8192);
  for (let i = 0; i < sampleLen; i++) {
    if (file.buffer[i] === 0x00) {
      throw new AppError('Invalid text file content (binary bytes detected).', 400, 'INVALID_FILE_CONTENT');
    }
  }

  return ext === '.tsv' ? 'tsv' : ext === '.txt' ? 'txt' : 'csv';
}

/**
 * Detect likely delimiter for CSV/TSV/TXT lines.
 */
function detectDelimiter(text, preferred = ',') {
  const sampleLines = text.split(/\r?\n/).filter((l) => l.trim().length > 0).slice(0, 25);
  const candidates = preferred === '\t' ? ['\t', ',', ';', '|'] : [',', '\t', ';', '|'];
  let bestDelim = preferred;
  let bestScore = -1;

  for (const delim of candidates) {
    const counts = sampleLines.map((line) => {
      let count = 0;
      let inQuotes = false;
      for (let i = 0; i < line.length; i++) {
        if (line[i] === '"') inQuotes = !inQuotes;
        else if (!inQuotes && line[i] === delim) count++;
      }
      return count;
    }).filter((c) => c > 0);

    if (counts.length === 0) continue;
    const freq = new Map();
    for (const c of counts) freq.set(c, (freq.get(c) || 0) + 1);
    const maxFreq = Math.max(...freq.values());
    const avgCols = counts.reduce((a, b) => a + b, 0) / counts.length;
    const score = maxFreq * Math.min(avgCols, 10);
    if (score > bestScore) {
      bestScore = score;
      bestDelim = delim;
    }
  }
  return bestDelim;
}

/**
 * RFC-4180 delimited parser supporting custom delimiter (, \t ; |).
 */
function parseDelimitedText(text, delimiter = ',') {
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
      if (field.length === 0) inQuotes = true;
      else field += ch;
    } else if (ch === delimiter) {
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

  if (field.length > 0 || row.length > 0) {
    row.push(field);
    rows.push(row);
  }

  return rows.filter((r) => r.some((cell) => String(cell ?? '').trim() !== ''));
}

/**
 * Find the real header row in bank/UPI spreadsheets (skipping metadata banners above the table).
 */
function findTableHeaderRowIndex(matrix) {
  const scanLimit = Math.min(matrix.length, 35);
  let bestIdx = 0;
  let bestScore = -1;

  for (let i = 0; i < scanLimit; i++) {
    const row = matrix[i];
    const nonEmpty = row.map((c) => String(c ?? '').trim().toLowerCase()).filter(Boolean);
    if (nonEmpty.length < 2) continue;

    let score = 0;
    const joined = nonEmpty.join(' | ');
    if (/\b(date|txn date|value date|transaction date|posting date)\b/.test(joined)) score += 4;
    if (/\b(narration|particulars|description|details|title|merchant|remarks|paid to|payee)\b/.test(joined)) score += 4;
    if (/\b(amount|debit|credit|withdrawal|deposit|dr|cr|amt)\b/.test(joined)) score += 4;
    if (/\b(balance|closing balance|running balance|category|type|ref|utr|mode)\b/.test(joined)) score += 2;
    // Penalize rows that look like data (contain actual currency numbers or dates)
    if (nonEmpty.some((c) => /^\d{2,4}[-/]\d{1,2}[-/]\d{2,4}$/.test(c))) score -= 5;
    if (nonEmpty.some((c) => /^[₹$€£]?\s*\d{1,3}(,\d{2,3})*(\.\d{1,2})$/.test(c))) score -= 3;

    if (score > bestScore && score >= 6) {
      bestScore = score;
      bestIdx = i;
    }
  }

  return bestIdx;
}

/**
 * Parse an Excel (.xlsx / .xls / .ods) buffer into table headers + data rows.
 */
function parseExcelBuffer(buffer) {
  let workbook;
  try {
    workbook = XLSX.read(buffer, { type: 'buffer', cellDates: false, raw: false });
  } catch (err) {
    throw new AppError('Could not read Excel spreadsheet. Please verify the file is not corrupted or password-protected.', 400, 'INVALID_EXCEL');
  }

  const sheetName = workbook.SheetNames.find((name) => {
    const ws = workbook.Sheets[name];
    return ws && XLSX.utils.sheet_to_json(ws, { header: 1, defval: '' }).length > 1;
  }) || workbook.SheetNames[0];

  if (!sheetName) {
    throw new AppError('Excel workbook contains no sheets.', 400, 'EXCEL_EMPTY');
  }

  const matrix = XLSX.utils.sheet_to_json(workbook.Sheets[sheetName], {
    header: 1,
    defval: '',
    raw: false
  }).filter((r) => Array.isArray(r) && r.some((c) => String(c ?? '').trim() !== ''));

  if (matrix.length < 2) {
    throw new AppError('Excel sheet contains no transaction rows.', 400, 'EXCEL_EMPTY');
  }

  const headerIdx = findTableHeaderRowIndex(matrix);
  const headers = matrix[headerIdx].map((h, i) => String(h ?? '').trim() || `Column ${i + 1}`);
  const rows = matrix.slice(headerIdx + 1).map((r) =>
    headers.map((_, idx) => String(r[idx] ?? '').trim())
  ).filter((r) => r.some((c) => c !== ''));

  // Detect bank/app name from preamble rows
  const preambleText = matrix.slice(0, headerIdx).map((r) => r.join(' ')).join(' ');
  const detectedApp = detectStatementSource(preambleText);

  if (rows.length > config.CSV_MAX_ROWS) {
    throw new AppError(
      `Spreadsheet exceeds the maximum limit of ${config.CSV_MAX_ROWS.toLocaleString()} records per import.`,
      400,
      'CSV_ROW_LIMIT'
    );
  }

  return {
    sourceFormat: 'excel',
    detectedApp,
    headers,
    rows,
    skippedCount: 0,
    note: headerIdx > 0 ? `Auto-skipped ${headerIdx} bank header/banner row${headerIdx === 1 ? '' : 's'} (Sheet: ${sheetName}).` : `Loaded Excel sheet "${sheetName}".`
  };
}

/**
 * Extract structured text lines from a PDF buffer using pdfjs-dist (supports password-protected PDFs!).
 */
async function extractPdfLines(buffer, password = '') {
  const pdfjsPath = path.join(
    path.dirname(require.resolve('pdfjs-dist/package.json')),
    'legacy',
    'build',
    'pdf.mjs'
  );
  const pdfjsLib = await import(pathToFileURL(pdfjsPath).href);

  const uint8 = new Uint8Array(buffer.buffer, buffer.byteOffset, buffer.byteLength);
  let doc;
  try {
    const loadingTask = pdfjsLib.getDocument({
      data: uint8,
      password: password || undefined,
      useSystemFonts: true,
      disableFontFace: true,
      verbosity: 0
    });
    doc = await loadingTask.promise;
  } catch (err) {
    if (err && (err.name === 'PasswordException' || /password/i.test(err.message || ''))) {
      const code = err.code === 2 ? 'PDF_WRONG_PASSWORD' : 'PDF_PASSWORD_REQUIRED';
      const msg =
        code === 'PDF_WRONG_PASSWORD'
          ? 'Incorrect PDF password. Please check and try again.'
          : 'This PDF statement is password-protected. Please enter the PDF password to unlock it.';
      throw new AppError(msg, 400, code);
    }
    throw new AppError(
      `Could not parse PDF file: ${(err && err.message) || 'Unknown PDF error'}`,
      400,
      'INVALID_PDF'
    );
  }

  const allLines = [];
  const maxPages = Math.min(doc.numPages, 150);

  for (let pageNum = 1; pageNum <= maxPages; pageNum++) {
    const page = await doc.getPage(pageNum);
    const content = await page.getTextContent();

    // Group items by Y coordinate (tolerance 3pt) to reconstruct visual rows
    const rowBuckets = [];
    for (const item of content.items) {
      const str = String(item.str || '').trim();
      if (!str) continue;
      const x = item.transform ? item.transform[4] : 0;
      const y = item.transform ? item.transform[5] : 0;

      let bucket = rowBuckets.find((b) => Math.abs(b.y - y) <= 3.5);
      if (!bucket) {
        bucket = { y, items: [] };
        rowBuckets.push(bucket);
      }
      bucket.items.push({ x, w: item.width || 0, str });
    }

    // Sort top-to-bottom (higher Y first in PDF coordinates)
    rowBuckets.sort((a, b) => b.y - a.y);

    for (const bucket of rowBuckets) {
      bucket.items.sort((a, b) => a.x - b.x);
      let lineText = '';
      let prevEnd = null;
      const columns = [];
      let currentCol = '';

      for (const it of bucket.items) {
        if (prevEnd !== null) {
          const gap = it.x - prevEnd;
          if (gap > 16) {
            // Column break
            if (currentCol.trim()) columns.push(currentCol.trim());
            currentCol = it.str;
            lineText += '  ' + it.str;
          } else {
            const sep = gap > 2 ? ' ' : '';
            currentCol += sep + it.str;
            lineText += sep + it.str;
          }
        } else {
          currentCol = it.str;
          lineText = it.str;
        }
        prevEnd = it.x + it.w;
      }
      if (currentCol.trim()) columns.push(currentCol.trim());

      const cleaned = lineText.trim();
      if (cleaned) {
        allLines.push({ page: pageNum, text: cleaned, columns });
      }
    }
  }

  try {
    await doc.destroy();
  } catch (_) {
    // ignore cleanup errors
  }

  return { numPages: doc.numPages, lines: allLines };
}

function detectStatementSource(text) {
  const lower = String(text || '').toLowerCase();
  if (lower.includes('phonepe') || lower.includes('phone pe')) return 'PhonePe';
  if (lower.includes('google pay') || lower.includes('gpay') || lower.includes('google transaction id')) return 'Google Pay';
  if (lower.includes('paytm')) return 'Paytm';
  if (lower.includes('amazon pay')) return 'Amazon Pay';
  if (lower.includes('bhim')) return 'BHIM UPI';
  if (lower.includes('cred')) return 'CRED';
  if (lower.includes('hdfc')) return 'HDFC Bank';
  if (lower.includes('icici')) return 'ICICI Bank';
  if (lower.includes('state bank of india') || /\bsbi\b/.test(lower)) return 'SBI';
  if (lower.includes('axis bank')) return 'Axis Bank';
  if (lower.includes('kotak')) return 'Kotak Mahindra';
  if (lower.includes('upi')) return 'UPI Statement';
  return 'Bank / Statement';
}

function extractLeadingDate(lineText, fallbackYear) {
  const trimmed = lineText.trim();
  const patterns = [
    /^(\d{4}[-/.]\d{1,2}[-/.]\d{1,2})\b/,
    /^([A-Za-z]{3,9}[\s,.-]+\d{1,2}(?:st|nd|rd|th)?(?:[\s,.-]+\d{2,4})?)\b/,
    /^(\d{1,2}(?:st|nd|rd|th)?[\s,./-]+[A-Za-z]{3,9}(?:[\s,./-]+\d{2,4})?)\b/,
    /^(\d{1,2}[/\-.]\d{1,2}[/\-.]\d{2,4})\b/
  ];

  for (const regex of patterns) {
    const m = regex.exec(trimmed);
    if (m) {
      const iso = parseFlexibleDate(m[1], 'DD/MM/YYYY', fallbackYear);
      if (iso) {
        return {
          raw: m[1],
          iso,
          rest: trimmed.slice(m[0].length).trim()
        };
      }
    }
  }
  return null;
}

/**
 * Find monetary tokens inside text (e.g. "₹1,250.50", "- Rs.450", "1,25,000.00 Cr", "500.00 DR").
 */
function extractAmountsFromText(text) {
  const results = [];
  const regex = /([+-]?)\s*(?:₹|Rs\.?|INR|USD|\$|€|£)?\s*(\d{1,3}(?:,\d{2,3})+(?:\.\d{1,2})?|\d+\.\d{1,2}|\d+)(?:\s*(DR|CR|DEBIT|CREDIT)\.?)?/gi;
  let match;
  while ((match = regex.exec(text)) !== null) {
    const full = match[0];
    const sign = match[1] || '';
    const numStr = match[2];
    const suffix = (match[3] || '').toUpperCase();

    const hasCurrency = /[₹$€£]|rs\.?|inr|usd/i.test(full);
    const hasDecimal = numStr.includes('.');
    const hasComma = numStr.includes(',');
    const hasDrCr = Boolean(suffix);

    // Ignore bare years (2020-2035), times, phone numbers, and UTR/ref numbers (long integers without decimals/currency)
    if (!hasCurrency && !hasDecimal && !hasComma && !hasDrCr) {
      continue;
    }
    const digitsOnly = numStr.replace(/[,.]/g, '');
    if (digitsOnly.length > 11 && !hasCurrency) continue;

    // Avoid matching reference fragments like "T261220123456" or timestamps "09:42"
    const beforeChar = match.index > 0 ? text[match.index - 1] : ' ';
    if (/[A-Za-z0-9:]/.test(beforeChar) && !hasCurrency && !sign) continue;
    const afterChar = match.index + full.length < text.length ? text[match.index + full.length] : ' ';
    if (afterChar === ':' && !hasCurrency) continue;

    const minor = parseAmountToMinor(numStr);
    if (minor === null || minor <= 0) continue;

    results.push({
      raw: full.trim(),
      amountMinor: minor,
      sign,
      suffix,
      hasCurrency,
      hasDecimal,
      hasDrCr,
      index: match.index
    });
  }
  return results;
}

function inferDirection(blockText, chosenAmount) {
  const lower = blockText.toLowerCase();
  if (chosenAmount) {
    if (chosenAmount.suffix === 'CR' || chosenAmount.suffix === 'CREDIT' || chosenAmount.sign === '+') {
      return 'income';
    }
    if (chosenAmount.suffix === 'DR' || chosenAmount.suffix === 'DEBIT' || chosenAmount.sign === '-') {
      return 'expense';
    }
  }

  // Explicit UPI / bank keywords
  if (/\b(received from|money received|credited|credit|cashback|refund|salary|deposit|received)\b/.test(lower)) {
    // Guard against "Credit card bill paid" being misclassified as income
    if (/\b(paid to credit card|credit card bill|credit card payment|debited)\b/.test(lower)) {
      return 'expense';
    }
    return 'income';
  }
  if (/\b(paid to|sent to|debited|debit|bill paid|recharge|purchase|withdrawal|withdrawn|payment to|transfer to|auto-?debit|paid)\b/.test(lower)) {
    return 'expense';
  }
  return 'expense';
}

function cleanTransactionTitle(rawBlock, chosenAmountRaw) {
  let s = rawBlock;
  // Remove UTR / Transaction ID noise from the display title
  s = s.replace(/\b(transaction id|upi transaction id|upi ref(?:\s*no\.?)?|utr(?:\s*no\.?)?|ref(?:\s*no\.?)?|order id)\s*[:#-]?\s*[A-Za-z0-9@._-]+/gi, '');
  s = s.replace(/\b\d{1,2}:\d{2}(?::\d{2})?\s*(?:am|pm)?\b/gi, '');
  if (chosenAmountRaw) {
    s = s.replace(chosenAmountRaw, '');
  }
  s = s.replace(/\b(paid by|debited from|credited to)\s+[^\n|,;]{0,40}/gi, '');
  s = s.replace(/\b(DEBIT|CREDIT|DR|CR|SUCCESS|COMPLETED|UPI|IMPS|NEFT|RTGS)\b/gi, '');
  s = s.replace(/^[\s,.:;|/-]+|[\s,.:;|/-]+$/g, '').replace(/\s+/g, ' ').trim();

  // Extract concise merchant/counterparty phrase if present
  const merchantMatch = /\b(?:paid to|sent to|received from|money received from|bill paid(?:\s+for)?|payment to|to)\s+([^,;|()]{2,60})/i.exec(rawBlock);
  if (merchantMatch && merchantMatch[1]) {
    const merchant = merchantMatch[1]
      .replace(/\b(via|using|upi|on|at|ref|utr|transaction)\b.*$/i, '')
      .replace(/^[\s,.:;|/-]+|[\s,.:;|/-]+$/g, '')
      .trim();
    if (merchant.length >= 2) {
      return cleanText(merchant, 100);
    }
  }

  // Fallback: take first meaningful segment
  const firstSegment = s.split(/\s{2,}|\|/)[0].trim();
  return cleanText(firstSegment || s || 'UPI Transaction', 100);
}

function extractUpiReference(blockText) {
  const m = /\b(?:utr(?:\s*no\.?)?|upi\s*(?:ref|transaction)\s*(?:id|no\.?)?|txn\s*id|ref(?:\s*no\.?)?)\s*[:#-]?\s*([A-Za-z0-9]{6,35})/i.exec(blockText);
  return m ? m[1] : '';
}

/**
 * Parse unstructured/semi-structured PDF or pasted UPI/Bank statement text into normalized rows.
 */
function parseStatementLines(lines, detectedApp = 'UPI / Bank Statement') {
  const rawJoined = lines.map((l) => (typeof l === 'string' ? l : l.text)).join('\n');
  // Infer dominant year from document text
  const yearMatch = /\b(20\d{2})\b/.exec(rawJoined);
  const fallbackYear = yearMatch ? Number.parseInt(yearMatch[1], 10) : new Date().getFullYear();

  const records = [];
  let currentBlock = null;
  let skippedFailed = 0;

  const flushBlock = () => {
    if (!currentBlock) return;
    const blockText = currentBlock.lines.join(' ').replace(/\s+/g, ' ').trim();
    currentBlock = null;

    if (!blockText || blockText.length < 4) return;

    // Ignore pure statement summary / opening / closing balance lines
    if (/^(opening balance|closing balance|total debit|total credit|statement summary|page \d+)/i.test(blockText)) {
      return;
    }

    // Automatically skip failed/declined/pending UPI transactions
    if (isFailedStatusText(blockText)) {
      skippedFailed++;
      return;
    }

    const amounts = extractAmountsFromText(blockText);
    if (amounts.length === 0) return;

    // Prefer explicit currency/Dr/Cr marked amount; for bank rows with [debit/credit, running_balance], pick the first amount before balance
    let chosen = amounts.find((a) => a.hasDrCr || a.sign);
    if (!chosen) {
      const currencyAmounts = amounts.filter((a) => a.hasCurrency);
      if (currencyAmounts.length >= 2) {
        chosen = currencyAmounts[0];
      } else if (currencyAmounts.length === 1) {
        chosen = currencyAmounts[0];
      } else if (amounts.length >= 2) {
        // Bank statement line like: "12/12/2026  SWIGGY  450.00  12,450.00"
        chosen = amounts[0];
      } else {
        chosen = amounts[0];
      }
    }

    const type = inferDirection(blockText, chosen);
    const title = cleanTransactionTitle(blockText, chosen.raw);
    const refId = extractUpiReference(blockText);
    const description = cleanText(blockText.replace(/\s+/g, ' '), 240);
    const notes = refId ? `Ref: ${refId} | Source: ${detectedApp}` : `Imported from ${detectedApp}`;
    const category = guessCategory(title, description, type);

    records.push([
      currentBlockDate(blockText, fallbackYear),
      title,
      type,
      category,
      minorToDecimalString(chosen.amountMinor),
      description,
      notes
    ]);
  };

  function currentBlockDate(blockText, yr) {
    const lead = extractLeadingDate(blockText, yr);
    if (lead) return lead.iso;
    const inline = /\b(\d{4}[-/.]\d{1,2}[-/.]\d{1,2}|\d{1,2}[/\-.]\d{1,2}[/\-.]\d{2,4}|\d{1,2}[\s-][A-Za-z]{3,9}[\s,-]+\d{2,4}|[A-Za-z]{3,9}[\s-]+\d{1,2}[\s,-]+\d{2,4})\b/.exec(blockText);
    return inline ? (parseFlexibleDate(inline[1], 'DD/MM/YYYY', yr) || '') : '';
  }

  for (const item of lines) {
    const text = (typeof item === 'string' ? item : item.text).trim();
    if (!text) continue;

    // Skip repeated PDF headers / footers
    if (
      /^(page \d+ of \d+|generated on|this is a system generated|statement of transactions|date\s+transaction\s+details|transaction statement for)/i.test(text)
    ) {
      continue;
    }

    const lead = extractLeadingDate(text, fallbackYear);
    if (lead) {
      flushBlock();
      currentBlock = { date: lead.iso, lines: [text] };
      continue;
    }

    // Handle standalone SMS/alert lines that contain an inline date & amount (e.g. "Debited Rs.1,299.00 ... on 22-12-26")
    const looksLikeStandaloneAlert =
      /\b(debited|credited|paid to|received from|sent to)\b/i.test(text) &&
      extractAmountsFromText(text).length > 0 &&
      /\b(\d{4}[-/.]\d{1,2}[-/.]\d{1,2}|\d{1,2}[/\-.]\d{1,2}[/\-.]\d{2,4}|\d{1,2}[\s-][A-Za-z]{3,9}[\s,-]+\d{2,4}|[A-Za-z]{3,9}[\s-]+\d{1,2}[\s,-]+\d{2,4})\b/.test(text);

    if (looksLikeStandaloneAlert) {
      flushBlock();
      currentBlock = { date: currentBlockDate(text, fallbackYear), lines: [text] };
      flushBlock();
      continue;
    }

    if (currentBlock) {
      // If current block already has an amount and next line starts a new "Paid to" / "Received from" record, split
      const blockAlreadyComplete = extractAmountsFromText(currentBlock.lines.join(' ')).length > 0;
      const lineStartsNewTxn = /^(paid to|received from|sent to|money received)\b/i.test(text);
      if (blockAlreadyComplete && lineStartsNewTxn) {
        flushBlock();
        currentBlock = { date: '', lines: [text] };
      } else if (currentBlock.lines.length < 8) {
        currentBlock.lines.push(text);
      }
    }
  }
  flushBlock();

  // Also parse single-line SMS alerts if no date-leading blocks matched (e.g. "Debited Rs.450.00 ... on 20-12-26")
  if (records.length === 0) {
    for (const item of lines) {
      const text = (typeof item === 'string' ? item : item.text).trim();
      if (!text) continue;
      if (isFailedStatusText(text)) {
        skippedFailed++;
        continue;
      }
      const dateInside = /\b(\d{4}[-/.]\d{1,2}[-/.]\d{1,2}|\d{1,2}[/\-.]\d{1,2}[/\-.]\d{2,4}|\d{1,2}[\s-][A-Za-z]{3,9}[\s,-]+\d{2,4}|[A-Za-z]{3,9}[\s-]+\d{1,2}[\s,-]+\d{2,4})\b/.exec(text);
      const iso = dateInside ? parseFlexibleDate(dateInside[1], 'DD/MM/YYYY', fallbackYear) : null;
      const amounts = extractAmountsFromText(text);
      if (iso && amounts.length > 0) {
        const chosen = amounts.find((a) => a.hasCurrency || a.hasDrCr) || amounts[0];
        const type = inferDirection(text, chosen);
        const title = cleanTransactionTitle(text, chosen.raw);
        const refId = extractUpiReference(text);
        const category = guessCategory(title, text, type);
        records.push([
          iso,
          title,
          type,
          category,
          minorToDecimalString(chosen.amountMinor),
          cleanText(text, 240),
          refId ? `Ref: ${refId} | Source: ${detectedApp}` : `Imported from ${detectedApp}`
        ]);
      }
    }
  }

  return {
    sourceFormat: 'pdf/text',
    detectedApp,
    headers: ['Date', 'Title', 'Type', 'Category', 'Amount', 'Description', 'Notes'],
    rows: records.filter((r) => Boolean(r[0])),
    skippedCount: skippedFailed,
    note:
      records.length > 0
        ? `Extracted ${records.length} transaction${records.length === 1 ? '' : 's'} from ${detectedApp}${skippedFailed > 0 ? ` (skipped ${skippedFailed} failed/pending attempt${skippedFailed === 1 ? '' : 's'})` : ''}. Please review before importing.`
        : 'No transaction rows could be automatically extracted. If this is a scanned image PDF, please copy-paste text or export CSV/Excel from your app.'
  };
}

/**
 * Check if a PDF line matrix is actually tabular (e.g. HDFC/ICICI/SBI/Axis PDF tables with clear columns)
 * and convert it if clean, otherwise fall back to UPI/block parser.
 */
function parsePdfLinesSmart(lines) {
  const fullText = lines.map((l) => l.text).join('\n');
  const detectedApp = detectStatementSource(fullText);

  // Use dedicated UPI/block extractor for UPI app statements (PhonePe, GPay, Paytm, etc.)
  const isUpiApp = ['PhonePe', 'Google Pay', 'Paytm', 'Amazon Pay', 'BHIM UPI', 'CRED'].includes(detectedApp);
  if (!isUpiApp) {
    // Check for clean tabular header row in bank PDFs
    const headerRowIdx = findTableHeaderRowIndex(lines.slice(0, 40).map((l) => l.columns));
    const candidateCols = lines[headerRowIdx] ? lines[headerRowIdx].columns : [];
    const headerJoined = candidateCols.join(' ').toLowerCase();
    const looksTabular =
      candidateCols.length >= 4 &&
      /\bdate\b/.test(headerJoined) &&
      /\b(narration|particulars|description|details)\b/.test(headerJoined) &&
      /\b(debit|credit|withdrawal|deposit|amount)\b/.test(headerJoined);

    if (looksTabular) {
      const colCount = candidateCols.length;
      const dataRows = lines
        .slice(headerRowIdx + 1)
        .filter((l) => l.columns.length >= 3 && extractLeadingDate(l.columns[0], new Date().getFullYear()))
        .map((l) => {
          const padded = l.columns.slice(0, colCount);
          while (padded.length < colCount) padded.push('');
          return padded;
        });

      if (dataRows.length >= 1) {
        return {
          sourceFormat: 'pdf',
          detectedApp,
          headers: candidateCols.map((h, i) => h || `Column ${i + 1}`),
          rows: dataRows,
          skippedCount: 0,
          note: `Detected tabular ${detectedApp} PDF statement (${dataRows.length} rows). Review column mapping below.`
        };
      }
    }
  }

  const parsed = parseStatementLines(lines, detectedApp);
  parsed.sourceFormat = 'pdf';
  return parsed;
}

/**
 * Universal entry point: parses ANY uploaded file (.csv, .tsv, .txt, .xlsx, .xls, .ods, .pdf).
 */
async function parseUploadedStatement(file, options = {}) {
  const fileType = detectFileType(file);

  if (fileType === 'pdf') {
    const { lines } = await extractPdfLines(file.buffer, options.pdfPassword || '');
    if (lines.length === 0) {
      throw new AppError(
        'This PDF appears to contain scanned images with no selectable text. Export a digital PDF, Excel, or CSV statement from your bank/UPI app, or paste the statement text below.',
        400,
        'PDF_NO_TEXT'
      );
    }
    const result = parsePdfLinesSmart(lines);
    if (result.rows.length === 0) {
      throw new AppError(
        'Could not detect transaction rows in this PDF. Try pasting the statement text directly or uploading an Excel/CSV export.',
        400,
        'PDF_PARSE_EMPTY'
      );
    }
    return result;
  }

  if (fileType === 'excel') {
    return parseExcelBuffer(file.buffer);
  }

  // Text-based: CSV, TSV, TXT
  let text = file.buffer.toString('utf8');
  if (text.charCodeAt(0) === 0xfeff) text = text.slice(1);
  if (!text.trim()) {
    throw new AppError('The uploaded file is empty.', 400, 'CSV_EMPTY');
  }

  // For .txt files without clear delimiters, route through smart UPI/SMS text parser
  const delim = detectDelimiter(text, fileType === 'tsv' ? '\t' : ',');
  const matrix = parseDelimitedText(text, delim);

  if (fileType === 'txt' && (matrix.length < 2 || matrix[0].length < 2)) {
    const lines = text.split(/\r?\n/).map((t) => ({ text: t.trim(), columns: [t.trim()] })).filter((l) => l.text);
    const detectedApp = detectStatementSource(text);
    const parsed = parseStatementLines(lines, detectedApp);
    if (parsed.rows.length === 0) {
      throw new AppError('No recognizable transactions found in the text file.', 400, 'TXT_PARSE_EMPTY');
    }
    return parsed;
  }

  if (matrix.length < 2) {
    throw new AppError('The uploaded file contains no transaction rows.', 400, 'CSV_EMPTY');
  }

  const headerIdx = findTableHeaderRowIndex(matrix);
  const headers = matrix[headerIdx].map((h, i) => String(h ?? '').trim() || `Column ${i + 1}`);
  const rows = matrix.slice(headerIdx + 1).map((r) =>
    headers.map((_, idx) => String(r[idx] ?? '').trim())
  ).filter((r) => r.some((c) => c !== ''));

  if (rows.length > config.CSV_MAX_ROWS) {
    throw new AppError(
      `File exceeds the maximum limit of ${config.CSV_MAX_ROWS.toLocaleString()} records per import.`,
      400,
      'CSV_ROW_LIMIT'
    );
  }

  const preambleText = matrix.slice(0, headerIdx).map((r) => r.join(' ')).join(' ');
  const detectedApp = detectStatementSource(`${preambleText} ${headers.join(' ')}`);

  return {
    sourceFormat: fileType,
    detectedApp,
    headers,
    rows,
    skippedCount: 0,
    note: headerIdx > 0
      ? `Auto-skipped ${headerIdx} bank preamble row${headerIdx === 1 ? '' : 's'} from ${detectedApp}.`
      : `Loaded ${fileType.toUpperCase()} file (${rows.length} rows).`
  };
}

/**
 * Parse raw pasted text (UPI statement copy-paste, SMS debit/credit alerts, email alerts).
 */
function parsePastedStatementText(rawText) {
  const text = String(rawText || '').trim();
  if (!text) {
    throw new AppError('Please paste some transaction or UPI statement text first.', 400, 'TEXT_EMPTY');
  }
  const detectedApp = detectStatementSource(text);
  const lines = text.split(/\r?\n/).map((t) => ({ text: t.trim(), columns: [t.trim()] })).filter((l) => l.text);

  // Also check if user pasted CSV/TSV text directly
  const delim = detectDelimiter(text, ',');
  if (lines.length >= 2) {
    const matrix = parseDelimitedText(text, delim);
    if (matrix.length >= 2 && matrix[0].length >= 3) {
      const headerIdx = findTableHeaderRowIndex(matrix);
      const joined = matrix[headerIdx].join(' ').toLowerCase();
      if (/\b(date|narration|title|amount|debit|credit)\b/.test(joined)) {
        const headers = matrix[headerIdx].map((h, i) => String(h ?? '').trim() || `Column ${i + 1}`);
        const rows = matrix.slice(headerIdx + 1);
        return {
          sourceFormat: 'text-table',
          detectedApp,
          headers,
          rows,
          skippedCount: 0,
          note: `Detected delimited table from pasted text (${rows.length} rows).`
        };
      }
    }
  }

  const parsed = parseStatementLines(lines, detectedApp);
  if (parsed.rows.length === 0) {
    throw new AppError(
      'Could not find transactions with both a date and amount in the pasted text.',
      400,
      'TEXT_PARSE_EMPTY'
    );
  }
  parsed.sourceFormat = 'text';
  return parsed;
}

module.exports = {
  MAX_FILE_BYTES,
  ALLOWED_EXTENSIONS,
  guessCategory,
  parseUploadedStatement,
  parsePastedStatementText,
  detectStatementSource
};
