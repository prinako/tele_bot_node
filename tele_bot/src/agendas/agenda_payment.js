import { moneyToCents, formatCents, equalShareCents } from "../utilities/money.js";
import moment from "moment";
import { belemToday, nextDueYear } from "../utilities/calendar.js";
import { characters, LIMITS } from "../utilities/limits.js";

// Month names shown to users (task 13). Button callback data keeps the English
// moment.months() names, so only the labels change; index i is the same month.
// A fixed list rather than moment.locale("pt-br"), which would change moment's
// global state for all other code using it.
const MONTH_NAMES_PT = ["Janeiro", "Fevereiro", "Março", "Abril", "Maio", "Junho",
  "Julho", "Agosto", "Setembro", "Outubro", "Novembro", "Dezembro"];
import agendaFormatter from "../utilities/agenda_formatter.js";
import getMemberName from "../utilities/get_member_name.js";
import generateBankKeyboard from "../utilities/generate_banks_keyboard.js";
import getUserPixBySenderBankAsKeyboard from "../utilities/get_all_pix_as_keyboard.js";
import {
  getBotInstallation,
  getBotInstallationUsers,
  getUserBotInstallations,
  insetAgendaPayment,
  insetPix,
} from "../api/backendClient.js";


class AgendaPayment {
  /**
   * Constructor for the AgendaPayment class.
   * Initializes the userState object and the bot instance.
   * @param {TelegramBot} bot - The Telegram bot instance.
   * @return {void}
   */
  constructor(bot, { now = () => new Date() } = {}) {
    this.bot = bot; // Store the bot instance
    this.now = now;
    this._selectedYear = null;

    // Initialize state properties
    this._stage = "selectInstallation";
    this._installations = [];
    this._selectedInstallation = null;
    this._selectedChatId = null;
    this._selectedChatTitle = null;
    this._selectedChatType = null;
    this._availableMembers = [];
    this._selectedMemberTelegramIds = new Set();
    this._selectedMonth = "";
    this._selectedDay = "";
    this._selectedTitle = "";
    this._selectedAmount = "";
    this._selectedDescription = "";
    this._selectedPix = "";
    this._selectedBank = "";
    this.chat_id = "";
    this.message_id = "";
    this.message_thread_id = "";
    this._selectedTopicId = null;
  }

  /**
   * Setters and getters for stage, selectedMonth, and selectedDay
   * These properties are used to store the current state of the user's interaction
   * with the bot.
   */
  set stage(v) {
    this._stage = v;
  }
  /**
   * @return {string} the current stage of interaction
   */

  /**
   * @return {string} the current stage of interaction
   */
  get stage() {
    return this._stage;
  }

  /**
   * @return {string} the selected month
   */
  get selectedMonth() {
    return this._selectedMonth;
  }

  /**
   * @return {string} the selected day
   */
  get selectedDay() {
    return this._selectedDay;
  }

  /**
   * @return {number|null} the due-date year resolved when the month was selected
   */
  get selectedYear() {
    return this._selectedYear;
  }
  set selectedYear(v) {
    this._selectedYear = v;
  }

  /**
   * @param {string} v the selected month
   */
  set selectedMonth(v) {
    this._selectedMonth = v;
  }
  /**
   * @param {string} v the selected day
   */
  set selectedDay(v) {
    this._selectedDay = v;
  }

  // Setters and getters for selectedTitle, selectedAmount, selectedDescription, selectedPix, and selectedBank
  // These properties are used to store the current state of the user's interaction with the bot.

  /**
   * @param {string} v the selected title
   */
  set selectedTitle(v) {
    this._selectedTitle = v;
  }
  /**
   * @return {string} the selected title
   */
  get selectedTitle() {
    return this._selectedTitle;
  }

  /**
   * @param {string} v the selected amount
   */
  set selectedAmount(v) {
    this._selectedAmount = v;
  }
  /**
   * @return {string} the selected amount
   */
  get selectedAmount() {
    return this._selectedAmount;
  }

  /**
   * @param {string} v the selected description
   */
  set selectedDescription(v) {
    this._selectedDescription = v;
  }
  /**
   * @return {string} the selected description
   */
  get selectedDescription() {
    return this._selectedDescription;
  }

  /**
   * @param {string} v the selected pix
   */
  set selectedPix(v) {
    this._selectedPix = v;
  }
  /**
   * @return {string} the selected pix
   */
  get selectedPix() {
    return this._selectedPix;
  }

