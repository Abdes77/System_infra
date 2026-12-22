// Tests of the KF3 measurement (tools/kpi/rollout.mjs): reading the harness's result lines,
// judging a run (0 lost, 0 applied twice from the tenants' configuration versions, the pause after
// wave 2 before wave 3, done after the resume) and refusing a run that cannot be trusted. The
// database and the harness are not run here: the results are built as the harness prints them.
import { describe, expect, it } from 'vitest';
import {
  CLEANUP_SQL,
  KF3_TARGET,
  kf3Reading,
  kf3Refusal,
  parseKf3Result,
  parseTemplate,
} from '../rollout.mjs';

type Target = { t: string; w: number | null; s: string; u: number; code: string | null };
type Tick = {
  phase: string;
  tick: number;
  now: string;
  wallMs: number;
  budgetMs: number;
  errors: string[];
  [k: string]: unknown;
};

const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
/** Waves as the plan assigns them: tenant 0 has the feature staff, then 10, 50, 250, the rest. */
const waveOf = (n: number) => (n === 0 ? 0 : n <= 10 ? 1 : n <= 60 ? 2 : n <= 310 ? 3 : 4);
const PLANT = 11; // the first target of wave 2

function ticks(phases: [string, number][]): Tick[] {
  const out: Tick[] = [];
  const start = Date.parse('2026-12-19T10:00:00.000Z');
  for (const [phase, count] of phases) {
    for (let i = 0; i < count; i++) {
      out.push({
        phase,
        tick: out.length + 1,
        now: new Date(start + out.length * 30_000).toISOString(),
        wallMs: 4_000,
        budgetMs: 20_000,
        errors: [],
      });
    }
  }
  return out;
}

/** A run that meets every condition: 999 applied once, the planted one failed. */
function run() {
  const all = Array.from({ length: 1000 }, (_, n) => n);
  const atPause: Target[] = all.map((n) => {
    const w = waveOf(n);
    if (n === PLANT) return { t: id(n), w, s: 'failed', u: 0, code: 'VALIDATION' };
    return w <= 2
      ? { t: id(n), w, s: 'applied', u: 1, code: null }
      : { t: id(n), w, s: 'planned', u: 0, code: null };
  });
  const final: Target[] = all.map((n) =>
    n === PLANT
      ? { t: id(n), w: 2, s: 'failed', u: 0, code: 'VALIDATION' }
      : { t: id(n), w: waveOf(n), s: 'applied', u: 1, code: null },
  );
  return {
    template: { key: 'kf3_rollout', templateId: id(9999), from: 1, to: 2 },
    rolloutId: id(8888),
    tenants: 1000,
    staffTenants: [id(0)],
    upgradesBefore: 0,
    planState: 'ready',
    runState: 'paused',
    finalState: 'done',
    plant: { tenantId: id(PLANT), wave: 2, versionBefore: 1, versionAfter: 2 },
    planned: all.map((n) => ({ t: id(n), w: waveOf(n), s: 'planned' })),
    atPause: { state: 'paused', pauseReason: 'wave_failures', wave: 2, targets: atPause },
    final,
    ticks: ticks([
      ['plan', 3],
      ['run', 2],
      ['resume', 6],
    ]),
    phasesMs: { plan: 12_000, run: 9_000, resume: 40_000 },
    totalMs: 61_500,
    budgetMs: 20_000,
    stepMs: 30_000,
  };
}

const line = (r: unknown) => `noise\nKF3_RESULT ${JSON.stringify(r)}\nmore`;

describe('parsing the harness lines', () => {
  it('reads the result and the template pair, and nothing else', () => {
    expect(parseKf3Result(line(run()))?.tenants).toBe(1000);
    expect(parseKf3Result('KF3_RESULT {broken')).toBeNull();
    expect(parseKf3Result('no line')).toBeNull();
    expect(parseKf3Result('KF3_RESULT {"ticks": []}')).toBeNull();
    expect(parseTemplate('KF3_TEMPLATE {"key":"kf3_rollout","from":1,"to":2}')).toMatchObject({
      from: 1,
      to: 2,
    });
    expect(parseTemplate('KF3_TEMPLATE {"from":2,"to":2}')).toBeNull();
  });
});

