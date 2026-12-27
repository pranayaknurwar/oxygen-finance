const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const http = require('node:http');

// Set test environment before requiring app modules
const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'oxygen-test-'));
const dbPath = path.join(tempDir, 'oxygen-test.db');
process.env.NODE_ENV = 'test';
process.env.DATABASE_PATH = dbPath;
process.env.SESSION_SECRET = 'test-session-secret-oxygen-1234567890';
process.env.BCRYPT_ROUNDS = '4';

const { createApp } = require('../src/app');
const { closeDb } = require('../src/database/db');
const { parseAmountToMinor, minorToDecimalString } = require('../src/utils/money');
const { escapeCsvCell, parseCsvText } = require('../src/services/csvService');
const XLSX = require('xlsx');

/**
 * Build a minimal valid PDF buffer containing text lines so pdfjs-dist parses it end-to-end.
 */
function buildTestPdfBuffer(lines) {
  const escaped = lines.map((line) =>
    String(line).replace(/\\/g, '\\\\').replace(/\(/g, '\\(').replace(/\)/g, '\\)')
  );
  const streamLines = ['BT', '/F1 11 Tf', '40 760 Td', '16 TL'];
  escaped.forEach((l, idx) => {
    if (idx === 0) streamLines.push(`(${l}) Tj`);
    else streamLines.push(`T* (${l}) Tj`);
  });
  streamLines.push('ET');
  const stream = streamLines.join('\n');

  const objects = [
    '1 0 obj\n<< /Type /Catalog /Pages 2 0 R >>\nendobj\n',
    '2 0 obj\n<< /Type /Pages /Kids [3 0 R] /Count 1 >>\nendobj\n',
    '3 0 obj\n<< /Type /Page /Parent 2 0 R /Resources << /Font << /F1 4 0 R >> >> /MediaBox [0 0 612 792] /Contents 5 0 R >>\nendobj\n',
    '4 0 obj\n<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>\nendobj\n',
    `5 0 obj\n<< /Length ${Buffer.byteLength(stream, 'utf8')} >>\nstream\n${stream}\nendstream\nendobj\n`
  ];

  let pdf = '%PDF-1.4\n';
  const offsets = [0];
  for (const obj of objects) {
    offsets.push(Buffer.byteLength(pdf, 'utf8'));
    pdf += obj;
  }
  const xrefPos = Buffer.byteLength(pdf, 'utf8');
  pdf += `xref\n0 ${objects.length + 1}\n`;
  pdf += '0000000000 65535 f \n';
  for (let i = 1; i <= objects.length; i++) {
    pdf += String(offsets[i]).padStart(10, '0') + ' 00000 n \n';
  }
  pdf += `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xrefPos}\n%%EOF\n`;
  return Buffer.from(pdf, 'utf8');
}

let server;
let appRef;
let baseUrl;

/**
 * Minimal cookie-jar + CSRF-aware HTTP client for testing the Express REST API.
 */
