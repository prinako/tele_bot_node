# API access

Requests and responses use JSON unless a route returns 204. The request-body limit is 32 KiB.

## Authentication endpoints

| Method | Path | Access and result |
| --- | --- | --- |
| GET | `/health` | Public liveness; `{ "status": "ok" }` |
| POST | `/api/auth/login` | Allowed Origin, `{ "password": "..." }`; sets session cookie and returns admin role |
| GET | `/api/auth/me` | Authenticated admin session or allowed delegated bot user; returns role and Telegram ID |
| POST | `/api/auth/logout` | Browser admin session and allowed Origin; revokes cookie, returns 204 |

Browser code uses `credentials: "include"`. Do not expose the bot credential in frontend configuration. For bot integrations use the service Bearer token and the actual verified update sender in `X-Telegram-User-Id`. A missing or invalid service token returns 401.

## Business endpoints

| Route family | Access |
| --- | --- |
| `/api/admin/stats`, `/api/admin/pix`, `/api/admin/agenda` | Admin |
| `GET /api/users`, `/api/users/allowed`, `/api/users-ids/:telegramIds` | Admin |
| `GET /api/users/:telegramId` | Own profile or admin |
| `PATCH /api/users/:telegramId` | Admin, including `isAdmin`/`isAllowed` |
| `GET /api/users/:telegramUserId/bot-installations` | Own installations or admin |
| `GET /api/banks`, `/api/banks/:id` | Allowed user or admin |
| `POST/PATCH /api/banks[/:id]` | Admin |
| `GET /api/bot-installations` | Admin |
| `GET /api/bot-installations/:chatId[/users or /topics]` | Recorded member of that installation or admin |
| `PATCH /api/bot-installations/:chatId/topic-settings` | Admin |
| `POST /api/users/upsert` | Trusted bot registration or admin |
| `POST /api/bot-installations/upsert`, `/topics/upsert`, `/users/upsert` | Trusted bot registration or admin; suffixes relative to `/api/bot-installations` |
| `GET /api/pix?senderId=...&bank=...` | Own keys or admin |
| `POST /api/pix`, `PATCH /api/pix/:id` | Own key or admin |
| `POST /api/agenda` | Allowed user with recorded membership in selected group, or admin |
| `GET /api/agenda` | Pending bills; scheduler service without actor or admin |
| `GET /api/agenda/user/:telegramId` | Own created/responsible pending bills or admin |
| `GET /api/agenda/:id[/members]` | Creator, recorded group member, or admin |
| `PATCH/DELETE /api/agenda/:id` | Creator or admin; member PATCH restricted to own payment status |
| `PATCH /api/agenda/:id/members/:telegramId/paid` | Creator, target responsible member, or admin |
| `PATCH /api/agenda/:id/members/:telegramId/unpaid` | Same policy as paid |
| `PATCH /api/agenda/:id/members` | Creator or admin for any responsible member; others only their own responsible share |
| `POST /api/agenda/:id/reminders` | Scheduler (service credential, no actor) or admin |
| `DELETE /api/agenda/:id/reminders/:reminderDate` | Scheduler or admin |

`PATCH /api/agenda/:id/members` takes `{"payments": [{"telegramId": 123, "isPaid": true}, …]}` (1–100 entries, each member once, `isPaid` a boolean) and applies every entry in one transaction: if any entry targets someone who is not a responsible member, nothing is saved and the response is 400 with the reason. A missing bill returns 404. Members other than the creator may list only themselves and send no other fields. An already-paid member keeps their original `paid_at`. The response is the complete updated bill.

Ordinary members using bill PATCH must specify their own target Telegram ID, provide `isPaid`, and supply no bill-edit fields. Creator/admin PATCH without a target can update all responsible members' payment flags. Amounts accept at most two decimal places. Each equal share rounds upward to a cent; the bill keeps its original amount. Bill responses add `allocatedAmount` and `surplusAmount` as decimal strings. Amount/member edits recalculate shares atomically and return 409 if any current responsible member is paid; explicitly mark those payments unpaid first. See the [implementation policy](project-review-implementation.md).

### Reminder history

`POST /api/agenda/:id/reminders` with `{"reminderDate": "YYYY-MM-DD", "daysLeft": 0}` claims that day's reminder for the bill: `201 {"claimed": true}` means send it, `200 {"claimed": false}` means it was already claimed that day. One claim per bill per day, atomic under concurrency. `daysLeft` is 0–3; an unknown bill gives 404, bad input 400. `DELETE /api/agenda/:id/reminders/:reminderDate` releases a claim after a failed send (204, also when nothing was claimed). History rows are deleted with their bill.

### Input rules

Bill and PIX input is validated before any database work; a violation returns `400` with the reason, for example `{"error": "title must be at most 100 characters"}`.

| Field | Rule |
| --- | --- |
| `title` | Text, not blank, at most 100 characters. Required on create. |
| `description` | Text (may be empty), at most 500 characters. |
| `pix` | Text, not blank, at most 140 characters. Required on bill create and `POST /api/pix`; also checked on `PATCH /api/pix/:id`. |
| `date` | `DD/MM/YYYY`, `D/M/YYYY` or `YYYY-MM-DD`; a real calendar day, not before today in America/Belem (today is allowed). Required on create. |

Characters are counted as people see them (an emoji counts once). On edits only the fields sent are checked, so an existing overdue bill can still be edited as long as its date is not changed to another past day.

## Status codes

- `401`: missing/invalid credentials or expired session; browser should show login.
- `403`: authenticated but blocked/not authorized, or invalid browser Origin.
- `404`: route/resource not found where supported.
- `429`: login throttle; wait for the `Retry-After` window.
- `400`/`413`: malformed/oversized request or validation failure.
- `500`: unexpected server failure; response omits internal error details.

Database failures (connection loss, timeouts, unexpected errors) return `500`; they are no longer reported as 404 "not found", 400 "could not be created" or a `false` body. Errors caused by the request's own data keep a 4xx status: a duplicate value (for example a PIX key that is already registered) returns `409` on both create and update, and a missing required field, an invalid ID/date/number or a reference to a missing row returns `400`. A `404` now means the resource does not exist.
