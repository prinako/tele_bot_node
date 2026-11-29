import { createHash, randomBytes, scrypt as scryptCallback, timingSafeEqual } from "node:crypto";
import { promisify } from "node:util";

// Structure: each concern (config checks, session store, login throttle,
// password check, service vs browser authentication) is a small module-level
// function. createAuthentication only wires them together. Behavior, status
// codes and messages are unchanged from the previous single-function version.

const scrypt = promisify(scryptCallback);
const COOKIE = "telebot_session";
const TTL = 60 * 60 * 1000;
const MAX_SESSIONS = 1000;
const MAX_THROTTLED_CLIENTS = 1000;
const MAX_LOGIN_ATTEMPTS = 10;
const LOGIN_WINDOW_MS = 60000;
const SESSION_TOKEN = /^[a-f0-9]{64}$/;
const TELEGRAM_ID = /^[1-9]\d{0,15}$/;
const PASSWORD_HASH = /^[a-f0-9]{32}:[a-f0-9]{128}$/;
const SAFE_METHODS = new Set(["GET", "HEAD", "OPTIONS"]);
// Password-check outcomes other than "ok" -> HTTP status and message.
const PASSWORD_FAILURES = {
  invalid: [401, "Invalid credentials"],
  unavailable: [503, "Authentication unavailable"],
};

const digest = (value) => createHash("sha256").update(value).digest("hex");
// Hash both sides first so timingSafeEqual always compares equal-length buffers.
const same = (a, b) => timingSafeEqual(Buffer.from(digest(a)), Buffer.from(digest(b)));
const fail = (res, status, error) => res.status(status).json({ error });

function isExactOrigin(origin) {
  try { return new URL(origin).origin === origin; } catch { return false; }
}

export function validateSecurityConfig(config) {
  if (!config.botApiToken || config.botApiToken.length < 32) {
    throw new Error("BOT_API_TOKEN must contain at least 32 characters");
  }
  if (!PASSWORD_HASH.test(config.adminPasswordHash || "")) {
    throw new Error("ADMIN_PASSWORD_HASH must be generated with backend/scripts/hash-password.js");
  }
  if (!config.corsOrigins?.length || !config.corsOrigins.every(isExactOrigin)) {
    throw new Error("CORS_ORIGINS must contain exact browser origins");
  }
  const insecure = !config.cookieSecure || config.corsOrigins.some((o) => !o.startsWith("https://"));
  if (config.nodeEnv === "production" && insecure) {
    throw new Error("Production requires HTTPS CORS_ORIGINS and COOKIE_SECURE=true");
  }
}

// Drop entries whose window has passed.
function pruneExpired(map, time) {
  for (const [key, value] of map) if (value.expires <= time) map.delete(key);
}

// The raw session token from the request cookie, or null if absent/malformed.
function readSessionToken(req) {
  const cookie = req.get("Cookie")?.split(";").map((v) => v.trim()).find((v) => v.startsWith(`${COOKIE}=`));
  const token = cookie?.slice(COOKIE.length + 1);
  return token && SESSION_TOKEN.test(token) ? token : null;
}

// In-memory sessions. Only token digests are stored, never raw tokens.
function createSessionStore(now) {
  const sessions = new Map();
  return {
    // Key of the request's live session, or null (an expired one is removed).
    find(req) {
      const token = readSessionToken(req);
      if (!token) return null;
      const key = digest(token);
      const value = sessions.get(key);
      if (value && value.expires > now()) return key;
      sessions.delete(key);
      return null;
    },
    // Issue a new session and return its raw token (for the cookie only).
    create() {
      pruneExpired(sessions, now());
      // Bounded memory: evict the oldest session when full.
      if (sessions.size >= MAX_SESSIONS) sessions.delete(sessions.keys().next().value);
      const token = randomBytes(32).toString("hex");
      sessions.set(digest(token), { expires: now() + TTL });
      return token;
    },
    remove(key) {
      sessions.delete(key);
    },
  };
}

