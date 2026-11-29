import allAgendaAsKeyboard from "../utilities/all_agenda_as_keyboard.js";
import agendaFormatter from "../utilities/agenda_formatter.js";
import { escapeHtml } from "../utilities/telegram_html.js";
import {
  getBotInstallation,
  updateAgendaPayment,
} from "../api/backendClient.js";

class paid {
  constructor(bot) {
    this.bot = bot;

    this._selectedAgendaId = "";
    this.stage = "bill";
  }

  get selectedAgendaId() {
    return this._selectedAgendaId;
  }

  set selectedAgendaId(v) {
    this._selectedAgendaId = v;
  }

  async paid(msg) {
    // false (no bills) lets ConversationFlows end the flow right away instead of
    // keeping an empty flow open until the 15-minute expiry.
    return this._getAllAgendas(msg);
  }

  /**
   * Retrieves all agendas from the database and generates a keyboard for the user to select who paid.
   * @param {Message} msg - The Telegram message object.
   * @return {Promise<void>}
   */
  async _getAllAgendas(msg) {
    // Get all agendas from the database and generate a keyboard
    const buttons = await allAgendaAsKeyboard(msg.from.id, "paid");
    // Create a response message based on whether the keyboard was generated or not
    const responseMessage = buttons
      ? "Por favor, selecione o fatura:\n\nPor favor, selecione o fatura que voce marca:"
      : "Voce nao tem nenhuma fatura encontrada";

    // Send the message with the keyboard to the user
    await this.bot.sendMessage(msg.chat.id, responseMessage, {
      message_thread_id: msg.message_thread_id,
      reply_markup: buttons ? { inline_keyboard: buttons } : undefined,
    });
    return Boolean(buttons);
  }
  async addToDatabase(callbackQuery, data) {
    const msg = callbackQuery.message;

    const updateAgenda = await updateAgendaPayment(
      this.selectedAgendaId,
      data,
      callbackQuery.from.id,
    );
    if (updateAgenda) {
      // HTML with escaped values: the title is user-typed and could otherwise
      // break the message formatting (see utilities/telegram_html.js).
      const alert =
        `A conta deª <b>${escapeHtml(updateAgenda.title)}</b> no valor de <b>${escapeHtml(updateAgenda.amount)}</b> com vencimento para <b>${escapeHtml(updateAgenda.date)}</b> foi marcada como paga. ✅`;
      this.bot.editMessageText(alert, {
        chat_id: msg.chat.id,
        message_id: msg.message_id,
        parse_mode: "HTML",
        reply_markup: {
          inline_keyboard: [[]],
          remove_keyboard: true,
        },
      });

      const installation = await getBotInstallation(updateAgenda.chatId).catch(
        (error) => {
          console.error("Operation failed", { code: error.code, status: error.status });
          return null;
        },
      );
      const paidTopicThreadId =
        installation?.agendaPaidTopic?.messageThreadId ||
        process.env.PAID_THREAD_ID ||
        null;

      this.bot.sendMessage(updateAgenda.chatId, alert, {
        message_thread_id: paidTopicThreadId,
        message_id: updateAgenda.messageThreadId,
        parse_mode: "HTML",
      });
    }
    // await updateAgendaPayment(this.selectedAgendaId, data, (updateAgenda) => {
    // })
  }

  handleCallback(query) { return this.handlePaid(query); }

  async handlePaid(callbackQuery) {
    const userId = callbackQuery.from.id;
    const data = callbackQuery.data;
    const chatId = callbackQuery.message.chat.id;
    const message_id = callbackQuery.message.message_id;
    if (data.startsWith("paid_")) {
      this.selectedAgendaId = data.split("_")[1];

      await this.addToDatabase(callbackQuery, { isPaid: true });
      this.stage = "complete";
      return true;
    }
  }
}

export default paid;
