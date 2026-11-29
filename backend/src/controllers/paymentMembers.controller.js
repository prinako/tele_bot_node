import * as paymentMembersService from "../services/paymentMembers.service.js";

async function list(req, res, next) {
  try {
    const members = await paymentMembersService.getMembers(req.params.id);
    if (!members) {
      return res.status(404).json({ error: "Agenda payment not found" });
    }

    return res.json(members);
  } catch (error) {
    return next(error);
  }
}

async function paid(req, res, next) {
  try {
    const agenda = await paymentMembersService.markPaid(
      req.params.id,
      req.params.telegramId,
    );
    if (!agenda) {
      return res.status(404).json({ error: "Agenda payment member not found" });
    }

    return res.json(agenda);
  } catch (error) {
    return next(error);
  }
}

async function unpaid(req, res, next) {
  try {
    const agenda = await paymentMembersService.markUnpaid(
      req.params.id,
      req.params.telegramId,
    );
    if (!agenda) {
      return res.status(404).json({ error: "Agenda payment member not found" });
    }

    return res.json(agenda);
  } catch (error) {
    return next(error);
  }
}

// PATCH /api/agenda/:id/members  body: { payments: [{ telegramId, isPaid }] }
// Applies all payment states atomically (task 4).
async function updatePayments(req, res, next) {
  try {
    const agenda = await paymentMembersService.setPayments(req.params.id, req.body?.payments);
    if (!agenda) {
      return res.status(404).json({ error: "Agenda payment not found" });
    }

    return res.json(agenda);
  } catch (error) {
    // Expected client errors keep their reason (like the agenda PATCH does);
    // anything else goes to the sanitized 500 handler.
    if (["INVALID_PAYMENTS", "NOT_RESPONSIBLE"].includes(error.code)) {
      return res.status(error.status).json({ error: error.message });
    }
    return next(error);
  }
}

export { list, paid, unpaid, updatePayments };
