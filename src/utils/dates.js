const SUPPORTED_DATE_FORMATS = ['YYYY-MM-DD', 'DD/MM/YYYY', 'MM/DD/YYYY', 'AUTO'];

const MONTH_NAME_MAP = {
  jan: 1, january: 1,
  feb: 2, february: 2,
  mar: 3, march: 3,
  apr: 4, april: 4,
  may: 5,
  jun: 6, june: 6,
  jul: 7, july: 7,
  aug: 8, august: 8,
  sep: 9, sept: 9, september: 9,
  oct: 10, october: 10,
  nov: 11, november: 11,
  dec: 12, december: 12
};

function expandTwoDigitYear(yy) {
  const n = Number.parseInt(yy, 10);
  return n >= 70 ? 1900 + n : 2000 + n;
}

function pad2(num) {
  return String(num).padStart(2, '0');
}

function formatISODate(date) {
  return `${date.getFullYear()}-${pad2(date.getMonth() + 1)}-${pad2(date.getDate())}`;
}

function isValidCalendarDate(year, month, day) {
  if (!Number.isInteger(year) || !Number.isInteger(month) || !Number.isInteger(day)) {
    return false;
  }
  if (year < 1900 || year > 2100 || month < 1 || month > 12 || day < 1 || day > 31) {
    return false;
  }
  const d = new Date(Date.UTC(year, month - 1, day));
  return (
    d.getUTCFullYear() === year &&
    d.getUTCMonth() === month - 1 &&
    d.getUTCDate() === day
  );
}

/**
 * Strictly validate an ISO date string YYYY-MM-DD.
 */
function isValidISODate(str) {
  if (typeof str !== 'string') return false;
  const trimmed = str.trim();
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(trimmed);
  if (!match) return false;
  return isValidCalendarDate(
    Number.parseInt(match[1], 10),
    Number.parseInt(match[2], 10),
    Number.parseInt(match[3], 10)
  );
}

/**
 * Parse a date string using an explicit format (YYYY-MM-DD, DD/MM/YYYY, MM/DD/YYYY).
 * Returns normalized YYYY-MM-DD or null if invalid.
 */
function parseDateWithFormat(str, format = 'YYYY-MM-DD') {
  if (typeof str !== 'string') return null;
  const raw = str.trim();
  if (!raw) return null;

  // Accept ISO datetime prefix (e.g. 2026-12-01T00:00:00Z) when format is YYYY-MM-DD
  if (format === 'YYYY-MM-DD') {
    const match = /^(\d{4})[-/](\d{1,2})[-/](\d{1,2})(?:[T\s].*)?$/.exec(raw);
    if (!match) return null;
    const y = Number.parseInt(match[1], 10);
    const m = Number.parseInt(match[2], 10);
    const d = Number.parseInt(match[3], 10);
    return isValidCalendarDate(y, m, d) ? `${y}-${pad2(m)}-${pad2(d)}` : null;
  }

  if (format === 'DD/MM/YYYY') {
    const match = /^(\d{1,2})[/\-.](\d{1,2})[/\-.](\d{4})$/.exec(raw);
    if (!match) return null;
    const d = Number.parseInt(match[1], 10);
    const m = Number.parseInt(match[2], 10);
    const y = Number.parseInt(match[3], 10);
    return isValidCalendarDate(y, m, d) ? `${y}-${pad2(m)}-${pad2(d)}` : null;
  }

  if (format === 'MM/DD/YYYY') {
    const match = /^(\d{1,2})[/\-.](\d{1,2})[/\-.](\d{4})$/.exec(raw);
    if (!match) return null;
    const m = Number.parseInt(match[1], 10);
    const d = Number.parseInt(match[2], 10);
    const y = Number.parseInt(match[3], 10);
    return isValidCalendarDate(y, m, d) ? `${y}-${pad2(m)}-${pad2(d)}` : null;
  }

  if (format === 'AUTO') {
    return parseFlexibleDate(raw, 'DD/MM/YYYY');
  }

  return null;
}

