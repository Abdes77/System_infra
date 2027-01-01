// Tests of the verdict of TOF2-KOF3 (tools/kpi/plans-price.mjs): a complete run passes; one payment page with
// another amount, currency, interval, tax or total, or none at all, misses the target; a run that says
// nothing about the rule is no reading. The measurement itself is not run here.
import { describe, expect, it } from 'vitest';
import { wanted } from '../plans.mjs';
import { CHANGES, DATABASE, KPI, kof3Reading, plansEnv, SIGNUPS } from '../plans-price.mjs';

const KINDS = ['none', 'card', 'cardless'];
/** A run that passes: every tenth signup met a change, and every change brought another price. */
function run() {
  const rows = Array.from({ length: SIGNUPS }, (_, i) => {
    const amount = 900 + Math.floor(i / 10) * 37;
    const price = {
      amount,
      currency: 'eur',
      interval: 'month',
      tax: 'exclusive',
      total: amount * 2,
    };
    const between = i % 10 === 5;
    return {
      kind: KINDS[i % 3],
      between,
      changed: between ? 1 : 0,
      shown: { ...price },
      charged: { ...price } as typeof price | null,
    };
  });
  return { rows, changes: CHANGES };
}
type Rows = ReturnType<typeof run>['rows'];
const row = (rows: Rows, i: number) => rows[i] as Rows[number];

describe('TOF2-KOF3', () => {
  it('a complete run: 200 of 200', () => {
    const reading = kof3Reading(run());
    expect(reading).toMatchObject({ value: 200, pass: true });
    expect(reading.detail).toContain('200 of 200');
    expect(reading.detail).toContain('without an offer 67/67');
  });

  it.each([
    ['amount', 901],
    ['currency', 'usd'],
    ['interval', 'year'],
    ['tax', 'inclusive'],
    ['total', 1],
  ])('one page with another %s misses the target', (field, value) => {
    const one = run();
    Object.assign(row(one.rows, 7).charged as object, { [field]: value });
    expect(kof3Reading(one)).toMatchObject({ value: 199, pass: false });
  });

  it('a signup without a payment page, or told no price, counts as wrong', () => {
    const one = run();
    row(one.rows, 7).charged = null;
    Object.assign(row(one.rows, 8), { shown: null });
    expect(kof3Reading(one)).toMatchObject({ value: 198, pass: false });
  });

  it('no reading: a signup lost, a change left out, a change not answered, too few prices, a kind missing', () => {
    const lost = run();
    lost.rows.pop();
    expect(() => kof3Reading(lost)).toThrow('199 signups');
    expect(() => kof3Reading({ ...run(), changes: 19 })).toThrow('19 times');
    const silent = run();
    row(silent.rows, 5).changed = 0;
    expect(() => kof3Reading(silent)).toThrow('19 signups');
    // One that met a change by chance does not stand in for it.
    row(silent.rows, 6).changed = 3;
    expect(() => kof3Reading(silent)).toThrow('19 signups');
    const same = run();
    for (const r of same.rows) r.shown.amount = 900;
    expect(() => kof3Reading(same)).toThrow('1 different prices');
    const kinds = run();
    for (const r of kinds.rows) if (r.kind === 'cardless') r.kind = 'card';
    expect(() => kof3Reading(kinds)).toThrow('cardless');
  });
});

describe('the command', () => {
  it('measures what it is asked for, and nothing it does not know', () => {
    expect(wanted(['node', 'plans.mjs', '--gate'])).toContain(KPI);
    expect(wanted(['node', 'plans.mjs', '--only', KPI])).toEqual([KPI]);
    expect(wanted(['node', 'plans.mjs', '--only', 'KOF3'])).toEqual([KPI]);
    expect(() => wanted(['node', 'plans.mjs', '--only', 'KB1'])).toThrow('KOF3');
  });

  it('runs on a database of its own and without a key', () => {
    const env = plansEnv({ STRIPE_SECRET_KEY: 'made up', RESEND_API_KEY: 'made up', KEEP: 'x' });
    expect(Object.keys(env)).not.toContain('STRIPE_SECRET_KEY');
    expect(Object.keys(env)).not.toContain('RESEND_API_KEY');
    expect(env).toMatchObject({ KEEP: 'x' });
    const urls = Object.entries(env).filter(([name]) => name.endsWith('_DATABASE_URL'));
    expect(urls).toHaveLength(7);
    for (const [, url] of urls) expect(url).toMatch(new RegExp(`/${DATABASE}$`));
  });
});