function createClient() {
  const cookies = new Map();
  let csrfToken = null;

  function cookieHeader() {
    return Array.from(cookies.entries())
      .map(([k, v]) => `${k}=${v}`)
      .join('; ');
  }

  function storeCookies(setCookieHeaders) {
    if (!setCookieHeaders) return;
    const list = Array.isArray(setCookieHeaders) ? setCookieHeaders : [setCookieHeaders];
    for (const raw of list) {
      const pair = raw.split(';')[0];
      const eq = pair.indexOf('=');
      if (eq > 0) {
        const key = pair.slice(0, eq).trim();
        const val = pair.slice(eq + 1).trim();
        if (val) cookies.set(key, val);
        else cookies.delete(key);
      }
    }
  }

  async function req(method, urlPath, { body = null, headers = {}, rawBody = null } = {}) {
    const reqHeaders = Object.assign({}, headers);
    const cookie = cookieHeader();
    if (cookie) reqHeaders.Cookie = cookie;
    if (csrfToken && !['GET', 'HEAD', 'OPTIONS'].includes(method.toUpperCase())) {
      reqHeaders['X-CSRF-Token'] = csrfToken;
    }

    let fetchBody;
    if (rawBody !== null) {
      fetchBody = rawBody;
    } else if (body !== null) {
      reqHeaders['Content-Type'] = 'application/json';
      fetchBody = JSON.stringify(body);
    }

    const res = await fetch(`${baseUrl}${urlPath}`, {
      method,
      headers: reqHeaders,
      body: fetchBody,
      redirect: 'manual'
    });

    const getSetCookie = res.headers.getSetCookie
      ? res.headers.getSetCookie()
      : res.headers.get('set-cookie');
    storeCookies(getSetCookie);

    const contentType = res.headers.get('content-type') || '';
    let data = null;
    let text = '';
    if (contentType.includes('application/json')) {
      data = await res.json();
      if (data && data.csrfToken) csrfToken = data.csrfToken;
    } else {
      text = await res.text();
    }

    return { status: res.status, headers: res.headers, data, text };
  }

  async function uploadCsv(urlPath, filename, csvContent, extraFields = {}) {
    const boundary = `----OxygenTestBoundary${Math.random().toString(16).slice(2)}`;
    const parts = [];

    for (const [k, v] of Object.entries(extraFields)) {
      parts.push(
        Buffer.from(
          `--${boundary}\r\nContent-Disposition: form-data; name="${k}"\r\n\r\n${v}\r\n`
        )
      );
    }

    parts.push(
      Buffer.from(
        `--${boundary}\r\nContent-Disposition: form-data; name="file"; filename="${filename}"\r\nContent-Type: text/csv\r\n\r\n`
      )
    );
    parts.push(Buffer.isBuffer(csvContent) ? csvContent : Buffer.from(csvContent, 'utf8'));
    parts.push(Buffer.from(`\r\n--${boundary}--\r\n`));

    return req('POST', urlPath, {
      headers: { 'Content-Type': `multipart/form-data; boundary=${boundary}` },
      rawBody: Buffer.concat(parts)
    });
  }

  return {
    req,
    uploadCsv,
    setCsrf: (t) => { csrfToken = t; },
    getCsrf: () => csrfToken,
    clearCookies: () => { cookies.clear(); csrfToken = null; }
  };
}

test.before(async () => {
  appRef = createApp({ databasePath: dbPath });
  server = http.createServer(appRef);
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const addr = server.address();
  baseUrl = `http://127.0.0.1:${addr.port}`;
});

test.after(async () => {
  await new Promise((resolve) => server.close(resolve));
  if (appRef && appRef.locals && appRef.locals.sessionStore) {
    appRef.locals.sessionStore.close();
  }
  closeDb();
  try {
    fs.rmSync(tempDir, { recursive: true, force: true });
  } catch (_) {
    // ignore transient Windows file lock on temp dir
  }
});

test('Unit: money integer minor-unit math avoids floating point bugs', () => {
  assert.equal(parseAmountToMinor('19.99'), 1999);
  assert.equal(parseAmountToMinor('₹1,234.50'), 123450);
  assert.equal(parseAmountToMinor('50000'), 5000000);
  assert.equal(parseAmountToMinor('0.10'), 10);
  assert.equal(parseAmountToMinor('abc'), null);
  assert.equal(parseAmountToMinor('12.345'), null);
  assert.equal(minorToDecimalString(1999), '19.99');
  assert.equal(minorToDecimalString(-45050), '-450.50');
});

test('Unit: CSV escaping prevents spreadsheet formula injection', () => {
  assert.equal(escapeCsvCell('=SUM(A1:A2)'), "'=SUM(A1:A2)");
  assert.equal(escapeCsvCell('+1+1'), "'+1+1");
  assert.equal(escapeCsvCell('@cmd'), "'@cmd");
  assert.equal(escapeCsvCell('Coffee, "Latte"'), '"Coffee, ""Latte"""');

  const parsed = parseCsvText('Date,Title,Amount\r\n2026-12-01,"Coffee, Large",250.50\r\n');
  assert.deepEqual(parsed.headers, ['Date', 'Title', 'Amount']);
  assert.equal(parsed.rows.length, 1);
  assert.equal(parsed.rows[0][1], 'Coffee, Large');
});

test('Health check reports database connected', async () => {
  const client = createClient();
  const res = await client.req('GET', '/health');
  assert.equal(res.status, 200);
  assert.equal(res.data.status, 'ok');
  assert.equal(res.data.database, 'connected');
});

