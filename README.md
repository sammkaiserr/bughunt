# TaskShop — Bugfix Challenge

TaskShop is a local-first e-commerce monorepo (Node.js 22, Express, SQLite, React, Vite). **This branch is the challenge baseline:** the application contains defects. Your job is to fix behavior so it matches the public contracts in `docs/`.

Scoring runs **automatically on the evaluation server** after you upload a zip. You do **not** receive a bundled automated test suite with this handout.

**Grading source of truth:** [`docs/API_CONTRACT.md`](docs/API_CONTRACT.md), [`docs/UI_CONTRACT.md`](docs/UI_CONTRACT.md), and [`docs/BUSINESS_RULES.md`](docs/BUSINESS_RULES.md). [`docs/DECISIONS.md`](docs/DECISIONS.md) explains design history only—it is not the rubric for expected behavior.

---

## Prerequisites

- **Node.js 22.x** (LTS recommended) and **npm** (included with Node)
- **Git** is optional if you submit a zip instead of a repo link
- **No Docker** required; the API uses local SQLite via `better-sqlite3`
- Works on Windows, macOS, and Linux

---

## Setup and run

### 1. Environment files

**Backend (required):**

```sh
cp backend/.env.example backend/.env
```

Windows PowerShell:

```powershell
Copy-Item backend/.env.example backend/.env
```

**Frontend (optional):** defaults target `http://localhost:5000`. To override, copy `frontend/.env.example` to `frontend/.env` (`VITE_API_URL=...`).

### 2. Install dependencies

This branch does **not** define `npm run install:all`. Run all three installs from the repo root:

```sh
npm install && npm --prefix backend install && npm --prefix stubs install
```

- Root install pulls the **frontend** workspace and tools (`concurrently` for `npm run dev`).
- `backend` and `stubs` are installed separately (not hoisted as workspace packages).

### 3. Seed and start

```sh
npm run seed
npm run dev
```

`npm run dev` starts **payment stub** (`:5101`), **email stub** (`:5102`), **API** (`:5000`), and **Vite storefront** (`:5173`) together. Checkout and notifications depend on the stubs during local development.

### Endpoints

