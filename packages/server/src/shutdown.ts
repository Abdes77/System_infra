import type { Server, ServerResponse } from 'node:http';
import { setImmediate as afterPoll } from 'node:timers/promises';

/** How long a stopping server waits for its open requests before it ends their connections. */
export const SHUTDOWN_GRACE_MS = 30_000;

/** How often a stopping server looks for idle connections to close. */
const SWEEP_MS = 100;
/** The longest turn of the event loop after which idle connections may be closed (`closeIdle`). */
const QUIET_TURN_MS = 5;
/** Node's default length of the queue of connections that wait to be accepted (`listen`). */
const BACKLOG = 511;

/** The answers of a server that have not left the process yet. */
const answers = new WeakMap<Server, Set<ServerResponse>>();

/**
 * Notes every answer of `server` until its last byte is with the kernel, so that `shutdown` knows
 * the ones begun before it. Call it before the server takes requests; `stopOnSignals` does.
 */
export function trackAnswers(server: Server): Set<ServerResponse> {
  const known = answers.get(server);
  if (known) return known;
  const open = new Set<ServerResponse>();
  answers.set(server, open);
  server.prependListener('request', (_req, res) => {
    open.add(res);
    res.once('close', () => open.delete(res));
  });
  return open;
}

/**
 * Stops a server without failing a request (`pnpm rehearse:upgrade` counts them): from the call
 * on no new connection is taken, every request that arrived is answered, a kept-alive connection
 * is closed with its next answer or once it is idle, and only then does the promise resolve. The
 * database pools stay open until the last answer has left; the process exit closes them. After
 * `graceMs` the remaining connections are ended.
 *
 * Node calls a connection idle when it has read no request on it: one that waits unread in the
 * kernel does not count, and closing the connection then resets it. `server.close()` calls
 * `server.closeIdleConnections()` itself, at once, so that method does nothing during the call:
 * the listener closes, and idle connections are closed by `closeIdle` alone.
 *
 * What remains is HTTP's own race (RFC 9112 section 9.3.1): a client may send on an idle
 * connection in the moment the server closes it. That request was never read, so the client or
 * the proxy may send it again.
 */
export function shutdown(server: Server, graceMs = SHUTDOWN_GRACE_MS): Promise<void> {
  const open = trackAnswers(server);
  // A connection whose answer has not begun is closed with it instead of kept alive.
  const last = (res: ServerResponse) => {
    if (!res.headersSent) res.setHeader('connection', 'close');
  };
  for (const res of open) last(res);
  server.prependListener('request', (_req, res) => last(res));

  /**
   * Closes the idle connections right after the event loop has read all that had arrived. Between
   * two `setImmediate` callbacks the loop polls exactly once and reads every readable connection;
   * a request read there makes its connection busy. Only what arrives after that look can be
   * missed, so a turn that took long is not used. While an answer is open the process cannot end
   * and nothing is closed: Node also calls a connection idle whose finished answer is still being
   * sent to a slow client, and would cut it.
   */
  const closeIdle = async () => {
    await afterPoll();
    const from = performance.now();
    await afterPoll();
    if (open.size === 0 && performance.now() - from <= QUIET_TURN_MS) server.closeIdleConnections();
  };

  return new Promise((resolve) => {
    const idle = setInterval(() => void closeIdle(), SWEEP_MS);
    const hard = setTimeout(() => server.closeAllConnections(), graceMs);
    hard.unref();
    server.closeIdleConnections = () => {};
    server.close(() => {
      clearInterval(idle);
      clearTimeout(hard);
      resolve();
    });
    // The method of the class again.
    delete (server as Partial<Server>).closeIdleConnections;
  });
}

/**
 * Accepts the connections that already wait in the kernel's queue: closing the listener resets
 * them. The loop accepts one per turn, in the order they came, so the queue is empty after a turn
 * that brought none, and after `BACKLOG` + 1 turns at most all that waited at the call are in.
 */
async function acceptWaiting(server: Server): Promise<void> {
  let came = true;
  const note = () => {
    came = true;
  };
  server.on('connection', note);
  await afterPoll();
  for (let turn = 0; came && turn <= BACKLOG; turn++) {
    came = false;
    await afterPoll();
  }
  server.off('connection', note);
}

/** Stops the server on SIGTERM or SIGINT (`shutdown`), then ends the process with code 0. */
export function stopOnSignals(server: Server): void {
  trackAnswers(server);
  for (const signal of ['SIGTERM', 'SIGINT'] as const) {
    process.once(signal, () => {
      void acceptWaiting(server)
        .then(() => shutdown(server))
        .then(() => process.exit(0));
    });
  }
}
