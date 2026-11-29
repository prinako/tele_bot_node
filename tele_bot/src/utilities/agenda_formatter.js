import getMemberName from "./get_member_name.js";
import { escapeHtml } from "./telegram_html.js";

/**
 * Checks if a member has paid.
 * @param {Object} member - The member object.
 * @returns {boolean} True if the member has paid, false otherwise.
 */
function memberPaid(member = {}) {
  return Boolean(
    member.isPaid ||
      member.paid ||
      member.hasPaid ||
      member.paidStatus,
  );
}

/**
 * Formats the agenda object into a string that can be sent to the user.
 * @param {Object} agenda - The agenda object containing the payment information.
 * @returns {string} The formatted string.
 */
export default function agendaFormatter(agenda) {
  const members = Array.isArray(agenda.members) ? agenda.members : [];
  // Output is Telegram HTML: every value below may contain user-typed text, so
  // each one is escaped. Send the result with parse_mode "HTML".
  const memberLines = members.length > 0
    ? members
      .filter((member) => member.isResponsible !== false)
      .map((member) =>
        `${escapeHtml(getMemberName(member))} ${memberPaid(member) ? " ✅" : "  ❌"}`
      )
      .join(" \n")
    : `Pago ${agenda.isPaid ? " ✅" : "  ❌"}`;

  // Uppercase before escaping so entities such as &amp; are not turned into &AMP;.
  // Heading in Portuguese like the rest of the message (task 13).
  return `⚠️⚠️ <b>ATENÇÃO: FATURA ${escapeHtml(String(agenda.title ?? "").toUpperCase())}</b> ⚠️⚠️\n\n` +
    `R$ ${escapeHtml(agenda.amount)} \n\n` +
    `Total das cotas: R$ ${escapeHtml(agenda.allocatedAmount ?? agenda.amount)}\n` +
    `Excedente de arredondamento: R$ ${escapeHtml(agenda.surplusAmount ?? "0.00")}\n\n` +
    `<b>Vencimento:</b> ${escapeHtml(agenda.date)}\n\n` +
    `Descrição da fatura: ${escapeHtml(agenda.description)}\n\n` +
    `⚠️ Favor informar, na descrição do pagamento, o nome da fatura correspondente. Obrigado! ⚠️\n\n` +
    `Pix Chave (${escapeHtml(agenda.bank)}): <code>${escapeHtml(agenda.pix)}</code>\n\n` +
    `--------------------------------\n` +
    `${memberLines}\n` +
    `--------------------------------\n\n`;
}