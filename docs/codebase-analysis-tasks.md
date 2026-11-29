# Codebase analysis tasks

Scope: findings from the full codebase analysis (backend, bot, admin panel,
Docker/CI) carried out after the six project-review fixes. Each task lists its
source, the observed problem, the intended fix and its acceptance checks.

Work proceeds in numeric order, one task at a time. For each task: reproduce the
problem with an isolated test where behavior is involved, implement the fix, run
the focused tests and the affected package suite, then record the result in the
validation log before starting the next task. Report unit, integration and build
results separately. Never use production data, live polling or real Telegram
messages for validation. No deployment or image publication is included.

Tasks marked **Decision needed** change business policy, infrastructure or the
schema contract. They are not started until the owner approves the proposed
option (or chooses another). Proposed options below are not approved decisions.

## Progress

| Task | Area | Change | Status |
| --- | --- | --- | --- |
| 1 | Bot | Keep PIX keys containing `_` intact | Complete; bot package gates passed |
| 2 | Bot | Reply when `/whopaid` finds no bills | Complete; bot package gates passed |
| 3 | Bot | Surface PIX save failures during `/agenda` | Complete; bot package gates passed |
| 4 | Backend + bot | Save `/whopaid` member changes atomically | Complete; PostgreSQL, backend and bot gates passed |
| 5 | Docker | Run services as non-root `node`, started directly by Node | Complete; image builds, signal timing and package gates passed |
| 6 | Backend | Propagate repository errors instead of returning `false` | Complete; PostgreSQL, backend and bot gates passed |
| 7 | Bot + backend | Remove dead code and unused exports | Complete; all package gates and frontend build passed |
| 8 | Admin panel | Add security headers in nginx | Complete; nginx config test and served-header checks passed |
| 9 | Backend | Batch list queries (remove per-bill N+1 reads) | Complete; PostgreSQL equivalence and backend gates passed |
| 10 | Schema | Default `users.is_allowed` to `FALSE` | Done: owner decided to keep the current default; no change |
| 11 | Backend | Validate bill input (lengths, due date) | Complete (owner approved the proposed limits and past-date rule); all gates passed |
| 12 | Backend + Compose | Correct client IP for login throttling behind nginx | Complete (owner chose a configurable trust list); backend and Compose gates passed; needs `TRUST_PROXY` set to take effect |
| 13 | Bot | Consistent Portuguese UI text | Complete (owner approved, including the bill heading); bot package gates passed |
| 14 | Bot + schema | Durable reminder delivery history and catch-up | Complete (owner chose catch-up, never-duplicate, keep with bill); all gates passed; deploy backend first |
| 15 | Admin panel | Frontend tests | Complete (owner approved Vitest + Testing Library); panel tests, build and image checks passed |
| 16 | Backend | Split `auth.js`/`authorize.js` to reduce cognitive complexity | Complete; done on request before task 5; differential and backend gates passed |

Not planned as code changes: the base Compose file publishes the backend (3000)
and Adminer (8080) ports. AGENTS.md requires preserving base Compose ports; host
firewalling or a private override remains the documented mitigation.

## Task 1 — Keep PIX keys containing `_` intact

Source: `tele_bot/src/agendas/agenda_payment.js` (`handlePixSelection`).

Selecting a saved PIX key reads it with `data.split("_")[1]` from `pix_<key>`.
A key such as `joao_silva@x.com` is stored on the bill as `joao`. Strip only the
`pix_` prefix. Acceptance: selecting a saved key containing one or more `_`
stores the complete key on the created bill.

## Task 2 — Reply when `/whopaid` finds no bills

Source: `tele_bot/src/agendas/someone_paid.js` (`getAllAgendasKeyboard`).

With no pending bills, `/whopaid` sends nothing and the flow stays open until
expiry. `/pagou` already replies "Voce nao tem nenhuma fatura encontrada". Send
the same reply and end the flow. Acceptance: the user receives the message and no
flow remains registered for that conversation.

## Task 3 — Surface PIX save failures during `/agenda`

Source: `tele_bot/src/agendas/agenda_payment.js` (`newPix` stage, `insetPixToDB`).

A new PIX key typed during `/agenda` is saved with its result ignored. If saving
fails (for example the key is already registered by someone else), the bill is
still created with that key. Proposed default: tell the user why and ask for the
key again, staying in the `newPix` stage; continue to the title only after a
successful save. Acceptance: duplicate/foreign and backend-failure cases
re-prompt; success continues; existing flow tests still pass.

Revised during implementation: the original proposal also accepted a key the
same user already owns. That cannot be detected: PIX keys are unique across all
users and the backend's 409 does not reveal the owner (which is intended). The
`newPix` stage is reached only when the user has no saved key for the chosen
bank, so a duplicate is registered elsewhere. The reply says so, suggests
choosing the bank it is registered under, and asks again, without revealing
whose key it is.

