# OXYGEN — Personal Finance & Expense Tracker

**OXYGEN** is a full-stack personal finance and expense tracking web application built with **HTML5, Tailwind CSS, Vanilla JavaScript, Chart.js, Lucide Icons, Node.js, Express.js, and SQLite (`better-sqlite3`)**, configured for deployment on **Vercel**.

---

## Features

- **Authentication & Multi-User Isolation**
  - Registration, login, and logout with `bcrypt` password hashing
  - SQLite-backed `express-session` store (HTTP-only, `SameSite=Lax`, `Secure` in production)
  - Synchronizer-token CSRF protection (`X-CSRF-Token`)
  - Login & registration rate limiting (`express-rate-limit`)
  - Strict per-user database isolation across every API route
- **Dynamic Financial Dashboard**
  - Live Balance, Income, Expenses, and Monthly Savings KPI cards
  - Date filters: Today, This Week, This Month, Last Month, This Year, Custom Range
  - Income vs Expense, Cashflow Trends, and Category Breakdown charts (Chart.js)
  - Monthly budget progress tracker, spending insights, Quick Add modal, and real-time alerts
- **Transaction & Category Management**
  - Full CRUD with detail modal, edit modal, and delete confirmation
  - Search, type/category/date/amount filtering, sorting, and pagination
  - Default income & expense categories + custom category CRUD with icon picker
  - Prevents unsafe deletion of categories in use
- **Budget Management**
  - Overall monthly and category-wise budgets
  - Real-time utilization tracking with Green (`<80%`), Yellow (`80–99%`), and Red (`>=100%`) indicators
- **Analytics & Reports**
  - 5 Chart.js charts: Income vs Expense, Monthly Spending Trends, Category Breakdown, Savings Trends, Budget Utilization
  - Filters by year, month, date range, category, and type + CSV report export
- **Universal Statement Import & CSV Export**
  - Supports **PDF** (including password-protected statements), **Excel (`.xlsx`, `.xls`, `.ods`)**, **CSV/TSV/TXT**, and **pasted UPI / SMS alert text**
  - Recognizes **PhonePe, Google Pay, Paytm, Amazon Pay, BHIM, CRED, HDFC, SBI, ICICI, Axis, and Kotak**
  - Auto-skips bank preamble banners & failed/pending UPI attempts
  - Auto-categorizes merchants, detects duplicates via SHA-256 fingerprinting, supports manual column mapping, and commits atomically inside SQLite transactions
  - Import history with downloadable error report CSV and formula-injection-safe CSV export
- **Settings**
  - Dark + Emerald Green (default) and Light theme toggle
  - Currency preference (default **INR ₹**; exact integer minor-unit storage)
  - Date format preference, email update with password verification, password change, and confirmed account deletion

---

## Technology Stack

| Layer | Technology |
|---|---|
| Frontend | HTML5, Tailwind CSS (compiled locally), Vanilla JavaScript |
| Charts & Icons | Chart.js (local vendor), Lucide Icons (local vendor) |
| Backend | Node.js, Express.js (REST API) |
| Database | SQLite via `better-sqlite3` (WAL mode, foreign keys, integer minor units) |
| Statement Parsing | `pdfjs-dist` (PDF), `xlsx` (Excel), custom RFC-4180 CSV/UPI parser |
| Security | `bcrypt`, `helmet`, `express-session`, CSRF tokens, `express-rate-limit` |
| Deployment | GitHub + Vercel (`vercel.json` + `api/index.js`) |

---

## Folder Structure

```text
Practical_02/
├── api/
│   └── index.js                # Vercel serverless entrypoint
├── public/
│   ├── assets/logo.svg
│   ├── css/{input.css, style.css}
│   ├── js/{api,app,auth,dashboard,transactions,budgets,analytics,import-export,settings}.js
│   └── {index,register,dashboard,transactions,budgets,analytics,import-export,settings}.html
├── scripts/
│   └── init-db.js
├── src/
│   ├── config/env.js
│   ├── controllers/
│   ├── database/{db.js, schema.sql, seed.js}
│   ├── middleware/
│   ├── routes/
│   ├── services/
│   ├── utils/
│   └── app.js
├── tests/
│   └── oxygen.test.js
├── .env.example
├── .gitignore
├── .vercelignore
├── package.json
├── package-lock.json
├── README.md
├── server.js
├── tailwind.config.js
└── vercel.json
```

---

## Local Setup

```bash
npm install
cp .env.example .env      # PowerShell: Copy-Item .env.example .env
npm run build:css
npm run db:init
npm start
```

Open **http://localhost:3000** (`npm run dev` enables watch mode).

### Running Tests

```bash
npm test
```

---

## Environment Variables

