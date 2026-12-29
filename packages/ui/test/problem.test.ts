// `@erp/ui/problem` (TBLK1S03): the key of our text for a refused call. The tables of the settings
// pages, with their real maps, are in apps/client/test/settings-problems.test.ts.
import { describe, expect, it } from 'vitest';
import { conflictReason, errorCode, issuesOf, problemOf } from '../src/problem';

const MAP = {
  CONFLICT: 'changed',
  'CONFLICT:taken': 'taken',
  VALIDATION: 'notValid',
  'VALIDATION:taken': 'byReason',
  'VALIDATION:too_long': 'tooLong',
  'VALIDATION:required': 'required',
  SEAT_LIMIT: 'seats',
};
const invalid = (...codes: string[]) => ({
  code: 'VALIDATION',
  data: { issues: codes.map((code, i) => ({ path: `fields.${i}`, code })) },
});

describe('problemOf', () => {
  it('gives the fallback for a code without a line', () => {
    expect(problemOf({ code: 'TEAPOT' }, MAP)).toEqual({ key: 'generic' });
    expect(problemOf({ code: 'TEAPOT' }, MAP, 'errors.generic')).toEqual({ key: 'errors.generic' });
    expect(problemOf(invalid('surprise'), { CONFLICT: 'changed' })).toEqual({ key: 'generic' });
  });

  it('gives the fallback for what is no refusal of ours, and never throws', () => {
    for (const error of [null, undefined, new Error('x'), 'CONFLICT', 7, true, {}, [], () => 1]) {
      expect(problemOf(error, MAP)).toEqual({ key: 'generic' });
    }
    expect(problemOf({ code: 7 }, MAP)).toEqual({ key: 'generic' });
  });

  it('reads an answer without data, or with data of another shape', () => {
    for (const data of [undefined, null, 'taken', 3, ['taken'], { issues: null }]) {
      expect(problemOf({ code: 'CONFLICT', data }, MAP)).toEqual({ key: 'changed' });
      expect(problemOf({ code: 'VALIDATION', data }, MAP)).toEqual({ key: 'notValid' });
    }
    expect(problemOf({ code: 'CONFLICT' }, MAP)).toEqual({ key: 'changed' });
    const issues = [null, 'required', { path: 'a' }, { path: 'b', code: 4 }];
    expect(problemOf({ code: 'VALIDATION', data: { issues } }, MAP)).toEqual({ key: 'notValid' });
  });

  it('asks for the reason, then the issue, then the code', () => {
    const issues = [{ path: 'name', code: 'required' }];
    expect(problemOf({ code: 'VALIDATION', data: { reason: 'taken', issues } }, MAP).key).toBe(
      'byReason',
    );
    expect(problemOf({ code: 'VALIDATION', data: { reason: 'other', issues } }, MAP).key).toBe(
      'required',
    );
    expect(problemOf(invalid('surprise'), MAP).key).toBe('notValid');
    expect(problemOf({ code: 'CONFLICT', data: { reason: 'taken' } }, MAP).key).toBe('taken');
    expect(problemOf({ code: 'CONFLICT', data: { reason: 'other' } }, MAP).key).toBe('changed');
    expect(problemOf({ code: 'CONFLICT', data: { reason: 5 } }, MAP).key).toBe('changed');
  });

  it('takes the first issue that has a line, with its path', () => {
    expect(problemOf(invalid('surprise', 'too_long', 'required'), MAP)).toEqual({
      key: 'tooLong',
      path: 'fields.1',
    });
    expect(problemOf(invalid('surprise'), MAP)).toEqual({ key: 'notValid' });
    const issues = [{ code: 'required' }];
    expect(problemOf({ code: 'VALIDATION', data: { issues } }, MAP)).toEqual({ key: 'required' });
    // Only a VALIDATION answer has issues.
    expect(
      problemOf({ code: 'CONFLICT', data: { issues } }, { 'CONFLICT:required': 'never' }),
    ).toEqual({ key: 'generic' });
  });

  it('gives the numbers and strings at the top of the data', () => {
    const data = { used: 3, limit: 0, plan: 'basic', full: true, at: null, more: { a: 1 } };
    expect(problemOf({ code: 'SEAT_LIMIT', data }, MAP)).toEqual({
      key: 'seats',
      values: { used: 3, limit: 0, plan: 'basic' },
    });
    expect(problemOf({ code: 'TEAPOT', data: { used: 1 } }, MAP)).toEqual({
      key: 'generic',
      values: { used: 1 },
    });
    expect(problemOf({ code: 'SEAT_LIMIT', data: { full: true } }, MAP)).toEqual({ key: 'seats' });
  });

  it('finds only the own lines of the map', () => {
    for (const code of ['constructor', 'toString', '__proto__', 'hasOwnProperty']) {
      expect(problemOf({ code }, MAP)).toEqual({ key: 'generic' });
    }
  });
});

describe('the parts of a refusal', () => {
  it('gives the code when it is a text', () => {
    expect(errorCode({ code: 'CONFLICT' })).toBe('CONFLICT');
    expect(errorCode({ code: 3 })).toBeUndefined();
    expect(errorCode(new Error('x'))).toBeUndefined();
    expect(errorCode(null)).toBeUndefined();
    expect(errorCode(undefined)).toBeUndefined();
  });

  it('gives the issues of a VALIDATION answer and the reason of a CONFLICT only', () => {
    const issues = [{ path: 'code', code: 'required', message: 'Required' }];
    expect(issuesOf({ code: 'VALIDATION', data: { issues } })).toEqual(issues);
    expect(issuesOf({ code: 'CONFLICT', data: { issues } })).toEqual([]);
    expect(conflictReason({ code: 'CONFLICT', data: { reason: 'version' } })).toBe('version');
    expect(conflictReason({ code: 'VALIDATION', data: { reason: 'version' } })).toBeUndefined();
  });
});