describe('the KF3 reading', () => {
  it('passes a run that meets every condition and records its durations', () => {
    const r = run();
    expect(kf3Refusal(r)).toBeNull();
    const reading = kf3Reading(r, { commandMs: 250_000 });
    expect(reading).toMatchObject({ value: 0, pass: true, target: KF3_TARGET });
    expect(reading.detail).toContain(
      '1,000 targets planned in waves 0:1, 1:10, 2:50, 3:250, 4:689',
    );
    expect(reading.detail).toContain('paused at wave 2 (wave_failures)');
    expect(reading.detail).toContain('lost 0, applied twice 0');
    expect(reading.detail).toContain('plan 12.0 s (3 ticks), run 9.0 s (2 ticks), resume 40.0 s');
    expect(reading.detail).toContain('rollout total 61.5 s');
    expect(reading.detail).toContain('command wall 250.0 s');
  });

  it('counts a tenant with two upgrade versions as applied twice, whatever the rollout rows say', () => {
    const r = run();
    const twice = r.final.find((t) => t.t === id(500));
    if (twice) twice.u = 2;
    expect(kf3Reading(r)).toMatchObject({ value: 1, pass: false });
    expect(kf3Reading(r).detail).toContain('applied twice 1');
  });

  it('counts lost targets: one left planned, an applied one without an upgrade, another failed', () => {
    const r = run();
    const [a, b, c] = [r.final[100], r.final[200], r.final[300]] as Target[];
    a.s = 'planned';
    b.u = 0;
    c.s = 'failed';
    const reading = kf3Reading(r);
    expect(reading.value).toBe(1);
    expect(reading.detail).toContain('lost 3');
  });

  it('breaks a condition when a wave-3 target was applied before the resume', () => {
    const r = run();
    const early = r.atPause.targets.find((t) => t.w === 3);
    if (early) early.u = 1;
    expect(kf3Reading(r)).toMatchObject({ value: 1, pass: false });
    const r2 = run();
    const applying = r2.atPause.targets.find((t) => t.w === 4);
    if (applying) applying.s = 'applying';
    expect(kf3Reading(r2).value).toBe(1);
  });

  it('breaks a condition for a pause at another wave, for another reason, or with wave 2 open', () => {
    const r = run();
    r.atPause.wave = 3;
    expect(kf3Reading(r).value).toBe(1);
    const r2 = run();
    r2.atPause.pauseReason = 'errors';
    expect(kf3Reading(r2).value).toBe(1);
    const r3 = run();
    const open = r3.atPause.targets.find((t) => t.w === 2 && t.s === 'applied');
    if (open) open.s = 'planned';
    expect(kf3Reading(r3).value).toBe(1);
  });

  it('breaks a condition when the rollout did not finish after the resume', () => {
    const r = run();
    r.finalState = 'running';
    const last = r.final.find((t) => t.w === 4);
    if (last) {
      last.s = 'planned';
      last.u = 0;
    }
    expect(kf3Reading(r)).toMatchObject({ value: 2, pass: false });
  });
});

describe('refusing a run that cannot be trusted', () => {
  const refused = (change: (r: ReturnType<typeof run>) => void) => {
    const r = run();
    change(r);
    return kf3Refusal(r);
  };

  it('fewer than 1,000 targets planned, or another fleet', () => {
    expect(refused((r) => (r.planned[5] = { t: id(5), w: null, s: 'blocked' }))).toMatch(
      /999 targets planned, fewer than 1,000/,
    );
    expect(refused((r) => (r.tenants = 900))).toMatch(/900 active tenants/);
    expect(refused((r) => (r.upgradesBefore = 3))).toMatch(/before the run/);
  });

  it('wave 0 that is not the tenant with the feature staff', () => {
    expect(refused((r) => (r.staffTenants = []))).toMatch(/feature staff, not 1/);
    expect(refused((r) => (r.staffTenants = [id(7)]))).toMatch(/wave 0/);
  });

  it('a tick over its budget, with another budget or pace, or with a failed unit', () => {
    expect(refused((r) => ((r.ticks[2] as Tick).wallMs = 20_001))).toMatch(/over its budget/);
    expect(refused((r) => ((r.ticks[1] as Tick).budgetMs = 8_000))).toMatch(/budget of 8000/);
    expect(refused((r) => ((r.ticks[1] as Tick).now = r.ticks[0]?.now as string))).toMatch(
      /not 30 s after/,
    );
    expect(refused((r) => ((r.ticks[4] as Tick).errors = ['apply:Error']))).toMatch(
      /failed units \(apply:Error\)/,
    );
    expect(refused((r) => (r.ticks = []))).toMatch(/no tick ran/);
  });

  it('no pause', () => {
    expect(
      refused((r) => {
        r.runState = 'done';
      }),
    ).toMatch(/no pause \(the rollout stopped done\)/);
  });

  it('a planted failure that did not fail or was not planted in wave 2', () => {
    expect(
      refused((r) => {
        const t = r.final.find((x) => x.t === id(PLANT));
        if (t) Object.assign(t, { s: 'applied', u: 1 });
      }),
    ).toMatch(/did not fail/);
    expect(refused((r) => (r.plant.versionAfter = 1))).toMatch(/no new configuration/);
    expect(refused((r) => (r.plant.wave = 3))).toMatch(/planted in wave 3/);
  });
});

describe('the cleanup', () => {
  it('removes the run’s rollout rows, cursors and overrides, then the fleet', () => {
    for (const part of [
      'delete from platform.alerts',
      'delete from platform.rollout_targets',
      'delete from platform.rollouts',
      "name like 'kf3.%'",
      'delete from platform.tenant_overrides',
      "delete from platform.tenants where subdomain like 'fleet-%'",
    ]) {
      expect(CLEANUP_SQL).toContain(part);
    }
    expect(CLEANUP_SQL.indexOf('platform.rollouts where')).toBeLessThan(
      CLEANUP_SQL.indexOf('delete from platform.tenants'),
    );
  });

  it('removes the jobs and feed ticks the fleet’s configuration versions wrote, while the fleet still exists', () => {
    // Every upgrade and the planted publish queue a `config.published` in `jobs.due`; no worker
    // runs on `erp_perf`, so they would stay behind, keyed by tenants that are gone. Every save also
    // writes one row of `feed.ticks` (part 6), which nothing expires there.
    for (const table of ['jobs.due', 'jobs.failures', 'feed.ticks']) {
      const at = CLEANUP_SQL.indexOf(`delete from ${table}`);
      expect(at).toBeGreaterThan(-1);
      expect(CLEANUP_SQL.slice(at, CLEANUP_SQL.indexOf(';', at))).toContain(
        "subdomain like 'fleet-%'",
      );
      expect(at).toBeLessThan(CLEANUP_SQL.indexOf('delete from platform.tenants'));
    }
  });
});