  /**
   * @param {string} v the selected bank
   */
  set selectedBank(v) {
    this._selectedBank = v;
  }
  /**
   * @return {string} the selected bank
   */
  get selectedBank() {
    return this._selectedBank;
  }


  set chat_id(v) {
    this._chat_id = v;
  }
  get chat_id() {
    return this._chat_id;
  }

  set message_id(v) {
    this._message_id = v;
  }
  get message_id() {
    return this._message_id;
  }

  set message_thread_id(v) {
    this._message_thread_id = v;
  }
  get message_thread_id() {
    return this._message_thread_id;
  }

  set selectedTopicId(v) {
    this._selectedTopicId = v;
  }
  get selectedTopicId() {
    return this._selectedTopicId;
  }

  set installations(v) {
    this._installations = Array.isArray(v) ? v : [];
  }
  get installations() {
    return this._installations;
  }

  set selectedInstallation(v) {
    this._selectedInstallation = v;
  }
  get selectedInstallation() {
    return this._selectedInstallation;
  }

  set selectedChatId(v) {
    this._selectedChatId = v === null || v === undefined ? null : Number(v);
  }
  get selectedChatId() {
    return this._selectedChatId;
  }

  set selectedChatTitle(v) {
    this._selectedChatTitle = v;
  }
  get selectedChatTitle() {
    return this._selectedChatTitle;
  }

  set selectedChatType(v) {
    this._selectedChatType = v;
  }
  get selectedChatType() {
    return this._selectedChatType;
  }

  set availableMembers(v) {
    this._availableMembers = Array.isArray(v) ? v : [];
  }
  get availableMembers() {
    return this._availableMembers;
  }

  set selectedMemberTelegramIds(v) {
    this._selectedMemberTelegramIds = v instanceof Set ? v : new Set(v || []);
  }
  get selectedMemberTelegramIds() {
    return this._selectedMemberTelegramIds;
  }

  installationLabel(installation) {
    return installation.title || installation.username ||
      String(installation.telegramChatId);
  }

  memberLabel(member) {
    return getMemberName(member);
  }

  generateMembersKeyboard() {
    const rows = this.availableMembers.map((member) => {
      const telegramId = Number(member.telegramId || member.telegramUserId);
      const selected = this.selectedMemberTelegramIds.has(telegramId);

      return [
        {
          text: `${selected ? "✅" : "⬜"} ${this.memberLabel(member)}`,
          callback_data: `agenda_member_${telegramId}`,
        },
      ];
    });

    rows.push([
      {
        text: "✅ Confirmar selecionados",
        callback_data: "agenda_members_done",
      },
    ]);

    return rows;
  }

  async start(msg) {
    const installations = await getUserBotInstallations(msg.from.id);

    if (!installations || installations.length === 0) {
      await this.bot.sendMessage(
        msg.chat.id,
        "Você ainda não pertence a nenhum grupo/canal registrado pelo bot. Entre em um grupo onde o bot está ativo e envie uma mensagem lá primeiro. Depois tente /agenda novamente.",
        { message_thread_id: msg.message_thread_id },
      );
      return false;
    }

    this.installations = installations;
    this.stage = "selectInstallation";

    await this.bot.sendMessage(
      msg.chat.id,
      "Em qual grupo/canal você quer anexar esta fatura?",
      {
        message_thread_id: msg.message_thread_id,
        reply_markup: {
          inline_keyboard: installations.map((installation) => [
            {
              text: this.installationLabel(installation),
              callback_data: `agenda_chat_${installation.telegramChatId}`,
            },
          ]),
        },
      },
    );

    return true;
  }

