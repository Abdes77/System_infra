// Tests of the verdict of KOF4 (tools/kpi/plans.mjs): a complete run within its targets passes, one slow
// statement misses, and a run that did not read what was stored is no reading. Nothing is measured here.
import { describe, expect, it } from 'vitest';
import {
  DATABASE,
  KOF4_CALLS,
  KOF4_COMPANIES,
  KOF4_OFFERS,
  keptAs,
  kof4Reading,
  plansEnv,
  wanted,
} from '../plans.mjs';

const times = (ms: number, slow = 0, slowMs = 0): number[] =>
  Array.from({ length: KOF4_CALLS }, (_, i) => (i < slow ? slowMs : ms));
const run = () => ({
  first: times(10),
  last: times(20),
  figures: times(60),
  trials: KOF4_COMPANIES,
  pages: 100,
  offers: KOF4_OFFERS,
  totals: { workspaces: 2 * KOF4_COMPANIES, paying: KOF4_COMPANIES },
});

describe('KOF4', () => {
  it('within the targets: the slowest as a share of its own target', () => {
    const reading = kof4Reading(run());
    expect(reading).toMatchObject({ value: 0.4, pass: true });
    expect(reading.detail).toContain('first page 10 ms');
    expect(reading.detail).toContain('last (100) 20 ms');
    expect(reading.detail).toContain('companies 60 ms');
  });

  it.each([
    ['first', 50, 50.01],
    ['last', 50, 50.01],
    ['figures', 150, 150.01],
  ])('%s: %s ms is within, %s ms is not', (name, within, over) => {
    expect(kof4Reading({ ...run(), [name]: times(within) }).pass).toBe(true);
    expect(kof4Reading({ ...run(), [name]: times(over) }).pass).toBe(false);
    // Five slow calls of a hundred are beyond the 95th percentile, six are not.
    expect(kof4Reading({ ...run(), [name]: times(1, 5, 900) }).pass).toBe(true);
    expect(kof4Reading({ ...run(), [name]: times(1, 6, 900) }).pass).toBe(false);
  });

  it('no reading: too few calls, a trial lost, an offer lost, other counts than stored', () => {
    expect(() => kof4Reading({ ...run(), last: times(1).slice(1) })).toThrow('99 times');
    expect(() => kof4Reading({ ...run(), trials: KOF4_COMPANIES - 1 })).toThrow('4999 trials');
    expect(() => kof4Reading({ ...run(), pages: 101 })).toThrow('101 pages');
    expect(() => kof4Reading({ ...run(), offers: 49 })).toThrow('49 offers');
    const totals = { workspaces: 2 * KOF4_COMPANIES, paying: 0 };
    expect(() => kof4Reading({ ...run(), totals })).toThrow('0 paying');
  });
});

describe('the command', () => {
  it('measures what it is asked for, and nothing it does not know', () => {
    expect(wanted(['node', 'plans.mjs', '--gate'])).toEqual(['KOF4']);
    expect(wanted(['node', 'plans.mjs', '--only', 'KOF4'])).toEqual(['KOF4']);
    expect(() => wanted(['node', 'plans.mjs', '--only', 'KB1'])).toThrow('KOF4');
  });

  it('keeps its readings apart from those of the offline track, which has the same ids', () => {
    expect(keptAs('KOF4')).toBe('TOF3-KOF4');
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
