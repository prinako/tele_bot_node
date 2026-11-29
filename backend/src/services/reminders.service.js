import { claimReminder, releaseReminder } from "../repositories/reminders.repository.js";
import { dueDateToIso } from "../utils/dates.js";

const invalid = (message) => Object.assign(new Error(message), { status: 400, code: "INVALID_INPUT" });

// The bot sends Belem's calendar day as YYYY-MM-DD; reject anything else.
function reminderDateOf(value) {
  const iso = typeof value === "string" && /^\d{4}-\d{2}-\d{2}$/.test(value) ? dueDateToIso(value) : null;
  if (!iso) throw invalid("reminderDate must be a real date in YYYY-MM-DD format");
  return iso;
}

async function claim(agendaId, { reminderDate, daysLeft } = {}) {
  const day = reminderDateOf(reminderDate);
  // The bot's only lead times: 3, 2, 1 days before and the due day (0).
  if (!Number.isInteger(daysLeft) || daysLeft < 0 || daysLeft > 3) {
    throw invalid("daysLeft must be 0, 1, 2 or 3");
  }
  return claimReminder(agendaId, day, daysLeft);
}

async function release(agendaId, reminderDate) {
  return releaseReminder(agendaId, reminderDateOf(reminderDate));
}

export { claim, release };
