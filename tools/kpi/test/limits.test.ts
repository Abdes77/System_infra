// Tests of the pure parts of `pnpm kpi:limits` (tools/kpi/limits.mjs): the percentile, the KL1 to
// KL5 verdicts (each fails on one case past its target, and a measurement too small to judge
// throws), `--only` and `--gate`, the recording of a run that broke, and the environment of the
// children. The measurement itself (the database, the load, the worker kills) is not run here.
import { mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { readKpi, record } from '../lib.mjs';
import {
  brokenReading,
  DATABASE,
  exitCodeOf,
  KL1_MIN_SAMPLES,
  KL2_REQUESTS,
  KL3_MIN_CALLS,
  KL4_ROWS,
  kl1Reading,
  kl2Reading,
  kl3Reading,
  kl4Reading,
  kl5Reading,
  limitsEnv,
  logLine,
  p95,
  parseArgs,
  percentile,
  RUN_ORDER,
  TARGETS,
} from '../limits.mjs';

const steady = (n: number, ms: number) => Array.from({ length: n }, () => ms);

describe('percentile', () => {
  it('takes the nearest rank', () => {
    const values = Array.from({ length: 100 }, (_, i) => 100 - i);
    expect(p95(values)).toBe(95);
    expect(percentile(values, 0.5)).toBe(50);
    expect(p95([7])).toBe(7);
    expect(p95([])).toBeNull();
  });
});

describe('arguments', () => {
  it('measures all five in the run order by default', () => {
    expect(parseArgs([])).toEqual({ gate: false, kpis: RUN_ORDER });
    expect(RUN_ORDER.toSorted()).toEqual(['KL1', 'KL2', 'KL3', 'KL4', 'KL5']);
  });

  it('--only takes a subset in either form, in the run order', () => {
    expect(parseArgs(['--only', 'KL4,kl1'])).toEqual({ gate: false, kpis: ['KL1', 'KL4'] });
    expect(parseArgs(['--gate', '--only=KL5'])).toEqual({ gate: true, kpis: ['KL5'] });
  });

  it('--only refuses an unknown or empty list', () => {
    expect(() => parseArgs(['--only', 'KL1,K9'])).toThrow(/K9/);
    expect(() => parseArgs(['--only'])).toThrow(/--only/);
  });
});

describe('KL1 neighbour', () => {
  const base = {
    aloneMs: steady(KL1_MIN_SAMPLES, 10),
    bStatuses: { '200': 600 },
    aStatuses: { '200': 900, '429 RATE_LIMITED': 30000 },
    aRequests: 30900,
    loadedSeconds: 40,
    duringImport: 300,
    importStatus: 'done',
    maxPlaces: 4,
  };

  it('passes at 1.5 times the p95 alone and names both p95', () => {
    const r = kl1Reading({ ...base, loadedMs: steady(KL1_MIN_SAMPLES, 15) });
    expect(r).toMatchObject({ value: 1.5, pass: true });
    expect(r.detail).toContain('10 ms alone');
    expect(r.detail).toContain('15 ms beside A');
  });

  it('fails above 1.5 times', () => {
    const loaded = [...steady(280, 10), ...steady(20, 15.2)];
    expect(kl1Reading({ ...base, loadedMs: loaded })).toMatchObject({ value: 1.52, pass: false });
  });

  it("fails when one of B's requests was refused", () => {
    const r = kl1Reading({
      ...base,
      loadedMs: steady(KL1_MIN_SAMPLES, 10),
      bStatuses: { '200': 599, '429 RATE_LIMITED': 1 },
    });
    expect(r.pass).toBe(false);
  });

  it('throws on too few samples or none while the import ran', () => {
    expect(() => kl1Reading({ ...base, loadedMs: steady(KL1_MIN_SAMPLES - 1, 10) })).toThrow(
      /fewer than 300/,
    );
    expect(() =>
      kl1Reading({ ...base, loadedMs: steady(KL1_MIN_SAMPLES, 10), duringImport: 0 }),
    ).toThrow(/import/);
  });
});

describe('KL2 accuracy', () => {
  const answers = (ok: number, refused: number, retryAfter: string | null = '30') => [
    ...Array.from({ length: ok }, () => ({ status: 200, retryAfter: null })),
    ...Array.from({ length: refused }, () => ({ status: 429, retryAfter })),
  ];
  const even = (a: { status: number; retryAfter: string | null }[]) => ({
    answers: a,
    spanMs: 59950,
    maxGapMs: 52,
  });

  it('passes from 594 to 606 accepted with Retry-After on every refusal', () => {
    for (const ok of [594, 600, 606]) {
      expect(kl2Reading(even(answers(ok, KL2_REQUESTS - ok)))).toMatchObject({
        value: ok,
        pass: true,
      });
    }
  });

  it('fails at 593 or 607 accepted', () => {
    expect(kl2Reading(even(answers(593, 607))).pass).toBe(false);
    expect(kl2Reading(even(answers(607, 593))).pass).toBe(false);
  });

  it('fails on one refusal without Retry-After, and on another answer', () => {
    const a = answers(600, 600);
    a[1199] = { status: 429, retryAfter: null };
    const r = kl2Reading(even(a));
    expect(r.pass).toBe(false);
    expect(r.detail).toContain('1 without Retry-After');
    const b = answers(600, 600);
    b[700] = { status: 500, retryAfter: null };
    expect(kl2Reading(even(b)).pass).toBe(false);
  });

  it('throws on fewer than 1,200 requests', () => {
    expect(() => kl2Reading(even(answers(600, 599)))).toThrow(/fewer than 1200/);
  });
});

describe('KL3 cost', () => {
  const portal = (over: Record<string, unknown> = {}) => ({
    calls: KL3_MIN_CALLS,
    partCalls: KL3_MIN_CALLS,
    onP95: 6.1,
    offP95: 6.1,
    onP50: 4,
    offP50: 4,
    parts: { charge: 0.008, place: 0.002 },
    notOk: {},
    ...over,
  });
  const run = (over: Record<string, unknown> = {}) => ({
    calls: KL3_MIN_CALLS,
    partCalls: KL3_MIN_CALLS,
    onP95: 12.4,
    offP95: 12.2,
    onP50: 8,
    offP50: 8,
    parts: { charge: 0.01, place: 0.002, quota: 0.003 },
    notOk: {},
    portal: portal(),
    ...over,
  });

  it('adds the p95 difference and the parts', () => {
    const r = kl3Reading(run());
    expect(r.value).toBeCloseTo(0.215, 3);
    expect(r.pass).toBe(true);
  });

  it('a negative difference lowers nothing', () => {
    expect(kl3Reading(run({ onP95: 12, offP95: 12.5 })).value).toBe(0.015);
  });

  it('fails above 1 ms', () => {
    expect(kl3Reading(run({ onP95: 13.2, offP95: 12.2 }))).toMatchObject({ pass: false });
  });

  it('throws on too few calls or a call that failed', () => {
    expect(() => kl3Reading(run({ calls: 1999 }))).toThrow(/fewer than 2000/);
    expect(() => kl3Reading(run({ notOk: { '500': 1 } }))).toThrow(/did not answer 200/);
  });

  it('takes the larger of the member and the portal path and names both', () => {
    const slow = kl3Reading(run({ portal: portal({ onP95: 6.5 }) }));
    expect(slow.value).toBeCloseTo(0.41, 3);
    expect(slow.pass).toBe(true);
    const quick = kl3Reading(run());
    expect(quick.value).toBeCloseTo(0.215, 3);
    for (const r of [slow, quick]) {
      expect(r.detail).toContain('me.get 0.215 ms');
      expect(r.detail).toContain('portal.me ');
    }
    expect(slow.detail).toContain('portal.me 0.41 ms');
    expect(quick.detail).toContain('portal.me 0.01 ms');
  });

  it('a negative difference of the portal path lowers nothing', () => {
    const r = kl3Reading(
      run({ onP95: 12.2, portal: portal({ onP95: 5, parts: { charge: 0.1, place: 0.02 } }) }),
    );
    expect(r.value).toBeCloseTo(0.12, 3);
  });

  it('fails when only the portal path is above 1 ms', () => {
    expect(kl3Reading(run({ portal: portal({ onP95: 7.2 }) }))).toMatchObject({ pass: false });
  });

  it('throws without the portal part, and on its too few calls or a call that failed', () => {
    expect(() => kl3Reading(run({ portal: undefined }))).toThrow(/no portal part/);
    expect(() => kl3Reading(run({ portal: portal({ calls: 1999 }) }))).toThrow(
      /portal\.me.*fewer than 2000/,
    );
    expect(() => kl3Reading(run({ portal: portal({ partCalls: 1999 }) }))).toThrow(
      /portal\.me.*fewer than 2000/,
    );
    expect(() => kl3Reading(run({ portal: portal({ notOk: { '429': 3 } }) }))).toThrow(
      /portal\.me.*did not answer 200/,
    );
  });

  it('its target names both kinds of request', () => {
    expect(TARGETS.KL3).toContain('a member or a portal request');
  });
});

describe('KL4 import', () => {
  const kills = (n = 5) =>
    Array.from({ length: n }, (_, i) => ({ pid: 100 + i, gone: true, rows: 40, left: 3000 }));
  const run = (over: Record<string, unknown> = {}) => ({
    total: KL4_ROWS,
    distinctNames: KL4_ROWS,
    distinctRows: KL4_ROWS,
    status: { status: 'done', created: KL4_ROWS },
    startMs: 350,
    kills: kills(),
    tookS: 120,
    ...over,
  });

  it('passes with every row number once, created 5,000 and a quick start', () => {
    const r = kl4Reading(run());
    expect(r).toMatchObject({ value: 5000, pass: true });
    expect(r.detail).toContain('5 kills with SIGKILL');
  });

  it('fails on one row twice, one missing, a wrong count or a slow start', () => {
    expect(kl4Reading(run({ total: 5001 })).pass).toBe(false);
    expect(kl4Reading(run({ distinctRows: 4999, distinctNames: 4999, total: 4999 })).pass).toBe(
      false,
    );
    expect(kl4Reading(run({ status: { status: 'done', created: 4999 } })).pass).toBe(false);
    expect(kl4Reading(run({ status: { status: 'failed', created: 5000 } })).pass).toBe(false);
    expect(kl4Reading(run({ startMs: 2001 })).pass).toBe(false);
  });

  it('throws on fewer than five counted kills', () => {
    expect(() => kl4Reading(run({ kills: kills(4) }))).toThrow(/fewer than 5/);
    const idle = [...kills(4), { pid: 9, gone: true, rows: 0, left: 100 }];
    expect(() => kl4Reading(run({ kills: idle }))).toThrow(/fewer than 5/);
    const alive = [...kills(4), { pid: 9, gone: false, rows: 10, left: 100 }];
    expect(() => kl4Reading(run({ kills: alive }))).toThrow(/fewer than 5/);
  });
});

describe('KL5 observe', () => {
  const run = (over: Record<string, unknown> = {}) => ({
    neighbour: {
      aStatuses: { '200': 20000 },
      bStatuses: { '200': 600 },
      aRequests: 20000,
      maxPlaces: 12,
    },
    even: { statuses: { '200': 1200 } },
    over: {
      a: { 'over.rate.user': 15000, 'over.rate.tenant': 9000, 'over.db.concurrent': 400 },
      b: {},
      even: { 'over.rate.user': 600 },
    },
    ...over,
  });

  it('passes with 0 refusals and the over counts', () => {
    expect(kl5Reading(run())).toMatchObject({ value: 0, pass: true });
  });

  it('fails on one refusal', () => {
    const r = run();
    r.even.statuses = { '200': 1199, '429 RATE_LIMITED': 1 } as never;
    expect(kl5Reading(r)).toMatchObject({ value: 1, pass: false });
  });

  it('fails when a load counted no over.rate.*', () => {
    const r = run();
    r.over.even = {} as never;
    expect(kl5Reading(r).pass).toBe(false);
  });

  it('needs over.db.concurrent only when places were short', () => {
    const short = run();
    short.over.a = { 'over.rate.user': 10 } as never;
    expect(kl5Reading(short).pass).toBe(false);
    const enough = run();
    enough.over.a = { 'over.rate.user': 10 } as never;
    enough.neighbour.maxPlaces = 4;
    expect(kl5Reading(enough).pass).toBe(true);
  });
});

describe('recording', () => {
  it('a broken measurement records value null, pass false, and the command exits 1', () => {
    const root = mkdtempSync(join(tmpdir(), 'kpi-limits-'));
    const reading = brokenReading(new Error('worker 12 ready: not within 90 s'));
    const { entry, verdict } = record('KL4', { ...reading, target: TARGETS.KL4 }, [], root);
    expect(readKpi(root).KL4).toEqual({
      value: null,
      target: TARGETS.KL4,
      pass: false,
      detail: 'measurement broke: worker 12 ready: not within 90 s',
    });
    expect(verdict).toBe('none');
    expect(exitCodeOf([entry], false)).toBe(1);
    expect(logLine('2026-12-18', 'T06CS10', 'KL4', entry)).toBe(
      '| 2026-12-18 | T06CS10 | KL4 | no reading: measurement broke: worker 12 ready: not within 90 s | measurement broke; pnpm kpi:limits |',
    );
  });

  it('--gate exits 1 on a missed target; without it the command exits 0', () => {
    const met = { value: 0.01, target: TARGETS.KL3, pass: true };
    const missed = { value: 1.7, target: TARGETS.KL1, pass: false };
    expect(exitCodeOf([met, missed], false)).toBe(0);
    expect(exitCodeOf([met, missed], true)).toBe(1);
    expect(exitCodeOf([met], true)).toBe(0);
  });

  it('a reading writes its target text and a row with its verdict', () => {
    const root = mkdtempSync(join(tmpdir(), 'kpi-limits-'));
    const r = kl2Reading({
      answers: [
        ...Array.from({ length: 600 }, () => ({ status: 200, retryAfter: null })),
        ...Array.from({ length: 600 }, () => ({ status: 429, retryAfter: '12' })),
      ],
      spanMs: 59950,
      maxGapMs: 51,
    });
    const { entry } = record('KL2', { ...r, target: TARGETS.KL2 }, [], root);
    expect(JSON.parse(readFileSync(join(root, 'autobuild', 'kpi.json'), 'utf8')).KL2).toMatchObject(
      { value: 600, pass: true, target: TARGETS.KL2 },
    );
    expect(logLine('2026-12-18', 'T06CS10', 'KL2', entry)).toMatch(
      /^\| 2026-12-18 \| T06CS10 \| KL2 \| 600: 600 of 1200 accepted .* \| target met; pnpm kpi:limits \|$/,
    );
  });
});

describe('the environment of the children', () => {
  it('points every database URL at the measurement database and keeps the product limits', () => {
    const env = limitsEnv({ PATH: '/bin', TENANT_DATABASE_URL_B: 'postgres://x/y' });
    const urls = Object.entries(env).filter(([k]) => k.includes('DATABASE_URL'));
    expect(urls.length).toBeGreaterThanOrEqual(7);
    for (const [, url] of urls) expect(new URL(url as string).pathname).toBe(`/${DATABASE}`);
    expect(env.TENANT_DATABASE_URL_B).toBeUndefined();
    expect(env.TENANT_TX_LIMIT_MS).toBeUndefined();
    expect(env.APP_ENV).toBe('test');
    expect(env.PATH).toBe('/bin');
  });
});
