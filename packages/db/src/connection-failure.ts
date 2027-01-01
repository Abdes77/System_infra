// Which errors of the database driver mean "the database refused or lost the connection", the
// answer `SERVICE_UNAVAILABLE` of both APIs (docs/design/part-31.md 2.10): during a planned switch
// and in the minutes of a disaster the database refuses the API's connections, and a client may
// try again shortly. One classifier for both servers.
//
// Mapped: a socket error of Node (`ECONNREFUSED`, `ECONNRESET`, `ETIMEDOUT`, with its `syscall`)
// and the driver's own `CONNECT_TIMEOUT`; the SQLSTATEs `57P01` (terminated by the administrator)
// and `57P03` (cannot connect now); `42501` and `28000` only with severity `FATAL`, which the
// server gives them while a connection is being opened (a privilege missing for a statement is an
// `ERROR` and stays an internal error); and this package's own `NoAnswerError` and `PlatformTimeout`,
// a database that took too long to answer. Never mapped: any error the transaction helpers marked as
// raised inside a transaction that had started (`markInTransaction`), so a write that may be half
// done or committed is never presented as "try again later"; but for a transaction whose caller knows that
// nothing of it stands and that it did nothing else (`markUndone`). Only the error itself is looked at,
// never its `cause`: an error a caller wrapped is not this classifier's to judge.

/** Socket errors of Node: the connection was refused, reset or timed out. */
const SOCKET_CODES: ReadonlySet<string> = new Set(['ECONNREFUSED', 'ECONNRESET', 'ETIMEDOUT']);
/** The driver's own code for a connection not opened within `connect_timeout`. */
const DRIVER_CONNECT_TIMEOUT = 'CONNECT_TIMEOUT';
/** The errors of this package for a database that did not answer in time. */
const NO_ANSWER_CODES: ReadonlySet<string> = new Set(['NO_ANSWER', 'PLATFORM_TIMEOUT']);
/** SQLSTATEs of a server that ends or refuses connections, whatever their severity. */
const SERVER_CODES: ReadonlySet<string> = new Set(['57P01', '57P03']);
/** SQLSTATEs that mean a refused connection only while connecting (severity `FATAL`). */
const CONNECT_CODES: ReadonlySet<string> = new Set(['42501', '28000']);

/**
 * The errors raised once `begin` had succeeded. Kept beside the errors and never as a property of
 * them: when a connection cannot be opened the driver hands later callers copies of the one error it
 * kept, with all its properties, so a property set for one caller's transaction would mark the
 * failures of every other caller until the pool's next attempt. The set lives on `globalThis` under
 * a registered symbol, so the copy of this package an online step loads (tenancy.md §8) marks and
 * reads the same one.
 */
const IN_TRANSACTION = Symbol.for('erp.db.inStartedTransaction');
function markedErrors(): WeakSet<object> {
  const holder = globalThis as { [IN_TRANSACTION]?: WeakSet<object> };
  holder[IN_TRANSACTION] ??= new WeakSet<object>();
  return holder[IN_TRANSACTION];
}

const isObject = (value: unknown): value is object =>
  value !== null && (typeof value === 'object' || typeof value === 'function');

/**
 * Marks `error` as raised inside a transaction that had started: `isDbUnavailable` answers
 * false for it from then on. The transaction helpers call it; a value that is not an object is left
 * as it is.
 */
export function markInTransaction(error: unknown): void {
  if (isObject(error)) markedErrors().add(error);
}

/**
 * Takes the mark of `markInTransaction` away again. Only for who ran the whole transaction as one write, and
 * only when `error` came before its commit began: the database has undone all of it then, as it would a single
 * statement, and asking again is right.
 */
export function markUndone(error: unknown): void {
  if (isObject(error)) markedErrors().delete(error);
}

/** Whether `error` carries the mark of `markInTransaction`. */
export function raisedInTransaction(error: unknown): boolean {
  return isObject(error) && markedErrors().has(error);
}

/**
 * Whether `error` is a connection failure of the database (design part 31, 2.10) that the APIs
 * answer with `SERVICE_UNAVAILABLE`: see the head of this file. False for everything else, and for
 * any error raised inside a transaction that had started.
 */
export function isDbUnavailable(error: unknown): boolean {
  if (!(error instanceof Error) || raisedInTransaction(error)) return false;
  const { code, syscall, severity } = error as Error & {
    code?: unknown;
    syscall?: unknown;
    severity?: unknown;
  };
  if (typeof code !== 'string') return false;
  if (SOCKET_CODES.has(code)) return typeof syscall === 'string';
  if (code === DRIVER_CONNECT_TIMEOUT || NO_ANSWER_CODES.has(code)) return true;
  // A SQLSTATE comes from the server, always with a severity.
  if (typeof severity !== 'string') return false;
  if (SERVER_CODES.has(code)) return true;
  return CONNECT_CODES.has(code) && severity === 'FATAL';
}

/** The errors of a write that ended while it waited for the tenant's locks (`markHeldUp`). */
const HELD_UP = Symbol.for('erp.db.writeHeldUp');
function heldUpErrors(): WeakSet<object> {
  const holder = globalThis as { [HELD_UP]?: WeakSet<object> };
  holder[HELD_UP] ??= new WeakSet<object>();
  return holder[HELD_UP];
}

/** Marks `error` as the end of a write that waited too long for the locks before its first work. */
export function markHeldUp(error: unknown): void {
  if (isObject(error)) heldUpErrors().add(error);
}

/**
 * Whether `error` ended a write of an app role that ran out of time waiting for the tenant's locks
 * (its records lock or the hosting lock: the swap of a tenant restore, the records' move). Nothing
 * of that change had run. A request that had saved another change before it is no different from one
 * refused by the cap on database work (`TenantBusyError`).
 */
export function isWriteHeldUp(error: unknown): boolean {
  return isObject(error) && heldUpErrors().has(error);
}
