// Tests of the pure parts of tools/kpi/experiments.mjs: the arguments, the readings of KTB1 and KTB2
// (each at its target, past it, and from a measurement too small to mean anything), what counts as
// a broken history, the plans of the histories, whether their tests pass the real gates, the
// deadline and the environment of the children.
// The measurement itself (the database, the processes, the kills) is not run here.
import { describe, expect, it, vi } from 'vitest';
import { seeded } from '../../../packages/ads-signals/test/random.ts';
import {
  type GateRun,
  stageGate,
  startGate,
} from '../../../packages/server/src/experiments/gates.ts';
import {
  standIns,
  useStandInKinds,
} from '../../../packages/server/test/experiments/stand-in-kinds.ts';
import {
  DATABASE,
  droppedAtEnd,
  experimentsEnv,
  judge,
  KPIS,
  KTB1_SIZE,
  KTB2_SIZE,
  ktb1Reading,
  ktb2Reading,
  logLine,
  parseArgs,
  refuseOtherDatabases,
  withDeadline,
} from '../experiments.mjs';
import { even, growingShares, historyPlan, inputFor, splitFails } from '../experiments-child.ts';

type Shares = ReturnType<typeof growingShares>[number];

const MORE = { part: null, fault: null, gate: false };

describe('arguments', () => {
  it('measures every KPI of the table by default, a subset with --only', () => {
    expect(parseArgs([])).toEqual({ ...MORE, kpis: Object.keys(KPIS) });
    expect(parseArgs(['--only', 'KTB2,ktb1', '--gate'])).toEqual({
      ...MORE,
      kpis: ['KTB1', 'KTB2'],
      gate: true,
    });
    expect(parseArgs(['--only=KTB2', '--fault', 'overwrite'])).toEqual({
      ...MORE,
      kpis: ['KTB2'],
      fault: 'overwrite',
    });
  });

  it.each([
    [['--only', 'KTB1,KTB99'], /KTB99/],
    [['--only', ''], /--only/],
    [['--part', 'ask'], /no part "ask"/],
    [['--only', 'KTB2', '--fault', 'other'], /--fault/],
    [['--fault', 'overwrite'], /--fault/],
    [['--gates'], /gates/],
  ])('refuses %j', (argv, why) => {
    expect(() => parseArgs(argv)).toThrow(why);
  });
});

describe('KTB1', () => {
  const stable = {
    tests: KTB1_SIZE.tests,
    compared: KTB1_SIZE.units,
    changed: 0,
    moved: 400_000,
    dbCompared: KTB1_SIZE.asked,
    dbChanged: 0,
    perStage: [300_000, 300_000, 400_000],
  };
  const even = { tests: KTB1_SIZE.splits, failed: 5, fewest: 5000 };

  it('passes with no change and five failing splits', () => {
    expect(ktb1Reading({ stable, even })).toMatchObject({ value: 0, pass: true });
  });

  it('misses with one change, in memory or in the database, and with six failing splits', () => {
    const changed = ktb1Reading({ stable: { ...stable, changed: 1 }, even });
    expect(changed).toMatchObject({ value: 1, pass: false });
    const stored = ktb1Reading({ stable: { ...stable, dbChanged: 1 }, even });
    expect(stored).toMatchObject({ value: 1, pass: false });
    expect(ktb1Reading({ stable, even: { ...even, failed: 6 } })).toMatchObject({ pass: false });
  });

  it.each([
    [{ compared: 999_999 }, {}],
    [{ tests: 199 }, {}],
    [{ dbCompared: 9_999 }, {}],
    [{ perStage: [500_000, 500_000, 0] }, {}],
    [{ moved: 0 }, {}],
    [{}, { tests: 999 }],
    [{}, { fewest: 4_999 }],
  ])('is no reading from too little: %j %j', (a, b) => {
    expect(() => ktb1Reading({ stable: { ...stable, ...a }, even: { ...even, ...b } })).toThrow(
      /KTB1/,
    );
  });
});

describe('the chi-square', () => {
  // 10,000 units, the first two versions d too many and d too few: twice d * d / the units wanted.
  it.each([
    // 10.76 and 10.89 around 10.828.
    [[5164, 4836], [5000, 5000], false],
    [[5165, 4835], [5000, 5000], true],
    // 13.78 and 13.94 around 13.816.
    [[4166, 3834, 2000], [4000, 4000, 2000], false],
    [[4167, 3833, 2000], [4000, 4000, 2000], true],
    // 16.13 and 16.36 around 16.266.
    [[2642, 2358, 2500, 2500], [2500, 2500, 2500, 2500], false],
    [[2643, 2357, 2500, 2500], [2500, 2500, 2500, 2500], true],
  ])('of %j units for %j parts fails at 0.001: %s', (seen, parts, fails) => {
    expect(splitFails(seen, parts)).toBe(fails);
  });

  it('refuses a draw that gives each version the same share', () => {
    expect(splitFails([2500, 2500], [5500, 4500])).toBe(true);
  });
});

