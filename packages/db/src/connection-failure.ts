// Which errors of the database driver mean "the database refused or lost the connection", the
// answer `SERVICE_UNAVAILABLE` of both APIs (docs/design/part-31.md 2.10): during a planned switch
// and in the minutes of a disaster the database refuses the API's connections, and a client may
// try again shortly. One classifier for both servers.
//
// Mapped: a socket error of Node (`ECONNREFUSED`, `ECONNRESET`, `ETIMEDOUT`, with its `syscall`;
// `EHOSTUNREACH` and `ENETUNREACH` of a `connect`), the `AggregateError` Node gives for a host name
// with several addresses when every one of them failed to connect (finding TS7C-F7),
// and the driver's own `CONNECT_TIMEOUT`; the SQLSTATEs `57P01` (terminated by the administrator)
// and `57P03` (cannot connect now); `42501` and `28000` only with severity `FATAL`, which the
// server gives them while a connection is being opened (a privilege missing for a statement is an
// `ERROR` and stays an internal error); and this package's own `NoAnswerError` and `PlatformTimeout`,
// a database that took too long to answer. Never mapped: any error the transaction helpers marked as
// raised inside a transaction that had started (`markInTransaction`), so a write that may be half
// done or committed is never presented as "try again later". Only the error itself is looked at,
// never its `cause`: an error a caller wrapped is not this classifier's to judge.
//
// The same codes tell tenant-db.ts when to read a sealed credential again (TS7CS09a):
// `failedToConnect`, `connectionLost`, `refusedConnect`, `poolEnded`. When a read on the reporting
// copy runs once more on the database itself is decided by a list of its own (`rerunCause`, TS9A).

/** Socket errors of Node: the connection was refused, reset or timed out. */
const SOCKET_CODES: ReadonlySet<string> = new Set(['ECONNREFUSED', 'ECONNRESET', 'ETIMEDOUT']);
/** Socket errors of Node that mean "no way to this address", only of a `connect`. */
const UNREACHABLE_CODES: ReadonlySet<string> = new Set(['EHOSTUNREACH', 'ENETUNREACH']);
/** The driver's own code for a connection not opened within `connect_timeout`. */
const DRIVER_CONNECT_TIMEOUT = 'CONNECT_TIMEOUT';
/** The driver's own codes for an open connection that ended. */
const DRIVER_CLOSED: ReadonlySet<string> = new Set(['CONNECTION_CLOSED', 'CONNECTION_DESTROYED']);
/** The driver's own code for a pool that was ended before it took the query: it was never sent. */
const DRIVER_POOL_ENDED = 'CONNECTION_ENDED';
/** SQLSTATE of a server that takes no connections now (it starts, stops or recovers). */
const CANNOT_CONNECT_NOW = '57P03';
/** SQLSTATE of a missing privilege: with severity `FATAL`, that of `CONNECT`. */
const NO_PRIVILEGE = '42501';
/** The errors of this package for a database that did not answer in time. */
const NO_ANSWER_CODES: ReadonlySet<string> = new Set(['NO_ANSWER', 'PLATFORM_TIMEOUT']);
/** SQLSTATEs of a server that ends or refuses connections, whatever their severity. */
const SERVER_CODES: ReadonlySet<string> = new Set(['57P01', CANNOT_CONNECT_NOW]);
/** SQLSTATEs that mean a refused connection only while connecting (severity `FATAL`). */
const CONNECT_CODES: ReadonlySet<string> = new Set([NO_PRIVILEGE, '28000']);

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

/** Whether `error` carries the mark of `markInTransaction`. */
export function raisedInTransaction(error: unknown): boolean {
  return isObject(error) && markedErrors().has(error);
}

/**
 * An error of its own for one of several callers that wait for the same promise (finding
 * TS7C-F2): the same class, message, stack and properties (`code`, `severity`, `syscall`), and the
 * mark of `markInTransaction` when `error` carries it, but another object, so a later mark or a
 * change of one caller's never reaches another's. A value that is no `Error` is returned as it is.
 */
