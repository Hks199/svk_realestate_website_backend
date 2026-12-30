# Sunvika API

REST backend for the Sunvika Builders & Developers website. It serves the project catalogue, services and testimonials, receives leads (enquiry, site visit, solar quote, callback), and runs a small sales CRM with an analytics dashboard.

**Stack:** Node.js 22+ · TypeScript · Express 5 · MongoDB 7+ · Mongoose 9 · Joi · JWT · Pino · Vitest

## Quick start

```bash
cp .env.example .env    # then set the secrets (see the comments in the file)
npm install
npm run seed            # indexes + sample projects/services + first admin from ADMIN_*
npm run dev             # http://localhost:5000
```

| Script | What it does |
| --- | --- |
| `npm run dev` | Watch mode (tsx) |
| `npm run build` / `npm start` | Compile to `dist/` and run it |
| `npm run seed` | Idempotent: syncs indexes, adds missing sample content and the admin. Never deletes anything. |
| `npm run create-admin` | Creates or promotes an admin from `ADMIN_*` |
| `npm test` | Integration tests against a throw-away in-memory MongoDB |
| `npm run lint` / `npm run typecheck` | ESLint / tsc |

To use an installed `mongod` for tests instead of downloading one, set `MONGOMS_SYSTEM_BINARY` to its path.

## Project structure

```
src/
├── app.ts               Express app: security middleware, routes, error handling
├── server.ts            Bootstrap: DB connection, HTTP timeouts, graceful shutdown
├── config/              env (Joi-validated at boot), db, logger
├── constants/           Enums shared by models, validators and services
├── models/              Mongoose schemas + indexes
├── validators/          Joi schemas for body / query / params
├── middlewares/         auth + RBAC, validate, sanitize, rate limits, errors
├── services/            Business logic and aggregation pipelines
├── controllers/         Thin HTTP layer: request in, service call, response out
├── routes/              URL → middleware chain → controller (mounted at /api/v1)
├── utils/               ApiError, response envelope, JWT, helpers
├── scripts/             seed, create-admin
└── types/               Express request augmentation
tests/                   Supertest integration tests
```

Each request flows through **route → validate (Joi) → controller → service → model**. Controllers hold no business logic, and services know nothing about HTTP.

## Collections

| Collection | Purpose | Notable design |
| --- | --- | --- |
| `projects` | Real-estate projects | Prices are stored as numbers (INR), so they can be filtered and sorted. GeoJSON location. Weighted text index. Compound indexes follow the ESR rule (Equality, Sort, Range). |
| `leads` | **Every** website lead | One collection with optional `visit` and `solar` sub-documents gives one inbox, one pipeline and one set of indexes. Repeat submissions within 24 h are merged, not duplicated. The activity log is a bounded array (`$slice`, max 200). A project-name snapshot survives renames. |
| `users` | Staff (admin / manager / sales) | bcrypt (12 rounds), lockout after 5 failed logins, `tokenVersion` revokes sessions. |
| `services` | Service catalogue | Categories: construction, design, solar |
| `testimonials` | Client reviews | Optional link to a project |

## Aggregation pipelines

| Where | Pipeline |
| --- | --- |
| `GET /projects` | `$geoNear` or `$text` → `$facet` returning the page, the total, and facet counts for category, status and locality. Each facet ignores its own filter, so the sidebar keeps every option. Also returns the price range. |
| `GET /projects/:slug` | `$lookup` for testimonials, plus a correlated `$lookup` for 3 related projects in the same category |
| `GET /leads` | Scoped `$match` → `$facet` returning items (`$lookup` for the assignee), the total, and per-status counts for the inbox tabs |
| `GET /dashboard/overview` | One `$facet` pass gives KPIs, funnel, by type and source, trend (`$dateTrunc`, IST), arrivals by hour, response time (`$avg`, `$median`), top projects (`$lookup`), and the solar pipeline in kW and ₹. Also project inventory and sell-through, and team performance (`$lookup` with pipeline). |
| `GET /users` | Team list with each member's open and won workload |
| `GET /leads/export` | Streamed CSV from an aggregation cursor, using constant memory |

The dashboard uses `$median`, so it needs **MongoDB 7.0 or newer**; MongoDB Atlas works.

## API (prefix `/api/v1`)

All responses are either `{ success: true, data, meta?, message? }` or `{ success: false, error: { code, message, details?, requestId } }`.

**Public (website)**

