// The classifier of connection failures (design part 31, 2.10): what the APIs answer with
// `SERVICE_UNAVAILABLE`, and what stays an internal error. Errors shaped as the driver gives them
// (`postgres`: Node's socket errors, `PostgresError` with `code` and `severity`); the request-path
// tests of both servers produce the real ones.
import { describe, expect, it } from 'vitest';
import { markInTransaction, raisedInTransaction } from '../src/connection-failure.ts';
import { isDbUnavailable } from '../src/index.ts';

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