test('Static frontend pages load cleanly & protected pages redirect unauthenticated users', async () => {
  const client = createClient();
  const login = await client.req('GET', '/');
  assert.equal(login.status, 200);
  assert.match(login.text, /OXYGEN/);

  const dash = await client.req('GET', '/dashboard.html');
  assert.equal(dash.status, 302);
  assert.equal(dash.headers.get('location'), '/');

  const apiUnauth = await client.req('GET', '/api/transactions');
  assert.equal(apiUnauth.status, 401);
});

test('End-to-end: auth, CSRF, transactions CRUD, categories, budgets, dashboard, analytics, CSV import/export, and multi-user isolation', async () => {
  const userA = createClient();
  const userB = createClient();

  // 1. Register User A
  const regA = await userA.req('POST', '/api/auth/register', {
    body: { name: 'Aarav Patel', email: 'aarav@oxygen.test', password: 'Password123' }
  });
  assert.equal(regA.status, 201);
  assert.equal(regA.data.user.email, 'aarav@oxygen.test');
  assert.equal(regA.data.user.currency, 'INR');
  assert.ok(regA.data.csrfToken);

  // Duplicate email rejected
  const dupEmail = await userA.req('POST', '/api/auth/register', {
    body: { name: 'Aarav 2', email: 'aarav@oxygen.test', password: 'Password123' }
  });
  assert.equal(dupEmail.status, 409);

  // CSRF check blocks mutating request without token
  const savedToken = userA.getCsrf();
  userA.setCsrf('invalid-token');
  const csrfBlocked = await userA.req('POST', '/api/transactions', {
    body: { title: 'Test', amount: 100, type: 'expense', transaction_date: '2026-12-01' }
  });
  assert.equal(csrfBlocked.status, 403);
  userA.setCsrf(savedToken);

  // 2. Default categories created for User A
  const catRes = await userA.req('GET', '/api/categories');
  assert.equal(catRes.status, 200);
  const foodCat = catRes.data.data.find((c) => c.name === 'Food & Dining' && c.type === 'expense');
  const salaryCat = catRes.data.data.find((c) => c.name === 'Salary' && c.type === 'income');
  assert.ok(foodCat && salaryCat);

  // 3. Create custom category
  const newCat = await userA.req('POST', '/api/categories', {
    body: { name: 'Subscriptions', type: 'expense', icon: 'wifi' }
  });
  assert.equal(newCat.status, 201);

  // 4. Create Transactions (Income + Expense)
  const txInc = await userA.req('POST', '/api/transactions', {
    body: {
      title: 'Monthly Salary',
      amount: '50000.00',
      type: 'income',
      category_id: salaryCat.id,
      transaction_date: '2026-12-02',
      description: 'December payroll'
    }
  });
  assert.equal(txInc.status, 201);
  assert.equal(txInc.data.data.amount, 5000000);

  const txExp = await userA.req('POST', '/api/transactions', {
    body: {
      title: 'Groceries',
      amount: '450.50',
      type: 'expense',
      category_id: foodCat.id,
      transaction_date: '2026-12-03',
      description: 'Weekly supermarket'
    }
  });
  assert.equal(txExp.status, 201);
  assert.equal(txExp.data.data.amount, 45050);

  // Unsafe category deletion blocked while in use
  const delInUse = await userA.req('DELETE', `/api/categories/${foodCat.id}`);
  assert.equal(delInUse.status, 409);

  // Edit transaction
  const txEdit = await userA.req('PUT', `/api/transactions/${txExp.data.data.id}`, {
    body: {
      title: 'Groceries Updated',
      amount: '500.00',
      type: 'expense',
      category_id: foodCat.id,
      transaction_date: '2026-12-03',
      description: 'Updated supermarket'
    }
  });
  assert.equal(txEdit.status, 200);
  assert.equal(txEdit.data.data.amount, 50000);

  // Search, filter & pagination
  const searchRes = await userA.req('GET', '/api/transactions?search=Groceries&type=expense&sort=highest');
  assert.equal(searchRes.status, 200);
  assert.equal(searchRes.data.data.length, 1);

  // 5. Budgets CRUD + status math
  const budgetCreate = await userA.req('POST', '/api/budgets', {
    body: { category_id: foodCat.id, amount: '600', month: 12, year: 2026 }
  });
  assert.equal(budgetCreate.status, 201);

  const budgetList = await userA.req('GET', '/api/budgets?month=12&year=2026');
  assert.equal(budgetList.status, 200);
  assert.equal(budgetList.data.data[0].spent_amount, 50000);
  assert.equal(budgetList.data.data[0].status, 'warning'); // 500/600 = 83.3%

  // Update budget
  const budgetUpd = await userA.req('PUT', `/api/budgets/${budgetCreate.data.data.id}`, {
    body: { amount: '400' }
  });
  assert.equal(budgetUpd.status, 200);
  const budgetAfter = await userA.req('GET', '/api/budgets?month=12&year=2026');
  assert.equal(budgetAfter.data.data[0].status, 'exceeded'); // 500/400 = 125%

  // 6. Dashboard summary & charts
  const dashSummary = await userA.req('GET', '/api/dashboard/summary?period=custom&start_date=2026-12-01&end_date=2026-12-31');
  assert.equal(dashSummary.status, 200);
  assert.equal(dashSummary.data.cards.totalIncome, 5000000);
  assert.equal(dashSummary.data.cards.totalExpenses, 50000);
  assert.equal(dashSummary.data.cards.monthlySavings, 4950000);

  const dashCharts = await userA.req('GET', '/api/dashboard/charts?period=this_year');
  assert.equal(dashCharts.status, 200);
  assert.ok(Array.isArray(dashCharts.data.categories));

  // 7. Analytics
  const anMonthly = await userA.req('GET', '/api/analytics/monthly?year=2026');
  assert.equal(anMonthly.status, 200);
  assert.equal(anMonthly.data.summary.totalIncome, 5000000);
  assert.equal(anMonthly.data.summary.highestSpendingCategory.name, 'Food & Dining');

  // 8. CSV Import: valid, duplicate, invalid, special chars, and DD/MM/YYYY format
  const csvData = [
    'Date,Title,Type,Category,Amount,Description,Notes',
    '10/12/2026,"Lunch, Cafe",expense,Food & Dining,350.25,"Team lunch","Receipt #1"',
    '11/12/2026,Freelance Job,income,Freelance,15000,"Web design","Paid"',
    '99/12/2026,Bad Date Row,expense,Other,100,"Invalid","Should fail"',
    '12/12/2026,Negative Row,expense,Other,-50,"Invalid","Should fail"',
    '03/12/2026,Groceries Updated,expense,Food & Dining,500.00,"Updated supermarket","dup check"'
  ].join('\r\n');

  const previewRes = await userA.uploadCsv('/api/import/csv/preview', 'bank.csv', csvData, {
    dateFormat: 'DD/MM/YYYY'
  });
  assert.equal(previewRes.status, 200);
  assert.equal(previewRes.data.summary.totalRows, 5);
  assert.equal(previewRes.data.summary.validCount, 2);
  assert.equal(previewRes.data.summary.duplicateCount, 1);
  assert.equal(previewRes.data.summary.invalidCount, 2);

  // Confirm import (skip duplicates)
  const confirmRes = await userA.req('POST', '/api/import/csv/confirm', {
    body: {
      previewId: previewRes.data.previewId,
      dateFormat: 'DD/MM/YYYY',
      skipDuplicates: true
    }
  });
  assert.equal(confirmRes.status, 201);
  assert.equal(confirmRes.data.summary.importedRows, 2);
  assert.equal(confirmRes.data.summary.duplicateRows, 1);
  assert.equal(confirmRes.data.summary.failedRows, 2);

  // Error report CSV download
  const errReport = await userA.req('GET', `/api/import/${confirmRes.data.summary.importId}/errors`);
  assert.equal(errReport.status, 200);
  assert.match(errReport.text, /Bad Date Row/);
  assert.match(errReport.text, /Negative Row/);

  // Re-importing same CSV detects all valid rows as duplicates now
  const rePreview = await userA.uploadCsv('/api/import/csv/preview', 'bank.csv', csvData, {
    dateFormat: 'DD/MM/YYYY'
  });
  assert.equal(rePreview.status, 200);
  assert.equal(rePreview.data.summary.validCount, 0);
  assert.equal(rePreview.data.summary.duplicateCount, 3);

  // Reject binary file pretending to be .csv
  const fakeBinary = Buffer.from([0x50, 0x4b, 0x03, 0x04, 0x00, 0x00, 0x01]);
  const binRes = await userA.uploadCsv('/api/import/csv/preview', 'fake.csv', fakeBinary);
  assert.equal(binRes.status, 400);

  // Reject unsupported executable extension
  const exeRes = await userA.uploadCsv('/api/import/csv/preview', 'malware.exe', 'Date,Title,Amount\n2026-12-01,Test,10');
  assert.equal(exeRes.status, 400);

  // Reject empty CSV
  const emptyRes = await userA.uploadCsv('/api/import/csv/preview', 'empty.csv', '   \n  ');
  assert.equal(emptyRes.status, 400);

  // 8B. Universal Import: PhonePe UPI PDF statement (with failed row skipped + smart categorization)
  const phonePePdf = buildTestPdfBuffer([
    'PhonePe Transaction Statement',
    'Dec 20, 2026 Paid to Swiggy Transaction ID T261220123456 UTR No. 635412345678 DEBIT Rs.450.00',
    'Dec 21, 2026 Received from Rahul Sharma UTR No. 987654321012 CREDIT Rs.2,000.00',
    'Dec 22, 2026 Paid to Uber India PAYMENT FAILED DEBIT Rs.199.00',
    'Dec 23, 2026 Paid to Airtel Broadband UTR No. 554433221100 DEBIT Rs.999.00'
  ]);
  const pdfPrev = await userA.uploadCsv('/api/import/statement/preview', 'phonepe-dec.pdf', phonePePdf, {
    dateFormat: 'AUTO'
  });
  assert.equal(pdfPrev.status, 200);
  assert.equal(pdfPrev.data.detectedApp, 'PhonePe');
  assert.equal(pdfPrev.data.sourceFormat, 'pdf');
  assert.equal(pdfPrev.data.skippedFailedCount, 1);
  assert.equal(pdfPrev.data.summary.validCount, 3);
  const swiggyRow = pdfPrev.data.validSample.find((r) => /swiggy/i.test(r.title));
  const airtelRow = pdfPrev.data.validSample.find((r) => /airtel/i.test(r.title));
  assert.ok(swiggyRow && swiggyRow.type === 'expense' && swiggyRow.amount === 45000);
  assert.equal(swiggyRow.category_name, 'Food & Dining');
  assert.ok(airtelRow && airtelRow.category_name === 'Bills & Utilities');

  // 8C. Universal Import: Excel (.xlsx) bank statement with preamble banner rows
  const wb = XLSX.utils.book_new();
  const wsData = [
    ['HDFC Bank Account Statement'],
    ['Account No: XXXX1234'],
    [''],
    ['Date', 'Narration', 'Withdrawal Amt', 'Deposit Amt', 'Closing Balance'],
    ['15/12/2026', 'ZOMATO ONLINE ORDER', '620.00', '', '50000.00'],
    ['16/12/2026', 'NEFT SALARY CREDIT', '', '45000.00', '95000.00']
  ];
  const ws = XLSX.utils.aoa_to_sheet(wsData);
  XLSX.utils.book_append_sheet(wb, ws, 'Statement');
  const xlsxBuf = XLSX.write(wb, { type: 'buffer', bookType: 'xlsx' });
  const excelPrev = await userA.uploadCsv('/api/import/statement/preview', 'hdfc-dec.xlsx', xlsxBuf, {
    dateFormat: 'AUTO'
  });
  assert.equal(excelPrev.status, 200);
  assert.equal(excelPrev.data.sourceFormat, 'excel');
  assert.equal(excelPrev.data.detectedApp, 'HDFC Bank');
  assert.equal(excelPrev.data.summary.validCount, 2);
  const zomatoRow = excelPrev.data.validSample.find((r) => /zomato/i.test(r.title));
  const salRow = excelPrev.data.validSample.find((r) => /salary/i.test(r.title));
  assert.ok(zomatoRow && zomatoRow.category_name === 'Food & Dining' && zomatoRow.amount === 62000);
  assert.ok(salRow && salRow.category_name === 'Salary' && salRow.type === 'income');

  // 8D. Universal Import: Raw pasted UPI / SMS alert text
  const pasteRes = await userA.req('POST', '/api/import/statement/preview', {
    body: {
      rawText: [
        '21 Dec, 2026 Paid to Uber Trip UPI Transaction ID 1122334455 ₹280.50',
        'Debited Rs.1,299.00 from A/c XX4321 on 22-12-26 to Amazon Pay via UPI Ref 5544332211'
      ].join('\n'),
      dateFormat: 'AUTO'
    }
  });
  assert.equal(pasteRes.status, 200);
  assert.equal(pasteRes.data.summary.validCount, 2);
  assert.ok(pasteRes.data.validSample.some((r) => r.category_name === 'Transportation'));
  assert.ok(pasteRes.data.validSample.some((r) => r.category_name === 'Shopping'));

  // 8E. Universal Import: TSV file
  const tsvData = 'Date\tTitle\tType\tAmount\n2026-12-18\tNetflix\texpense\t649.00\n';
  const tsvPrev = await userA.uploadCsv('/api/import/statement/preview', 'export.tsv', tsvData, {
    dateFormat: 'AUTO'
  });
  assert.equal(tsvPrev.status, 200);
  assert.equal(tsvPrev.data.summary.validCount, 1);
  assert.equal(tsvPrev.data.validSample[0].category_name, 'Entertainment');

  // 9. CSV Export (with formula injection safety check)
  await userA.req('POST', '/api/transactions', {
    body: {
      title: '=CMD("calc")',
      amount: '10',
      type: 'expense',
      category_id: foodCat.id,
      transaction_date: '2026-12-15'
    }
  });
  const exportRes = await userA.req('GET', '/api/export/csv?type=expense');
  assert.equal(exportRes.status, 200);
  assert.match(exportRes.text, /Date,Title,Type,Category,Amount,Description,Notes/);
  assert.match(exportRes.text, /"'=CMD\(""calc""\)"/);
  assert.ok(!exportRes.text.includes('Monthly Salary'));

  // 10. Multi-user data isolation: Register User B
  const regB = await userB.req('POST', '/api/auth/register', {
    body: { name: 'Priya Nair', email: 'priya@oxygen.test', password: 'Password456' }
  });
  assert.equal(regB.status, 201);

  const bTxList = await userB.req('GET', '/api/transactions');
  assert.equal(bTxList.status, 200);
  assert.equal(bTxList.data.data.length, 0);

  // User B cannot read, edit, or delete User A's transaction
  assert.equal((await userB.req('GET', `/api/transactions/${txInc.data.data.id}`)).status, 404);
  assert.equal((await userB.req('DELETE', `/api/transactions/${txInc.data.data.id}`)).status, 404);
  assert.equal((await userB.req('DELETE', `/api/budgets/${budgetCreate.data.data.id}`)).status, 404);

  // User B cannot download User A's import error report
  assert.equal((await userB.req('GET', `/api/import/${confirmRes.data.summary.importId}/errors`)).status, 404);

  // User B's CSV export contains zero User A records
  const bExport = await userB.req('GET', '/api/export/csv');
  assert.equal(bExport.status, 200);
  assert.ok(!bExport.text.includes('Monthly Salary'));

  // 11. Settings update & Password change + Logout + Login
  const setRes = await userA.req('PUT', '/api/settings', {
    body: { currency: 'USD', theme: 'light', date_format: 'DD/MM/YYYY' }
  });
  assert.equal(setRes.status, 200);
  assert.equal(setRes.data.user.currency, 'USD');
  assert.equal(setRes.data.user.theme, 'light');

  const logoutRes = await userA.req('POST', '/api/auth/logout');
  assert.equal(logoutRes.status, 200);
  assert.equal((await userA.req('GET', '/api/auth/me')).status, 401);

  // Invalid credentials rejected
  const badLogin = await userA.req('POST', '/api/auth/login', {
    body: { email: 'aarav@oxygen.test', password: 'WrongPassword1' }
  });
  assert.equal(badLogin.status, 401);

  // Valid login succeeds
  const goodLogin = await userA.req('POST', '/api/auth/login', {
    body: { email: 'aarav@oxygen.test', password: 'Password123' }
  });
  assert.equal(goodLogin.status, 200);

  // Delete transaction & budget
  assert.equal((await userA.req('DELETE', `/api/transactions/${txExp.data.data.id}`)).status, 200);
  assert.equal((await userA.req('DELETE', `/api/budgets/${budgetCreate.data.data.id}`)).status, 200);
});