// Per-client login attempt counter over a fixed window.
// Returns null when the attempt may proceed, otherwise the rejection to send.
function createLoginThrottle(now) {
  const attempts = new Map();
  return function recordAttempt(clientKey) {
    pruneExpired(attempts, now());
    if (!attempts.has(clientKey)) {
      // Bounded memory: refuse new clients rather than grow without limit.
      if (attempts.size >= MAX_THROTTLED_CLIENTS) return { status: 429, error: "Try again later" };
      attempts.set(clientKey, { count: 0, expires: now() + LOGIN_WINDOW_MS });
    }
    const attempt = attempts.get(clientKey);
    attempt.count += 1;
    return attempt.count > MAX_LOGIN_ATTEMPTS
      ? { status: 429, error: "Too many login attempts", retryAfter: "60" }
      : null;
  };
}

// "ok", "invalid" (wrong/malformed password) or "unavailable" (no usable hash).
async function checkPassword(password, adminPasswordHash) {
  if (typeof password !== "string" || password.length > 1024) return "invalid";
  const [salt, hash] = (adminPasswordHash || "").split(":");
  if (!salt || !hash) return "unavailable";
  const derived = await scrypt(password, salt, 64);
  const expected = Buffer.from(hash, "hex");
  return expected.length === derived.length && timingSafeEqual(expected, derived) ? "ok" : "invalid";
}

// Bot requests: Bearer service credential, optionally acting for a Telegram user.
function authenticateService(config, req, res, next, authorization) {
  const token = authorization.startsWith("Bearer ") ? authorization.slice(7) : "";
  if (!config.botApiToken || !token || !same(token, config.botApiToken)) {
    return fail(res, 401, "Invalid service credential");
  }
  const telegramId = req.get("X-Telegram-User-Id") || null;
  if (telegramId && !TELEGRAM_ID.test(telegramId)) return fail(res, 400, "Invalid Telegram identity");
  req.auth = { role: "service", telegramId };
  return next();
}

export function createAuthentication(config, { now = Date.now } = {}) {
  const sessions = createSessionStore(now);
  const recordLoginAttempt = createLoginThrottle(now);
  const cookieOptions = { httpOnly: true, secure: config.cookieSecure, sameSite: "strict", path: "/api" };
  const trustedOrigin = (req) => config.corsOrigins.includes(req.get("Origin"));

  async function login(req, res) {
    res.set("Cache-Control", "no-store");
    if (!trustedOrigin(req)) return fail(res, 403, "Origin not allowed");
    // Counted before the password check, so wrong and malformed attempts both count.
    const limited = recordLoginAttempt(req.ip);
    if (limited) {
      if (limited.retryAfter) res.set("Retry-After", limited.retryAfter);
      return fail(res, limited.status, limited.error);
    }
    const result = await checkPassword(req.body?.password, config.adminPasswordHash);
    if (result !== "ok") return fail(res, ...PASSWORD_FAILURES[result]);
    const token = sessions.create();
    // Rotate: a login from an existing session ends that session.
    const previous = sessions.find(req);
    if (previous) sessions.remove(previous);
    res.cookie(COOKIE, token, { ...cookieOptions, maxAge: TTL });
    return res.json({ role: "admin" });
  }

  function authenticate(req, res, next) {
    res.set("Cache-Control", "no-store");
    const authorization = req.get("Authorization");
    if (authorization) return authenticateService(config, req, res, next, authorization);
    if (!sessions.find(req)) return fail(res, 401, "Authentication required");
    // CSRF defence for cookie sessions: state-changing requests need a trusted Origin.
    if (!SAFE_METHODS.has(req.method) && !trustedOrigin(req)) return fail(res, 403, "Origin not allowed");
    req.auth = { role: "admin" };
    return next();
  }

  function logout(req, res) {
    if (req.auth.role !== "admin") return fail(res, 403, "Admin session required");
    sessions.remove(sessions.find(req));
    res.clearCookie(COOKIE, cookieOptions);
    res.status(204).end();
  }

  return { login, authenticate, logout };
}
