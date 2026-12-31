// `madeTooLate`: which parts an owner run may still make after the migrations of the test run
// (packages/db/test/dated/parts-support.ts). The clock is given, so midnight is a case like any.
import { describe, expect, it } from 'vitest';
import { expectedParts, madeTooLate } from './parts-support.ts';

const at = (time: string) => new Date(time);
const day = (name: string) => `tenant_time.outbox_v2_d${name}`;

describe('madeTooLate', () => {
  it('on the day of the migrations every part made is too late', () => {
    const before = at('2026-12-23T23:26:00Z');
    const after = at('2026-12-23T23:59:59Z');
    const all = expectedParts(before).map((p) => p.part);
    expect(madeTooLate(all, before, after)).toEqual(all);
    // The day after the last one: no run makes it today.
    expect(madeTooLate([day('20270207')], before, after)).toEqual([day('20270207')]);
    expect(madeTooLate([], before, after)).toEqual([]);
  });

  it('after midnight UTC only the one day that became due may be made', () => {
    const before = at('2026-12-23T23:26:00Z');
    const after = at('2026-12-24T00:20:00Z');
    expect(madeTooLate([day('20270207')], before, after)).toEqual([]);
    expect(madeTooLate([day('20270206'), day('20270207')], before, after)).toEqual([
      day('20270206'),
    ]);
    expect(madeTooLate([day('20270208')], before, after)).toEqual([day('20270208')]);
  });

  it('after midnight on the first of a month the month that became due too', () => {
    const month = 'tenant_time.audit_log_v2_y2029m01';
    const after = at('2027-01-01T00:00:00Z');
    expect(madeTooLate([month], at('2026-12-31T23:59:00Z'), after)).toEqual([]);
    expect(madeTooLate([month], after, after)).toEqual([month]);
  });

  it('throws without the time of the migrations', () => {
    const now = at('2026-12-24T00:20:00Z');
    expect(() => madeTooLate([], new Date(undefined as unknown as number), now)).toThrow(/no time/);
  });
});