## Task 4 — Save `/whopaid` member changes atomically

Sources: `tele_bot/src/agendas/someone_paid.js`, backend agenda route,
`backend/src/repositories/agenda.repository.js`, `security/authorize.js`.

"Confirmar" sends one PATCH per member in a loop. A failure part-way leaves
earlier members saved and later ones not, and the user sees a generic error.
Add a single backend request that applies all member payment states in one
transaction with the bill row locked, keeping current permissions: creators and
admins may set any responsible member; other members only themselves. The bot
sends one request. Acceptance: real PostgreSQL test shows all-or-nothing on a
failing member; denied direct API calls for non-creators setting others; bot test
sends exactly one request.

## Task 5 — Run services as non-root `node`, started directly by Node

Sources: `backend/Dockerfile`, `tele_bot/Dockerfile`.

Both images run as root and start with `CMD ["npm", "start"]`. Add `USER node`
and start with `node src/server.js` so SIGTERM reaches Node directly (the bot's
graceful shutdown depends on it). Align Node base-image pins. Neither service
writes to the filesystem. Acceptance: images build locally; no Compose service,
port, network or environment contract changes.

## Task 6 — Propagate repository errors

Sources: `backend/src/repositories/*.js`, services and controllers.

Many repository functions catch every error and return `false`, which
controllers map to 404/400. A database outage is reported as "not found" and the
bot tells users they have no bills. Let unexpected errors reach the existing
Express error handler (500, sanitized); keep expected outcomes (not found,
validation, conflict) as they are today. Acceptance: tests with a failing
database boundary return 500 for reads and writes; existing response shapes for
success, 404, 400 and 409 are unchanged.

## Task 7 — Remove dead code and unused exports

Bot: `auth/auth.js`, `utilities/has_no_permissions.js`,
`utilities/constant_payment.js`, `getUsers()` (a GET with a body, which `fetch`
rejects), unused getters/methods (`stageTracker`, `addPixToDB`). Backend:
`export default {}` in `agenda.repository.js`. Confirm each has no references
before removal. Renaming the `inset*` functions is out of scope (wide churn).
Acceptance: syntax checks and all package suites pass.

## Task 8 — Add security headers in nginx

Source: `admin_panel/nginx.conf`.

Add `X-Content-Type-Options: nosniff`, `X-Frame-Options: DENY` (and CSP
`frame-ancestors 'none'`), and `Referrer-Policy: same-origin`. A full script CSP
is deferred until the built assets are reviewed. Acceptance: config parses in the
nginx image; the production build serves with the headers.

## Task 9 — Batch list queries

Source: `backend/src/repositories/agenda.repository.js`.

List endpoints read bill IDs, then run the full detail query once per bill.
Fetch all listed bills with one query reusing the same shape. Acceptance: real
PostgreSQL tests show identical output for list endpoints before and after.

## Task 10 — Default `users.is_allowed` to `FALSE` (decision needed)

Source: `backend/src/db/schema.sql`.

The rule is that new users start blocked, but the column defaults to `TRUE`; only
application inserts enforce the rule. Proposed: idempotent
`ALTER TABLE users ALTER COLUMN is_allowed SET DEFAULT FALSE` in schema.sql. It
changes no existing rows. Needs approval because it is a schema change; upgrade
and rollback notes will be recorded here.

Decision: the owner chose to keep the schema as it is. No change was made. New
users still start blocked through the application's user insert (which sets
`is_allowed` from `ALLOWED_USERS`/`ADMIN_USERS`); any future code or manual SQL
that inserts into `users` directly must set `is_allowed` explicitly.

## Task 11 — Validate bill input (decision needed)

Sources: agenda controller/repository.

Title, description and PIX have no length limits beyond the 32 kB body; the due
date is not validated and past dates are accepted. Proposed limits: title 100,
description 500, PIX 140 characters; due date must be a real calendar date and
not before today in America/Belem. Needs approval: the limits and the past-date
rule are business policy and affect the admin panel.

## Task 12 — Client IP for login throttling (decision needed)

Sources: `backend/src/security/auth.js`, `backend/src/app.js`, Compose.

Express does not trust the proxy, so behind nginx every login shares the nginx
container IP: one global 10-per-minute bucket that anyone reaching the panel can
exhaust. Trusting `X-Forwarded-For` alone is unsafe while port 3000 is published,
because direct callers could spoof it. Options: (a) trust only the Docker network
subnet; (b) stop publishing 3000 in production via an override and trust one hop.
Needs an infrastructure decision.

## Task 13 — Consistent Portuguese UI (decision needed)

Month buttons (`moment.months()`) and "You selected the month of…" are English.
AGENTS.md keeps bot messages unless a task calls for a change. Proposed:
Portuguese month names and message, with callback data unchanged.

## Task 14 — Durable reminder history (decision needed)

