// All delegated identities are accepted only after authenticating the trusted bot.
// Browser clients cannot choose a Telegram identity.
//
// Structure: authorize() first resolves the caller (browser admin, registration,
// scheduler, blocked user, Telegram admin). For an ordinary allowed user it then
// asks each rule in RULES order. A rule returns undefined when the request is not
// its concern, or a decision:
//   allow()        -> continue to the route, keeping the body
//   allow(body)    -> continue with the body replaced (identity fields stripped)
//   deny(message)  -> 403
//   notFound(msg)  -> 404
// The first rule that decides wins; a request no rule claims is denied
// (management of users, banks, installations and unknown paths is admin-only).
// The rules are the same checks as the previous single-function version.

const REGISTRATION_PATHS = new Set([
  "/api/users/upsert", "/api/bot-installations/upsert",
  "/api/bot-installations/topics/upsert", "/api/bot-installations/users/upsert",
]);
const BANK_READ = /^\/api\/banks(?:\/[^/]+)?$/;
const PIX_ITEM = /^\/api\/pix\/[^/]+$/;
const INSTALLATION_READ = /^\/api\/bot-installations\/(-?\d+)(?:\/(users|topics))?$/;
// /api/agenda/:id, /api/agenda/:id/members, /api/agenda/:id/members/:telegramId/(paid|unpaid)
const AGENDA_RESOURCE = /^\/api\/agenda\/([^/]+)(?:\/members(?:\/(\d+)\/(paid|unpaid))?)?$/;
const OWN_PAYMENT_FIELDS = ["isPaid", "telegramId", "senderId"];
// Reminder history claim/release (task 14): scheduler only, see decideRequest.
const REMINDER_CLAIM = /^\/api\/agenda\/[^/]+\/reminders$/;
const REMINDER_RELEASE = /^\/api\/agenda\/[^/]+\/reminders\/[^/]+$/;

const allow = (body) => (body === undefined ? { allow: true } : { allow: true, body });
const deny = (message = "Permission denied") => ({ status: 403, error: message });
const notFound = (message) => ({ status: 404, error: message });
const decide = (condition) => (condition ? allow() : deny());
const equal = (a, b) => String(a) === String(b);
// Copy only the listed fields that were actually sent.
const pickDefined = (body, fields) =>
  Object.fromEntries(fields.filter((field) => body[field] !== undefined).map((field) => [field, body[field]]));

// Responsible-member lists may contain objects; reduce each entry to its Telegram ID
// so callers cannot smuggle profile fields for other users.
function responsibleIdsOnly(body) {
  const result = { ...body };
  for (const field of ["members", "responsibleUserIds", "responsibleTelegramIds"]) {
    if (Array.isArray(result[field])) result[field] = result[field].map((value) =>
      value && typeof value === "object"
        ? value.telegramId || value.telegram_id || value.senderId || value.id
        : value);
  }
  return result;
}

// --- Rules for ordinary allowed users (ctx: method, path, actor, user, body, req, db) ---

// Reads of the caller's own data and the public bank list.
function ownReads({ method, path, actor }) {
  if (method !== "GET") return undefined;
  const own = ["/api/auth/me", `/api/users/${actor}`, `/api/users/${actor}/bot-installations`, `/api/agenda/user/${actor}`];
  return own.includes(path) || BANK_READ.test(path) ? allow() : undefined;
}

// Standalone PIX keys are owner-scoped.
async function pixKeys({ method, path, actor, user, body, req, db }) {
  if (path === "/api/pix") {
    if (method === "GET") return decide(equal(req.query.senderId, actor));
    // Remove alternative identity sources; registration uses the verified actor.
    if (method === "POST") return allow({ pix: body.pix, bank: body.bank, bankId: body.bankId, telegramId: actor });
    return undefined;
  }
  if (method !== "PATCH" || !PIX_ITEM.test(path)) return undefined;
  const pix = await db.query("SELECT user_id FROM pix_keys WHERE id = $1", [path.split("/").at(-1)]);
  if (!equal(pix.rows[0]?.user_id, user.id)) return deny();
  return allow(pickDefined(body, ["pix", "bank", "bankId"]));
}

// Group details are visible to recorded members of that group.
async function installationReads({ method, path, actor, db }) {
  if (method !== "GET") return undefined;
  const match = path.match(INSTALLATION_READ);
  return match ? decide(await db.isMember(actor, match[1])) : undefined;
}

// Bills can only be created in a group the actor belongs to, as the actor.
async function agendaCreate({ method, path, actor, body, db }) {
  if (method !== "POST" || path !== "/api/agenda") return undefined;
  if (!body.chatId || !await db.isMember(actor, body.chatId)) return deny();
  return allow({
    ...responsibleIdsOnly(body), senderId: actor, telegramId: actor,
    user: undefined, sender: undefined, from: undefined, isPaid: false,
  });
}

