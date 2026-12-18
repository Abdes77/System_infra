import type { Server } from 'node:http';

/** How long a stopping server waits for its open requests before it ends their connections. */
export const SHUTDOWN_GRACE_MS = 30_000;

/**
 * Stops a server without failing a request (`pnpm rehearse:upgrade` counts them): no new
 * connection is taken, every request that arrived is answered, a kept-alive connection is closed
 * once it is idle, and only then does the process end. The database pools stay open until the
 * last answer has left; the process exit closes them. After `graceMs` the remaining connections
 * are ended.
 */
export function shutdown(server: Server, graceMs = SHUTDOWN_GRACE_MS): Promise<void> {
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
      resolve();
    });
    server.closeIdleConnections();
  });
}