Reminders are not recorded. If the bot is down at 09:00 that day's reminders are
skipped (node-cron does not catch up); a manual rerun duplicates them. A fix needs
a table keyed by bill, lead time and date plus a startup catch-up: a schema and
notification-policy decision (existing backlog item).

## Task 15 — Admin panel tests (decision needed)

The admin panel has no tests; CI only builds it. Adding a runner (for example
Vitest and Testing Library) adds dependencies, which needs approval.

## Task 16 — Reduce complexity in the security modules

Sources: `backend/src/security/auth.js`, `backend/src/security/authorize.js`.

The editor's cognitive-complexity check reported `createAuthentication` at 27
and `createAuthorization` at 71 (threshold 25), because every check was nested
inside one factory function. Refactor without behavior change: same exports,
status codes, messages, body rewrites and database queries. Acceptance: the
complexity diagnostics clear; existing tests pass unmodified; old and new
versions make identical decisions across an exhaustive input matrix.

## Validation log

No task is complete until its focused checks and relevant package suite pass.
Record skipped or unavailable checks explicitly; mocks are not real PostgreSQL
tests.

### Task 1

- Regression before the fix: `node --test tele_bot/test/agenda-pix.test.js`
  failed for `joao_silva@x.com` (stored as `joao`) and `a_b_c_d` (stored as `a`);
  the key without `_` passed.
- Fix: `handlePixSelection` strips only the `pix_` prefix. The test drives the
  real bank selection, presses the generated saved-key button and checks the key
  sent in the bill-creation request.
- After the fix: 3/3 focused tests passed. Bot suite: 50 passed. SDK/lifecycle
  gate: 14 passed. Bot JavaScript syntax and `git diff --check` passed.
- Other `split("_")` callback parsers were reviewed and are unaffected: bill IDs
  are UUIDs, month names contain no `_`, days and Telegram IDs are numeric.
- Compatibility: bills created earlier with a truncated key are not repaired;
  edit their PIX key in the admin panel if needed. No backend, schema or admin
  panel change. No live Telegram test.

### Task 2

- Regression before the fix: `node --test tele_bot/test/no-bills.test.js` showed
  `/whopaid` sending no message at all, and `/pagou` replying but leaving its
  flow registered until expiry. The pending-bill case passed.
- Fix: both start methods now return `false` when there are no bills, the
  existing signal for `ConversationFlows.start` to remove the flow immediately.
  `/whopaid` sends the same "Voce nao tem nenhuma fatura encontrada" reply as
  `/pagou`, in the user's topic. Both sends are now awaited. `/pagou` was
  included because it had the same lingering-flow defect.
- After the fix: 3/3 focused tests passed (both commands with no bills, plus
  `/whopaid` with a bill keeping its keyboard and flow). Bot suite: 53 passed.
  SDK/lifecycle gate: 14 passed. Syntax and `git diff --check` passed.
- Known limitation, tracked by task 6: a backend failure while listing bills is
  currently reported as "no bills", because the client helper returns `false`
  on errors. No live Telegram test.

### Task 3

- Regression before the fix: `node --test tele_bot/test/agenda-new-pix.test.js`
  failed all three cases: after a 409 duplicate or a 500 the flow had already
  moved to the title stage and kept the unsaved key.
- Fix: `savePix` (replacing the result-ignoring `insetPixToDB`) reports success
  or a user message. The `newPix` stage saves first and moves to the title only
  on success; on failure it replies and stays in `newPix`, so the next message
  is taken as a new key. Messages: duplicate (23505) and a generic retry.
- After the fix: 3/3 focused tests passed (duplicate, backend failure, and a
  retry that succeeds and is used on the created bill). Bot suite: 56 passed.
  SDK/lifecycle gate: 14 passed. Syntax and `git diff --check` passed.
- The `/registerpix` flow already reported save failures and is unchanged.
  `/cancel` still ends the flow at this stage. No backend, schema or panel
  change. No live Telegram test.

### Task 4

- Regression before the fix: `tele_bot/test/whopaid-atomic.test.js` showed
  "Confirmar" sending one PATCH per member (2 requests for 2 members). The new
  permission test failed against the previous `authorize.js` (no bulk rule).
- Backend: new `PATCH /api/agenda/:id/members` with
  `{"payments":[{"telegramId","isPaid"}]}`. The service validates the list
  (1–100 entries, positive integer IDs, strict booleans, no duplicates) before
  any database work. `setAgendaMemberPayments` runs one transaction: it locks
  the bill row first (the same order as every other payment writer), updates
  members in telegramId order, aborts the whole batch if any entry is not a
  responsible member (400 `NOT_RESPONSIBLE`), then recomputes full-payment
  state. Already-paid members keep their original `paid_at`. Unexpected errors
  propagate to the sanitized 500 handler instead of returning `false`.
- Authorization: creators and admins may set any member; other users only
  themselves, must be responsible, and may send no other fields. Only the
  `payments` list is passed on for creators.