  /**
   * Generates a keyboard for selecting months.
   * @return {Object[][]} a 2D array of objects where each object has a text and a callback_data property
   */
  generateMonthKeyboard() {
    const buttons = moment.months().map((englishName, index) => ({
      // The text to be displayed on the button (Portuguese)
      text: MONTH_NAMES_PT[index],
      // The callback data that will be sent when the button is clicked (unchanged)
      callback_data: `month_${englishName}`,
    }));
    const monthsInRows = [];
    for (let i = 0; i < buttons.length; i += 3) {
      monthsInRows.push(buttons.slice(i, i + 3));
    }
    return monthsInRows;
  }
  /**
   * Generates a keyboard for selecting days of a given month.
   * @param {number} year - The year to generate the days for.
   * @param {number|string} month - The month to generate the days for. Can be a number (1-12) or a string (e.g. 'January').
   * @param {number} firstDay - The earliest selectable day (past days of the current month are omitted).
   * @return {Object[][]} a 2D array of objects where each object has a text and a callback_data property.
   * The outer array is the calendar, and the inner arrays are the weeks.
   */
  generateDayKeyboard(year, month, firstDay = 1) {
    const daysInMonth = moment(`${year}-${month}`, "YYYY-MM").daysInMonth();
    const calendar = [];

    // Add days of the month to the keyboard, grouped in rows of 7
    let week = [];
    for (let day = firstDay; day <= daysInMonth; day++) {
      // Format the day as a two-digit string (e.g. '01', '02', etc.)
      const dayString = day < 10 ? `0${day}` : day.toString();

      // Create an object with the day as text and a callback_data property
      // The callback_data is in the format `day_<year>_<month>_<day>`
      const dayObject = {
        text: dayString,
        callback_data: `day_${year}_${month}_${day}`,
      };

      // Add the day to the current week
      week.push(dayObject);

      // If the week is full (7 days) or it's the last day, push the week
      if (week.length === 7 || day === daysInMonth) {
        calendar.push(week);
        week = []; // Reset for the next week
      }
    }

    return calendar;
  }

  // Function to send a final summary message like the image
  async sendFinalSummary(chatId, messageThreadId, userId, user = {}) {
    const installation = await getBotInstallation(this.selectedChatId).catch(
      (error) => {
        console.error("Operation failed", { code: error.code, status: error.status });
        return null;
      },
    );
    const agendaTopicThreadId =
      installation?.agendaRegisterTopic?.messageThreadId ||
      process.env.BILLS_THREAD_ID ||
      null;
    const dueDate =
      `${this.selectedDay}/${this.selectedMonth}/${this.selectedYear}`;
    const dataToDB = {
      chatId: this.selectedChatId,
      senderId: userId,
      user,
      messageThreadId: agendaTopicThreadId,
      topicId: agendaTopicThreadId,
      date: dueDate,
      title: this.selectedTitle,
      amount: this.selectedAmount,
      description: this.selectedDescription,
      pix: this.selectedPix,
      bank: this.selectedBank,
      responsibleTelegramIds: Array.from(this.selectedMemberTelegramIds || []),
    };

    await insetAgendaPayment(dataToDB, (isInseted) => {
      if (!isInseted || isInseted.error) {
        this.bot.sendMessage(
          chatId,
          isInseted?.error ||
            "Houve um erro ao registrar a fatura. Por favor, tente novamente mais tarde.",
          {
            message_thread_id: messageThreadId,
          },
        );
        return true;
      }
      
      const paymentSummary = agendaFormatter(isInseted);
      // Send the summary message
      this.bot.sendMessage(isInseted.chatId, paymentSummary, {
        message_thread_id: agendaTopicThreadId,
        parse_mode: "HTML",
        reply_markup: {
          remove_keyboard: true,
        },
      });
    });
    return true;
  }

  /**
   * Saves a PIX key typed during /agenda and reports whether the flow may continue.
   * Previously the result was ignored, so a failed save still created the bill
   * with a key that was never registered (or that belongs to someone else).
   * @return {Promise<{ok: true} | {ok: false, message: string}>}
   */
  async savePix(data) {
    return insetPix(data, (result) => {
      if (!result.error) return { ok: true };
      // 23505 = PIX keys are unique across all users. The user reaches this
      // stage only when they have no saved key for the chosen bank, so the key
      // is registered elsewhere: by someone else, or by them under another
      // bank. The backend does not reveal the owner, and neither do we.
      if (result.returnData?.code === "23505") {
        return {
          ok: false,
          message: "Essa chave PIX já está cadastrada. Se ela é sua, está registrada em outro banco: use /cancel e escolha esse banco em /agenda. Ou digite outra chave PIX:",
        };
      }
      return {
        ok: false,
        message: "Não consegui salvar a chave PIX agora. Por favor, digite a chave PIX novamente:",
      };
    });
  }

