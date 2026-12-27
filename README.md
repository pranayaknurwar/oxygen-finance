# OXYGEN — Personal Finance & Expense Tracker

**OXYGEN** is a production-ready, secure, full-stack personal finance and expense tracking web application built with **HTML5, Tailwind CSS, Vanilla JavaScript, Chart.js, Lucide Icons, Node.js, Express.js, and SQLite (`better-sqlite3`)**, engineered for deployment on **Render.com** with a **Persistent Disk**.

---

## Features

- **Authentication & Multi-User Isolation**
  - Registration, login, logout with `bcrypt` password hashing
  - SQLite-backed `express-session` store (HTTP-only, `SameSite=Lax`, `Secure` in production)
  - Synchronizer-token CSRF protection (`X-CSRF-Token`)
  - Login & registration rate limiting (`express-rate-limit`)
  - Strict per-user database isolation across all APIs
- **Dynamic Financial Dashboard**
  - Live Balance, Income, Expenses, and Monthly Savings cards
  - Date filters: Today, This Week, This Month, Last Month, This Year, Custom Range
  - Income vs Expense, Cashflow Trends, and Category Breakdown charts (Chart.js)
  - Monthly budget progress tracker & real data-driven spending insights
  - Quick Add Transaction modal & live notification alerts
- **Transaction & Category Management**
  - Full CRUD with view-details modal, edit modal, and delete confirmation
  - Search, type/category/date/amount filtering, sorting, and pagination
  - Default income & expense categories + custom category CRUD with icon picker
  - Prevents unsafe deletion of categories in use
- **Budget Management**
  - Overall monthly budget and category-wise monthly budgets
  - Real-time utilization tracking with Green (`<80%`), Yellow (`80–99%`), and Red (`>=100%`) indicators
  - Automatic budget warning banners and header alert notifications
- **Analytics & Reports**
  - 5 Chart.js visualizations: Income vs Expense, Monthly Spending Trends, Category-wise Breakdown, Savings Trends, and Budget Utilization
  - Filters by year, month, date range, category, and type
  - CSV report export
- **CSV Import / Export System**
  - Drag-and-drop upload, 5 MB limit, up to 10,000 rows per import
  - RFC-4180 parsing (quoted fields, commas, escaped quotes, BOM, CRLF/LF)
  - Auto-column detection + manual column mapping (including `Debit` / `Credit` columns)
  - Explicit date format selection (`YYYY-MM-DD`, `DD/MM/YYYY`, `MM/DD/YYYY`)
  - SHA-256 transaction fingerprinting for duplicate detection
  - Atomic SQLite transaction commit (all-or-nothing rollback on unexpected failure)
  - Import history with downloadable error report CSV for invalid rows
  - Formula-injection protection on CSV exports (`=`, `+`, `-`, `@`, `\t`, `\r`)
  - Sample CSV template download
- **Settings & Personalization**
  - Default Dark + Emerald Green theme with persistent Light/Dark toggle
  - Currency preference (default **INR ₹**; exact integer minor-unit storage)
  - Date format preference, password change, email update with password verification, and confirmed account deletion

---

## Technology Stack

| Layer | Technology |
|---|---|
| Frontend | HTML5, Tailwind CSS (compiled locally), Vanilla JavaScript |
| Charts & Icons | Chart.js (local vendor), Lucide Icons (local vendor) |
| Backend | Node.js, Express.js (REST API) |
| Database | SQLite via `better-sqlite3` (WAL mode, foreign keys, integer minor units) |
| Security | `bcrypt`, `helmet`, `express-session`, CSRF tokens, `express-rate-limit` |
| Deployment | GitHub, Render.com, Render Persistent Disk (`/var/data/oxygen.db`) |

---

## Folder Structure