- Bot: `/whopaid` sends a single `setAgendaPaymentMembers` request containing
  every responsible member and uses the returned bill (the extra re-fetch is
  gone). A rejected batch replies with the existing error message and posts no
  announcement.
- Results: PostgreSQL suite (`bash scripts/test-postgres.sh`) 14/14 passed,
  including 5 new cases (multi-member success and full-paid state, rollback when
  one target is not responsible, `paid_at` preserved, waiting on an in-flight
  bill lock, controller 400/404). Backend default suite: 22 passed, 14 database
  cases skipped by design. Bot suite: 58 passed; SDK/lifecycle gate: 14 passed.
  Backend/bot syntax and `git diff --check` passed. The disposable container was
  removed.
- Compatibility: additive endpoint; existing single-member routes and bill
  PATCH are unchanged and still used by `/pagou` and the admin panel. Deploy the
  backend before (or with) the bot: an older backend rejects the new route
  (403 for non-creators, 404 for creators/admins), so the bot would report the
  update error and save nothing. No schema change. Docs:
  `api.md` and `security.md` updated. No live Telegram test.

### Task 5

- Finding during implementation: with `node src/server.js` as the command, Node
  is PID 1, and Linux applies no default action to SIGTERM for PID 1. The bot
  already handles SIGTERM (`lifecycle.js`); the backend did not. Under
  `npm start`, npm was PID 1 and forwarded the signal, so the backend exited at
  once but without draining requests. Switching alone would have made every
  backend stop wait 10 s and end in SIGKILL.
- Backend: new `src/shutdown.js`, installed by `server.js`. On SIGTERM/SIGINT it
  stops accepting connections, waits for in-flight requests (closing keep-alive
  connections as they go idle), force-closes after 5 s, then closes the
  PostgreSQL pool. Repeated signals run it once; failures set exit code 1.
- Dockerfiles: backend and bot add `USER node` and use
  `CMD ["node", "src/server.js"]` (identical to their `npm start` scripts).
  Application files stay root-owned and read-only to the service. Node pins
  aligned to `node:26.13.0-bookworm-slim` for backend, bot, the admin build
  stage and `admin_panel/Dockerfile.dev` (previously `26.13`, `26.13.0`, `26`).
  The admin runtime stage `nginx:alpine` is unchanged.
- Tests: `backend/test/shutdown.test.js`, 6 cases against a real local HTTP
  server (both signals, request drained before the pool closes, hung request cut
  off after the grace period, repeated signals, pool-close failure). The first
  run exposed a 3 s wait on a keep-alive connection that went idle after
  `close()`; fixed by repeatedly closing idle connections (now ~0.16 s).
- Results: backend suite 28 passed, 14 database cases skipped by design; bot
  suite 58 passed. All four images built locally under throwaway tags (removed
  afterwards; nothing pushed). Backend and bot images run as uid 1000 `node`,
  Node v26.13.0; `src/` and `node_modules/` are not writable by it.
- Signal timing in the built backend image, Node as PID 1, `--network none`:
  without a handler `docker stop` took 10,138 ms and exited 137 (SIGKILL); with
  `shutdown.js` it took 92 ms and exited 0 after closing the pool.
- Compose: no change. Base and dev configurations validate (`config --quiet`).
  The dev overlay still runs `npm run dev`; as `node` it only reads the
  bind-mounted source and the root-owned `node_modules` volume.
- Not verified: the full bot and backend containers were not started against
  Telegram or a database. The bot's SIGTERM handling is covered by its existing
  lifecycle tests.

### Task 6

- Inventory: only the agenda and PIX repositories caught errors (users, banks,
  installations and admin already propagated). Three services also wrapped
  callbacks in resolve-only promises (`getAllAgendaPayments`, `registerPix`,
  `updatePixKey`), which would have left requests pending once errors were
  thrown. The same class of defect as review task 1.
- Regression before the fix: `backend/test/repository-errors.test.js`, with the
  database module replaced by one that fails, showed every affected endpoint
  masking an outage: lists answered `200 false`, reads/edits/deletes `404 not
  found`, bill creation `400 could not be created`, PIX creation `400` exposing
  the raw database code (`57P01`), PIX update `404`. Through the real app, the
  scheduler's pending-bill read answered `200 false`.
- Fix: new `db/errors.js` classifies PostgreSQL errors. Client-caused ones
  become 4xx (`23505` unique -> 409; `23502` not null, `23503` foreign key,
  `23514` check and class `22` data exceptions -> 400); everything else is
  rethrown for the sanitized 500 handler. Repositories use it; existing response
  shapes for validation (400/403/409), not found and duplicates are kept. PIX
  update now returns 409 for a duplicate key like create (previously 404).
  `ROLLBACK` failures no longer replace the original error. The three service
  wrappers now return the repository promise.
