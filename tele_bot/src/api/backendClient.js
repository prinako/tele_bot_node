import env from "../config/env.js";
import { currentTelegramUser } from "../auth/context.js";

const baseUrl = env.backendUrl.replace(/\/$/, "");

async function request(path, options = {}) {
  const response = await fetch(`${baseUrl}${path}`, {
    ...options,
    headers: {
      "Content-Type": "application/json",
      ...(options.headers || {}),
      Authorization: `Bearer ${env.botApiToken}`,
      ...(currentTelegramUser() && { "X-Telegram-User-Id": currentTelegramUser() }),
    },
  });

  const data = await response.json().catch(() => null);
  if (!response.ok) {
    const error = new Error(
      data?.error || `Backend request failed: ${response.status}`,
    );
    error.status = response.status;
    error.data = data;
    throw error;
  }

  return data;
}

export async function getCurrentUser() {
  return request("/api/auth/me");
}

async function upsertUser(user) {
  return request("/api/users/upsert", {
    method: "POST",
    body: JSON.stringify(user),
  });
}

async function upsertBotInstallation(data) {
  return request("/api/bot-installations/upsert", {
    method: "POST",
    body: JSON.stringify(data),
  });
}

async function upsertBotInstallationTopic(data) {
  return request("/api/bot-installations/topics/upsert", {
    method: "POST",
    body: JSON.stringify(data),
  });
}

async function upsertBotInstallationUser(data) {
  return request("/api/bot-installations/users/upsert", {
    method: "POST",
    body: JSON.stringify(data),
  });
}

async function getBotInstallations() {
  return request("/api/bot-installations");
}

async function getBotInstallationTopics(telegramChatId) {
  return request(`/api/bot-installations/${telegramChatId}/topics`);
}

async function getBotInstallationUsers(telegramChatId) {
  return request(`/api/bot-installations/${telegramChatId}/users`);
}

async function getBotInstallation(telegramChatId) {
  return request(`/api/bot-installations/${telegramChatId}`);
}

async function getUserBotInstallations(telegramUserId) {
  return request(`/api/users/${telegramUserId}/bot-installations`);
}

async function createAgendaPayment(data) {
  return request("/api/agenda", {
    method: "POST",
    body: JSON.stringify(data),
  });
}

async function getAllAgendaPayments() {
  return request("/api/agenda");
}

async function getAgendaPaymentsByUser(telegramId) {
  return request(`/api/agenda/user/${telegramId}`);
}

async function getAgendaPaymentById(id) {
  return request(`/api/agenda/${id}`);
}

async function updateAgendaPayment(id, data, telegramId = null) {
  const query = telegramId
    ? `?telegramId=${encodeURIComponent(telegramId)}`
    : "";
  return request(`/api/agenda/${id}${query}`, {
    method: "PATCH",
    body: JSON.stringify(data),
  });
}

async function deleteAgendaPayment(id) {
  return request(`/api/agenda/${id}`, { method: "DELETE" });
}

async function registerPix(data) {
  return request("/api/pix", {
    method: "POST",
    body: JSON.stringify(data),
  });
}

async function getUserPixBySenderBank(senderId, bank) {
  return request(
    `/api/pix?senderId=${encodeURIComponent(senderId)}&bank=${
      encodeURIComponent(bank)
    }`,
  );
}

async function getBanks() {
  return request("/api/banks");
}

async function updatePix(id, data) {
  return request(`/api/pix/${id}`, {
    method: "PATCH",
    body: JSON.stringify(data),
  });
}

async function getAgendaPaymentMembers(id) {
  return request(`/api/agenda/${id}/members`);
}

async function markAgendaPaymentMemberPaid(id, telegramId) {
  return request(`/api/agenda/${id}/members/${telegramId}/paid`, {
    method: "PATCH",
  });
}

// Reminder history (task 14): claim today's reminder before sending it.
// true = send it; false = already claimed (sent or being sent) today.
async function claimReminder(id, reminderDate, daysLeft) {
  const result = await request(`/api/agenda/${id}/reminders`, {
    method: "POST",
    body: JSON.stringify({ reminderDate, daysLeft }),
  });
  return result?.claimed === true;
}

// Undo a claim after a failed send so a later run can retry.
async function releaseReminder(id, reminderDate) {
  return request(`/api/agenda/${id}/reminders/${encodeURIComponent(reminderDate)}`, {
    method: "DELETE",
  });
}

// Sets several members' payment states atomically: all are saved or none are.
async function setAgendaPaymentMembers(id, payments) {
  return request(`/api/agenda/${id}/members`, {
    method: "PATCH",
    body: JSON.stringify({ payments }),
  });
}

async function markAgendaPaymentMemberUnpaid(id, telegramId) {
  return request(`/api/agenda/${id}/members/${telegramId}/unpaid`, {
    method: "PATCH",
  });
}

function insetAgendaPayment(data, next) {
  return createAgendaPayment(data)
    .then((agenda) => next(agenda))
    .catch((error) => {
      console.error("Operation failed", { code: error.code, status: error.status });
      next(false);
    });
}

async function getAllAgendaPaymentBySender(senderId) {
  // Errors propagate (task 6). Returning false here made /pagou and /whopaid
  // answer "no bills" during a backend failure; now the user guard replies
  // "Não foi possível concluir a operação agora." and logs the status.
  return getAgendaPaymentsByUser(senderId);
}

async function insetPix(data, next) {
  try {
    const pix = await registerPix(data);
    return next({ error: false, returnData: pix });
  } catch (error) {
    console.error("Operation failed", { code: error.code, status: error.status });
    return next({ error: true, returnData: error.data || error });
  }
}

export {
  createAgendaPayment,
  deleteAgendaPayment,
  getAgendaPaymentById,
  getAgendaPaymentMembers,
  getAgendaPaymentsByUser,
  getAllAgendaPaymentBySender,
  getAllAgendaPayments,
  getBanks,
  getBotInstallation,
  getBotInstallations,
  getBotInstallationTopics,
  getBotInstallationUsers,
  getUserPixBySenderBank,
  getUserBotInstallations,
  insetAgendaPayment,
  insetPix,
  claimReminder,
  releaseReminder,
  markAgendaPaymentMemberPaid,
  markAgendaPaymentMemberUnpaid,
  registerPix,
  setAgendaPaymentMembers,
  updateAgendaPayment,
  updatePix,
  upsertBotInstallation,
  upsertBotInstallationTopic,
  upsertBotInstallationUser,
  upsertUser,
};
