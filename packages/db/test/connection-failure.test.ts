// The classifier of connection failures (design part 31, 2.10): what the APIs answer with
// `SERVICE_UNAVAILABLE`, and what stays an internal error. Errors shaped as the driver gives them
// (`postgres`: Node's socket errors, `PostgresError` with `code` and `severity`); the request-path
// tests of both servers produce the real ones.
import { connect, createServer } from 'node:net';
import postgres from 'postgres';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  connectionLost,
  failedToConnect,
  markInTransaction,
  ownError,
  poolEnded,
  raisedInTransaction,
  refusedConnect,
} from '../src/connection-failure.ts';
import { PlatformTimeout } from '../src/contract.ts';
import { authDb, isDbUnavailable } from '../src/index.ts';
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
    }
    // Values that take no mark are left alone.
    expect(() => markInTransaction('x')).not.toThrow();
    expect(() => markInTransaction(Object.freeze(new Error('x')))).not.toThrow();
    expect(raisedInTransaction(null)).toBe(false);
  });
});

// Finding TS7C-F7: a host name with several addresses that all refuse gives Node's `AggregateError`
// with the `code` of the first one and no `syscall`; its `errors` are judged.
describe('a host name with several addresses', () => {
  /** An `AggregateError` as Node raises it: the first error's code, no syscall. */
  const aggregate = (...errors: Error[]): Error =>
    Object.assign(new AggregateError(errors), { code: (errors[0] as { code?: string }).code });

  it('is unavailable when every address failed to connect', async () => {
    const server = createServer();
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
    const { port } = server.address() as { port: number };
    await new Promise<void>((resolve) => server.close(() => resolve()));
    // The real one: a name of two addresses, on a port nothing listens on.
    const real = await new Promise<Error>((resolve) => {
      const addresses = [
        { address: '127.0.0.1', family: 4 },
        { address: '127.0.0.2', family: 4 },
      ];
      connect({
        host: 'two-addresses.test',
        port,
        autoSelectFamily: true,
        lookup: (_host, _options, found) => {
          (found as unknown as (e: null, a: typeof addresses) => void)(null, addresses);
        },
      }).once('error', resolve);
    });
    expect(real).toBeInstanceOf(AggregateError);
    expect(real).toMatchObject({ code: 'ECONNREFUSED' });
    expect((real as { syscall?: string }).syscall).toBeUndefined();
    expect(isDbUnavailable(real)).toBe(true);
    expect(failedToConnect(real)).toBe(true);
    // One without an answer, one without a way to it.
    const mixed = aggregate(socketError('ENETUNREACH'), socketError('ETIMEDOUT'));
    expect(isDbUnavailable(mixed)).toBe(true);
    expect(failedToConnect(mixed)).toBe(true);
  });

  it('is not with another error among them, with none, or after begin', () => {
    for (const error of [
      aggregate(socketError('ECONNREFUSED'), new Error('certificate')),
      aggregate(socketError('ECONNREFUSED'), socketError('EACCES')),
      aggregate(socketError('ECONNREFUSED'), socketError('ECONNRESET', 'read')),
      Object.assign(new AggregateError([]), { code: 'ECONNREFUSED' }),
      // Without a code it is no error of a socket: somebody's collection.
      new AggregateError([socketError('ECONNREFUSED')]),
    ]) {
      expect(isDbUnavailable(error)).toBe(false);
      expect(failedToConnect(error)).toBe(false);
    }
    const started = aggregate(socketError('ECONNREFUSED'), socketError('ECONNREFUSED'));
    markInTransaction(started);
    expect(isDbUnavailable(started)).toBe(false);
    expect(failedToConnect(started)).toBe(false);
  });
});

// TS7CS09a: what allows a sealed credential to be read again (tenant-db.ts).
describe('the kinds of a connection failure', () => {
  const driverError = (code: string): Error => Object.assign(new Error('write'), { code });
  /** Which of the four hold for `error`. */
  const kinds = (error: unknown): string[] =>
    Object.entries({ failedToConnect, connectionLost, refusedConnect, poolEnded })
      .filter(([, holds]) => holds(error))
      .map(([name]) => name);

  it.each([
    ['a refused address', socketError('ECONNREFUSED'), ['failedToConnect', 'connectionLost']],
    ['no way to the host', socketError('EHOSTUNREACH'), ['failedToConnect']],
    ['the connect timeout', driverError('CONNECT_TIMEOUT'), ['failedToConnect']],
    ['a server that starts', serverError('57P03', 'FATAL'), ['failedToConnect', 'connectionLost']],
    ['a reset while reading', socketError('ECONNRESET', 'read'), ['connectionLost']],
    ['a hang-up in the TLS handshake', driverError('ECONNRESET'), ['connectionLost']],
    ['a timeout while reading', socketError('ETIMEDOUT', 'read'), ['connectionLost']],
    ['a closed connection', driverError('CONNECTION_CLOSED'), ['connectionLost']],
    ['a backend that was ended', serverError('57P01', 'FATAL'), ['connectionLost']],
    ['CONNECT revoked', serverError('42501', 'FATAL'), ['refusedConnect']],
    ['a pool that was ended', driverError('CONNECTION_ENDED'), ['poolEnded']],
    ['a privilege of a statement', serverError('42501', 'ERROR'), []],
    ['a statement that failed', serverError('23505', 'ERROR'), []],
    ['no error at all', { code: 'ECONNREFUSED', syscall: 'connect' }, []],
  ] as [string, unknown, string[]][])('%s', (_name, error, expected) => {
    expect(kinds(error)).toEqual(expected);
    // After `begin` none of them holds.
    markInTransaction(error);
    expect(kinds(error)).toEqual([]);
  });

  it('EHOSTUNREACH and ENETUNREACH are unavailable, only of a connect', () => {
    for (const code of ['EHOSTUNREACH', 'ENETUNREACH']) {
      expect(isDbUnavailable(socketError(code))).toBe(true);
      expect(isDbUnavailable(socketError(code, 'read'))).toBe(false);
    }
  });
});

// Finding TS7C-F2: one promise, several callers, an error for each.
describe('ownError', () => {
  it('copies class, text and properties; a mark of the copy stays with it', () => {
    class Refused extends Error {
      override name = 'Refused';
    }
    const error = Object.assign(new Refused('no'), { code: '57P03', severity: 'FATAL' });
    const own = ownError(error) as typeof error;
    expect(own).not.toBe(error);
    expect(own).toBeInstanceOf(Refused);
    expect(own).toMatchObject({ name: 'Refused', message: 'no', code: '57P03', severity: 'FATAL' });
    expect(own.stack).toBe(error.stack);
    expect(Object.keys(own)).not.toContain('stack');
    markInTransaction(own);
    expect(isDbUnavailable(own)).toBe(false);
    expect(isDbUnavailable(error)).toBe(true);
    // A mark the error already has goes along.
    expect(raisedInTransaction(ownError(own))).toBe(true);
    const socket = ownError(socketError('ECONNREFUSED'));
    expect(socket).toMatchObject({ code: 'ECONNREFUSED', syscall: 'connect' });
    const several = ownError(
      Object.assign(new AggregateError([socketError('ETIMEDOUT')]), { code: 'ETIMEDOUT' }),
    );
    expect(isDbUnavailable(several)).toBe(true);
    expect(ownError('text')).toBe('text');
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
