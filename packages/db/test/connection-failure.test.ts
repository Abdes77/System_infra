// The classifier of connection failures (design part 31, 2.10): what the APIs answer with
// `SERVICE_UNAVAILABLE`, and what stays an internal error. Errors shaped as the driver gives them
// (`postgres`: Node's socket errors, `PostgresError` with `code` and `severity`); the request-path
// tests of both servers produce the real ones.
import { createServer } from 'node:net';
import postgres from 'postgres';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { markInTransaction, raisedInTransaction } from '../src/connection-failure.ts';
import { PlatformTimeout } from '../src/contract.ts';
import { authDb, isDbUnavailable, markUndone } from '../src/index.ts';
import { NoAnswerError } from '../src/no-answer.ts';
import { dbUrlEnv } from '../src/testing.ts';

afterEach(() => {
  vi.unstubAllEnvs();
});

/** A socket error as Node raises it. */
const socketError = (code: string, syscall = 'connect'): Error =>
  Object.assign(new Error(`${syscall} ${code} 127.0.0.1:5432`), { code, errno: -1, syscall });

/** A server error as the driver raises it. */
const serverError = (code: string, severity: 'FATAL' | 'ERROR'): Error =>
  Object.assign(new Error('refused'), { name: 'PostgresError', code, severity });

describe('isDbUnavailable', () => {
  it('maps the socket errors of a refused, reset or timed-out connection', () => {
    expect(isDbUnavailable(socketError('ECONNREFUSED'))).toBe(true);
    expect(isDbUnavailable(socketError('ECONNRESET', 'read'))).toBe(true);
    expect(isDbUnavailable(socketError('ETIMEDOUT'))).toBe(true);
    // The driver's own connect timeout.
    expect(isDbUnavailable(Object.assign(new Error('x'), { code: 'CONNECT_TIMEOUT' }))).toBe(true);
  });

  it('maps a database that did not answer in time, unless a transaction had started', () => {
    for (const error of [new NoAnswerError(3_000), new PlatformTimeout(300)]) {
      expect(isDbUnavailable(error), error.name).toBe(true);
      markInTransaction(error);
      expect(isDbUnavailable(error), error.name).toBe(false);
    }
  });

  it('maps 57P01 and 57P03, and 42501 and 28000 only while connecting (FATAL)', () => {
    expect(isDbUnavailable(serverError('57P01', 'FATAL'))).toBe(true);
    expect(isDbUnavailable(serverError('57P03', 'FATAL'))).toBe(true);
    expect(isDbUnavailable(serverError('42501', 'FATAL'))).toBe(true);
    expect(isDbUnavailable(serverError('28000', 'FATAL'))).toBe(true);
    // A privilege missing for a statement is an ERROR: never "try again".
    expect(isDbUnavailable(serverError('42501', 'ERROR'))).toBe(false);
    expect(isDbUnavailable(serverError('28000', 'ERROR'))).toBe(false);
  });

  it('maps nothing else', () => {
    for (const code of ['57014', '40001', '23505', '3D000', '53300', 'QUEUE_TIMEOUT', 'EPIPE']) {
      expect(isDbUnavailable(serverError(code, 'FATAL')), code).toBe(false);
      expect(isDbUnavailable(socketError(code)), code).toBe(false);
    }
    // A socket code without a syscall is no socket error; a SQLSTATE without severity no server's.
    expect(isDbUnavailable(Object.assign(new Error('x'), { code: 'ECONNREFUSED' }))).toBe(false);
    expect(isDbUnavailable(Object.assign(new Error('x'), { code: '57P01' }))).toBe(false);
    // Not an error, or a wrapped one: the cause is not looked at.
    expect(isDbUnavailable({ code: 'ECONNREFUSED', syscall: 'connect' })).toBe(false);
    expect(isDbUnavailable('ECONNREFUSED')).toBe(false);
    expect(isDbUnavailable(null)).toBe(false);
    expect(isDbUnavailable(new Error('fetch failed', { cause: socketError('ECONNRESET') }))).toBe(
      false,
    );
  });

  it('maps no error raised inside a transaction that had started', () => {
    for (const error of [
      socketError('ECONNRESET', 'read'),
      serverError('57P01', 'FATAL'),
      serverError('42501', 'FATAL'),
    ]) {
      expect(isDbUnavailable(error)).toBe(true);
      markInTransaction(error);
      expect(raisedInTransaction(error)).toBe(true);
      expect(isDbUnavailable(error)).toBe(false);
      // Whoever knows that nothing of that transaction stands takes the mark away (`markUndone`).
      markUndone(error);
      expect(isDbUnavailable(error)).toBe(true);
    }
    // Values that take no mark are left alone.
    expect(() => markInTransaction('x')).not.toThrow();
    expect(() => markUndone('x')).not.toThrow();
    expect(() => markInTransaction(Object.freeze(new Error('x')))).not.toThrow();
    expect(raisedInTransaction(null)).toBe(false);
  });
});