| Variable | Description | Default / Vercel Value |
|---|---|---|
| `NODE_ENV` | Environment mode | `development` / `production` |
| `PORT` | Local HTTP server port | `3000` |
| `DATABASE_PATH` | SQLite file path | `./data/oxygen.db` locally / `/tmp/oxygen.db` on Vercel |
| `SESSION_SECRET` | Cookie signing secret (**required, ≥16 chars in production**) | Generate via `node -e "console.log(require('crypto').randomBytes(48).toString('hex'))"` |
| `APP_URL` | Public app URL | Auto-derived from `VERCEL_URL` on Vercel |
| `BCRYPT_ROUNDS` | Password hashing cost factor | `10` (recommended on Vercel for faster cold starts) |
| `SESSION_MAX_AGE_DAYS` | Session lifetime in days | `7` |

---

## Deploy on Vercel

1. Push this repository to GitHub (`.env` and `data/` are excluded via `.gitignore`).
2. Import the repository at [vercel.com/new](https://vercel.com/new).
3. Add **Environment Variables**:
   - `NODE_ENV` = `production`
   - `SESSION_SECRET` = strong 32+ character random string
   - `BCRYPT_ROUNDS` = `10` *(optional)*
4. Click **Deploy**.
   - Vercel automatically runs `npm run build:css`, bundles `schema.sql`, `public/**`, `chart.js`, `lucide`, and `pdfjs-dist`, and routes all requests through `api/index.js`.
5. Verify `https://<your-project>.vercel.app/health` returns `{"status":"ok","database":"connected","platform":"vercel","storage":"ephemeral-tmp",...}`.

> **Important Note on SQLite Persistence:** Vercel Serverless Functions use a read-only bundle and an **ephemeral `/tmp` directory**. `/tmp/oxygen.db` works automatically for demos, testing, and short-lived sessions, **but data in `/tmp` is NOT permanent** across cold starts, redeploys, or multiple concurrent instances. For permanent cloud persistence on Vercel, connect a hosted database (e.g., Turso/libSQL or Neon/Postgres). Also note Vercel enforces a **4.5 MB** request body cap, so uploads on Vercel are automatically limited to **4 MB** (`10 MB` locally).

---

## GitHub Push Commands

```bash
git init
git add .
git commit -m "Initial commit: OXYGEN Vercel-ready expense tracker"
git branch -M main
git remote add origin https://github.com/<your-username>/<your-repo>.git
git push -u origin main
```

---

## REST API Overview

- **Health**: `GET /health`
- **Auth**: `GET /api/auth/csrf`, `POST /api/auth/register`, `POST /api/auth/login`, `POST /api/auth/logout`, `GET /api/auth/me`
- **Transactions**: `GET /api/transactions`, `POST /api/transactions`, `GET /api/transactions/:id`, `PUT /api/transactions/:id`, `DELETE /api/transactions/:id`
- **Categories**: `GET /api/categories`, `POST /api/categories`, `PUT /api/categories/:id`, `DELETE /api/categories/:id`
- **Budgets**: `GET /api/budgets`, `POST /api/budgets`, `PUT /api/budgets/:id`, `DELETE /api/budgets/:id`
- **Dashboard**: `GET /api/dashboard/summary`, `GET /api/dashboard/charts`, `GET /api/dashboard/notifications`
- **Analytics**: `GET /api/analytics/monthly`, `GET /api/analytics/categories`, `GET /api/analytics/export`
- **Import**: `POST /api/import/statement/preview`, `POST /api/import/statement/confirm` *(aliases: `/api/import/csv/preview`, `/api/import/csv/confirm`)*, `GET /api/import/csv/template`, `GET /api/import/history`, `GET /api/import/:id/errors`
- **Export**: `GET /api/export/csv`
- **Settings**: `GET /api/settings`, `PUT /api/settings`, `DELETE /api/settings/account`

All state-changing requests (`POST`, `PUT`, `DELETE`) require the `X-CSRF-Token` header returned by `/api/auth/csrf` or `/api/auth/me`.

---

## Security Notes

- Passwords hashed with `bcrypt`.
- 100% parameterized SQLite queries.
- Session cookies use `httpOnly: true`, `sameSite: 'lax'`, and `secure: true` in production (`trust proxy` enabled for Vercel HTTPS).
- Helmet CSP restricts scripts strictly to `'self'` with zero inline scripts.
- Uploaded files are checked by extension, size limit, magic bytes/content inspection, and row cap (`10,000` rows).
- CSV exports neutralize spreadsheet formula injection (`=`, `+`, `-`, `@`, `\t`, `\r`).

---

## Troubleshooting

- **`SESSION_SECRET environment variable must be set...`**: Add `SESSION_SECRET` (≥ 16 chars) under Vercel **Project Settings → Environment Variables**.
- **Upload rejected with size error on Vercel**: Vercel enforces a 4.5 MB serverless request body cap; OXYGEN caps uploads at 4 MB on Vercel. Export smaller date ranges or CSV/Excel instead of large multi-year PDFs.
- **Data resets after inactivity on Vercel**: Expected behavior of SQLite on Vercel's ephemeral `/tmp` filesystem; use a hosted database (Turso/Neon) for permanent persistence.
- **Cookie login loops locally over HTTP**: Confirm `NODE_ENV=development` locally so session cookies are not marked `Secure`.
