const SUPPORTED_CURRENCIES = Object.freeze({
  INR: { code: 'INR', symbol: '₹', name: 'Indian Rupee (₹)', locale: 'en-IN' },
  USD: { code: 'USD', symbol: '$', name: 'US Dollar ($)', locale: 'en-US' },
  EUR: { code: 'EUR', symbol: '€', name: 'Euro (€)', locale: 'de-DE' },
  GBP: { code: 'GBP', symbol: '£', name: 'British Pound (£)', locale: 'en-GB' },
  AUD: { code: 'AUD', symbol: 'A$', name: 'Australian Dollar (A$)', locale: 'en-AU' },
  CAD: { code: 'CAD', symbol: 'C$', name: 'Canadian Dollar (C$)', locale: 'en-CA' },
  SGD: { code: 'SGD', symbol: 'S$', name: 'Singapore Dollar (S$)', locale: 'en-SG' },
  AED: { code: 'AED', symbol: 'AED', name: 'UAE Dirham (AED)', locale: 'en-AE' },
  JPY: { code: 'JPY', symbol: '¥', name: 'Japanese Yen (¥)', locale: 'ja-JP' }
});

/**
 * Safely parse a monetary input (string or number) into integer minor units (e.g. paise/cents).
 * Uses string math to avoid IEEE-754 floating-point precision loss.
 * Returns null if invalid.
 */
function parseAmountToMinor(input) {
  if (input === null || input === undefined) return null;

  let raw = String(input).trim();
  if (!raw) return null;

  // Strip common currency symbols, whitespace, trailing "/-" and grouping commas
  raw = raw.replace(/[₹$€£¥,\s\u00A0]/g, '');
  raw = raw.replace(/\/-+$/, '');
  raw = raw.replace(/^(INR|USD|EUR|GBP|AUD|CAD|SGD|AED|JPY|Rs\.?|Re\.?)/i, '');
  raw = raw.replace(/(DR|CR|DEBIT|CREDIT)\.?$/i, '');
  raw = raw.replace(/^(DR|CR)\.?/i, '');
  raw = raw.trim();

  // Handle parentheses negative format e.g. (450.50)
  let negative = false;
  if (/^\(.+\)$/.test(raw)) {
    negative = true;
    raw = raw.slice(1, -1).trim();
  }

  if (raw.startsWith('-')) {
    negative = true;
    raw = raw.slice(1);
  } else if (raw.startsWith('+')) {
    raw = raw.slice(1);
  }

  if (!/^\d+(\.\d{1,2})?$/.test(raw)) {
    return null;
  }

  const parts = raw.split('.');
  const major = BigInt(parts[0]);
  const fracStr = (parts[1] || '').padEnd(2, '0');
  const minor = major * 100n + BigInt(fracStr);

  // Ensure safe JS integer range (up to ~90 trillion major units)
  if (minor > BigInt(Number.MAX_SAFE_INTEGER)) {
    return null;
  }

  const result = Number(minor);
  return negative ? -result : result;
}

/**
 * Convert integer minor units to a plain decimal string (e.g. 45050 -> "450.50").
 */
function minorToDecimalString(minorUnits) {
  const value = Math.trunc(Number(minorUnits) || 0);
  const sign = value < 0 ? '-' : '';
  const abs = Math.abs(value);
  const major = Math.floor(abs / 100);
  const minor = String(abs % 100).padStart(2, '0');
  return `${sign}${major}.${minor}`;
}

/**
 * Convert integer minor units to a numeric major value for Chart.js plotting.
 */
function minorToMajorNumber(minorUnits) {
  const value = Math.trunc(Number(minorUnits) || 0);
  return value / 100;
}

function isValidCurrency(code) {
  return typeof code === 'string' && Object.prototype.hasOwnProperty.call(SUPPORTED_CURRENCIES, code);
}

module.exports = {
  SUPPORTED_CURRENCIES,
  parseAmountToMinor,
  minorToDecimalString,
  minorToMajorNumber,
  isValidCurrency
};
