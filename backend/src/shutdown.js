// Graceful shutdown on SIGTERM/SIGINT.
// Why (task 5, docs/codebase-analysis-tasks.md): the image now starts with
// `node src/server.js`, so Node is PID 1 in the container. Linux applies no
// default action to SIGTERM for PID 1, so without a handler `docker stop`
// would wait its full grace period (10 s) and then SIGKILL the backend.
// Previously `npm start` was PID 1 and forwarded the signal to a non-PID-1
// Node, which exited immediately but without draining requests.

// Stop waiting for in-flight requests after this long; stays below Docker's
// default 10 s grace period so the process exits on its own.
export const DEFAULT_GRACE_MS = 5000;

/**
 * @param {import("node:http").Server} server - The listening HTTP server.
 * @param {{ signals?: NodeJS.EventEmitter, closeDB: () => Promise<void>, graceMs?: number,
 *   onStopped?: (error?: Error) => void }} options
 * @return {() => Promise<void>} stop() - the same shutdown, callable directly.
 */
export function installShutdown(server, {
  signals = process,
  closeDB,
  graceMs = DEFAULT_GRACE_MS,
  onStopped = (error) => { process.exitCode = error ? 1 : 0; },
} = {}) {
  let stopping;
  function stop() {
    // A second signal while stopping must not start a second shutdown.
    stopping ??= (async () => {
      signals.off("SIGTERM", stop);
      signals.off("SIGINT", stop);
      try {
        // Stop accepting connections; resolves once open requests finish.
        await new Promise((resolve, reject) => {
          // server.close() drops only connections idle *at that moment*. A
          // keep-alive connection busy with a request becomes idle once its
          // response is sent, and would otherwise hold shutdown open until its
          // keep-alive timeout; so keep closing idle connections while waiting.
          const idle = setInterval(() => server.closeIdleConnections(), 100);
          const timer = setTimeout(() => server.closeAllConnections(), graceMs);
          idle.unref();
          timer.unref();
          server.close((error) => {
            clearInterval(idle);
            clearTimeout(timer);
            return error ? reject(error) : resolve();
          });
        });
        // Only after HTTP is closed: no request can still need the pool.
        await closeDB();
        onStopped();
      } catch (error) {
        console.error("Backend shutdown failed", { name: error.name, code: error.code });
        onStopped(error);
      }
    })();
    return stopping;
  }
  signals.on("SIGTERM", stop);
  signals.on("SIGINT", stop);
  return stop;
}