  /**
   * Function to handle user responses
   * @param {Object} msg - The message object sent by the user
   * @returns {boolean} Whether the process is complete or not
   */
  async handleResponse(msg) {
    const chatId = msg.chat.id;
    const userId = msg.from.id;
    const userText = msg.text;
    const messageThreadId = msg.message_thread_id;

    switch (this.stage) {
      case "newPix": {
        // Task 11: ask again now rather than fail when the bill is submitted.
        if (characters(userText) > LIMITS.pix) {
          await this.bot.sendMessage(chatId, `A chave PIX pode ter no máximo ${LIMITS.pix} caracteres. Por favor, digite a chave PIX novamente:`, {
            message_thread_id: messageThreadId,
          });
          return false;
        }
        // Save first; only a successfully registered key may be used on the bill.
        const saved = await this.savePix({
          pix: userText,
          senderId: userId,
          bank: this.selectedBank,
          user: msg.from,
        });
        if (!saved.ok) {
          // Stay in "newPix" so the user's next message is treated as a new key.
          await this.bot.sendMessage(chatId, saved.message, {
            message_thread_id: messageThreadId,
          });
          return false;
        }
        this.selectedPix = userText;
        this.stage = "title";
        await this.bot.sendMessage(chatId, "Por favor, digite o título da fatura:", {
          message_thread_id: messageThreadId,
        });
        return false;
      }

      case "title":
        // Task 11: the backend rejects longer titles; ask again in this step.
        if (characters(userText) > LIMITS.title) {
          await this.bot.sendMessage(
            chatId,
            `O título pode ter no máximo ${LIMITS.title} caracteres. Por favor, digite um título mais curto:`,
            { message_thread_id: messageThreadId },
          );
          return false;
        }
        this.selectedTitle = userText;
        this.stage = "amount";
        this.bot.sendMessage(chatId, "Por favor, qual é o valor da fatura?", {
          message_thread_id: messageThreadId,
        });
        return false;

      case "amount":
        this.selectedAmount = userText;
        await this.showMemberPicker(chatId, messageThreadId, userId).catch(
          async (error) => {
            console.error("Operation failed", { code: error.code, status: error.status });
            await this.bot.sendMessage(
              chatId,
              "Não consegui carregar os membros agora. Tente novamente em alguns instantes.",
              { message_thread_id: messageThreadId },
            );
          },
        );
        return false;
    }
  }

  async showMemberPicker(chatId, messageThreadId, userId) {
    if (!this.selectedChatId) {
      this.stage = "selectInstallation";
      await this.bot.sendMessage(
        chatId,
        "Escolha primeiro o grupo/canal onde essa fatura será anexada.",
        { message_thread_id: messageThreadId },
      );
      return false;
    }

    const members = await getBotInstallationUsers(this.selectedChatId);
    if (!members || members.length === 0) {
      await this.bot.sendMessage(
        chatId,
        "Não encontrei membros registrados neste grupo/canal. Envie uma mensagem no grupo primeiro e tente novamente.",
        { message_thread_id: messageThreadId },
      );
      return false;
    }

    this.availableMembers = members;
    const creatorBelongsToChat = members.some((member) =>
      Number(member.telegramId || member.telegramUserId) === Number(userId)
    );
    this.selectedMemberTelegramIds = new Set(
      creatorBelongsToChat ? [Number(userId)] : [],
    );
    this.stage = "selectMembers";

    await this.bot.sendMessage(
      chatId,
      "Selecione quem vai pagar essa fatura:",
      {
        message_thread_id: messageThreadId,
        reply_markup: {
          inline_keyboard: this.generateMembersKeyboard(),
        },
      },
    );

    return true;
  }

  /**
   * Divide the account by the number of dividers.
   * @param {number|string} account - The account to be divided.
   * @param {number|string} numberOfDividers - The number of dividers.
   * @return {boolean} true if the divider was successful, false otherwise.
   */
  dividers(account, numberOfDividers) {
    try {
      const total = moneyToCents(account);
      const count = Number(numberOfDividers);
      const share = equalShareCents(total, count);
      const surplus = share * BigInt(count) - total;
      this.selectedAmount = formatCents(total);
      this.selectedDescription = `R$ ${formatCents(share)} por cada pessoa\n\n` +
        `Total da fatura: R$ ${formatCents(total)}\n` +
        `Total das cotas: R$ ${formatCents(share * BigInt(count))}\n` +
        `Excedente de arredondamento: R$ ${formatCents(surplus)}`;
      return true;
    } catch {
      return false;
    }
  }

  /**
   * Handles callback queries from the user.
   * Depending on the current stage of the interaction, the user's response will be handled differently.
   * @param {Object} callbackQuery - The callback query object sent by the user.
   */
  acceptsText() { return ["newPix", "title", "amount"].includes(this.stage); }
  handleCallback(query) { return this.handleKeyboard(query); }

