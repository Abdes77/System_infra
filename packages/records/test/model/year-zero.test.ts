// The calendar has no year 0000 and neither has PostgreSQL (records.md §2.2 "a real calendar day";
// T09FS09): a date, or a date-time whose UTC form falls there, is no value of its field and no
// literal of an expression. Accepted, it was stored as text and broke every statement that casts the
// column to `date` or `timestamptz`: the record index at the write, and filters and sorts later.
import { describe, expect, it } from 'vitest';
import type { FieldDef, FieldTypeKey } from '../../src/contract.ts';
import { fits } from '../../src/expr/check.ts';
import { normalizeValue } from '../../src/model/index.ts';

const field = (type: FieldTypeKey): FieldDef => ({
  id: '0190a5e0-0000-7000-8000-00000000f001',
  key: 'f',
  type,
});
const BAD = { ok: false, code: 'invalid_format' };
const good = (value: string) => ({ ok: true, value });

describe('the year 0000', () => {
  it('is no date', () => {
    for (const day of ['0000-01-01', '0000-02-29', '0000-12-31']) {
      expect(normalizeValue(field('date'), day), day).toEqual(BAD);
      expect(fits('date', day), day).toBe(false);
    }
    for (const day of ['0001-01-01', '0004-02-29', '0099-12-31', '9999-12-31']) {
      expect(normalizeValue(field('date'), day), day).toEqual(good(day));
      expect(fits('date', day), day).toBe(true);
    }
  });

  it('is no date-time, also when only the UTC form falls there', () => {
    const at = (text: string) => normalizeValue(field('dateTime'), text);
    for (const text of [
      '0000-06-01T12:00:00Z',
      '0001-01-01T00:00+05:00',
      '0001-01-01T00:00:00.000+00:01',
      '0000-12-31T23:30:00Z',
    ]) {
      expect(at(text), text).toEqual(BAD);
    }
    // Written in the year 0000, an instant of the year 0001 all the same: the day written is none.
    expect(at('0000-12-31T23:30:00-05:00')).toEqual(BAD);
    expect(at('0001-01-01T00:00:00Z')).toEqual(good('0001-01-01T00:00:00.000Z'));
    expect(at('0001-01-01T00:00:00-05:00')).toEqual(good('0001-01-01T05:00:00.000Z'));
    // The other end is as it was.
    expect(at('9999-12-31T23:59:59.999Z')).toEqual(good('9999-12-31T23:59:59.999Z'));
    expect(at('9999-12-31T23:59:00-01:00')).toEqual(BAD);
    expect(fits('dateTime', '0000-12-31T19:00:00.000Z')).toBe(false);
    expect(fits('dateTime', '0001-01-01T00:00:00.000Z')).toBe(true);
  });
});
