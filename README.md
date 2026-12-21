# Finance Dashboard

**A self-hosted workspace for personal finances, monthly insights, and loans.**

Finance Dashboard brings spreadsheet-style expense tracking into a web application. Review income, expenses, savings, and transactions by month, explore trends across your history, and keep track of money lent to other people without mixing the loan ledger with imported bank statements.

Built as a TypeScript monorepo, it runs locally or on your own server with PostgreSQL and Docker. There are no bank integrations, external financial services, or user accounts. Financial data stays in your own infrastructure; table exports are generated in the browser.

> **Private by design, not protected by authentication.** The application has no login or authorization layer. Run it only on a trusted machine or private network. The production configuration restricts application ports to a Tailscale IP; do not expose them publicly.

## Contents

- [Features](#features)
- [Technology Stack](#technology-stack)
- [Architecture](#architecture)
- [Local Development](#local-development)
- [Running With Docker](#running-with-docker)
- [Importing Financial Data](#importing-financial-data)
- [Financial Model](#financial-model)
- [API Reference](#api-reference)
- [Development Commands](#development-commands)
- [Testing and CI](#testing-and-ci)
- [Deployment](#deployment)
- [Logging and Operations](#logging-and-operations)

## Features

| Area                 | What you can do                                                                                 |
| -------------------- | ----------------------------------------------------------------------------------------------- |
| Monthly overview     | Review income, expenses, savings contributions, withdrawals, and category totals.               |
| Historical insights  | Compare months and explore category breakdowns and financial trends.                            |
| Transaction explorer | Search, sort, and filter by date, type, category, and bank.                                     |
| Incremental imports  | Add multiple batches to the same month with validation, provenance, and idempotent retries.     |
| Reconciliation       | Inspect calculated differences, missing categories, coverage warnings, and possible duplicates. |
| Personal loans       | Register people, record principal lent and partial repayments, and review outstanding balances. |
| Exports              | Download tables as Excel, PDF, or CSV, and imported monthly documents as JSON.                  |
| Responsive interface | Use tables, charts, and navigation on desktop and smaller screens.                              |

The interface currently uses Brazilian Portuguese, BRL amounts, and the `America/Sao_Paulo` calendar for loan confirmations.

## Technology Stack

| Layer                     | Technologies                                                      |
| ------------------------- | ----------------------------------------------------------------- |
| Workspace                 | pnpm workspaces, Turborepo, TypeScript                            |
| Frontend                  | React 18, Vite 6, Tailwind CSS, Material UI, MUI X Charts, Lucide |
| Application state         | TanStack Query, TanStack Router, TanStack Table                   |
| Backend                   | Node.js 22, Hono, Zod                                             |
| Persistence               | PostgreSQL 16, Drizzle ORM, SQL migrations                        |
| Shared contracts          | Zod schemas and inferred TypeScript types in `@finance/contracts` |
| API documentation         | OpenAPI, Scalar                                                   |
| Exports                   | ExcelJS, jsPDF, jsPDF-AutoTable                                   |
| Quality and observability | Biome, TypeScript, Vitest, Pino                                   |
| Infrastructure            | Docker Compose, Nginx, GitHub Actions, Docker Hub, Tailscale      |

## Architecture

```text
Browser
   |
   v
React application (Vite in development / Nginx in production)
   |
   | HTTP / JSON
   v
Hono API ------ shared Zod contracts ------ React application
   |
   | Drizzle ORM
   v
PostgreSQL
   |-- months: imported monthly documents and source metadata
   |-- month_imports: accepted batches, fingerprints, and payloads
   `-- people / loans / loan_repayments: independent loan ledger
```

### Repository Layout

```text
apps/
  web/                  React interface, charts, filters, and browser exports
  api/                  Hono routes, business rules, persistence, and tests
    drizzle/            Versioned SQL migrations
packages/
  contracts/            Shared validation schemas and TypeScript types
docs/
  month-import.example.json
.github/
  workflows/            CI validation and production delivery
docker-compose.yml      Local container stack
docker-compose.deploy.yml
                        Production stack using published images
```

### Design Decisions

- **Monthly documents plus relational loans.** Monthly financial data is stored as JSONB to preserve imported summaries and detail. People, loans, and repayments use separate relational tables.
- **One contract across the stack.** Shared Zod schemas validate API input and provide types for both applications. OpenAPI documentation is derived from schemas and route metadata.
- **Server state stays separate from UI state.** TanStack Query manages remote data; transaction filters and sorting are local and do not rewrite stored totals.
- **Loan composition is a read model.** The frontend combines imported months and ledger movements in memory. It does not persist synthetic transactions back into imported documents.
- **Small, independently deployed services.** Compose runs PostgreSQL, the API, and the frontend separately; Nginx serves the production frontend.

## Local Development

### Prerequisites

- Node.js **22 or later**.
- pnpm **9.4.0**, as pinned in `package.json`.
- Docker Engine or Docker Desktop with Docker Compose.

Run the following commands from the repository root:

```bash
corepack enable
pnpm install
cp .env.example .env
docker compose up -d --wait postgres
pnpm db:migrate
pnpm dev
```

| Service              | Address                          |
| -------------------- | -------------------------------- |
| Frontend             | http://127.0.0.1:4173            |
| API                  | http://127.0.0.1:3333            |
| API health           | http://127.0.0.1:3333/api/health |
| Interactive API docs | http://127.0.0.1:3333/api/docs   |

A fresh database starts without months or sample transactions. Follow [Importing Financial Data](#importing-financial-data) to add a month, or open `/emprestimos` to use the loan ledger without importing statements.

### Configuration

Local development and production use the same variables from [`.env.example`](.env.example). Create one `.env` at the repository root locally, or at `~/finance/.env` on the VPS. Change values, not variable names; there are no separate local and production settings.

| Variable              | Example                    | Purpose                                                                                                                                               |
| --------------------- | -------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------- |
| `APP_IP`              | `127.0.0.1`                | Host address for published API/UI ports, Vite, and the allowed frontend origin.                                                                       |
| `API_HOST`            | `0.0.0.0`                  | API listening interface. Keep `0.0.0.0` when using Docker so the proxy and port mapping can reach it.                                                 |
| `API_PORT`            | `3333`                     | API port, used by the server, port mapping, health check, and frontend proxy.                                                                         |
| `WEB_PORT`            | `4173`                     | Frontend port, used by both Vite and Nginx.                                                                                                           |
| `LOG_LEVEL`           | `info`                     | API log level.                                                                                                                                        |
| `POSTGRES_HOST`       | `127.0.0.1`                | Database address for host-based commands; also the local PostgreSQL port binding address. Both Composes set this to `postgres` inside API containers. |
| `POSTGRES_PORT`       | `5432`                     | PostgreSQL server port and API/migration connection port.                                                                                             |
| `POSTGRES_DB`         | `finance`                  | Database name.                                                                                                                                        |
| `POSTGRES_USER`       | `finance`                  | Database user.                                                                                                                                        |
| `POSTGRES_PASSWORD`   | `finance`                  | Database password. Replace the example with a strong password.                                                                                        |
| `POSTGRES_VOLUME`     | `finance_finance-postgres` | Explicit persistent volume name. Keep the name of the existing volume in each installation.                                                           |
| `DOCKERHUB_NAMESPACE` | `your-dockerhub-namespace` | Namespace of the published images; must match the GitHub variable used to publish them.                                                               |

API startup, migrations, Drizzle commands, and Vite read the root `.env`; app-specific `.env` files are no longer used. Exported environment variables take precedence. Missing or invalid API settings fail at startup instead of silently selecting another database. Turbo forwards these variables and tracks the root `.env` for cache invalidation.

There is no manually assembled `DATABASE_URL`, `CORS_ORIGIN`, `API_URL`, or `VITE_API_URL`. The API uses the individual database settings directly, so database credentials do not need URL encoding. CORS is derived from `APP_IP` and `WEB_PORT`. The browser always requests `/api` on the frontend's own origin; Vite proxies those requests during development, and Nginx does the same in Docker using `API_PORT` at container startup. Images contain no deployment-specific API address or database credentials.

Choose a strong password, for example with `openssl rand -hex 32`, and protect `.env` with `chmod 600 .env`. Keep literal credentials single-quoted in `.env`, especially values containing `$` or `#`, so dotenv and Compose interpret them identically. Docker builds exclude the file. Changing a database name, user, or password in `.env` does not rename objects or rotate credentials in an existing PostgreSQL volume: migrate the existing database configuration explicitly, without deleting the volume.

Set `POSTGRES_VOLUME` to the actual existing volume name before starting Docker. The old local Compose normally used `finance_finance-postgres`; the previous deployment Compose used `finance-postgres`. Keep those values in their respective installations if they already contain data. Changing the volume name selects another volume and can make the database appear empty; it does not migrate or erase the old volume.

## Running With Docker

To build and start all three services:

```bash
docker compose up --build -d
```

The API container applies pending migrations before starting. PostgreSQL data persists in a Docker volume.

With the example configuration, the frontend is at `http://127.0.0.1:4173` and the API is at `http://127.0.0.1:3333`, both with Docker and `pnpm dev`. Local Compose publishes PostgreSQL on `POSTGRES_HOST:POSTGRES_PORT` for host-based development; deployment Compose does not publish it.

For access through Tailscale, set `APP_IP` to the host's Tailscale IPv4 address in `.env`. Keep `POSTGRES_HOST=127.0.0.1` for the private database binding. No Compose edits or frontend API URL changes are needed. After changing ports or addresses, restart the development processes or recreate the containers; the Nginx proxy is configured at container startup, not image build time.

```bash
docker compose ps
docker compose logs -f api
docker compose stop
```

Do not use `docker compose down -v` unless you intentionally want to delete the database volume.

## Importing Financial Data

Imports are explicit JSON batches, not automatic bank connections. Start with the [complete example payload](docs/month-import.example.json) and the `monthBatchImportSchema` definition in [`packages/contracts/src/index.ts`](packages/contracts/src/index.ts).

To import the illustrative example into your local database:

```bash
curl -X POST http://localhost:3333/api/months/import \
  -H 'content-type: application/json' \
  --data-binary @docs/month-import.example.json
```

This writes sample data. Replace it with a reviewed batch when importing your own finances.

### Batch Contract

Each batch includes a stable UUID `importId`, month `id` (`YYYY-MM`), `label`, `currency`, `summary`, `categories`, `incomeSources`, `transactions`, and `importMetadata.detailCoverage: "complete"`.

- Summaries, categories, and sources describe **only the transactions in that batch**, not the accumulated month. Detail must reconcile exactly in cents; BRL values allow at most two decimal places.
- Multiple batches can extend the same month. Accepted imports append new movements without replacing existing content.
- Bank transactions require `bankId`, `bankLabel`, and an opaque, stable `accountId`. Never use an actual account number as the identifier. Existing bank payloads omit `origin` and remain compatible.
- Cash income and expenses use `origin: "cash"` and a stable internal UUID `cashMovementId`, without a bank, account, or bank `sourceId`. See [Cash Income and Expenses](#cash-income-and-expenses).
- Use `sourceId` only when the bank supplies an original movement identifier. Do not invent one from a row number or a hash of date, description, and amount.
- `income` movements reference an income source; `expense` movements reference a category. Transaction dates must belong to the batch month.
- New batches require zero legacy `loansLentTotal` and `loanRepaymentsTotal` aggregates. Represent bank principal as detailed income or expenses linked to the ledger instead.

### Safe Retries and Deduplication

| Situation                                                                      | Result                                                |
| ------------------------------------------------------------------------------ | ----------------------------------------------------- |
| New accepted batch                                                             | `201`, with the consolidated month and import counts. |
| Same `importId` and validated payload                                          | `200`, `imported: false`, and no new transactions.    |
| Same `importId` with different content                                         | `409 Conflict`.                                       |
| Known `bankId + accountId + sourceId` with identical data                      | Movement is not counted again.                        |
| Same source identity with changed financial data, classification, or loan link | `409 Conflict`.                                       |
| Same `cashMovementId` and identical movement in another batch                  | Movement is not counted again.                        |
| Same `cashMovementId` with changed data or in another month                    | `409 Conflict`.                                       |
| Distinct cash UUIDs with the same date, description, and value                 | Both legitimate operations are preserved.             |
| Ambiguous overlap without reliable original identifiers                        | `409`, requiring explicit reconciliation.             |

After a timeout, retry with the **same UUID and approved payload**. Do not create another ID to bypass a conflict. Object property order does not affect replay matching; array order does.

The month update and accepted batch record are committed in one transaction, with per-month locking to protect concurrent imports. The endpoint does not edit or replace existing movements. Historical incomplete or inconsistent months may need explicit reconciliation before they can accept new batches.

### Cash Income and Expenses

Use the same **`POST /api/months/import`** endpoint and complete batch contract for
cash, bank, or mixed transactions. The [cash example](docs/month-cash-import.example.json)
contains fictitious income and expense data; never send it as real financial data.

Each cash movement requires its actual date, description, category/source reference,
signed BRL amount, `origin: "cash"`, and `cashMovementId`. Generate that internal
UUID once and keep it with the approved movement for retries and overlapping batches.
It is distinct from the batch `importId`, the loan link `loanMovementId`, and the
original bank `sourceId`; it must not be reused for another event or month. Cash
does not accept known `bankId`/`bankLabel`, `accountId`, or `sourceId`. Missing bank
information in historical documents is **not** automatically interpreted as cash.

- Cash `expense` has a negative amount and references `categories`; it increases
  `expenseTotal` and that category's total, without increasing `statementExpenseTotal`.
- Cash `income` has a positive amount and references `incomeSources`; it increases
  `incomeTotal` and that source's total, without increasing `statementIncomeTotal`.
- Cash does not accept `saving` or `redemption`. All other validations, including
  complete detail, dates, exact cents, and negative `savedNet`, remain in force.
- The interface's **Origem** column/filter and table exports show **Dinheiro**.
  JSON exports retain both `origin` and `cashMovementId`. Audit exposes `cashIncome`
  and `cashExpense` as subtotals already included in income/expense, not extra amounts.

For new batches, reconcile integer cents using:

```text
incomeTotal = all income, including cash = income sources
expenseTotal = all expenses, including cash = categories
statementIncomeTotal = incomeTotal - cash income + savedRedeemed
statementExpenseTotal = expenseTotal - cash expenses + savedApplied
savedNet = savedApplied - savedRedeemed
```

For historical documents only, add `loanRepaymentsTotal` to statement income and
`loansLentTotal` to statement expenses, as before. No data migration is needed:
the new fields use existing JSONB persistence, without rewriting historical months
or import fingerprints. A cash-only supplement sends only its new movements and
totals; it does not require reimporting the month's bank statements.

Loan repayments already recorded in the ledger continue to appear in dashboard
income without increasing bank statement totals. If a cash repayment is also
included in a monthly batch, its `loanMovementId` must identify that repayment
to prevent double counting; `cashMovementId` alone does not link the ledger.

### Metadata and Audit

Imports can record source files and already-excluded internal transfers. These are importer declarations: the server does not read original statements, discover transfers, or verify that every source file was supplied. Use filenames only, without local paths, credentials, or account numbers.

The API computes a read-only `audit` on month reads and import responses. It checks summary/detail consistency, categories, income sources, savings movements, missing information, and possible duplicates. Audit differences mean **actual minus expected**. Duplicate warnings are heuristics and never delete or merge transactions.

For agent-assisted processing of CSV, PDF, spreadsheets, images, and other readable statements, the repository includes the [`monthly-finance-import` skill](.opencode/skills/monthly-finance-import/SKILL.md), with reconciliation and preview-confirmation guidance before any import request.

## Financial Model

### Income, Expenses, and Savings

- Savings contributions are not operating expenses.
- Savings withdrawals are not new operating income.
- Net savings equal contributions minus withdrawals and may be negative.
- Bank statement totals and operating totals are distinct; internal transfers should be excluded before import.
- Transaction filters affect visible rows and filtered subtotals, not the official monthly summaries.

### Personal Loans

The `/emprestimos` page tracks **principal lent to other people**, not borrowing, automatic interest, or debt forgiveness. It supports people, loans, partial repayments by Pix, transfer, cash, or another method, and reviewed balance confirmations.

The dashboard presents principal as an expense in the month of `lentOn` and repayments as income in the month of `paidOn`. Months containing only ledger activity also appear. Cash repayments reduce debt and appear in dashboard income, but do not invent bank statement credits.

When an imported transaction already includes a loan movement, its `loanMovementId` must identify the **loan UUID for an expense** or the **repayment UUID for income**. The date, type, and amount must match exactly. This explicit link prevents double counting; name/date/amount similarities are not enough.

Loan API amounts use integer `*Cents` fields, while monthly document amounts use BRL units. Writes use stable UUIDs, reject conflicting retries and overpayments, and require explicit purpose/receipt confirmations. A balance confirmation checks the reviewed repayment snapshot; recording another repayment clears the previous confirmation. Check for payments outside bank statements, including cash, before treating a balance as unpaid.

### Exports

Table exports respect the current rows, ordering, and applicable filters. Excel preserves numeric values; CSV uses UTF-8, semicolons, and decimal commas. Files are generated locally in the browser.

JSON downloads contain imported consolidated documents, provenance, metadata, and audit results. They do not include synthetic ledger projections or the import-batch history. They are **not import payloads**, and they do not replace a full PostgreSQL backup. JSON export is unavailable for months that exist only in the loan ledger.

## API Reference

With the API running, open [Scalar](http://localhost:3333/api/docs) or retrieve the [OpenAPI JSON](http://localhost:3333/api/openapi.json).

| Method | Endpoint                      | Purpose                                         |
| ------ | ----------------------------- | ----------------------------------------------- |
| `GET`  | `/api/health`                 | Service health check.                           |
| `GET`  | `/api/months`                 | List available imported months.                 |
| `GET`  | `/api/months/:id`             | Read an imported month and its audit.           |
| `POST` | `/api/months/import`          | Append a validated import batch.                |
| `GET`  | `/api/loans`                  | Read people and loan history.                   |
| `GET`  | `/api/loans/:id`              | Read a loan, repayments, and remaining balance. |
| `POST` | `/api/people`                 | Register a person.                              |
| `POST` | `/api/loans`                  | Record principal lent.                          |
| `POST` | `/api/loans/:id/repayments`   | Record a repayment.                             |
| `POST` | `/api/loans/:id/confirmation` | Confirm a reviewed balance snapshot.            |

See the generated reference for request schemas, response shapes, and errors. Invalid input returns `400`, missing resources return `404`, and reconciliation or idempotency conflicts return `409`.

The documentation endpoints do not require a PostgreSQL connection, but data reads and writes do. Scalar loads its interface assets from a CDN and therefore needs internet access; the dashboard and API do not depend on that CDN to operate. In containers, use the API address published by your Compose configuration.

## Development Commands

Run these from the repository root:

| Command             | Purpose                                                     |
| ------------------- | ----------------------------------------------------------- |
| `pnpm dev`          | Start frontend and API in watch mode.                       |
| `pnpm build`        | Build all workspace packages.                               |
| `pnpm typecheck`    | Run workspace TypeScript checks.                            |
| `pnpm test`         | Run the API test suite through Turborepo.                   |
| `pnpm lint`         | Check lint rules, formatting, and import organization.      |
| `pnpm lint:fix`     | Apply formatting, import organization, and safe lint fixes. |
| `pnpm format`       | Apply formatting only.                                      |
| `pnpm format:check` | Check formatting without changing files.                    |
| `pnpm db:generate`  | Generate a migration from Drizzle schema changes.           |
| `pnpm db:migrate`   | Apply pending database migrations.                          |

Biome configuration is shared in [`biome.json`](biome.json). Use the project-installed version in your editor. Migrations are versioned in `apps/api/drizzle`; apply them before running updated API code. Imports do not run migrations, and there is no automatic down-migration runner. Back up before schema changes and use a corrective migration rather than editing migrations already applied.

## Testing and CI

```bash
pnpm lint
pnpm typecheck
pnpm test
pnpm build
```

The default tests cover financial contracts, cent arithmetic, audits, loans, incremental imports, overlapping statements, idempotent retries, and conflicts. Essential cross-package tests in `apps/api/tests` also cover cash origins and loan composition. They do not require Docker, a browser, or access to your personal database.

### PostgreSQL Integration Tests

Set `MONTH_IMPORT_TEST_DATABASE_URL` to enable the real-database import suite:

```bash
MONTH_IMPORT_TEST_DATABASE_URL=postgres://finance:finance@localhost:5432/finance_import_test pnpm test
```

> Create a separate disposable database first. Its name must end in **`_test`**. The suite applies migrations and clears `months` and `month_imports` between tests. Never point this variable at your personal or production database.

Integration tests exercise the application routes against the isolated database, covering persistence/GET, bank plus cash, concurrent imports, globally stable cash UUIDs, database constraints, rollback, and HTTP replay behavior. Pure frontend read-model functions have cross-package tests; rendered UI flows still require manual verification alongside lint, type checking, and builds.

GitHub Actions runs lint, frontend type checking, API tests, and builds on pushes and pull requests, using `.env.example` as its non-secret configuration. API and contracts builds also check their TypeScript types. Real-database import tests require the explicit environment variable above; they are not enabled by the current CI workflow.

## Deployment

Production uses [`docker-compose.deploy.yml`](docker-compose.deploy.yml), independently of the local Compose setup.

```text
Push to main
    -> Lint (failure blocks delivery)
    -> Build API and web images
    -> Publish latest tags to Docker Hub
    -> Deploy over SSH to the VPS
    -> Install/update the wake proxy and pull app images
    -> On the next wake, apply migrations and wait for healthy services
```

The x86-64 VPS needs Docker Compose, `flock`, and systemd. CI compiles the proxy and sends the executable; the VPS needs no Go, Node.js, or pnpm. Before the first deployment, enable lingering with `sudo loginctl enable-linger <VPS_USER>` so the user service runs after logout and starts at boot.

Create `~/.app/finance/.env` from [`.env.example`](.env.example), fill in the application and database settings, and restrict access with `chmod 600 ~/.app/finance/.env`. CD reads the file without overwriting it. PostgreSQL reuses the volume selected by `POSTGRES_VOLUME`. The proxy listens on `APP_IP` (which can be the VPS Tailscale IP) at `WEB_PORT` and `API_PORT`. Docker publishes the backends on dynamic loopback ports used by the proxy. Restart `finance-wake.service` after changing any of these three listener settings.

Configure repository variable `DOCKERHUB_NAMESPACE` to match the namespace in `.env`. No application address, port, or database credential is needed in GitHub. `VPS_PORT` is optional and defaults to `22`. Configure secrets `DOCKERHUB_USERNAME`, `DOCKERHUB_TOKEN`, `VPS_HOST`, `VPS_USER`, `VPS_SSH_PRIVATE_KEY`, and `VPS_SSH_KNOWN_HOSTS`. These are delivery credentials, separate from application configuration. CD logs into Docker Hub on the VPS at each deployment; credentials may persist in `~/.docker/config.json`. Verify the SSH host key before configuring `VPS_SSH_KNOWN_HOSTS`. The VPS user needs Docker access without sudo. Tailscale is managed separately from the application and workflow.

Deployments are serialized, and failed migrations or health checks do **not** trigger automatic rollback. Reverting an image does not reverse database migrations. Keep off-server backups and test restoration; persistent volumes alone are not backups.

The first request to either port after an idle period wakes Web and API together. The proxy waits for both healthchecks to pass before forwarding requests. If startup fails, it returns HTTP 503 and a later request can retry. The containers stop after 30 minutes without application traffic, counted from the end of the last active request. Compose healthchecks and requests to `/api/health` do not wake the app or renew the idle period; `/api/health` returns 503 while it is asleep.

PostgreSQL and the proxy stay up when the app sleeps. Container memory limits are 256 MiB for PostgreSQL, 192 MiB for the API, and 32 MiB for Web. Deploying pulls application images without waking sleeping containers or replacing running ones. New images and migrations take effect on the next wake.

See [Daily backups](docs/daily-backups.md) for VPS backup scheduling and local synchronization.

## Logging and Operations

The API uses Pino to write structured JSON to standard output, with no application log files or external log forwarding. Development uses `pino-pretty` for readable output; production and migration logs remain JSON.

Requests include a server-generated `requestId`, HTTP method, route pattern, status, and duration. The ID is returned as `X-Request-Id`. Successful responses use `info`, client errors use `warn`, and server errors use `error`.

Request bodies, query strings, headers, route parameter values, and raw error messages are not logged. Unexpected errors retain stack frames for diagnosis without exposing raw SQL, credentials, or financial data through error details.

```bash
# Local containers
docker compose logs -f api

# Production, from the VPS deployment directory
# Compose reads the persistent .env in this directory.
docker compose -f docker-compose.deploy.yml ps
docker compose -f docker-compose.deploy.yml logs -f api
journalctl --user -u finance-wake.service -f
```

Set `LOG_LEVEL` to `trace`, `debug`, `info`, `warn`, `error`, `fatal`, or `silent`. After changing the Compose environment, recreate the API container for the setting to take effect.
