import {
  getAgendaPaymentById,
  setAgendaMemberPayments,
  updateAgendaPayment,
} from "../repositories/agenda.repository.js";

// Upper bound for one batch; a bill's responsible members are a small group.
const MAX_PAYMENTS = 100;

const invalid = (message) => Object.assign(new Error(message), { status: 400, code: "INVALID_PAYMENTS" });

/**
 * Validates and normalizes a batch of member payment states.
 * Rejected before any database work so malformed input never opens a transaction.
 * @param {unknown} payments - Expected: [{ telegramId, isPaid }, ...].
 * @return {{telegramId: number, isPaid: boolean}[]}
 */
export function normalizePayments(payments) {
  if (!Array.isArray(payments) || payments.length === 0 || payments.length > MAX_PAYMENTS) {
    throw invalid(`payments must be a list of 1 to ${MAX_PAYMENTS} members`);
  }
  const seen = new Set();
  return payments.map((payment) => {
    const telegramId = Number(payment?.telegramId);
    if (!Number.isSafeInteger(telegramId) || telegramId <= 0) throw invalid("Each payment needs a valid telegramId");
    // Strict boolean: "false" (a string) would otherwise be truthy and mark someone paid.
    if (typeof payment.isPaid !== "boolean") throw invalid("Each payment needs isPaid true or false");
    if (seen.has(telegramId)) throw invalid("Each member may appear only once");
    seen.add(telegramId);
    return { telegramId, isPaid: payment.isPaid };
  });
}
import { getMembersByAgendaPaymentId } from "../repositories/paymentMembers.repository.js";

async function getMembers(agendaId) {
  const agenda = await getAgendaPaymentById(agendaId);
  if (!agenda) {
    return false;
  }

  return getMembersByAgendaPaymentId(agendaId);
}

async function markPaid(agendaId, telegramId) {
  return updateAgendaPayment(agendaId, { isPaid: true, telegramId });
}

async function markUnpaid(agendaId, telegramId) {
  return updateAgendaPayment(agendaId, { isPaid: false, telegramId });
}

async function setPayments(agendaId, payments) {
  return setAgendaMemberPayments(agendaId, normalizePayments(payments));
}

export { getMembers, markPaid, markUnpaid, setPayments };