/**
 * Flexibly parse common bank, UPI (PhonePe/GPay/Paytm), and spreadsheet date strings.
 * Handles: YYYY-MM-DD, DD/MM/YYYY, MM/DD/YYYY, DD-MM-YY, "20 Dec, 2026", "Dec 20, 2026",
 * "20-Dec-2026", "20-Dec-26", "20 Dec", Excel serial numbers, etc.
 */
function parseFlexibleDate(input, preferredNumericFormat = 'DD/MM/YYYY', fallbackYear = new Date().getFullYear()) {
  if (input === null || input === undefined) return null;

  // Excel serial date numbers (e.g. 46012)
  if (typeof input === 'number' && Number.isFinite(input) && input > 20000 && input < 80000) {
    const excelEpoch = Date.UTC(1899, 11, 30);
    const d = new Date(excelEpoch + Math.round(input) * 86400000);
    return `${d.getUTCFullYear()}-${pad2(d.getUTCMonth() + 1)}-${pad2(d.getUTCDate())}`;
  }

  if (input instanceof Date && !Number.isNaN(input.getTime())) {
    return formatISODate(input);
  }

  const raw = String(input).trim().replace(/\s+/g, ' ');
  if (!raw) return null;

  // 1. ISO YYYY-MM-DD or YYYY/MM/DD (with optional time)
  let m = /^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})(?:[T\s].*)?$/.exec(raw);
  if (m) {
    const y = Number.parseInt(m[1], 10);
    const mo = Number.parseInt(m[2], 10);
    const d = Number.parseInt(m[3], 10);
    if (isValidCalendarDate(y, mo, d)) return `${y}-${pad2(mo)}-${pad2(d)}`;
  }

  // 2. Named month first: "Dec 20, 2026" / "Dec 20 2026" / "December 20, 2026" / "Dec 20"
  m = /^([A-Za-z]{3,9})[\s.,-]+(\d{1,2})(?:st|nd|rd|th)?(?:[\s,.-]+(\d{2,4}))?(?:\s+.*)?$/.exec(raw);
  if (m && MONTH_NAME_MAP[m[1].toLowerCase()]) {
    const mo = MONTH_NAME_MAP[m[1].toLowerCase()];
    const d = Number.parseInt(m[2], 10);
    const y = m[3] ? (m[3].length === 2 ? expandTwoDigitYear(m[3]) : Number.parseInt(m[3], 10)) : fallbackYear;
    if (isValidCalendarDate(y, mo, d)) return `${y}-${pad2(mo)}-${pad2(d)}`;
  }

  // 3. Day first with named month: "20 Dec, 2026" / "20-Dec-2026" / "20-Dec-26" / "20 Dec"
  m = /^(\d{1,2})(?:st|nd|rd|th)?[\s,./-]+([A-Za-z]{3,9})(?:[\s,./-]+(\d{2,4}))?(?:\s+.*)?$/.exec(raw);
  if (m && MONTH_NAME_MAP[m[2].toLowerCase()]) {
    const d = Number.parseInt(m[1], 10);
    const mo = MONTH_NAME_MAP[m[2].toLowerCase()];
    const y = m[3] ? (m[3].length === 2 ? expandTwoDigitYear(m[3]) : Number.parseInt(m[3], 10)) : fallbackYear;
    if (isValidCalendarDate(y, mo, d)) return `${y}-${pad2(mo)}-${pad2(d)}`;
  }

  // 4. Numeric DD/MM/YYYY, MM/DD/YYYY, DD-MM-YY
  m = /^(\d{1,2})[/\-.](\d{1,2})[/\-.](\d{2,4})(?:[T\s].*)?$/.exec(raw);
  if (m) {
    const p1 = Number.parseInt(m[1], 10);
    const p2 = Number.parseInt(m[2], 10);
    const y = m[3].length === 2 ? expandTwoDigitYear(m[3]) : Number.parseInt(m[3], 10);

    // If one part > 12, resolve unambiguously
    if (p1 > 12 && p2 <= 12 && isValidCalendarDate(y, p2, p1)) {
      return `${y}-${pad2(p2)}-${pad2(p1)}`;
    }
    if (p2 > 12 && p1 <= 12 && isValidCalendarDate(y, p1, p2)) {
      return `${y}-${pad2(p1)}-${pad2(p2)}`;
    }

    if (preferredNumericFormat === 'MM/DD/YYYY' && isValidCalendarDate(y, p1, p2)) {
      return `${y}-${pad2(p1)}-${pad2(p2)}`;
    }
    if (isValidCalendarDate(y, p2, p1)) {
      return `${y}-${pad2(p2)}-${pad2(p1)}`;
    }
  }

  return null;
}