describe('KTB2', () => {
  const sum = {
    histories: KTB2_SIZE.histories,
    inside: KTB2_SIZE.kills,
    compared: KTB2_SIZE.units,
    raced: KTB2_SIZE.raced,
    broken: 0,
    lost: 0,
    doubled: 0,
    changed: 0,
    acks: 80_000,
    people: 4000,
    unheard: 10,
    grown: 2000,
    kills: 300,
  };

  it('passes when nothing broke, with 200 kills inside a call', () => {
    expect(ktb2Reading(sum)).toMatchObject({ value: 0, pass: true });
  });

  it.each(['lost', 'doubled', 'changed'])('misses with one unit %s', (what) => {
    expect(ktb2Reading({ ...sum, [what]: 1 })).toMatchObject({ value: 1, pass: false });
  });

  it.each([{ inside: 199 }, { histories: 999 }, { compared: 19_999 }, { raced: 999 }])(
    'is no reading from too little: %j',
    (less) => {
      expect(() => ktb2Reading({ ...sum, ...less })).toThrow(/KTB2: .* fewer than/);
    },
  );
});

describe('a history', () => {
  const ack = (unit: string, version = 'a', stage = 1) => ({ unit, version, stage });
  const row = (unit: string, version = 'a', stage = 1, counted = true) => ({
    ...ack(unit, version, stage),
    counted,
  });
  const people = [{ visitor: 'v', person: 'p' }];
  const whole = {
    acks: [ack('u'), ack('u'), ack('v', 'b', 2), ack('p', 'b', 2)],
    none: [] as string[],
    cut: ['x'],
    // `x` was stored by a call whose answer nobody heard.
    rows: [row('u'), row('v', 'b', 2, false), row('p', 'b', 2), row('x')],
    people,
  };
  const none = { compared: 3, unheard: 1, lost: [], doubled: [], changed: [] };

  it('holds when every answer is the one row of its unit', () => {
    expect(judge(whole)).toEqual(none);
  });

  it('finds an acknowledged unit without a row, and one the engine refused', () => {
    expect(judge({ ...whole, rows: whole.rows.slice(1) })).toEqual({ ...none, lost: ['u'] });
    expect(judge({ ...whole, none: ['y'] })).toEqual({ ...none, lost: ['y'] });
  });

  it('finds a unit with two rows', () => {
    const found = judge({ ...whole, rows: [...whole.rows, row('u')] });
    expect(found).toEqual({ ...none, doubled: ['u'] });
  });

  it('finds a row under a name nobody asked for', () => {
    expect(judge({ ...whole, cut: [] })).toEqual({ ...none, doubled: ['x'] });
  });

  it('finds a row with another version or stage than acknowledged, and two different answers', () => {
    for (const other of [row('u', 'b'), row('u', 'a', 2)]) {
      const found = judge({ ...whole, rows: [other, ...whole.rows.slice(1)] });
      expect(found).toEqual({ ...none, changed: ['u'] });
    }
    expect(judge({ ...whole, acks: [...whole.acks, ack('u', 'c')] })).toEqual({
      ...none,
      changed: ['u'],
    });
  });

  it('finds a person who counts twice, not at all, or has another version than the visitor', () => {
    const withRows = (v: ReturnType<typeof row>, p: ReturnType<typeof row>) =>
      judge({ ...whole, acks: [], cut: ['v', 'p'], rows: [v, p] });
    const nothing = { ...none, compared: 0, unheard: 2 };
    expect(withRows(row('v'), row('p'))).toEqual({ ...nothing, doubled: ['p'] });
    expect(withRows(row('v', 'a', 1, false), row('p', 'a', 1, false))).toEqual({
      ...nothing,
      lost: ['p'],
    });
    expect(withRows(row('v', 'a', 1, false), row('p', 'b'))).toEqual({
      ...nothing,
      changed: ['p'],
    });
  });
});

describe('the random choices', () => {
  const plans = Array.from({ length: 1000 }, (_, i) => historyPlan(7, i));
  const asksOf = (plan: (typeof plans)[number], side: 0 | 1) =>
    plan.steps.flatMap((step) => step[side]?.asks ?? []);

  it('make 1,000 histories as the target describes them', () => {
    expect(plans.filter((plan) => plan.tenant)).toHaveLength(500);
    expect(plans.filter((plan) => plan.kill)).toHaveLength(300);
    for (const plan of plans) {
      const [one, two] = [asksOf(plan, 0), asksOf(plan, 1)].map((l) => l.map((a) => a.unit)) as [
        string[],
        string[],
      ];
      const units = new Set([...one, ...two]);
      expect(units.size).toBeGreaterThanOrEqual(20);
      expect(units.size).toBeLessThanOrEqual(60);
      // Units both ask for, and units one process asks for more than once.
      expect(one.some((unit) => two.includes(unit))).toBe(true);
      expect(plan.grows.length).toBeGreaterThanOrEqual(1);
      expect(plan.people.length > 0).toBe(!plan.tenant);
      if (plan.kill) expect(plan.steps[plan.kill.step]?.[plan.kill.side]).not.toBeNull();
    }
    expect(plans.some((plan) => asksOf(plan, 0).length > new Set(asksOf(plan, 0)).size)).toBe(true);
  });

  it('let every challenger grow in every stage and add up to 10,000', () => {
    const random = seeded(3);
    for (let i = 0; i < 200; i += 1) {
      const stages = growingShares(random, 4);
      stages.forEach((shares, no) => {
        const parts = Object.values(shares);
        expect(parts.reduce((sum, part) => sum + part, 0)).toBe(10_000);
        expect(parts.every((part) => part > 0 && part <= (parts[0] as number))).toBe(true);
        const before = Object.values(stages[no - 1] ?? {}).slice(1);
        expect(before.every((part, k) => part < (parts[k + 1] as number))).toBe(true);
      });
    }
  });

  it('are the same for the same seed', () => {
    const shape = (seed: number) => {
      const { steps, people: _, ...plan } = historyPlan(seed, 3);
      return { ...plan, sizes: steps.map((step) => step.map((call) => call?.asks.length)) };
    };
    expect(shape(11)).toEqual(shape(11));
    expect(shape(11)).not.toEqual(shape(12));
    expect(even({ seed: 5, tests: 4, units: 100 })).toMatchObject({ tests: 4 });
  });
});