export function ownError(error: unknown): unknown {
  if (!(error instanceof Error)) return error;
  const { stack, ...properties } = Object.getOwnPropertyDescriptors(error);
  const own = new Error(error.message);
  Object.setPrototypeOf(own, Object.getPrototypeOf(error));
  Object.defineProperties(own, properties);
  Object.defineProperty(own, 'stack', {
    value: error.stack,
    writable: true,
    configurable: true,
    enumerable: false,
  });
  if (raisedInTransaction(error)) markInTransaction(own);
  return own;
}

interface Failure {
  code?: unknown;
  syscall?: unknown;
  severity?: unknown;
}

/** Whether `error` is Node's error of one address that could not be connected to. */
function socketConnectFailed(error: unknown): boolean {
  if (!(error instanceof Error)) return false;
  const { code, syscall } = error as Error & Failure;
  if (typeof code !== 'string' || syscall !== 'connect') return false;
  return SOCKET_CODES.has(code) || UNREACHABLE_CODES.has(code);
}

/** Whether `error` is Node's error of a host name whose addresses all failed to connect. */
function everyAddressFailed(error: Error): boolean {
  return (
    error instanceof AggregateError &&
    error.errors.length > 0 &&
    error.errors.every(socketConnectFailed)
  );
}

/**
 * Whether `error` says that no connection could be opened because the server did not answer or
 * takes none now: whatever waited for the connection was never sent. False for an error raised
 * inside a started transaction, and for a connection that broke after it was open.
 */
export function failedToConnect(error: unknown): boolean {
  if (!(error instanceof Error) || raisedInTransaction(error)) return false;
  const { code, severity } = error as Error & Failure;
  if (code === DRIVER_CONNECT_TIMEOUT) return true;
  if (code === CANNOT_CONNECT_NOW) return severity === 'FATAL';
  return socketConnectFailed(error) || (typeof code === 'string' && everyAddressFailed(error));
}

/**
 * Whether `error` says that a connection broke, or was ended by the server. It may have carried a
 * statement, so a caller repeats something after it only where it had sent nothing but `begin`.
 * An `ECONNRESET` counts without a `syscall` too: Node gives it none when the other side hangs up
 * during the TLS handshake, which every hosted database has.
 */
export function connectionLost(error: unknown): boolean {
  if (!(error instanceof Error) || raisedInTransaction(error)) return false;
  const { code, syscall, severity } = error as Error & Failure;
  if (typeof code !== 'string') return false;
  if (code === 'ECONNRESET') return true;
  if (SOCKET_CODES.has(code)) return typeof syscall === 'string';
  return DRIVER_CLOSED.has(code) || (SERVER_CODES.has(code) && typeof severity === 'string');
}

/** Whether `error` is the refusal of `CONNECT` (a fenced database): `42501`, severity `FATAL`. */
export function refusedConnect(error: unknown): boolean {
  if (!(error instanceof Error) || raisedInTransaction(error)) return false;
  const { code, severity } = error as Error & Failure;
  return code === NO_PRIVILEGE && severity === 'FATAL';
}

/** Whether `error` says that the pool had been ended before it took the query: it was never sent. */
export function poolEnded(error: unknown): boolean {
  if (!(error instanceof Error) || raisedInTransaction(error)) return false;
  return (error as Error & Failure).code === DRIVER_POOL_ENDED;
}

/**
 * Whether `error` is a connection failure of the database (design part 31, 2.10) that the APIs
 * answer with `SERVICE_UNAVAILABLE`: see the head of this file. False for everything else, and for
 * any error raised inside a transaction that had started.
 */
export function isDbUnavailable(error: unknown): boolean {
  if (!(error instanceof Error) || raisedInTransaction(error)) return false;
  const { code, syscall, severity } = error as Error & Failure;
  if (typeof code !== 'string') return false;
  if (error instanceof AggregateError) return everyAddressFailed(error);
  if (SOCKET_CODES.has(code)) return typeof syscall === 'string';
  if (UNREACHABLE_CODES.has(code)) return syscall === 'connect';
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