```text
Practical_02/
├── public/
│   ├── index.html
│   ├── register.html
│   ├── dashboard.html
│   ├── transactions.html
│   ├── budgets.html
│   ├── analytics.html
│   ├── import-export.html
│   ├── settings.html
│   ├── css/
│   │   ├── input.css
│   │   └── style.css
│   ├── js/
│   │   ├── api.js
│   │   ├── app.js
│   │   ├── auth.js
│   │   ├── dashboard.js
│   │   ├── transactions.js
│   │   ├── budgets.js
│   │   ├── analytics.js
│   │   ├── import-export.js
│   │   └── settings.js
│   └── assets/
│       └── logo.svg
├── src/
│   ├── config/env.js
│   ├── database/{db.js, schema.sql, seed.js}
│   ├── middleware/{auth.js, csrf.js, errorHandler.js, logger.js, rateLimiter.js}
│   ├── routes/
│   ├── controllers/
│   ├── services/{authService.js, csvService.js, financeService.js, sessionStore.js}
│   ├── utils/{dates.js, errors.js, money.js}
│   └── app.js
├── scripts/init-db.js
├── tests/oxygen.test.js
├── .env.example
├── .gitignore
├── package.json
├── render.yaml
├── server.js
└── README.md
```

---

## Prerequisites

- **Node.js** `>= 20.0.0` (tested on Node `v24.14.0`)
- **npm** `>= 10.0.0`

---

## Local Installation & Setup

```bash
# 1. Install dependencies
npm install

# 2. Copy environment template
cp .env.example .env
# (On Windows PowerShell: Copy-Item .env.example .env)

# 3. Compile Tailwind CSS (if modifying public/css/input.css or HTML classes)
npm run build:css

# 4. Initialize and verify SQLite database
npm run db:init

# 5. Start the server
npm start
# Or for development with auto-reload:
npm run dev
```

Open **http://localhost:3000** in your browser.

---

## Environment Variables

| Variable | Description | Default / Production Value |
|---|---|---|
| `NODE_ENV` | Environment mode | `development` / `production` |
| `PORT` | HTTP server port | `3000` / `10000` on Render |
| `DATABASE_PATH` | SQLite database file path | `./data/oxygen.db` / `/var/data/oxygen.db` on Render |
| `SESSION_SECRET` | Secret for signing session cookies (**required >=16 chars in production**) | Generate via `node -e "console.log(require('crypto').randomBytes(48).toString('hex'))"` |
| `APP_URL` | Public URL of deployed app | `https://your-render-app.onrender.com` |
| `BCRYPT_ROUNDS` | Password hashing cost factor | `10` (dev) / `12` (prod) |
| `SESSION_MAX_AGE_DAYS` | Session cookie lifetime in days | `7` |

---

## Running Tests

```bash
npm test
```

The test suite uses Node's built-in test runner (`node --test`) with an isolated temporary SQLite database and tests:
- Minor-unit currency math & CSV formula-injection escaping
- Health endpoint & auth page redirects
- Registration, login, logout, duplicate email rejection, CSRF blocking
- Transaction CRUD, search/filter/sort, category safety rules
- Budget CRUD & status thresholds (`warning`, `exceeded`)
- Dashboard summaries, charts, and Analytics aggregations
- CSV import (valid, duplicates, invalid rows, `DD/MM/YYYY`, binary/empty/non-CSV rejection, error report download)
- CSV export (escaping & filtering)
- Multi-user data isolation

---

## REST API Overview

- **Health**: `GET /health`
- **Auth**: `GET /api/auth/csrf`, `POST /api/auth/register`, `POST /api/auth/login`, `POST /api/auth/logout`, `GET /api/auth/me`
- **Transactions**: `GET /api/transactions`, `POST /api/transactions`, `GET /api/transactions/:id`, `PUT /api/transactions/:id`, `DELETE /api/transactions/:id`
- **Categories**: `GET /api/categories`, `POST /api/categories`, `PUT /api/categories/:id`, `DELETE /api/categories/:id`
- **Budgets**: `GET /api/budgets`, `POST /api/budgets`, `PUT /api/budgets/:id`, `DELETE /api/budgets/:id`
- **Dashboard**: `GET /api/dashboard/summary`, `GET /api/dashboard/charts`, `GET /api/dashboard/notifications`
- **Analytics**: `GET /api/analytics/monthly`, `GET /api/analytics/categories`, `GET /api/analytics/export`
- **CSV Import**: `POST /api/import/csv/preview`, `POST /api/import/csv/confirm`, `GET /api/import/csv/template`, `GET /api/import/history`, `GET /api/import/:id/errors`
- **CSV Export**: `GET /api/export/csv`
- **Settings**: `GET /api/settings`, `PUT /api/settings`, `DELETE /api/settings/account`

