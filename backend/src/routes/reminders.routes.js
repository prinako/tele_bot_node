import { Router } from "express";
import { claim, release } from "../controllers/reminders.controller.js";

// Used by the bot's daily reminder scheduler (task 14). Authorization allows
// them for the scheduler (service credential without a delegated user) and
// browser admins only; see security/authorize.js.
const router = Router();

router.post("/api/agenda/:id/reminders", claim);
router.delete("/api/agenda/:id/reminders/:reminderDate", release);

export default router;