  async handleKeyboard(callbackQuery) {
    const msg = callbackQuery.message;
    const data = callbackQuery.data;
    const chatId = msg.chat.id;

    this.chat_id = chatId;
    this.message_id = msg.message_id;
    this.message_thread_id = msg.message_thread_id;

    const handlers = [
      {
        matches: () => data.startsWith("agenda_member_"),
        run: () => this.handleMemberToggle(callbackQuery),
      },
      {
        matches: () => data === "agenda_members_done",
        run: () => this.handleMembersDone(callbackQuery),
      },
      {
        matches: () => data.startsWith("agenda_chat_"),
        run: () => this.handleAgendaChatSelection(callbackQuery),
      },
      {
        matches: () => data.startsWith("month_"),
        run: () => this.handleMonthSelection(data),
      },
      {
        matches: () => data.startsWith("day_"),
        run: () => this.handleDaySelection(data),
      },
      {
        matches: () => data.startsWith("bank_"),
        run: () => this.handleBankSelection(callbackQuery),
      },
      {
        matches: () => data.startsWith("pix_"),
        run: () => this.handlePixSelection(data),
      },
    ];

    const handler = handlers.find(({ matches }) => matches());
    return handler ? handler.run() : false;
  }

  async handleMemberToggle(callbackQuery) {
    const data = callbackQuery.data;
    const telegramId = Number(data.replace("agenda_member_", ""));
    const isAvailable = this.availableMembers.some((member) =>
      Number(member.telegramId || member.telegramUserId) === telegramId
    );

    if (!isAvailable) {
      await this.bot.answerCallbackQuery(callbackQuery.id, {
        text: "Esse membro não pertence ao grupo/canal selecionado.",
        show_alert: true,
      });
      return false;
    }

    const selected = new Set(this.selectedMemberTelegramIds);
    if (selected.has(telegramId)) {
      selected.delete(telegramId);
    } else {
      selected.add(telegramId);
    }
    this.selectedMemberTelegramIds = selected;

    await this.bot.answerCallbackQuery(callbackQuery.id);
    await this.bot.editMessageReplyMarkup(
      {
        inline_keyboard: this.generateMembersKeyboard(),
      },
      {
        chat_id: this.chat_id,
        message_id: this.message_id,
      },
    );
    return false;
  }

  async handleMembersDone(callbackQuery) {
    const chatId = callbackQuery.message.chat.id;
    const userId = callbackQuery.from.id;
    const responsibleCount = this.selectedMemberTelegramIds.size;

    if (responsibleCount === 0) {
      await this.bot.answerCallbackQuery(callbackQuery.id, {
        text: "Selecione pelo menos uma pessoa.",
        show_alert: true,
      });
      return false;
    }

    if (!this.dividers(this.selectedAmount, responsibleCount)) {
      this.stage = "amount";
      await this.bot.answerCallbackQuery(callbackQuery.id, {
        text: "Valor inválido. Use até duas casas decimais.",
        show_alert: true,
      });
      await this.bot.sendMessage(
        chatId,
        "Por favor, qual é o valor da fatura?",
        { message_thread_id: this.message_thread_id },
      );
      return false;
    }

    this.stage = "finalSummary";
    await this.bot.answerCallbackQuery(callbackQuery.id);
    await this.bot.editMessageText("Registrando fatura...", {
      chat_id: this.chat_id,
      message_id: this.message_id,
    });
    await this.sendFinalSummary(
      chatId,
      this.message_thread_id,
      userId,
      callbackQuery.from,
    );
    return true;
  }

  async handleAgendaChatSelection(callbackQuery) {
    const data = callbackQuery.data;
    const userId = callbackQuery.from.id;
    const telegramChatId = Number(data.replace("agenda_chat_", ""));
    const installations = await getUserBotInstallations(userId);
    const selected = installations.find((installation) =>
      Number(installation.telegramChatId) === telegramChatId
    );

    if (!selected) {
      await this.bot.answerCallbackQuery(callbackQuery.id, {
        text: "Você não pertence a esse grupo/canal.",
        show_alert: true,
      });
      return;
    }

    this.installations = installations;
    this.selectedInstallation = selected;
    this.selectedChatId = selected.telegramChatId;
    this.selectedChatTitle = this.installationLabel(selected);
    this.selectedChatType = selected.chatType;
    this.selectedTopicId = null;
    this.stage = "selectMonth";

    await this.bot.answerCallbackQuery(callbackQuery.id);
    await this.bot.editMessageText(
      `Fatura será anexada em: ${this.selectedChatTitle}\n\nAgora selecione o mês:`,
      {
        chat_id: this.chat_id,
        message_id: this.message_id,
        reply_markup: {
          inline_keyboard: this.generateMonthKeyboard(),
        },
      },
    );
  }