/**
 * Compute startDate / endDate (YYYY-MM-DD) for dashboard presets.
 */
function resolveDateRange(period = 'this_month', customStart = null, customEnd = null, now = new Date()) {
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  let start;
  let end;

  switch (period) {
    case 'today':
      start = new Date(today);
      end = new Date(today);
      break;
    case 'this_week': {
      const dayOfWeek = today.getDay(); // 0=Sun..6=Sat
      const diffToMonday = dayOfWeek === 0 ? 6 : dayOfWeek - 1;
      start = new Date(today);
      start.setDate(today.getDate() - diffToMonday);
      end = new Date(today);
      break;
    }
    case 'last_month':
      start = new Date(today.getFullYear(), today.getMonth() - 1, 1);
      end = new Date(today.getFullYear(), today.getMonth(), 0);
      break;
    case 'this_year':
      start = new Date(today.getFullYear(), 0, 1);
      end = new Date(today.getFullYear(), 11, 31);
      break;
    case 'all_time':
      return { period: 'all_time', startDate: '1900-01-01', endDate: '2100-12-31' };
    case 'custom':
      if (isValidISODate(customStart) && isValidISODate(customEnd)) {
        const s = customStart.trim();
        const e = customEnd.trim();
        if (s <= e) {
          return { period: 'custom', startDate: s, endDate: e };
        }
      }
      // Fallback to this month if custom dates invalid
      start = new Date(today.getFullYear(), today.getMonth(), 1);
      end = new Date(today.getFullYear(), today.getMonth() + 1, 0);
      return { period: 'this_month', startDate: formatISODate(start), endDate: formatISODate(end) };
    case 'this_month':
    default:
      start = new Date(today.getFullYear(), today.getMonth(), 1);
      end = new Date(today.getFullYear(), today.getMonth() + 1, 0);
      period = 'this_month';
      break;
  }

  return {
    period,
    startDate: formatISODate(start),
    endDate: formatISODate(end)
  };
}

function getMonthBounds(year, month) {
  const start = new Date(year, month - 1, 1);
  const end = new Date(year, month, 0);
  return {
    startDate: formatISODate(start),
    endDate: formatISODate(end)
  };
}

function getDaysBetweenInclusive(startDateStr, endDateStr) {
  const [sy, sm, sd] = startDateStr.split('-').map(Number);
  const [ey, em, ed] = endDateStr.split('-').map(Number);
  const start = Date.UTC(sy, sm - 1, sd);
  const end = Date.UTC(ey, em - 1, ed);
  const diff = Math.floor((end - start) / (24 * 60 * 60 * 1000));
  return Math.max(1, diff + 1);
}

function isValidDateFormat(fmt) {
  return SUPPORTED_DATE_FORMATS.includes(fmt);
}

module.exports = {
  SUPPORTED_DATE_FORMATS,
  formatISODate,
  isValidISODate,
  parseDateWithFormat,
  parseFlexibleDate,
  resolveDateRange,
  getMonthBounds,
  getDaysBetweenInclusive,
  isValidDateFormat
};