- Bot: `getAllAgendaPaymentBySender` no longer turns errors into `false`, so
  `/pagou` and `/whopaid` answer "Não foi possível concluir a operação agora."
  during a backend failure instead of "no bills" (the limitation noted in
  task 2). Bill creation and PIX saves already reported errors to the user.
- Two existing tests asserted the old masking and were updated: an unexpected
  insert failure now rejects (still rolling back and releasing the client), and
  a null title in a real-database edit is a 400 `23502` instead of `false`.
- Results: 13/13 new backend tests (10 endpoints during an outage, the real-app
  scheduler read returning 500 `Internal server error`, bad data -> 400,
  duplicate PIX -> 409 on create and update). Backend suite: 41 passed, 14
  database cases skipped by design. PostgreSQL suite: 14/14 passed; container
  removed. Bot: 2 new tests (both commands during a backend 500); bot suite 60
  passed; SDK/lifecycle gate 14 passed. Syntax and `git diff --check` passed.
- Compatibility: clients that treated `false`/404 as "database problem" now see
  500. The admin panel already shows the server's error message for any non-2xx
  response; the scheduler logs "Reminder loading failed" on a 500. An invalid
  bill UUID in a path now gives 400 (invalid input) rather than 404 for admin
  callers. `docs/api.md` updated. No schema change. Unused callback helpers in
  the bot client are left for task 7.

### Task 7

- Inventory by search, not by list alone: each candidate was grepped across
  backend, bot and admin source, tests, test support and docs; a scan listed
  bot-client exports imported nowhere and imports never used in their file.
- Removed (no references):
  - Bot modules `auth/auth.js` (old env-based allow list, superseded by backend
    permissions), `utilities/has_no_permissions.js`, `utilities/constant_payment.js`.
  - Bot client: private `getUsers()` (a GET with a body, which `fetch` rejects),
    callback duplicates `getAllAgendaPayment` and `updatePixWithCallback`. The
    `updatePix` export now names the promise-based wrapper (nothing imported it).
  - Unused imports: `updatePix` (add_pix_to_db.js), `agendaFormatter` (paid.js),
    default `React` (admin_panel main.jsx; the automatic JSX runtime does not
    need it, confirmed by the production build).
  - Unused members: `stageTracker` getter/setter and field (agenda_payment.js),
    empty `addPixToDB` method (add_pix_to_db.js).
  - Backend: `export default {}` in agenda.repository.js (nothing default-imports it).
- Kept on purpose: six bot-client wrappers that nothing imports but that are
  correct calls to real endpoints (`deleteAgendaPayment`, member paid/unpaid,
  `getAgendaPaymentMembers`, `getBotInstallations`, `getBotInstallationTopics`);
  `deleteAgendaPayment` is what the `/delete` placeholder would use. The
  backend's own `getUsers` and `getAllAgendaPayment` are different, live
  functions. `inset*` names unchanged (out of scope).
- `CHAT_ID`: its only consumer was `constant_payment`. The variable stays in
  Compose, `env_example` and the bot config (AGENTS.md: keep env contracts);
  README and configuration.md now describe it as unused legacy.
- Results: backend/bot syntax passed. Backend suite 41 passed, 14 database
  cases skipped by design; PostgreSQL suite 14/14 (container removed). Bot suite
  60 passed; SDK/lifecycle gate 14 passed. Admin production build passed
  (temporary output). `git diff --check` passed. 58 lines of dead modules plus
  the listed functions removed; no behavior change intended or observed.

### Task 8

- `admin_panel/nginx.conf`, server level with `always` (so 4xx/5xx responses get
  them too): `X-Content-Type-Options: nosniff`, `X-Frame-Options: DENY`,
  `Content-Security-Policy: frame-ancestors 'none'`, `Referrer-Policy:
  same-origin`. Also `server_tokens off` (no nginx version in `Server` or error
  pages). A comment records nginx's inheritance rule: a location with its own
  `add_header` drops these, so they must be repeated there.
- Checked first: the panel uses no frames, `postMessage` or Referer; the
  disabled `docker-entrypoint.sh` does not touch nginx config.
- Not added: a full script/style CSP (deferred, as planned) and HSTS, which
  belongs on the HTTPS reverse proxy that terminates TLS.
- Verification in the built production image (throwaway tag, removed; run with
  `--network none` and `backend` mapped to an unused local address):
  `nginx -t` passed (the multi-stage build also ran the Vite production build).
  `/`, `/index.html`, a JS asset (`application/javascript`, which `nosniff`
  relies on) and an SPA fallback route all returned 200 with the four headers
  and `Server: nginx` without a version. `/api/health` returned 502 (no backend)
  with the same four headers, confirming `always`.
- No Compose, port or proxy change. Not verified behind the real HTTPS reverse
  proxy; if that proxy also sets these headers, browsers may see duplicates
  (harmless for these values, but worth keeping in one place).