  handleMonthSelection(data) {
    const selectedMonth = data.split("_")[1];
    const month = moment.months().indexOf(selectedMonth) + 1;
    if (month < 1) return false;

    // Resolve the year in Belem so creation and reminders agree on "today".
    const today = belemToday(this.now());
    const year = nextDueYear(month, today);
    const firstDay = year === today.year && month === today.month ? today.day : 1;

    this.selectedMonth = String(month).padStart(2, "0");
    this.selectedYear = year;
    this.stage = "selectDay";

    this.bot.editMessageText(
      `Você selecionou ${MONTH_NAMES_PT[month - 1]} de ${year}. Agora selecione o dia:`,
      {
        chat_id: this.chat_id,
        message_id: this.message_id,
        reply_markup: {
          inline_keyboard: this.generateDayKeyboard(year, this.selectedMonth, firstDay),
        },
      },
    );
  }

  async handleDaySelection(data) {
    const selectedDay = data.split("_")[3];
    this.selectedDay = selectedDay;
    this.stage = "bank";

    try {
      const bankBtns = await generateBankKeyboard();
      return this.showBankPicker(bankBtns);
    } catch (error) {
      console.error("Operation failed", { code: error.code, status: error.status });
      return this.showBankPickerError();
    }
  }

  showBankPicker(bankBtns) {
    if (!bankBtns) {
      this.showBankPickerError();
      return;
    }

    this.bot.editMessageText("Por favor selecione seu banco:", {
      chat_id: this.chat_id,
      message_id: this.message_id,
      // message_thread_id: this.message_thread_id,
      reply_markup: {
        inline_keyboard: bankBtns,
      },
    });
  }

  showBankPickerError() {
    this.bot.editMessageText(
      "Não consegui carregar a lista de bancos agora. Tente novamente em alguns instantes.",
      {
        chat_id: this.chat_id,
        message_id: this.message_id,
      },
    );
  }

  async handleBankSelection(callbackQuery) {
    const data = callbackQuery.data;
    const userId = callbackQuery.from.id;
    const selectedBank = data.replace(/^bank_/, "");
    this.selectedBank = selectedBank;

    const btn = await getUserPixBySenderBankAsKeyboard(
      userId,
      selectedBank,
      "pix",
    );

    if (btn && btn.length != 0) {
      this.stage = "pix";
      this.bot.editMessageText(
        `Voce selecionou o banco ${selectedBank}. Por favor, selecione seu PIX:`,
        {
          chat_id: this.chat_id,
          message_id: this.message_id,
          reply_markup: {
            inline_keyboard: btn,
            remove_keyboard: true,
          },
        },
      );
      return;
    }

    this.stage = "newPix";
    this.bot.editMessageText(
      `Voce selecionou o banco ${selectedBank}. Por favor, digite seu PIX:`,
      {
        chat_id: this.chat_id,
        message_id: this.message_id,
        reply_markup: {
          inline_keyboard: [[]],
          remove_keyboard: true,
        },
      },
    );
  }

  handlePixSelection(data) {
    // Strip only the "pix_" prefix: PIX keys (e.g. e-mail keys such as
    // joao_silva@x.com) may themselves contain "_", and split("_")[1] kept only
    // the part before the key's first underscore.
    const selectedPix = data.replace(/^pix_/, "");
    this.selectedPix = selectedPix;
    this.stage = "title";
    this.bot.editMessageText("Por favor, digite o título da fatura:", {
      chat_id: this.chat_id,
      message_id: this.message_id,
      reply_markup: {
        inline_keyboard: [[]],
        remove_keyboard: true,
      },
    });
  }

  // if (data.startsWith('repeat_')) {
  //     const selectedRepeat = data.split('_')[1];
  //     this.selectedRepeat = selectedRepeat;
  //     this.stage = 'finalSummary';
  //     this.sendFinalSummary(chatId, messageThreadId, userId);
  //     return true;

  // }
}

export default AgendaPayment;