describe('the tests of the measurement', () => {
  it.each(['platform', 'tenant'] as const)('pass the real gates of the %s', async (scope) => {
    const undo = useStandInKinds();
    try {
      const by = { origin: 'staff', staffId: 'staff' } as const;
      const run: GateRun = {
        by,
        read: { scope: 'tenant', tenantId: 'tenant', db: {} as never },
        off: async () => false,
        policy: async () => ({
          mode: 'staff_first',
          limits: { rev: 0, values: {}, complete: true },
        }),
        openTestsOfAi: async () => 0,
      };
      const random = seeded(9);
      const sizes = new Set<number>();
      for (let i = 0; i < 50; i += 1) {
        const [first, ...later] = growingShares(random, 4) as [Shares, ...Shares[]];
        const input = inputFor(standIns()[scope].key, first);
        const keys = Object.keys(first) as (keyof Shares)[];
        const test = {
          ...input,
          id: 'id',
          scope,
          origin: 'staff' as const,
          delivery: 'drawn' as const,
          watchedBy: 'engine' as const,
          versions: input.versions.map((version, k) => ({
            ...version,
            key: keys[k] as keyof Shares,
            droppedAt: null,
            dropCode: null,
          })),
          stages: [{ no: 1, from: '', shares: first }],
          rev: 1,
        };
        sizes.add(keys.length);
        expect(await startGate(test, run)).toEqual({ ok: true, limitsRev: 0, waived: [] });
        for (const shares of later) {
          expect(await stageGate(test, shares, by, run)).toEqual({ ok: true });
        }
      }
      expect([...sizes].sort()).toEqual([2, 3, 4]);
    } finally {
      undo();
    }
  });
});

describe('the run', () => {
  it('ends at its deadline, and lets work through that is done before', async () => {
    await expect(withDeadline(new Promise(() => {}), 20)).rejects.toThrow(/deadline/);
    await expect(withDeadline(Promise.resolve('done'), 1000)).resolves.toBe('done');
    await expect(withDeadline(Promise.reject(new Error('broke')), 1000)).rejects.toThrow('broke');
  });

  it('goes on to its readings when the database cannot be dropped', () => {
    const said = vi.spyOn(console, 'error').mockImplementation(() => {});
    const gone = () => {
      throw new Error('psql failed: no server');
    };
    expect(droppedAtEnd(gone)).toBe(false);
    expect(said).toHaveBeenCalledWith(expect.stringMatching(/not dropped: .*no server/));
    said.mockRestore();
    expect(droppedAtEnd(() => {})).toBe(true);
  });

  it('gives its children only its own database, and the mode of a software test', () => {
    const env = experimentsEnv({ OTHER_DATABASE_URL: 'postgres://prod/erp', PATH: '/bin' });
    const urls = Object.entries(env).filter(([name]) => name.includes('DATABASE_URL'));
    expect(urls.length).toBeGreaterThanOrEqual(6);
    for (const [, url] of urls) expect(new URL(url as string).pathname).toBe(`/${DATABASE}`);
    expect(env).toMatchObject({ NODE_ENV: 'test', PATH: '/bin' });
    expect(env).not.toHaveProperty('OTHER_DATABASE_URL');

    expect(() => refuseOtherDatabases(env)).not.toThrow();
    const other = { ...env, ADMIN_TENANT_DATABASE_URL: 'postgres://u:p@localhost/erp_dev' };
    expect(() => refuseOtherDatabases(other)).toThrow(/ADMIN_TENANT_DATABASE_URL/);
    expect(() => refuseOtherDatabases({})).toThrow();
  });

  it('writes a row for a reading, a miss and a measurement that broke', () => {
    const line = (value: number | null, pass: boolean) =>
      logLine('2026-12-23', 'TAB1S10', 'KTB1', { value, pass, detail: 'why' }, 'seed 1');
    expect(line(0, true)).toContain('| KTB1 | 0: why | target met;');
    expect(line(2, false)).toContain('| target missed;');
    expect(line(null, false)).toContain('no reading: why | measurement broke;');
  });
});
