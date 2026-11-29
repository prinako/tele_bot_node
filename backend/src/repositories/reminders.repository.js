import { query } from "../db/postgres.js";
import { rethrowDatabaseError } from "../db/errors.js";

// Reminder delivery history (task 14, docs/codebase-analysis-tasks.md).
// Policy agreed with the owner: never send a reminder twice. The bot claims a
// (bill, day) before sending and releases the claim if the send fails.

/**
 * Atomically claims today's reminder for a bill.
 * INSERT ... ON CONFLICT DO NOTHING is a single statement, so two concurrent
 * runs (e.g. startup catch-up and the 09:00 job) cannot both win.
 * @return {Promise<boolean|null>} true = claimed (send it), false = already
 *   claimed (skip), null = the bill does not exist.
 */
async function claimReminder(agendaPaymentId, reminderDate, daysLeft) {
  try {
    const result = await query(
      `INSERT INTO agenda_reminder_deliveries (agenda_payment_id, reminder_date, days_left)
       VALUES ($1, $2, $3)
       ON CONFLICT (agenda_payment_id, reminder_date) DO NOTHING`,
      [agendaPaymentId, reminderDate, daysLeft],
    );
    return result.rowCount === 1;
  } catch (error) {
    // foreign_key_violation: the bill was deleted (or never existed).
    if (error.code === "23503") return null;
    return rethrowDatabaseError(error);
  }
}

/** Releases a claim after a failed send so a later run can retry. Idempotent. */
async function releaseReminder(agendaPaymentId, reminderDate) {
  try {
    await query(
      `DELETE FROM agenda_reminder_deliveries
        WHERE agenda_payment_id = $1 AND reminder_date = $2`,
      [agendaPaymentId, reminderDate],
    );
  } catch (error) {
    return rethrowDatabaseError(error);
  }
}

export { claimReminder, releaseReminder };
