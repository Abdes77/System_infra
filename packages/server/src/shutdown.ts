import type { Server } from 'node:http';

/** How long a stopping server waits for its open requests before it ends their connections. */
export const SHUTDOWN_GRACE_MS = 30_000;
/** How long it then waits for work that began after an answer (a mail being sent). */
export const AFTER_ANSWER_GRACE_MS = 10_000;

/**
 * Stops a server without failing a request (`pnpm rehearse:upgrade` counts them): no new
 * connection is taken, every request that arrived is answered, a kept-alive connection is closed
 * once it is idle, and only then does the process end. The database pools stay open until the
 * last answer has left; the process exit closes them. After `graceMs` the remaining connections
 * are ended. `lastWork` then resolves when the work kept back until its answer had left is done
 * (the client API gives `afterAnswerDone` of `@erp/server/auth`; the portal has none and must not
 * hold the sign-in library); it is waited for at most `AFTER_ANSWER_GRACE_MS`.
 */
export function shutdown(
  server: Server,
  graceMs = SHUTDOWN_GRACE_MS,
  lastWork: () => Promise<void> = async () => {},
): Promise<void> {
  return new Promise((resolve) => {
    // A connection that ends a request after this point is closed instead of kept alive.
    server.on('request', (_req, res) => {
      if (!res.headersSent) res.setHeader('connection', 'close');
    });
    const idle = setInterval(() => server.closeIdleConnections(), 100);
    const hard = setTimeout(() => server.closeAllConnections(), graceMs);
    hard.unref();
    server.close(() => {
      clearInterval(idle);
      clearTimeout(hard);
      const enough = setTimeout(resolve, AFTER_ANSWER_GRACE_MS);
      const done = () => {
        clearTimeout(enough);
        resolve();
      };
      void lastWork().then(done, done);
    });
    server.closeIdleConnections();
  });
}