### Task 9

- Regression before the fix: `backend/test/agenda-list-queries.test.js` (counting
  fake database) showed 6 queries for 5 bills (1 + N) in the admin list, the
  pending list used by the scheduler, and the bot's per-user list.
- Fix: the single-bill detail query became `getAgendaRows(db, ids)` with
  `WHERE ap.id = ANY($1::uuid[])` (the PostgreSQL skill's batch pattern); the
  select list, member aggregation and its ordering are unchanged.
  `getAgendaRow(db, id)` is now a one-element call of it, so transaction callers
  are unchanged. The three lists keep their id queries (filters and ORDER BY
  untouched), then load details once and reorder them to the id order. A bill
  deleted between the two queries is skipped, as before. Empty lists skip the
  detail query.
- Equivalence: a new real PostgreSQL test compares every list with per-bill
  reads of the same ids (the previous implementation) across paid, partly paid
  and fully paid bills, and checks orders and filters. It passed before the
  change (baseline) and after it.
- Results: 6/6 query-count tests (2 queries for 5 bills, 1 for an empty list,
  listed order kept). Backend suite 47 passed, 15 database cases skipped by
  design; PostgreSQL suite 15/15 (container removed). Syntax and
  `git diff --check` passed. Bot and admin unaffected (HTTP responses unchanged).
- Not measured: query timing on production-sized data. The batched lookup is by
  primary key; no index or schema change.

### Task 10

- Owner decision: keep the schema default as it is. No change; see the task
  section for the remaining caveat about direct inserts.

### Task 11

- Decisions (owner): title <= 100, description <= 500, PIX key <= 140
  characters; reject due dates before today in America/Belem (today allowed);
  existing overdue bills stay editable, only a date being set is checked.
- Backend: new `utils/validation.js` (`validateAgendaInput`,
  `validatePixInput`, `LIMITS`) and Belem date helpers in `utils/dates.js`.
  Called by the agenda and PIX services before any database work, on create
  (title, PIX and date required) and on edits (only fields sent are checked).
  Lengths count Unicode characters. Violations return 400 with the reason
  (`INVALID_INPUT`) from the agenda and PIX controllers. The same 140 limit
  applies to standalone PIX keys, since bills take their key from them.
- Bot: shared `utilities/limits.js` (must equal the backend numbers). The
  `/agenda` title and new-PIX steps and `/registerpix` re-ask in Portuguese at
  the step where the text was typed, without sending anything. Dates need no bot
  change: the day keyboard already omits past days (the earlier due-year fix).
- Admin panel: `maxLength={140}` on the PIX key field (it has no bill edit form);
  backend messages already reach its error banner.
- Tests: `backend/test/validation.test.js` (9: limits at/over the boundary,
  emoji counting, required fields and types, date formats, impossible and past
  days, Belem-vs-UTC "today", edit-only checks, PIX limit, controllers answer 400
  with the reason and never reach the database); a real PostgreSQL test (invalid
  creates leave no rows; a pre-existing overdue bill can be renamed but not moved
  to another past day); `tele_bot/test/input-limits.test.js` (3, failing on the
  old code). Older backend tests that created bills without title/PIX/date now
  use valid input (dated 2099 so they do not expire).
- Results: backend suite 56 passed, 15 database cases skipped by design;
  PostgreSQL suite 16/16 (container removed). Bot suite 63 passed; SDK/lifecycle
  gate 14 passed. Admin production build passed. Syntax and `git diff --check`
  passed. `docs/api.md` documents the rules.
- Compatibility: no schema change and no rewrite of stored bills. Existing data
  over the limits stays as stored and is only rejected if re-submitted. API
  callers that created bills without title/PIX/date, or with past dates, now get
  400. No live Telegram test.

### Task 12

- Decision (owner): a configurable list of trusted proxies, not "trust private
  ranges" or "leave as is". Port 3000 stays published, as AGENTS.md requires.
- Backend: new optional `TRUST_PROXY` (config `trustProxy`), parsed by
  `security/proxyTrust.js` and applied in `createApp` as Express `trust proxy`.
  Accepted: IPs, CIDR subnets, `loopback`/`linklocal`/`uniquelocal`. Refused:
  `true`, hop counts and malformed entries; an invalid value stops startup.
  Unset keeps the previous behavior (trust none). The login throttle key
  (`req.ip`) is then the rightmost untrusted `X-Forwarded-For` address.
- Compose: one additive line on the backend service in both files,
  `TRUST_PROXY: ${TRUST_PROXY:-}` (verified resolving to empty by default and to
  the provided value). `env_example` documents it; no port, service, network or
  existing variable changed.
- Tests: `backend/test/proxy-trust.test.js`, 6 cases through the real app's
  login endpoint: parser accepts/refuses; unset = shared bucket and header
  ignored; trusting the local proxy gives each client its own bucket; a caller
  outside the list cannot escape by rotating the header; a two-hop chain (nginx
  + reverse proxy) finds the browser and ignores a forged earlier entry. Against
  the previous `app.js`, the three trust behaviors failed and the default and
  anti-forging cases passed.
- Results: backend suite 62 passed, 16 database cases skipped by design. Both
  Compose configurations validate (`config --quiet`). Syntax and
  `git diff --check` passed. Docs: configuration.md (variable and a how-to for
  finding the subnet and reverse-proxy address), security.md (limit and trust
  note).
- To take effect in the home lab the owner must set `TRUST_PROXY` (the
  `telebot` network subnet and the reverse proxy address nginx sees) and restart
  the backend. Not verified against the real reverse proxy. Residual risk,
  documented: anything that connects from a trusted address (another container on
  `telebot`, or a host process relayed via the network gateway) can choose the
  client IP the throttle sees; keep port 3000 firewalled to the host.

### Task 13

- A sweep of all user-facing bot text found five English strings, not only the
  two listed: month buttons, the month-selected message, the `/start` reply, the
  bill heading on every bill message and reminder, and the "Unknown" name
  fallback. The owner approved translating all of them and chose the heading
  "⚠️⚠️ ATENÇÃO: FATURA <TÍTULO> ⚠️⚠️".
- Changes: month buttons Janeiro…Dezembro (rows of three, same order) from a
  fixed list rather than `moment.locale`, which would change moment's global
  state; callback data stays `month_<English name>`. "Você selecionou <Mês> de
  <ano>. Agora selecione o dia:"; `/start`: "Por favor, use /agenda para
  começar."; fallback name "Desconhecido".
- Tests: `tele_bot/test/portuguese-ui.test.js` (3: labels and unchanged
  callback data; pressing "Março" selects month 03 with the Portuguese message;
  heading and fallback), an added `/start` text assertion in the real-middleware
  SDK test, and the updated heading regex in `notifications.test.js`. The date
  tests needed no change (they send the unchanged callback data).
- Results: bot suite 66 passed; SDK/lifecycle gate 14 passed. Syntax and
  `git diff --check` passed. A final search finds no remaining English UI
  strings in the bot. No docs quoted the old texts.
- Compatibility: callback data is unchanged, so no other code depends on the
  labels (keyboards from before a restart are already rejected by the flow
  tokens, as before). Bill messages already posted keep their old English
  heading. No live Telegram test.

### Task 14

- Decisions (owner): (1) catch up today's unsent reminders when the bot starts
  after 09:00 Belem (only today's; a day missed entirely is not replayed);
  (2) never duplicate: claim before sending, release if Telegram rejects the
  send; a crash between claim and send, or a failed release, loses that day's
  reminder rather than risk a second one; (3) keep history until its bill is
  deleted (`ON DELETE CASCADE`), no pruning job.
- Schema: `agenda_reminder_deliveries (agenda_payment_id, reminder_date,
  days_left 0-3, claimed_at)`, primary key `(agenda_payment_id, reminder_date)`
  whose leading column also indexes the foreign key (PostgreSQL skill rule).
  Created with `CREATE TABLE IF NOT EXISTS` and inline constraints.
- Backend: `POST /api/agenda/:id/reminders` claims with a single
  `INSERT ... ON CONFLICT DO NOTHING` (201 claimed / 200 already claimed / 404
  missing bill / 400 bad input); `DELETE /api/agenda/:id/reminders/:date`
  releases (204). New routes/controller/service/repository files. Authorization:
  an explicit scheduler (no-actor) exception for these two routes only; admins
  as always; Telegram users, including the creator, are denied. The task 16
  differential harness (979,200 cases) confirmed no other authorization change.
- Bot: the scheduler claims each due reminder for Belem's date before sending;
  no claim (already claimed, bill gone, backend unreachable, bill without id) =
  no send. A failed send releases the claim. `startCatchUp()` runs today's check
  at startup from 09:00 Belem (called by `lifecycle.js` after `getMe`); runs
  never overlap (a second request joins the running one), and `close()` still
  waits for it. Cron expression unchanged (`0 9 * * *`, America/Belem).
- Tests: PostgreSQL (5 new): claim once per bill/day, release and retry, 8
  concurrent claims -> exactly one wins; history survives a schema re-apply and
  is deleted with its bill; controller status codes; and the upgrade path (an
  existing database without the table, with data, gets it from the normal
  startup schema, data unchanged). Security: scheduler allowed only POST/DELETE
  on these routes; Telegram users denied (fails on the previous authorize.js).
  Bot: reminders.test.js replaces the old "duplicates on rerun/restart" test
  with the agreed behavior (same-day rerun and restart send nothing twice; next
  day sends), plus failed send -> release -> retry once, claim failure -> no
  send, release failure -> no resend, catch-up before/after 09:00 without
  duplicating the 09:00 job, overlapping runs; client contract tests; startup
  calls catch-up once. Other scheduler tests now use an in-memory history
  (`test-support/reminderHistory.js`) and bills with ids.
- Results: backend suite 63 passed, 20 database cases skipped by design;
  PostgreSQL 20/20 (container removed). Bot 74 passed; SDK/lifecycle gate 14.
  Admin panel 11/11. Syntax, both Compose configurations and `git diff --check`
  passed. AGENTS.md, architecture, api, security, development and telegram-v2
  docs updated.

#### Upgrade, deploy order and rollback

- No manual SQL. The backend applies `schema.sql` on startup inside its usual
  transaction; `CREATE TABLE IF NOT EXISTS` adds the table to an existing
  database without touching other tables or rows (verified), and fresh volumes
  get it through the same file. Take the normal database backup first.
- **Deploy the backend before (or together with) the bot.** A new bot against
  an old backend gets 403 on claims and, by the never-duplicate policy, sends no
  reminders. An old bot against a new backend keeps the old behavior (no claims,
  possible duplicates).
- Rollback: older backend and bot images ignore the table; it can stay. To
  remove it after a rollback: `DROP TABLE agenda_reminder_deliveries;` (only
  history is lost). Re-deploying the new backend recreates it empty.
- Not verified: live Telegram delivery and the catch-up on the real home-lab
  stack.

### Task 15

- Decision (owner): Vitest with Testing Library, dev dependencies only.
- Versions, all published at least two weeks before 2026-11-29 and checked for
  compatibility (vitest peer `vite ^8`, Testing Library peer `react ^19`, Node 26
  engines): vitest 5.1.0, @testing-library/react 16.3.3, @testing-library/dom
  10.4.2, @testing-library/user-event 14.6.10, jsdom 31.0.1. Pinned exactly in
  `admin_panel/package.json` and its lockfile (newer vitest/user-event releases
  were skipped as too recent). `npm ci`: 0 vulnerabilities; jsdom's optional
  canvas peer is not installed.
- Setup: `test` block in `vite.config.js` (jsdom, `test/**/*.test.{js,jsx}`),
  `test/setup.js` (unmount and restore fetch after each test), and
  `test/fetchMock.js` (route-based fetch mock that fails on unexpected
  requests, so tests never reach a network). `npm test` = `vitest run`; CI's
  frontend job runs it before the build. No production code changed.
- Tests (11), behavior through the real components with accessible queries:
  API client (credentials and JSON sent; 401 raises the session-expired event
  with the server message; other errors keep their reason without ending the
  session; non-JSON error falls back to the status). Login page (successful
  sign-in sends the typed password and clears the field; wrong password shows
  the server's reason and stays usable; show/hide password). PIX keys page
  (loads into editable fields and saves an edit; a rejected save shows the
  reason; 140-character limit from task 11). App shell (no session shows login;
  signing in opens the workspace navigation and dashboard).
- Sensitivity: removing the 401 session-expired event and the PIX `maxLength`
  made exactly the two matching tests fail; restored, 11/11 pass.
- Results: panel tests 11/11 after a clean `npm ci`. Production build passed;
  the built assets contain no test code. The production image (built under a
  throwaway tag and removed) contains only nginx and the static files, with no
  `node_modules`. `git diff --check` passed. AGENTS.md and development.md
  list the new command.

### Task 16

- Done at the owner's request after task 4, before task 5.
- `auth.js`: config validation, cookie parsing, the session store, the login
  throttle, the password check and service authentication are now separate
  module-level functions; `createAuthentication` only wires them. Limits and
  patterns are named constants.
- `authorize.js`: `authorize()` resolves the caller, then asks an ordered list of
  small rules (own reads, PIX keys, installation reads, bill creation, bill
  resource with creator/own-payment/bulk-payment sub-rules). Each rule returns
  allow (optionally with a rewritten body), deny (403), not found (404), or
  "not mine". Unclaimed requests are denied, as before.
- Complexity: VS Code diagnostics for both files went from 27 and 71 to none.
- Existing tests unmodified: backend suite 22 passed, 14 database cases skipped
  by design (the 16 HTTP security tests are included).
- Differential checks (scratch scripts, not committed): `authorize.js` old vs new
  gave identical decisions (status/error or next, rewritten body, resolved
  user) for 979,200 combinations of caller type, user state, path, method,
  body, query and database state. `auth.js` old vs new gave identical
  transcripts for 14 config validations and 2,049 scripted request steps
  (login validation, rotation, throttle and its 1,000-client cap, session
  eviction past 1,000, CSRF origin checks, service tokens, logout, expiry).
  Both harnesses were confirmed to detect a real difference (the pre-task-4
  authorize, and a mutated login limit).
- One internal difference with no observable effect: on a 400 "Invalid
  Telegram identity" response, `req.auth` is no longer set before responding.
  Nothing reads it after the response is sent.
