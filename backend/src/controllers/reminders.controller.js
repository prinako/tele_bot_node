import * as remindersService from "../services/reminders.service.js";

// POST /api/agenda/:id/reminders  body: { reminderDate: "YYYY-MM-DD", daysLeft }
// 201 { claimed: true }  -> the caller should send this reminder
// 200 { claimed: false } -> already claimed today; do not send
async function claim(req, res, next) {
  try {
    const claimed = await remindersService.claim(req.params.id, req.body);
    if (claimed === null) return res.status(404).json({ error: "Agenda payment not found" });
    return res.status(claimed ? 201 : 200).json({ claimed });
  } catch (error) {
    if (error.code === "INVALID_INPUT") return res.status(400).json({ error: error.message });
    return next(error);
  }
}

// DELETE /api/agenda/:id/reminders/:reminderDate -> 204 (also when nothing was claimed)
async function release(req, res, next) {
  try {
    await remindersService.release(req.params.id, req.params.reminderDate);
    return res.status(204).end();
  } catch (error) {
    if (error.code === "INVALID_INPUT") return res.status(400).json({ error: error.message });
    return next(error);
  }
}

export { claim, release };