// TS7AS08 review: `authDb().transaction` (the sign-in adapters and the staff API's platform writes)
// marks what failed after `begin` like `tenant-db.ts`, and leaves a failure to connect unmarked.
describe('authDb().transaction and the started-transaction mark', () => {
  it('marks a failure once the transaction had started: the backend ended inside it', async () => {
    const failure = await authDb('client')
      .transaction((tx) => tx.query('select pg_terminate_backend(pg_backend_pid())'))
      .then(
        () => null,
        (error: unknown) => error,
      );
    expect(failure).toBeInstanceOf(Error);
    expect(raisedInTransaction(failure)).toBe(true);
    expect(isDbUnavailable(failure)).toBe(false);
  });

  // Second review of the merge of TS6A and TS7A (F2). The driver answers later callers of a pool that
  // cannot connect with copies of the error it kept, properties included.
  it("one caller's mark does not reach the later failures of the same pool", async () => {
    const server = createServer();
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
    const { port } = server.address() as { port: number };
    await new Promise<void>((resolve) => server.close(() => resolve()));
    const sql = postgres(`postgres://erp_client:x@127.0.0.1:${port}/x`, {
      max: 1,
      // The second attempt follows at once; after it the kept error answers for a minute.
      backoff: (tries: number) => (tries < 2 ? 0 : 60),
    });
    const failure = () =>
      sql.unsafe('select 1').then(
        () => null,
        (error: unknown) => error,
      );
    try {
      // Every failure is marked, as a platform call inside a started tenant transaction marks it, so
      // the one the driver kept is among them; the next one still reads "try again".
      for (let i = 0; i < 4; i += 1) {
        const error = await failure();
        expect([i, isDbUnavailable(error)]).toEqual([i, true]);
        markInTransaction(error);
        expect([i, isDbUnavailable(error)]).toEqual([i, false]);
      }
    } finally {
      await sql.end({ timeout: 0 });
    }
  });

  it('leaves a refused connection unmarked: the callback never ran', async () => {
    const server = createServer();
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
    const { port } = server.address() as { port: number };
    await new Promise<void>((resolve) => server.close(() => resolve()));
    const env = dbUrlEnv(
      'platform',
      { url: `postgres://erp_client:x@127.0.0.1:${port}/x` },
      'client',
    );
    for (const [name, value] of Object.entries(env)) vi.stubEnv(name, value);
    let ran = false;
    const failure = await authDb('client')
      .transaction(async () => {
        ran = true;
      })
      .then(
        () => null,
        (error: unknown) => error,
      );
    expect(ran).toBe(false);
    expect((failure as { code?: string }).code).toBe('ECONNREFUSED');
    expect(raisedInTransaction(failure)).toBe(false);
    expect(isDbUnavailable(failure)).toBe(true);
  });
});
