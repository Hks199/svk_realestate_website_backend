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

## Deploying to EC2

The included Docker setup runs the API and Nginx in containers. MongoDB is expected to be an external MongoDB 7+ service (MongoDB Atlas is recommended); uploaded media is stored in the configured S3 bucket. Do not run production data from the container filesystem.

### Prepare the EC2 instance

Use an Ubuntu 22.04/24.04 EC2 instance with an Elastic IP (a normal public IP changes when the instance is stopped and started).

Security group inbound rules:

| Port | Source | Why |
| --- | --- | --- |
| 22 | `0.0.0.0/0` | GitHub's runners connect from changing addresses, so limiting this to your own IP makes deployments fail. Keep SSH key-only (the Ubuntu default). |
| 80 | `0.0.0.0/0` | HTTP and Let's Encrypt certificate validation |
| 443 | `0.0.0.0/0` | HTTPS API |

Do not open port 5000 or MongoDB's port.

From the repository root on your computer, run the one-time setup. It installs Docker, adds swap on small instances and creates `/opt/sunvika-realestate-backend`:

```bash
scp -i your-key.pem deploy/ec2-setup.sh ubuntu@16.178.71.92:~
ssh -i your-key.pem ubuntu@16.178.71.92 "bash ec2-setup.sh"
```

From the repository root on your computer, copy the template to the instance (use the AMI's SSH username if it is not `ubuntu`):

```bash
scp -i your-key.pem .env.production.example ubuntu@16.178.71.92:/opt/sunvika-realestate-backend/.env
```

On EC2, lock down and edit the environment file:

```bash
chmod 600 /opt/sunvika-realestate-backend/.env
nano /opt/sunvika-realestate-backend/.env
```

Set `MONGODB_URI` to your Atlas connection string and allow the EC2 public IP (`16.178.71.92/32`, or your Elastic IP) in Atlas Network Access. Confirm the S3 bucket region and set `AWS_REGION` to that region. The template uses the selected `sunvikapvtltd-realestate-media` bucket. Attach an EC2 IAM role that can access that bucket instead of storing AWS access keys; grant `s3:ListBucket` on the bucket and `s3:GetObject`, `s3:PutObject`, and `s3:DeleteObject` on `realestate-website/media/*`. Set the instance's metadata response hop limit to 2 (EC2 → Actions → Instance settings → Modify instance metadata options); with a limit of 1 the container cannot read the role.

Put single quotes around any `.env` value that contains `$`, because Docker Compose otherwise treats it as a variable.

Generate separate values for `JWT_ACCESS_SECRET`, `JWT_REFRESH_SECRET`, and `IP_HASH_SALT` with `openssl rand -hex 48`. Set `CORS_ORIGINS` to the exact website/admin origins, and set `PUBLIC_URL=https://api.sunvikahomes.com`. The Compose stack uses Caddy in front of Nginx; Caddy automatically obtains and renews the TLS certificate. Create a DNS A record for `api.sunvikahomes.com` pointing to the instance's Elastic IP and allow inbound ports 80 and 443 before deploying. Keep `COOKIE_SECURE=true`; do not use admin login over the IP-only HTTP endpoint.

After the first deploy, create the database indexes, initial content and first administrator. Set `ADMIN_EMAIL` and a strong `ADMIN_PASSWORD` in the instance `.env` before running the seed command if you want it to create the first admin. Run the seed in a one-off container so it reads the updated environment file:

```bash
cd /opt/sunvika-realestate-backend
docker compose run --rm api node dist/scripts/seed.js
```

Remove `ADMIN_PASSWORD` from `.env` after the account is created. The seed script is idempotent; review its sample project/service content before publishing it.

### Configure GitHub Actions

Create an SSH key pair dedicated to deployments. Add its public key to the EC2 user's `~/.ssh/authorized_keys`. Add these **repository secrets** under **Settings → Secrets and variables → Actions → Secrets**:

| Secret | Value |
| --- | --- |
| `EC2_SSH_PRIVATE_KEY` | The deployment private key, including its header/footer |
| `EC2_KNOWN_HOSTS` | The verified EC2 SSH host-key line(s), obtained with `ssh-keyscan -H 16.178.71.92` and checked against the instance fingerprint |

Add these **repository variables** under **Settings → Secrets and variables → Actions → Variables**:

| Variable | Value |
| --- | --- |
| `EC2_HOST` | `16.178.71.92` (prefer the Elastic IP if one is assigned) |
| `EC2_USER` | `ubuntu` (use the AMI's SSH user if it differs) |
| `EC2_DEPLOY_PATH` | `/opt/sunvika-realestate-backend` |

Push to `main` to run lint, type-check, tests, and build. Only if those steps pass will GitHub Actions copy the source to EC2 and rebuild and restart the containers there. The workflow deliberately excludes `.env`, `.env.*`, uploads, and local dependencies. Configure the instance `.env` once; subsequent deployments leave it untouched. Check **Actions** in GitHub for deployment logs.

#### SMTP settings

Keep SMTP credentials in the EC2 instance's protected `/opt/sunvika-realestate-backend/.env`; do not commit them or add the SMTP password to GitHub Actions. The deployment workflow intentionally excludes `.env` so application releases cannot overwrite production credentials. It checks that `SMTP_HOST`, `SMTP_USER`, and either `SMTP_PASS` or `SMTP_PASSWORD` exist on EC2 and are loaded by the running API container.

Set `SMTP_HOST`, `SMTP_PORT`, `SMTP_SECURE`, `SMTP_USER`, and `SMTP_PASS` in that server file. Use a provider-issued app password for Gmail/Google Workspace, not the normal account password. `LEAD_NOTIFY_TO` is optional and defaults to `SMTP_USER`. After changing these settings, recreate the API container:

```bash
cd /opt/sunvika-realestate-backend
docker compose up -d --force-recreate api
docker compose restart nginx
```

After a successful deployment, check `https://api.sunvikahomes.com/health` and `https://api.sunvikahomes.com/ready`.

The Nginx container proxies requests to the API, while Caddy handles public HTTP/HTTPS and automatic certificate renewal. Keep the Caddy data volume (`caddy_data`) so certificates persist across deployments.

## Production checklist

- Set `NODE_ENV=production` and `COOKIE_SECURE=true`.
- Use fresh random secrets: `JWT_*` and `IP_HASH_SALT`.
- Set `TRUST_PROXY=1` behind Nginx or a load balancer, so rate limits see real client IPs.
- Run `npm run seed` once: it builds indexes, because `autoIndex` is off in production.
- Configure `SMTP_*` and `LEAD_NOTIFY_TO` for new-lead e-mails.
- Sign in as the seeded admin and **change the password**.
- Replace the sample projects, and publish real testimonials (placeholders are seeded unpublished).