| Method | Path | Notes |
| --- | --- | --- |
| GET | `/projects` | `page, limit, category=Villas,Plots, status, city, locality, minPrice, maxPrice, featured, q, near=lng,lat, radiusKm, sort=featured\|newest\|price_asc\|price_desc\|possession` |
| GET | `/projects/:slug` | Full details, testimonials and related projects |
| GET | `/services`, `/services/grouped`, `/services/:slug` | |
| GET | `/testimonials` | `project=<slug\|id>`. Includes the average rating. |
| POST | `/leads/enquiry` | `name, phone, email?, interest?, message?, projectSlug?, source?` (matches the website's ContactForm) |
| POST | `/leads/site-visit` | `projectSlug, preferredDate, timeSlot, visitors` |
| POST | `/leads/solar-quote` | `segment, monthlyBill, roofAreaSqft?, systemType?`. The estimate is computed on the server. |
| POST | `/leads/callback` | |
| GET | `/leads/solar-estimate` | `segment, monthlyBill`: live calculator, nothing stored |

**Staff** (send `Authorization: Bearer <accessToken>`)

| Method | Path | Roles |
| --- | --- | --- |
| POST | `/auth/login`, `/auth/refresh`, `/auth/logout` · GET `/auth/me` · PATCH `/auth/password` | all |
| GET | `/leads` (`status, type, priority, assignedTo=me\|unassigned\|id, q, followUpDue, from, to, sort`) | all (sales see only their own leads) |
| GET / PATCH | `/leads/:id` (status, priority, assignedTo, followUpAt, lostReason, scheduledVisitAt, note) | all; reassigning needs manager |
| GET | `/leads/:id/related` · POST `/leads/:id/activities` | all |
| GET | `/leads/export` · PATCH `/leads/bulk-assign` | admin, manager |
| DELETE | `/leads/:id` | admin |
| GET | `/dashboard/overview?from&to&granularity=day\|week\|month` | all (sales see their own figures) |
| POST / PATCH | `/projects`, `/projects/:id`, `/projects/:id/inventory` | admin, manager |
| DELETE | `/projects/:id` (unpublishes it instead if leads reference it) | admin |
| POST / PATCH / DELETE | `/services`, `/testimonials` | admin, manager |
| GET | `/users` | admin, manager |
| POST / PATCH / DELETE | `/users` (DELETE deactivates and releases the user's open leads) | admin |

## Security

- **Helmet:** strict CSP (`default-src 'none'`), HSTS in production, `noSniff`, no `X-Powered-By`.
- **CORS:** explicit allow-list (`CORS_ORIGINS`), credentials enabled only for those origins.
- **XSS:** every string in the body, query and params is stripped of HTML. The API stores plain text only.
- **NoSQL injection:** keys starting with `$` or containing `.` are dropped. The query parser is `simple` (no nested objects). Joi rejects non-scalar values.
- **HPP:** duplicated query parameters collapse to the last value, except multi-select filters.
- **Joi:** validates everything. Unknown keys are stripped and types converted. Field-level errors return `422`.
- **Rate limits:** whole API 600/15 min; login 10/15 min per IP and e-mail; lead forms 8/hour; calculator 60/min. For several instances, use a shared store (Redis).
- **Auth:**
  - Access token (15 min, sent as a Bearer header) and refresh token (7 days, `httpOnly` + `SameSite=Strict` cookie scoped to `/api/v1/auth`).
  - Tokens are pinned to HS256, issuer and audience.
  - Logout, password change and deactivation revoke all sessions.
  - Login errors don't reveal whether an e-mail exists, and response timing is equalised.
- **Spam:** a honeypot field (`website`) quietly discards bot submissions. Duplicate leads are merged.
- **Privacy:** visitor IPs are stored only as salted SHA-256 hashes. Logs redact passwords, tokens and cookies.
- **CSV export:** spreadsheet-formula injection (`=`, `+`, `-`, `@`) is neutralised.
- **Hardening:**
  - Request size limits (100 kB).
  - Slow-client timeouts.
  - Graceful shutdown.
  - A request ID on every response and log line.
  - Production errors never leak stack traces.

## Connecting the website

The Next.js `ContactForm` posts to this API when `NEXT_PUBLIC_API_URL` is set in the website's `.env.local`:

```
NEXT_PUBLIC_API_URL=http://localhost:5000
```

Add the website's origin to `CORS_ORIGINS` here. Without the variable, the site keeps using its own `/api/contact` route.

## Production checklist

- Set `NODE_ENV=production` and `COOKIE_SECURE=true`.
- Use fresh random secrets: `JWT_*` and `IP_HASH_SALT`.
- Set `TRUST_PROXY=1` behind Nginx or a load balancer, so rate limits see real client IPs.
- Run `npm run seed` once: it builds indexes, because `autoIndex` is off in production.
- Configure `SMTP_*` and `LEAD_NOTIFY_TO` for new-lead e-mails.
- Sign in as the seeded admin and **change the password**.
- Replace the sample projects, and publish real testimonials (placeholders are seeded unpublished).
