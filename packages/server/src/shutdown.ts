import type { Server, ServerResponse } from 'node:http';
import { setImmediate as afterPoll } from 'node:timers/promises';

/** How long a stopping server waits for its open requests before it ends their connections. */
export const SHUTDOWN_GRACE_MS = 30_000;
/** How long it then waits for work that began after an answer (a mail being sent). */
export const AFTER_ANSWER_GRACE_MS = 10_000;

/** How often a stopping server looks for idle connections to close. */
const SWEEP_MS = 100;
/** The longest turn of the event loop after which idle connections may be closed (`closeIdle`). */
const QUIET_TURN_MS = 5;
/** After this many sweeps that met a longer turn (two seconds) any turn will do. */
const MAX_BUSY_TURNS = 20;
/** Node's default length of the queue of connections that wait to be accepted (`listen`). */
const BACKLOG = 511;

/** Per open connection of a server its answers that have not left the process, oldest first. */
interface Answers {
  open: Map<ServerResponse['req']['socket'], Set<ServerResponse>>;
  stopping: boolean;
}
const tracked = new WeakMap<Server, Answers>();

/**
 * Has the connection closed with the newest of its answers. Never with an earlier one: a client
 * may send several requests before it reads (pipelining), and the answers after it would be lost.
 */
function closeWithNewest(answers: Set<ServerResponse>): void {
  const newest = [...answers].at(-1);
  for (const res of answers) {
    if (res.headersSent) continue;
    if (res === newest) res.setHeader('connection', 'close');
    else res.removeHeader('connection');
  }
}

/**
 * Notes every answer of `server` until its last byte is with the kernel or its connection is
 * gone, so that `shutdown` knows the ones begun before it. Call it before the server takes
 * requests; `stopOnSignals` does.
 */
export function trackAnswers(server: Server): Answers {
  const known = tracked.get(server);
  if (known) return known;
  const state: Answers = { open: new Map(), stopping: false };
  tracked.set(server, state);
  server.prependListener('request', ({ socket }, res) => {
    let answers = state.open.get(socket);
    if (!answers) {
      answers = new Set();
      state.open.set(socket, answers);
      // An answer that waits behind another never says `close` when the client goes away.
      socket.once('close', () => state.open.delete(socket));
    }
    const own = answers;
    own.add(res);
    res.once('close', () => own.delete(res));
    if (state.stopping) closeWithNewest(own);
  });
  return state;
}

/**
 * Stops a server without failing a request (`pnpm rehearse:upgrade` counts them): from the call
 * on no new connection is taken, every request that arrived is answered, a kept-alive connection
 * is closed with its next answer or once it is idle, and only then does the promise resolve. The
 * database pools stay open until the last answer has left; the process exit closes them. After
 * `graceMs` the remaining connections are ended. `lastWork` then resolves when the work kept back
 * until its answer had left is done (the client API gives `afterAnswerDone` of `@erp/server/auth`;
 * the portal has none and must not hold the sign-in library); it is waited for at most
 * `AFTER_ANSWER_GRACE_MS`.
 *
 * Node calls a connection idle when it has read no request on it: one that waits unread in the
 * kernel does not count, and closing the connection then resets it. `server.close()` calls
 * `server.closeIdleConnections()` itself, at once, so that method does nothing during the call:
 * the listener closes, and idle connections are closed by `closeIdle` alone.
 *
 * What remains is HTTP's own race (RFC 9112 section 9.3.1): a client may send on an idle
 * connection in the moment the server closes it, or send one more request on a connection whose
 * answer already said `connection: close`. Neither is read, so the client or the proxy may send
 * it again.
 *
 * Without `trackAnswers` from the start (`stopOnSignals` calls it) the answers begun before this
 * call are not known: a finished one that a slow client is still reading can then be cut.
 */
export function shutdown(
  server: Server,
  graceMs = SHUTDOWN_GRACE_MS,
  lastWork: () => Promise<void> = async () => {},
): Promise<void> {
  const state = trackAnswers(server);
  state.stopping = true;
  for (const answers of state.open.values()) closeWithNewest(answers);
  let busyTurns = 0;

  /**
   * Closes the idle connections right after the event loop has read all that had arrived. Between
   * two `setImmediate` callbacks the loop polls exactly once and reads every readable connection;
   * a request read there makes its connection busy. Only what arrives after that look can be
   * missed, so a turn that took long is not used, unless there was no other for a while. While an
   * answer is open the process cannot end and nothing is closed: Node also calls a connection
   * idle whose finished answer is still being sent to a slow client, and would cut it.
   */
  const closeIdle = async () => {
    await afterPoll();
    const from = performance.now();
    await afterPoll();
    const quiet = performance.now() - from <= QUIET_TURN_MS;
    for (const answers of state.open.values()) if (answers.size > 0) return;
    if (quiet || ++busyTurns > MAX_BUSY_TURNS) server.closeIdleConnections();
  };

  return new Promise((resolve) => {
    const idle = setInterval(() => void closeIdle(), SWEEP_MS);
    const hard = setTimeout(() => server.closeAllConnections(), graceMs);
    hard.unref();
    server.closeIdleConnections = () => {};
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
    // The method of the class again.
    delete (server as Partial<Server>).closeIdleConnections;
  });
}

/**
 * Accepts the connections that already wait in the kernel's queue: closing the listener resets
 * them. The loop accepts one per turn, in the order they came, so the queue is empty after a turn
 * that brought none, and after `BACKLOG` + 1 turns at most all that waited at the call are in.
 * Connections that come after the signal faster than one per turn are reset when the listener
 * closes, as with any listener.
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

/**
 * Stops the server on SIGTERM or SIGINT (`shutdown`, which waits for `lastWork`), then ends the
 * process with code 0.
 */
export function stopOnSignals(server: Server, lastWork?: () => Promise<void>): void {
  trackAnswers(server);
  for (const signal of ['SIGTERM', 'SIGINT'] as const) {
    process.once(signal, () => {
      void acceptWaiting(server)
        .then(() => shutdown(server, SHUTDOWN_GRACE_MS, lastWork))
        .then(() => process.exit(0));
    });
  }
}
