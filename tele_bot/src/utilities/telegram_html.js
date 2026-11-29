import getMemberName from "./get_member_name.js";

// Messages that include user-typed text (bill title, description, PIX key,
// member names) are sent with parse_mode "HTML" instead of legacy "Markdown".
// Why: legacy Markdown only allows escaping _ * ` [ *outside* an entity, and
// the bill title sits inside a bold entity, so a title such as "conta_luz"
// could make Telegram reject the whole message ("can't parse entities").
// HTML needs only & < > escaped, works everywhere in the message, and supports
// tg://user links for mentions.
export function escapeHtml(value) {
  return String(value ?? "")
    .replace(/&/g, "&amp;") // must run first so later entities are not double-escaped
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;");
}

// A mention that makes Telegram notify the member.
// Prefer @username: Telegram always resolves it in groups. Without a username,
// a tg://user?id link notifies the member by numeric ID; depending on that
// member's privacy settings Telegram may show it as plain text instead.
export function mentionHtml(member = {}) {
  const username = String(member.username ?? "").trim().replace(/^@/, "");
  if (/^[A-Za-z0-9_]{5,32}$/.test(username)) return `@${username}`;
  const telegramId = Number(member.telegramId ?? member.telegram_id);
  const name = escapeHtml(getMemberName(member));
  // Only a positive integer ID goes into the link, so nothing user-typed ends up in the href.
  return Number.isSafeInteger(telegramId) && telegramId > 0
    ? `<a href="tg://user?id=${telegramId}">${name}</a>`
    : name;
}