All state-changing requests (`POST`, `PUT`, `DELETE`) require the `X-CSRF-Token` header returned by `/api/auth/csrf` or `/api/auth/me`.

---

## GitHub Push Commands

```bash
git init
git add .
git commit -m "Initial commit: OXYGEN full-stack expense tracker"
git branch -M main
git remote add origin https://github.com/<your-username>/<your-repo>.git
git push -u origin main
```

---

## Render Deployment (with Persistent Disk)

> **Important:** Render Persistent Disks require a **paid instance plan** (e.g., `starter`). Do **not** deploy SQLite on Render's Free plan because the container filesystem is ephemeral and resets on every deploy/restart.

1. Push this repository to GitHub (confirm `.env` and `data/` are ignored by `.gitignore`).
2. In the [Render Dashboard](https://dashboard.render.com/), choose **New → Blueprint** and connect your GitHub repository.
3. Render automatically reads `render.yaml`:
   - **Service Type**: Web Service (`node`)
   - **Plan**: `starter` (supports Persistent Disk)
   - **Build Command**: `npm install`
   - **Start Command**: `npm start`
   - **Health Check Path**: `/health`
   - **Persistent Disk**: `oxygen-data` mounted at `/var/data` (1 GB)
4. Set `APP_URL` to your assigned Render URL (e.g. `https://oxygen-expense-tracker.onrender.com`). `SESSION_SECRET` is automatically generated by Render.
5. Deploy and verify `https://<your-app>.onrender.com/health` returns `{"status":"ok","database":"connected",...}`.

---

## Backup & Recovery

Because SQLite runs in WAL mode at `/var/data/oxygen.db`, use SQLite's online backup command from the Render Shell so backups are consistent:

```bash
# Create a safe online backup
node -e "const DB=require('better-sqlite3'); const db=new DB('/var/data/oxygen.db'); db.backup('/var/data/oxygen-backup.db').then(()=>console.log('Backup complete'));"
```

Users can also export their transaction history anytime from **Import / Export → Export All Transactions**.

---

## Security Notes

- Passwords hashed with `bcrypt` (cost 12 in production).
- Zero SQL interpolation for user values (100% parameterized queries).
- Session cookies use `httpOnly: true`, `sameSite: 'lax'`, and `secure: true` in production (`trust proxy` enabled for Render HTTPS termination).
- Helmet CSP restricts scripts strictly to `'self'` with zero inline scripts.
- Uploaded CSV files are checked by extension, size (≤ 5 MB), byte inspection (rejecting binary/NUL bytes), and row count (≤ 10,000 rows).
- CSV exports neutralize formula injection prefixes (`=`, `+`, `-`, `@`, `\t`, `\r`).

---

## Troubleshooting

- **`SESSION_SECRET environment variable must be set...`**: Ensure `SESSION_SECRET` is defined and ≥ 16 characters when `NODE_ENV=production`.
- **Charts or icons not loading**: Confirm `npm install` completed cleanly so `node_modules/chart.js` and `node_modules/lucide` exist.
- **Database locked errors**: OXYGEN enables `WAL` mode and `busy_timeout = 5000`; ensure only one Node.js worker process accesses the SQLite file.
- **Cookie login loops in local HTTP**: Verify `NODE_ENV=development` locally so cookies aren't marked `Secure` over plain HTTP.
