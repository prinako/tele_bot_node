import cron from "node-cron";
import { getAllAgendaPayments } from "../api/backendClient.js";
import agendaFormatter from "../utilities/agenda_formatter.js";
import { mentionHtml } from "../utilities/telegram_html.js";
import { belemTodayOrdinal, dueDateOrdinal, REMINDER_TIMEZONE } from "../utilities/calendar.js";

const daysLeftMessages = {
  3: "Faltam 3 dias para a data de vencimento",
  2: "Faltam 2 dias para a data de vencimento",
  1: "Faltam 1 dia para a data de vencimento",
  0: "Hoje é a data de vencimento",
};

// On the due date, tag the responsible members who still have not paid so
// Telegram notifies them directly instead of relying on them reading the group.
// Returns "" when nobody is left to tag (e.g. the bill has no member records).
export function unpaidMembersLine(agenda) {
  const unpaid = (Array.isArray(agenda.members) ? agenda.members : [])
    .filter((member) => member.isResponsible !== false && !member.isPaid);
  if (unpaid.length === 0) return "";
  return `\n\nAinda não pagaram: ${unpaid.map(mentionHtml).join(", ")}`;
}

// How long shutdown waits for an in-progress reminder run before giving up.
// Kept well below Docker's default 10 s stop grace period, so the process still
// exits on its own instead of being SIGKILLed mid-send.
export const DEFAULT_CLOSE_TIMEOUT_MS = 5000;

export default class SchedulesEveryday {
  constructor(bot, { now = () => new Date(), loadAgendas = getAllAgendaPayments, schedule = cron.schedule } = {}) {
    this.bot = bot;
    this.now = now;
    this.loadAgendas = loadAgendas;
    // Promise of the reminder run currently in progress, or null when idle.
    this.currentRun = null;
    this.task = schedule("0 9 * * *", () => this._run(), { timezone: REMINDER_TIMEZONE });
  }

  // Why: cron's destroy() only prevents *future* runs. Without tracking the
  // current one, a restart at 09:00 tore the bot down while reminders were
  // still being sent: some went out, the rest failed. node-cron does not catch
  // up on missed runs, so those unsent reminders were lost for the day (a
  // "due today" reminder would never be sent). Remembering the run lets
  // close() wait for it to finish.
  _run() {
    const run = this._checkIfNeedToNotify().finally(() => {
      if (this.currentRun === run) this.currentRun = null;
    });
    this.currentRun = run;
    return run;
  }

  // Stop scheduling new runs, then wait (bounded) for the one in progress.
  // The timeout means a hung backend/Telegram request cannot block shutdown
  // forever; anything still pending afterwards fails and is logged as before.
  async close({ timeoutMs = DEFAULT_CLOSE_TIMEOUT_MS } = {}) {
    await this.task?.destroy?.();
    const run = this.currentRun;
    if (!run) return;
    let timer;
    const timeout = new Promise(resolve => {
      timer = setTimeout(resolve, timeoutMs);
    });
    try {
      // A failed run must not turn shutdown into an error; failures inside a
      // run are already logged per bill by _checkIfNeedToNotify.
      await Promise.race([run.catch(() => {}), timeout]);
    } finally {
      clearTimeout(timer);
    }
  }

  async _checkIfNeedToNotify() {
    const today = belemTodayOrdinal(this.now());
    let agendas;
    try { agendas = await this.loadAgendas(); }
    catch (error) {
      console.error("Reminder loading failed", { code: error.code, status: error.status });
      return;
    }
    if (!Array.isArray(agendas)) return;
    for (const agenda of agendas) {
      if (agenda.isFullyPaid || agenda.isPaid) continue;
      const due = dueDateOrdinal(agenda.date);
      if (due === null) continue;
      const daysLeft = due - today;
      if (!Object.hasOwn(daysLeftMessages, daysLeft)) continue;
      // Mentions only on day 0: earlier reminders stay informational so members
      // are not pinged four days in a row for the same bill.
      const mentions = daysLeft === 0 ? unpaidMembersLine(agenda) : "";
      try {
        await this.bot.sendMessage(agenda.chatId, `${agendaFormatter(agenda)}${daysLeftMessages[daysLeft]}${mentions}`, {
          message_thread_id: agenda.topicId ?? agenda.messageThreadId ?? undefined,
          // HTML, not Markdown: the formatter escapes user text for HTML.
          parse_mode: "HTML",
        });
      } catch (error) {
        console.error("Reminder delivery failed", { code: error.code, status: error.status });
      }
    }
  }
}
