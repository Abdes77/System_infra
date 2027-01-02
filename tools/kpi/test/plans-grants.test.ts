// Tests of the verdict of TOF3-KOF6 (tools/kpi/plans-grants.mjs): both bills right for every company, told once,
// and nothing in between passes; one wrong amount, a second mail, or one charge beside the periods misses; a
// run that lacks a company, a group or a stop is no reading. Nothing is measured here.
import { describe, expect, it } from 'vitest';
import { wanted } from '../plans.mjs';
import { COMPANIES, KPI, kof6Reading, STOPS } from '../plans-grants.mjs';

const run = () => ({
  stops: STOPS,
  companies: Array.from({ length: COMPANIES }, (_, n) => {
    const higher = n % 2 === 0;
    const first = higher && n % 4 === 0 ? 900 : higher ? 1200 : 700;
    const bills = [first, higher ? 1200 : 700];
    return { higher, days: 10, mails: 1, bills: [...bills], expected: bills, between: 0 };
  }),
});
type Company = ReturnType<typeof run>['companies'][number];
const first = (over: Partial<Company>) => {
  const all = run();
  Object.assign(all.companies[0] as Company, over);
  return all;
};

describe('TOF3-KOF6', () => {
  it('every bill right, nothing in between: 200', () => {
    const reading = kof6Reading(run());
    expect(reading).toMatchObject({ value: 200, pass: true });
    expect(reading.detail).toContain('100 a higher price, of them 50 told less than 14 days');
    expect(reading.detail).toContain('0 charges');
  });

  it.each([
    ['a higher price too early', { bills: [1200, 1200] }],
    ['never the new one', { bills: [900, 900] }],
    ['told twice', { mails: 2 }],
    ['not told', { mails: 0 }],
  ])('%s: missed', (_, over) => {
    expect(kof6Reading(first(over))).toMatchObject({ value: 199, pass: false });
  });

  it('one charge in between misses, though every bill is right', () => {
    expect(kof6Reading(first({ between: 1 }))).toMatchObject({ value: 200, pass: false });
  });

  it('no reading: a company, a bill, a group or a stop is missing', () => {
    const lost = run();
    lost.companies.pop();
    expect(() => kof6Reading(lost)).toThrow('199 companies');
    expect(() => kof6Reading(first({ bills: [900] }))).toThrow('two bills');
    expect(() => kof6Reading({ ...run(), stops: STOPS - 1 })).toThrow('14 places');
    const same = run();
    for (const c of same.companies) c.expected = [1200, 1200];
    expect(() => kof6Reading(same)).toThrow('lacks a group');
  });
});

it('the command measures it by its id, with the track or without', () => {
  expect(wanted(['node', 'plans.mjs', '--only', KPI])).toEqual([KPI]);
  expect(wanted(['node', 'plans.mjs', '--only', 'KOF6'])).toEqual([KPI]);
});
