import app from "./app.js";
import env from "./config/env.js";
import { closeDB } from "./db/postgres.js";
import { applySchema } from "./db/schema.js";
import { installShutdown } from "./shutdown.js";

import { validateSecurityConfig } from "./security/auth.js";

async function start() {
  validateSecurityConfig(env);
  await applySchema();

  const server = app.listen(env.port, () => {
    console.log(`Backend listening on port ${env.port}`);
  });
  // Node is PID 1 in the container: handle SIGTERM/SIGINT ourselves (see shutdown.js).
  installShutdown(server, { closeDB });
}

start().catch((error) => {
  console.error("Failed to start backend:", { message: error.message, code: error.code });
  process.exit(1);
});
