// Classify PostgreSQL errors (task 6, docs/codebase-analysis-tasks.md).
// Errors caused by the request's own data become client errors with a 4xx
// status; everything else (connection loss, timeouts, bugs) is left alone so it
// reaches the Express error handler as a sanitized 500. Previously repositories
// returned false for *every* error, so an outage looked like "not found".

// SQLSTATE codes (https://www.postgresql.org/docs/current/errcodes-appendix.html)
const CLIENT_ERRORS = {
  23505: 409, // unique_violation: e.g. a PIX key that is already registered
  23502: 400, // not_null_violation: a required field was null
  23503: 400, // foreign_key_violation: references a row that does not exist
  23514: 400, // check_violation
};
// Class 22 "data exception": invalid UUID/date/number text, value out of range.
const DATA_EXCEPTION_CLASS = "22";

/**
 * Returns a 4xx error for client-caused database errors, or null.
 * An error that already carries a status (raised by our own validation) is
 * returned unchanged. The message stays generic: the global handler sends only
 * "Invalid request" for 4xx, and details are not exposed.
 */
export function toClientError(error) {
  if (error?.status) return error;
  const code = String(error?.code ?? "");
  const status = CLIENT_ERRORS[code] ?? (code.startsWith(DATA_EXCEPTION_CLASS) ? 400 : null);
  if (!status) return null;
  return Object.assign(new Error("Invalid request data"), { status, code, cause: error });
}

/** Rethrow helper for repository catch blocks: client-caused -> 4xx, otherwise unchanged. */
export function rethrowDatabaseError(error) {
  throw toClientError(error) ?? error;
}
