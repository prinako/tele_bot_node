import { belemTodayIso, dueDateToIso } from "./dates.js";

// Input rules for bills and PIX keys (task 11, docs/codebase-analysis-tasks.md).
// Agreed with the owner: title <= 100, description <= 500, PIX key <= 140
// characters; a due date must be a real calendar day and not before today in
// America/Belem (today itself is allowed). Checked before any database work.
export const LIMITS = { title: 100, description: 500, pix: 140 };

const invalid = (message) => Object.assign(new Error(message), { status: 400, code: "INVALID_INPUT" });

// Characters as people count them: an emoji or accented letter is one, even
// when JavaScript's .length (UTF-16 units) would count two.
const characters = (text) => Array.from(text).length;

/**
 * Checks one text field. undefined = not sent: fine unless required.
 * @param {{required?: boolean, allowEmpty?: boolean}} rules
 */
function checkText(data, field, { required = false, allowEmpty = false } = {}) {
  const value = data[field];
  if (value === undefined) {
    if (required) throw invalid(`${field} is required`);
    return;
  }
  if (typeof value !== "string") throw invalid(`${field} must be text`);
  if (!allowEmpty && value.trim() === "") throw invalid(`${field} must not be empty`);
  if (characters(value) > LIMITS[field]) throw invalid(`${field} must be at most ${LIMITS[field]} characters`);
}

function checkDueDate(data, { required, now }) {
  if (data.date === undefined) {
    if (required) throw invalid("date is required");
    return;
  }
  const iso = dueDateToIso(data.date);
  if (!iso) throw invalid("date must be a real date in DD/MM/YYYY format");
  // ISO strings compare correctly as text.
  if (iso < belemTodayIso(now)) throw invalid("date must not be before today");
}

/**
 * Validates bill fields for creation (all required) or an edit (only the
 * fields sent are checked, so an overdue bill's other fields stay editable).
 * @param {Object} data - Request body.
 * @param {{creating: boolean, now?: Date}} options
 */
export function validateAgendaInput(data = {}, { creating, now = new Date() }) {
  checkText(data, "title", { required: creating });
  checkText(data, "description", { allowEmpty: true });
  checkText(data, "pix", { required: creating });
  checkDueDate(data, { required: creating, now });
}

/** Validates a standalone PIX key (POST /api/pix, PATCH /api/pix/:id). */
export function validatePixInput(data = {}, { creating }) {
  checkText(data, "pix", { required: creating });
}
