# OXYGEN — Personal Finance & Expense Tracker

**OXYGEN** is a full-stack personal finance and expense tracking web application built with **HTML5, Tailwind CSS, Vanilla JavaScript, Chart.js, Lucide Icons, Node.js, Express.js, and SQLite / libSQL (`@libsql/client`)**, configured for deployment on **Vercel** with persistent cloud SQLite via **Turso**.

---

## Features

- **Authentication & Multi-User Isolation** — registration, login, logout (`bcryptjs`, pure JS — zero native C++ binaries), SQLite/Turso-backed sessions, CSRF protection, rate limiting, strict `user_id` isolation.
- **Dynamic Financial Dashboard** — live Balance, Income, Expenses, Savings KPIs, date presets + custom range, 3 Chart.js charts, budget tracker, insights, Quick Add modal, notifications.
- **Transactions & Categories** — full CRUD, view modal, search/filter/sort/pagination, default + custom categories with icon picker, safe deletion checks.
- **Budgets** — overall & category-wise monthly budgets with Green/Yellow/Red indicators.
- **Analytics & Reports** — 5 Chart.js charts, filters, monthly summary table, CSV export.
- **Universal Statement Import & CSV Export** — PDF (including password-protected), Excel (`.xlsx`, `.xls`, `.ods`), CSV/TSV/TXT, pasted UPI/SMS alerts (PhonePe, GPay, Paytm, Amazon Pay, BHIM, CRED, HDFC, SBI, ICICI, Axis, Kotak), duplicate fingerprinting, atomic batch commit, error CSV report, and formula-injection-safe CSV export.
- **Settings** — Dark/Light theme, currency (default **INR ₹**), date format, email update with password verification, password change, account deletion.

---

## Technology Stack

| Layer | Technology |
|---|---|
| Frontend | HTML5, Tailwind CSS, Vanilla JavaScript |
| Charts & Icons | Chart.js, Lucide Icons (served locally) |
| Backend | Node.js, Express.js (REST API) |
| Database | SQLite / libSQL via `@libsql/client` (local `file:` DB in dev, persistent Turso `libsql://` HTTP in Vercel) |
| Auth & Security | `bcryptjs`, `helmet`, `express-session`, CSRF tokens, `express-rate-limit` |
| Statement Parsing | `pdfjs-dist`, `xlsx`, custom RFC-4180 CSV/UPI parser |
| Deployment | GitHub + Vercel (`vercel.json` + `api/index.js`) |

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

| Variable | Required on Vercel | Description |
|---|---|---|
| `NODE_ENV` | Yes (`production`) | Runtime mode |
| `SESSION_SECRET` | Yes (≥16 chars) | Generate via `node -e "console.log(require('crypto').randomBytes(48).toString('hex'))"` |
| `TURSO_DATABASE_URL` | Recommended (for persistent DB) | Turso libSQL URL (`libsql://...turso.io`). If unset, falls back to ephemeral `/tmp/oxygen.db` |
| `TURSO_AUTH_TOKEN` | Yes (when using Turso) | Auth token for your Turso database |
| `BCRYPT_ROUNDS` | Optional (default `10`) | Password hash cost factor |
| `SESSION_MAX_AGE_DAYS` | Optional (default `7`) | Session lifetime in days |
| `DATABASE_PATH` | Optional (local only) | Defaults to `./data/oxygen.db` locally |

---

## Persistent Database Setup on Vercel (Turso — Free Tier Available)

1. Sign up at [turso.tech](https://turso.tech) and create a database (e.g. `oxygen-db`).
2. Copy its **Database URL** (`libsql://...turso.io`) and generate an **Auth Token**.
3. Add both to **Vercel → Project Settings → Environment Variables**:
   - `TURSO_DATABASE_URL`
   - `TURSO_AUTH_TOKEN`
4. Tables (`users`, `categories`, `transactions`, `budgets`, `import_history`, `import_previews`, `sessions`) are automatically created on first request (or run `npm run db:init` locally with those env vars).
5. **Upload note:** Vercel enforces a 4.5 MB request body cap, so statement uploads are automatically capped at **4 MB** on Vercel (`10 MB` locally).

---

## Deploy / Redeploy on Vercel

```bash
git add .
git commit -m "fix: migrate to serverless-safe @libsql/client and bcryptjs for Vercel"
git push origin main
```

Then in Vercel Dashboard:
1. Confirm **Environment Variables**: `NODE_ENV`, `SESSION_SECRET`, `TURSO_DATABASE_URL`, `TURSO_AUTH_TOKEN`.
2. Trigger a redeploy (automatic on push to `main`).
3. Verify `https://<your-project>.vercel.app/health` returns:
   `{"status":"ok","database":"connected","storage":"turso-persistent","platform":"vercel","sessionSecretConfigured":true,...}`
