# Griha Pravesh API

Express + TypeScript + MongoDB backend for the Griha Pravesh CRM. Used by the Expo app (web, Android, iOS). Serves stores, store staff, inventory, purchases, invoices and dashboards.

## Phase 1 (this release): foundation

- Store login with email and password (JWT, 12-hour sessions, revoked immediately on deactivation or password change)
- Roles: **superadmin** (all stores), **store manager** (own store, adds associates), **associate** (own store, read access)
- Stores: create, list, view, update. GST settings (enable/disable, GSTIN, state code) are superadmin-only
- Store users: superadmin creates managers and associates for any store. Store managers add associates to their own store only
- Audit log of every admin change, without passwords
- Rate limiting on login, security headers, CORS allowlist

## Requirements

- Node.js 20.9 or newer (22 LTS recommended)
- MongoDB 6 or newer. For production use MongoDB Atlas. Stock transactions in later phases need a replica set, which Atlas provides.

## Setup

```bash
npm install
cp .env.example .env          # then fill in values
npm run create-superadmin     # creates the first superadmin (run once)
npm run dev                   # development server on http://localhost:4000
```

Set `JWT_SECRET` to a random string of at least 32 characters:

```bash
node -e "console.log(require('crypto').randomBytes(48).toString('base64url'))"
```

## Tests

```bash
npm test
```

Tests use `.env.test` and drop the database named in it, so point it at a test database only. The suite runs 34 checks against a real MongoDB server.

## API overview

| Method | Path | Who | Purpose |
|---|---|---|---|
| GET | `/api/health` | anyone | Health check |
| POST | `/api/auth/login` | anyone (rate limited) | Sign in, returns a token |
| GET | `/api/auth/me` | signed in | Current user and store |
| POST | `/api/auth/change-password` | signed in | Change own password |
| GET | `/api/stores` | superadmin | All stores |
| POST | `/api/stores` | superadmin | Create a store |
| GET | `/api/stores/:id` | own store, or superadmin | One store |
| PATCH | `/api/stores/:id` | superadmin | Update store, GST settings, status |
| GET | `/api/store-users` | superadmin, store manager | Users (managers see their store only) |
| POST | `/api/store-users` | superadmin (any role), store manager (associates in their store) | Create user |
| PATCH | `/api/store-users/:id` | superadmin, store manager (their associates) | Update name, role, status, reset password |

Send the token as `Authorization: Bearer <token>`.

## Access rules

- A store ID is never trusted from the request body for store staff. It comes from the signed-in user.
- Superadmin must name a store when a request is about one store.
- Users outside a store manager's scope get `404`, so their existence is not revealed.
- Deactivated users, deactivated stores and users whose password changed lose access on their next request.

## Project layout

```
src/
  app.ts              Express app (middleware, routes)
  server.ts           Startup and shutdown
  config/             Environment validation, database, roles and permissions
  lib/                Errors, validation helper, passwords, tokens, audit log
  middleware/         Authentication, permissions, store scoping, error handling
  models/             Mongoose models: Store, User, AuditLog
  modules/            auth, stores, store-users (routes, schemas, services)
scripts/              create-superadmin
tests/                Integration tests
```

## Next phases

Phase 2: items and categories (admin creates items, units default to box and can be changed), opening stock, stock ledger, and stock transfers between stores with admin approval.
Phase 3: purchases, invoices with automatic stock updates, discounts, GST invoices, customers with credit and cash ledgers.
Phase 4: store manager and superadmin dashboards.
