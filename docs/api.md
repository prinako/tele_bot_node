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

`PATCH /api/agenda/:id/members` takes `{"payments": [{"telegramId": 123, "isPaid": true}, …]}` (1–100 entries, each member once, `isPaid` a boolean) and applies every entry in one transaction: if any entry targets someone who is not a responsible member, nothing is saved and the response is 400 with the reason. A missing bill returns 404. Members other than the creator may list only themselves and send no other fields. An already-paid member keeps their original `paid_at`. The response is the complete updated bill.

Ordinary members using bill PATCH must specify their own target Telegram ID, provide `isPaid`, and supply no bill-edit fields. Creator/admin PATCH without a target can update all responsible members' payment flags. Amounts accept at most two decimal places. Each equal share rounds upward to a cent; the bill keeps its original amount. Bill responses add `allocatedAmount` and `surplusAmount` as decimal strings. Amount/member edits recalculate shares atomically and return 409 if any current responsible member is paid; explicitly mark those payments unpaid first. See the [implementation policy](project-review-implementation.md).

## Status codes

- `401`: missing/invalid credentials or expired session; browser should show login.
- `403`: authenticated but blocked/not authorized, or invalid browser Origin.
- `404`: route/resource not found where supported.
- `429`: login throttle; wait for the `Retry-After` window.
- `400`/`413`: malformed/oversized request or validation failure.
- `500`: unexpected server failure; response omits internal error details.

Database failures (connection loss, timeouts, unexpected errors) return `500`; they are no longer reported as 404 "not found", 400 "could not be created" or a `false` body. Errors caused by the request's own data keep a 4xx status: a duplicate value (for example a PIX key that is already registered) returns `409` on both create and update, and a missing required field, an invalid ID/date/number or a reference to a missing row returns `400`. A `404` now means the resource does not exist.