| Service | URL |
|---------|-----|
| Storefront | [http://localhost:5173](http://localhost:5173) |
| API | [http://localhost:5000](http://localhost:5000) |
| Payment stub | [http://localhost:5101](http://localhost:5101) |
| Email stub | [http://localhost:5102](http://localhost:5102) |

---

## How to explore the app

Use these flows to reproduce issues and confirm fixes. Seed accounts are below.

1. **Customer path:** register or log in as `user1@shop.test` → browse catalogue → open a product → add to cart → apply a coupon → checkout with the test card → view orders and order detail.
2. **Guest path:** browse and add to cart without logging in; register or log in and confirm cart behavior matches contracts.
3. **Admin path:** log in as `admin@shop.test` → open admin → manage products/orders as exposed in the UI (status changes, reports if present).
4. **Extras:** wishlist, reviews, password change, and image uploads where the UI exposes them—behavior must still match API and business rules.

**Roles:** `admin` can access admin APIs and UI; `user` is a normal customer. The API must not allow clients to self-assign `admin` on registration.

---

## Test accounts and seed data

Password for all seeded accounts: `Password123!`

| Account | Email | Role |
|---------|-------|------|
| Administrator | `admin@shop.test` | `admin` |
| Customer 1 | `user1@shop.test` | `user` |
| Customer 2 | `user2@shop.test` | `user` |

### Coupons

| Code | Effect |
|------|--------|
| `SAVE10` | 10% off, no minimum |
| `BIG20` | 20% off, minimum subtotal 10,000 cents ($100.00) |
| `ONCE` | 15% off, single global use (`max_uses = 1`) |
| `EXPIRED` | Expired (for error-handling scenarios) |

### Test payment card

Checkout validation accepts: `4242424242424242`

---

## Contracts and fix criteria

Read in this order when investigating a symptom:

1. **[`docs/BUSINESS_RULES.md`](docs/BUSINESS_RULES.md)** — money in cents, rounding, discount/tax/shipping order, stock, checkout phases, order state machine.
2. **[`docs/API_CONTRACT.md`](docs/API_CONTRACT.md)** — routes, payloads, status codes, and error JSON:
   ```json
   { "error": { "code": "ERROR_CODE", "message": "...", "requestId": "...", "details": {} } }
   ```
   Auth: `Authorization: Bearer <access_token>`; refresh token in `httpOnly` `refreshToken` cookie on `/api/auth`.
3. **[`docs/UI_CONTRACT.md`](docs/UI_CONTRACT.md)** — required controls and **`data-testid`** values.

**Important:**

- Keep every required **`data-testid`** from the UI contract. Renaming or removing them can fail automated checks even if the screen looks correct.
- Do not remove or rename API routes/endpoints documented in the API contract.
- Fixing only what you see in the browser while the API or business rules remain wrong may still fail server grading.

---

## Code orientation (where to look)

This map helps navigation; it does not list where bugs are planted.

| Area | Location |
|------|----------|
| HTTP routes | [`backend/src/routes/`](backend/src/routes/) |
| Domain logic | [`backend/src/services/`](backend/src/services/) |
| Database / seed | [`backend/src/db/`](backend/src/db/) |
| Middleware | [`backend/src/middleware/`](backend/src/middleware/) |
| App entry | [`backend/src/server.js`](backend/src/server.js), [`backend/src/app.js`](backend/src/app.js) |
| API client | [`frontend/src/api/client.js`](frontend/src/api/client.js) |
| Auth state | [`frontend/src/context/AuthContext.jsx`](frontend/src/context/AuthContext.jsx) |
| Pages | [`frontend/src/pages/`](frontend/src/pages/) |
| Payment / email stubs | [`stubs/payment-stub.js`](stubs/payment-stub.js), [`stubs/email-stub.js`](stubs/email-stub.js) |

You may add small modules **inside** `backend/src/` or `frontend/src/`. Do not change the top-level monorepo layout (see below).

---

## Submission rules and checklist

### Preserve monorepo layout

Do **not** rename, remove, or relocate these top-level paths:

| Path | Purpose |
|------|---------|
| `backend/` | API (`backend/src/`, `package.json`, `.env.example`) |
| `frontend/` | React app (`frontend/src/`, Vite) |
| `stubs/` | Payment and email stubs |
| `docs/` | Public contracts |
| `scripts/` | `smoke.js`, `reset-db.js` |
| Root `package.json` | `dev`, `seed`, `smoke`, `reset-db` |

```text
taskshop/
├── package.json
├── backend/src/          … Express API
├── frontend/src/         … React UI
├── stubs/                … payment & email stubs
├── docs/                 … contracts
└── scripts/              … smoke, reset-db
```

**Forbidden for grading:**

- Flattening into a single package or changing package names (`@taskshop/backend`, `@taskshop/frontend`)
- Moving or renaming `backend/src/server.js` / `app.js` wiring such that the server no longer starts the documented API
- Omitting `stubs/` from your submission

### Zip checklist

**Include:**

- All source under `backend/src/`, `frontend/src/`, `stubs/`
- `package.json` and lockfiles (`package-lock.json`, etc.) at root, `backend/`, `frontend/`, `stubs/`
- `backend/.env.example`, `frontend/.env.example`
- Full `docs/` folder

**Exclude:**

- `node_modules/` (all packages)
- `backend/data/` (local SQLite and uploads from your machine)
- `backend/.env` / `frontend/.env` (secrets)
- `frontend/dist/` or other build output if generated locally

**Archive shape:** When the zip is extracted, `backend/`, `frontend/`, and `stubs/` must appear **at the top level** of the project folder—not only under `taskshop/taskshop/...` unless your upload portal explicitly requires one wrapper directory.

### What the evaluation server does (high level)

1. Unpack your archive and verify the layout above.
2. Install dependencies (`npm install` at root, plus `backend` and `stubs` as in Setup).
3. Create `backend/.env` from `.env.example`.
4. Reset and seed the database.
5. Run **automated checks** (not included in this download) against API, business rules, and UI contracts.
6. Produce a score from pass/fail results.

---

## Local verification (optional)

There is no full local test suite in this handout. For a quick automated smoke path:

```sh
# In one terminal:
npm run dev

# In another terminal (from repo root):
npm run smoke
```

`smoke` exercises a minimal API flow; it may start a tiny payment listener if nothing is on port 5101 (see [`scripts/smoke.js`](scripts/smoke.js)).

Reset data if catalog, users, or orders look stale:

```sh
npm run reset-db
npm run seed
```

---

## Troubleshooting

| Problem | What to try |
|---------|-------------|
| `EADDRINUSE` on 5000, 5173, 5101, or 5102 | Stop other Node processes using those ports. Prefer fixing local conflicts over changing default ports—grading expects the standard layout and env examples. |
| Empty catalogue or broken login after experiments | `npm run reset-db && npm run seed` |
| `better-sqlite3` install/build errors on Windows | Use Node 22 x64; then `npm --prefix backend rebuild better-sqlite3` |
| Checkout / payment failures locally | Ensure `npm run dev` is running so stubs on **5101** (payment) and **5102** (email) are up |
| Frontend cannot reach API | Confirm backend on `:5000` and `frontend/.env` `VITE_API_URL` if you created one |

---

## Architecture and tech stack

- **Backend:** Node.js 22 (ESM), Express 4, `better-sqlite3`, JWT auth, `zod`, `helmet`, `multer`, etc.
- **Frontend:** React 18, Vite, React Router 6, context/reducer state, fetch wrapper with refresh and guest cart sync.
- **Stubs:** Local HTTP stand-ins for payment and email with configurable failure/latency modes in development.

---

## Documentation

| Document | Use |
|----------|-----|
| [`docs/API_CONTRACT.md`](docs/API_CONTRACT.md) | Endpoints, payloads, status codes, error codes |
| [`docs/UI_CONTRACT.md`](docs/UI_CONTRACT.md) | UI controls and required `data-testid` attributes |
| [`docs/BUSINESS_RULES.md`](docs/BUSINESS_RULES.md) | Pricing, tax, shipping, stock, checkout, order states |
| [`docs/DECISIONS.md`](docs/DECISIONS.md) | Architecture notes (informational) |

Good luck—and keep the repo shape and contracts intact when you submit.