// An existing bill and its members.
async function agendaResource(ctx) {
  const match = ctx.path.match(AGENDA_RESOURCE);
  if (!match) return undefined;
  const [, agendaId, memberTelegramId] = match;
  const bill = (await ctx.db.query(
    "SELECT ap.created_by_user_id, ap.chat_id FROM agenda_payments ap WHERE ap.id = $1", [agendaId],
  )).rows[0];
  if (!bill) return notFound("Agenda payment not found");
  const creator = equal(bill.created_by_user_id, ctx.user.id);
  if (ctx.method === "GET") return decide(creator || await ctx.db.isMember(ctx.actor, bill.chat_id));
  if (ctx.method === "DELETE") return decide(creator);
  if (ctx.method !== "PATCH") return undefined;
  if (ctx.path.endsWith("/members")) return bulkMemberPayments(ctx, agendaId, creator);
  return creator ? creatorBillPatch(ctx) : ownPaymentPatch(ctx, agendaId, memberTelegramId);
}

// Creators may edit their bill, but not move it into a group they do not belong to.
async function creatorBillPatch({ actor, body, db }) {
  if (body.chatId && !await db.isMember(actor, body.chatId)) return deny();
  return allow(responsibleIdsOnly(body));
}

// Non-creators may only set their own responsible share, with no bill-edit fields.
async function ownPaymentPatch({ actor, body, req, db, user }, agendaId, memberTelegramId) {
  const target = memberTelegramId || body.telegramId || body.senderId || req.query.telegramId;
  const paymentOnly = memberTelegramId ||
    (Object.hasOwn(body, "isPaid") && Object.keys(body).every((key) => OWN_PAYMENT_FIELDS.includes(key)));
  if (!paymentOnly || !equal(target, actor)) return deny();
  return decide(await db.isResponsible(agendaId, user.id));
}

// Bulk member payment states (task 4): same policy as single confirmations.
// Creators may set any member; anyone else only their own responsible share,
// with no other fields.
async function bulkMemberPayments({ actor, body, db, user }, agendaId, creator) {
  const payments = body.payments;
  // Pass only the payments list on; the service validates its shape (400).
  if (creator) return allow({ payments });
  const ownOnly = Array.isArray(payments) && payments.length > 0 &&
    Object.keys(body).every((key) => key === "payments") &&
    payments.every((payment) => equal(payment?.telegramId, actor));
  if (!ownOnly) return deny();
  return decide(await db.isResponsible(agendaId, user.id));
}

// Order only matters for overlapping paths; these rules match disjoint paths.
const RULES = [ownReads, pixKeys, installationReads, agendaCreate, agendaResource];

// --- Caller resolution ---

async function decideForUser(ctx) {
  for (const rule of RULES) {
    const decision = await rule(ctx);
    if (decision) return decision;
  }
  return deny();
}

async function decideRequest(req, db) {
  const path = req.path.replace(/\/$/, "");
  const method = req.method === "HEAD" ? "GET" : req.method;
  if (method === "POST" && REGISTRATION_PATHS.has(path)) return allow();
  // The scheduler has no delegated actor: it may read pending bills and
  // claim/release reminder history (task 14), nothing else. Telegram users
  // (with an actor) are not given these reminder routes by any rule below.
  if (!req.auth.telegramId) {
    return isSchedulerRequest(method, path) ? allow() : deny("Telegram identity required");
  }
  // Read current stored flags on every request; no permission cache.
  const result = await db.query("SELECT * FROM users WHERE telegram_id = $1", [req.auth.telegramId]);
  const user = result.rows[0];
  if (!user?.is_allowed) return deny("User is not allowed");
  req.auth.user = user;
  if (user.is_admin) return allow();
  return decideForUser({ method, path, actor: req.auth.telegramId, user, body: req.body || {}, req, db });
}

function isSchedulerRequest(method, path) {
  return (method === "GET" && path === "/api/agenda") ||
    (method === "POST" && REMINDER_CLAIM.test(path)) ||
    (method === "DELETE" && REMINDER_RELEASE.test(path));
}

function applyDecision(decision, req, res, next) {
  if (!decision.allow) return res.status(decision.status).json({ error: decision.error });
  if (Object.hasOwn(decision, "body")) req.body = decision.body;
  return next();
}

export function createAuthorization(query) {
  const db = {
    query,
    async isMember(telegramId, chatId) {
      const result = await query(`SELECT 1 FROM bot_installation_users biu
        JOIN bot_installations bi ON bi.id = biu.bot_installation_id
        WHERE biu.telegram_user_id = $1 AND bi.telegram_chat_id = $2
          AND bi.bot_status = 'active' LIMIT 1`, [telegramId, chatId]);
      return result.rowCount > 0;
    },
    async isResponsible(agendaId, userId) {
      const result = await query(`SELECT 1 FROM agenda_payment_members
        WHERE agenda_payment_id = $1 AND user_id = $2 AND is_responsible = TRUE`, [agendaId, userId]);
      return result.rowCount > 0;
    },
  };
  return async function authorize(req, res, next) {
    // Browser admin sessions (authenticated by auth.js) may do everything.
    if (req.auth.role === "admin") return next();
    return applyDecision(await decideRequest(req, db), req, res, next);
  };
}
