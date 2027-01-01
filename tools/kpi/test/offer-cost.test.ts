// The pure parts of `tools/kpi/offer-cost.mjs`, `tools/kpi/plans-offer.mjs` and `tools/kpi/plans.mjs`:
// the verdicts of KOF1 and KOF2 (each fails on one case past
// its target, and a measurement too small to judge throws), `--only`, the row of the log
// and the environment of the children. The measurement itself is not run here.
import { describe, expect, it } from 'vitest';
import { KOF1_COMPANIES, kof1Reading, kof2Reading } from '../offer-cost.mjs';
import { wanted } from '../plans.mjs';
import { DATABASE, logLine, plansEnv } from '../plans-offer.mjs';

const steady = (ms: number, n = 1_000) => Array.from({ length: n }, () => ms);

describe('arguments', () => {
  it('measures both by default, takes one by its id or its short one, and refuses another', () => {
    expect(wanted([])).toEqual(expect.arrayContaining(['TOF1-KOF1', 'TOF1-KOF2']));
    expect(wanted(['--only', 'KOF2', '--gate'])).toEqual(['TOF1-KOF2']);
    expect(wanted(['--only', 'TOF1-KOF1'])).toEqual(['TOF1-KOF1']);
    expect(() => wanted(['--only', 'KOF9'])).toThrow(/KOF9/);
    expect(() => wanted(['--only'])).toThrow(/--only/);
  });
});

describe('KOF1', () => {
  const run = {
    withMs: steady(10.5),
    withoutMs: steady(10),
    readMs: steady(0.4),
    notOk: 0,
    companies: KOF1_COMPANIES,
  };
  it('passes up to 1 ms more and 2 ms a reading', () => {
    expect(kof1Reading(run)).toMatchObject({ value: 0.5, pass: true });
    expect(kof1Reading({ ...run, withMs: steady(11), readMs: steady(2) }).pass).toBe(true);
  });
  it('misses past either', () => {
    expect(kof1Reading({ ...run, withMs: steady(11.1) })).toMatchObject({
      value: 1.1,
      pass: false,
    });
    expect(kof1Reading({ ...run, readMs: steady(2.1) }).pass).toBe(false);
  });
  it('does not judge too little', () => {
    expect(() => kof1Reading({ ...run, readMs: steady(1, 999) })).toThrow(/999 samples/);
    expect(() => kof1Reading({ ...run, notOk: 1 })).toThrow(/did not answer 200/);
    expect(() => kof1Reading({ ...run, companies: 4_999 })).toThrow(/4999/);
  });
});

describe('KOF2', () => {
  const run = {
    countMs: steady(3),
    counted: 5_000,
    made: 4,
    refused: 46,
    live: 503,
    nextRefused: true,
  };
  it('passes up to 5 ms and 549 records', () => {
    expect(kof2Reading(run)).toMatchObject({ value: 3, pass: true });
    expect(kof2Reading({ ...run, made: 50, refused: 0, live: 549 }).pass).toBe(true);
    expect(kof2Reading({ ...run, countMs: steady(5) }).pass).toBe(true);
  });
  it('misses past either, and when the next one is not refused', () => {
    expect(kof2Reading({ ...run, countMs: steady(5.1) }).pass).toBe(false);
    expect(kof2Reading({ ...run, live: 550 }).pass).toBe(false);
    expect(kof2Reading({ ...run, nextRefused: false }).pass).toBe(false);
  });
  it('does not judge too little', () => {
    expect(() => kof2Reading({ ...run, countMs: steady(3, 10) })).toThrow(/10 samples/);
    expect(() => kof2Reading({ ...run, counted: 4_000 })).toThrow(/4000/);
    expect(() => kof2Reading({ ...run, refused: 40 })).toThrow(/neither 200 nor 402/);
  });
});

it('a row of the log says the reading, its detail and the verdict', () => {
  const row = (entry: object) => logLine('2027-01-01', 'STEP', 'KOF2', entry as never);
  expect(row({ value: 3, pass: true, detail: 'so' })).toBe(
    '| 2027-01-01 | STEP | TOF1-KOF2 | 3: so | target met; node tools/kpi/plans.mjs |',
  );
  expect(row({ value: 9, pass: false, detail: 'so' })).toContain('target missed');
  expect(row({ value: null, pass: false, detail: 'why' })).toContain('no reading: why');
});

it('points every database of the children at its own one, and only observes', () => {
  const env = plansEnv({ LIMITS_ENFORCE: '1', SOME_DATABASE_URL: 'postgres://elsewhere/x' });
  const urls = Object.entries(env).filter(([name]) => name.includes('DATABASE_URL'));
  expect(urls.length).toBeGreaterThan(1);
  for (const [, url] of urls) expect(new URL(url as string).pathname).toBe(`/${DATABASE}`);
  expect(env.LIMITS_ENFORCE).toBeUndefined();
});
