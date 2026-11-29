import SchedulesEveryday from "./schedules/schedules_everyday.js";
import { logBotError } from "./integration.js";

// Own signals and error logging rather than run(), whose fatal log includes raw errors.
export async function runBot({ bot, client, flows }, {
  signals = process,
  createSchedule = transport => new SchedulesEveryday(transport),
} = {}) {
  let stopping = false;
  let scheduler;
  const stop = () => { stopping = true; bot.stop(); };
  // Register lifecycle only at explicit startup. handleUpdate() in tests has no timers.
  const resources = Object.assign(async (_ctx, next) => next(), {
    init() {
      if (stopping) return;
      scheduler = createSchedule(client);
      // Task 14: send today's missed reminders if starting after 09:00 Belem.
      // The run is tracked by the scheduler, so close() still waits for it.
      scheduler.startCatchUp?.();
    },
    // The scheduler owns its own shutdown: it stops future runs *and* waits for a
    // reminder run already in progress, so the SDK closes only after sends finish.
    async close() { await scheduler?.close(); },
  });
  bot.use(resources);
  signals.on("SIGINT", stop);
  signals.on("SIGTERM", stop);
  try {
    await bot.startPolling(undefined, {
      onError: error => logBotError("Telegram polling retry", error),
    });
    if (!stopping) throw new Error("Telegram polling stopped unexpectedly");
  } finally {
    signals.off("SIGINT", stop);
    signals.off("SIGTERM", stop);
    try { await bot.close(); }
    finally { flows.dispose(); }
  }
}
