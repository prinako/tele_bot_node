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
| 5 | Docker | Run services as non-root `node`, started directly by Node | Pending |
| 6 | Backend | Propagate repository errors instead of returning `false` | Pending |
| 7 | Bot + backend | Remove dead code and unused exports | Pending |
| 8 | Admin panel | Add security headers in nginx | Pending |
| 9 | Backend | Batch list queries (remove per-bill N+1 reads) | Pending |
| 10 | Schema | Default `users.is_allowed` to `FALSE` | Decision needed |
| 11 | Backend | Validate bill input (lengths, due date) | Decision needed |
| 12 | Backend + Compose | Correct client IP for login throttling behind nginx | Decision needed |
| 13 | Bot | Consistent Portuguese UI text | Decision needed |
| 14 | Bot + schema | Durable reminder delivery history and catch-up | Decision needed |
| 15 | Admin panel | Frontend tests | Decision needed |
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
