import agendaFormatter from "../utilities/agenda_formatter.js";
import allAgendaAsKeyboard from "../utilities/all_agenda_as_keyboard.js";
import getMemberName from "../utilities/get_member_name.js";
import {
  getAgendaPaymentById,
  getCurrentUser,
  getBotInstallation,
  setAgendaPaymentMembers,
} from "../api/backendClient.js";

class SomeonePaid {
  /**
   * Constructor for the SomeonePaid class.
   * @param {TelegramBot} bot - The Telegram bot instance.
   * @return {void}
   */
  constructor(bot) {
    this.bot = bot;
    this._selectedAgendaId = "";
    this._members = [];
    this.stage = "bill";
  }

  get selectedAgendaId() {
    return this._selectedAgendaId;
  }
  set selectedAgendaId(v) {
    this._selectedAgendaId = v;
  }

  get members() {
    return this._members;
  }
  set members(v) {
    this._members = Array.isArray(v) ? v : [];
  }

  /**
   * Retrieves all agendas from the database and generates a keyboard for the user to select who paid.
   * @param {Message} msg - The Telegram message object.
   * @return {Promise<void>}
   */
  async addWhoPaid(msg) {
    this.actorId = msg.from.id;
    this.isAdmin = (await getCurrentUser()).role === "admin";
    // Returning false tells ConversationFlows there is nothing to continue, so
    // the flow is removed immediately instead of lingering until expiry.
    return this.getAllAgendasKeyboard(msg);
  }

  /**
   * Retrieves all agendas from the database and generates a keyboard for the user to select who paid.
   * @param {Message} msg - The Telegram message object.
   * @return {Promise<boolean>} false when there are no bills to choose from.
   */
  async getAllAgendasKeyboard(msg) {
    const buttons = await allAgendaAsKeyboard(msg.from.id, "someonePaid");
    if (!buttons) {
      // Previously nothing was sent here, so the user got no reply at all.
      // Same wording as /pagou for consistency.
      await this.bot.sendMessage(msg.chat.id, "Voce nao tem nenhuma fatura encontrada", {
        message_thread_id: msg.message_thread_id,
      });
      return false;
    }

    await this.bot.sendMessage(
      msg.chat.id,
      "Vamos adicionar quem pagou a parte ele\n\nPor favor, selecione o fatura:",
      {
        message_thread_id: msg.message_thread_id,
        reply_markup: {
          inline_keyboard: buttons,
        },
      },
    );
    return true;
  }

  /**
   * Generates a keyboard for selecting which responsible member has paid.
   * @return {Object[][]} a 2D array of Telegram inline keyboard buttons.
   */
  listOfMembersAsKeyboard() {
    const memberButtons = this.members
      .filter((member) => member.isResponsible !== false)
      .map((member) => [{
        text: `${getMemberName(member)} ${
          member.isPaid ? "✅" : "❌"
        }`,
        callback_data: `member_${member.telegramId}`,
      }]);

    return [
      [{
        text: "Tudo mundo pagou",
        callback_data: "all",
      }],
      ...memberButtons,
      [{
        text: "Confirmar",
        callback_data: "done",
      }],
    ];
  }

  /**
   * Updates the selected agenda members in the database.
   * @param {Object} callbackQuery - The callback query object sent by the user.
   * @return {Promise<void>}
   */
  async addToDatabase(callbackQuery) {
    const msg = callbackQuery.message;
    let updateAgenda = false;

    // One request for all members (task 4): the backend applies them in a
    // single transaction. The old per-member loop could fail part-way and
    // leave some members saved and others not.
    const payments = this.members
      .filter((item) => item.isResponsible !== false)
      .map((member) => ({ telegramId: member.telegramId, isPaid: Boolean(member.isPaid) }));
    try {
      // The response is the complete updated bill, so no re-fetch is needed.
      updateAgenda = await setAgendaPaymentMembers(this.selectedAgendaId, payments);
    } catch (error) {
      // Nothing was saved; fall through to the existing error reply below.
      console.error("Operation failed", { code: error.code, status: error.status });
    }

    if (updateAgenda) {
      const formattedAgenda = agendaFormatter(updateAgenda);

      this.bot.editMessageText(formattedAgenda, {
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

      this.bot.sendMessage(updateAgenda.chatId, formattedAgenda, {
        message_thread_id: paidTopicThreadId,
        message_id: updateAgenda.messageThreadId,
        parse_mode: "HTML",
      });
    } else {
      this.bot.sendMessage(
        msg.chat.id,
        "Ocorreu um erro ao atualizar a fatura. Por favor, tente novamente.",
      );
    }
  }

  /**
   * Handles callback queries from the user.
   * @param {Object} callbackQuery - The callback query object sent by the user.
   */
  handleCallback(query) { return this.handlePaid(query); }

  async handlePaid(callbackQuery) {
    const msg = callbackQuery.message;
    const data = callbackQuery.data;

    if (data.startsWith("someonePaid_")) {
      this.selectedAgendaId = data.split("_")[1];

      const result = await getAgendaPaymentById(this.selectedAgendaId);
      if (result) {
        this.members = this.isAdmin || Number(result.senderId) === Number(this.actorId)
          ? result.members
          : result.members.filter((member) => Number(member.telegramId) === Number(this.actorId));
        this.stage = "members";
        this.resend(msg);
      }
      return;
    }

    if (data.startsWith("member_")) {
      const telegramId = Number(data.split("_")[1]);
      this.members = this.members.map((member) => (
        member.telegramId === telegramId
          ? { ...member, isPaid: !member.isPaid }
          : member
      ));
      this.resend(msg);
      return;
    }

    switch (data) {
      case "all":
        this.members = this.members.map((member) => ({
          ...member,
          isPaid: true,
        }));
        await this.addToDatabase(callbackQuery);
        this.stage = "complete";
        return true;
      case "done":
        await this.addToDatabase(callbackQuery);
        this.stage = "complete";
        return true;
    }
  }

  /**
   * Re-sends the message with the list of people who paid.
   * @param {Object} msg - The Telegram message object.
   */
  resend(msg) {
    this.bot.editMessageText("Por favor, selecione o quem pagou:", {
      chat_id: msg.chat.id,
      message_id: msg.message_id,
      reply_markup: {
        inline_keyboard: this.listOfMembersAsKeyboard(),
      },
    });
  }
}

export default SomeonePaid;
