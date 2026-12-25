// Tests of KAD20 and KAD21 (tools/kpi/ads-reach.mjs): the plan of a seed, the oracle, one made-up
// case per count that must fail, the time targets of KAD21 `met` and `MISSED`, and the runs that are
// refused as no measurement. The measurements themselves (worker processes, kills, the queue, the
// load of 5,000 tenants) are not run here.
import { describe, expect, it } from 'vitest';
import { WORKFLOW_EVENTS } from '../../../packages/workflow/src/index.ts';
import {
  CALLS,
  COUNTS,
  CRON_MINUTES,
  countsOf,
  cronReading,
  EVENTS,
  eventsReading,
  expectedOf,
  factsOf,
  hit,
  hitWindow,
  INDEX_ENTRIES_MAX,
  INPUTS,
  KILLS,
  kad20Reading,
  kad21Entry,
  killsOf,
  LATE_MAX_MS,
  LOAD_EVENTS,
  LOAD_TENANTS,
  loadPlanOf,
  NOT_MEASURED,
  PLANT_KILLS,
  PLANTS,
  parseArgs,
  planOf,
  plantReading,
  plantSleepMs,
  TENANTS,
  waitsOf,
} from '../ads-reach.mjs';

type Payload = Record<string, string | number>;

const FUNDS = 'advertising.funds.failed';
/** Tenant `a` has two workflows on the same event, one with `where`; `b` one; `c` none. */
const workflows = new Map([
  [
    'a',
    [
      { id: 'a1', topic: FUNDS },
      { id: 'a2', topic: FUNDS, where: { code: ['expired', 'blocked'] } },
    ],
  ],
  ['b', [{ id: 'b1', topic: FUNDS }]],
  ['c', []],
]);
const event = (id: string, tenant: string, payload: Payload, processed = true) => ({
  id,
  tenant,
  topic: FUNDS,
  payload,
  processed,
});

/** Four events that started what they should: four runs, each named by its event's audit row. */
function sound() {
  const run = (id: string, tenant: string, workflowId: string, of: string, input: Payload) => ({
    id,
    tenant,
    workflowId,
    key: `evt:${of}`,
    input,
  });
  const row = (tenant: string, of: string, started: { workflowId: string; runId: string }[]) => ({
    tenant,
    event: of,
    started,
  });
  return {
    workflows,
    events: [
      event('e1', 'a', { chargeId: 'x', code: 'expired', n: 1 }),
      event('e2', 'a', { chargeId: 'y', code: 'declined', n: 2 }),
      event('e3', 'b', { chargeId: 'z', n: 3 }),
      event('e4', 'c', { chargeId: 'v', code: 'expired', n: 4 }),
    ],
    runs: [
      run('r1', 'a', 'a1', 'e1', { charge_id: 'x', code: 'expired' }),
      run('r2', 'a', 'a2', 'e1', { code: 'expired', charge_id: 'x' }),
      run('r3', 'a', 'a1', 'e2', { charge_id: 'y', code: 'declined' }),
      run('r4', 'b', 'b1', 'e3', { charge_id: 'z' }),
    ],
    audits: [
      row('a', 'e1', [
        { workflowId: 'a1', runId: 'r1' },
        { workflowId: 'a2', runId: 'r2' },
      ]),
      row('a', 'e2', [{ workflowId: 'a1', runId: 'r3' }]),
      row('b', 'e3', [{ workflowId: 'b1', runId: 'r4' }]),
    ],
  };
}
type Facts = ReturnType<typeof sound>;
const NONE = { missing: 0, double: 0, otherTenant: 0, wrongInput: 0, unnamed: 0, unasked: 0 };
const at = <T>(list: T[], i: number): T => list[i] as T;

describe('the plan of a seed', () => {
  const plan = planOf({ seed: 7 });

  it('is the same for the same seed, and another for another', () => {
    expect(planOf({ seed: 7 })).toEqual(plan);
    expect(planOf({ seed: 8 })).not.toEqual(plan);
    const kills = (seed: number) => {
      const drawn = killsOf(seed);
      return Array.from({ length: 200 }, () => drawn.next().value);
    };
    expect(kills(7)).toEqual(kills(7));
    expect(kills(7)).not.toEqual(kills(8));
    expect(new Set(kills(7).map((k) => k?.slot))).toEqual(new Set([0, 1]));
  });

  it('has 100 tenants, 80 of them with one or two workflows, some with where', () => {
    expect(plan.tenants).toHaveLength(TENANTS);
    const sizes = plan.tenants.map((t) => t.workflows.length);
    expect(sizes.slice(0, 80).every((n) => n === 1 || n === 2)).toBe(true);
    expect(sizes.slice(0, 80)).toContain(2);
    expect(sizes.slice(80).every((n) => n === 0)).toBe(true);
    const all = plan.tenants.flatMap((t) => t.workflows);
    expect(all.some((w) => 'where' in w)).toBe(true);
    expect(all.some((w) => !('where' in w))).toBe(true);
  });

  it('has 10,000 events of every topic and tenant, 5 % again and 5 % twice', () => {
    expect(plan.events).toHaveLength(EVENTS);
    expect(plan.events.map((e) => e.payload.n)).toEqual(plan.events.map((_, n) => n));
    expect(new Set(plan.events.map((e) => e.topic))).toEqual(new Set(Object.keys(INPUTS)));
    expect(new Set(plan.events.map((e) => e.tenant)).size).toBe(TENANTS);
    const of = (kind: string) => plan.events.filter((e) => e.delivery === kind).length;
    expect([of('again'), of('twice')]).toEqual([500, 500]);
  });

  it('sleeps 30 to 200 ms between the two commits of the planted job', () => {
    const all = Array.from({ length: 500 }, (_, n) => plantSleepMs(7, n));
    expect(Math.min(...all)).toBeGreaterThanOrEqual(30);
    expect(Math.max(...all)).toBeLessThanOrEqual(200);
    expect(new Set(all).size).toBeGreaterThan(50);
  });
});

describe('the oracle', () => {
  it('has the topics and inputs of the settled list, which are those of the product', () => {
    const product = WORKFLOW_EVENTS.map((e) => [e.topic, e.inputs.map((i) => [i.name, i.member])]);
    expect(Object.entries(INPUTS)).toEqual(product);
  });

  const starts = (topic: string, payload: Payload, where?: Record<string, string[]>) =>
    expectedOf({ topic, payload }, [{ id: 'w', topic, ...(where ? { where } : {}) }]);

  it('reads the listed members that are text, by their name in the workflow', () => {
    expect(starts(FUNDS, { chargeId: 'x', code: 7, note: 'no input' })).toEqual([
      { workflowId: 'w', input: { charge_id: 'x' } },
    ]);
    expect(starts(FUNDS, { code: '' })).toEqual([{ workflowId: 'w', input: { code: '' } }]);
  });

  it('cuts a text at 200 characters, a character of two units counted once', () => {
    const [run] = starts(FUNDS, { code: '😀'.repeat(201) });
    expect(run?.input).toEqual({ code: '😀'.repeat(200) });
  });

  it('starts a workflow only on its topic and where every name has one of its values', () => {
    const both = { charge_id: ['x'], code: ['expired', 'blocked'] };
    expect(starts(FUNDS, { chargeId: 'x', code: 'blocked' }, both)).toHaveLength(1);
    expect(starts(FUNDS, { chargeId: 'x', code: 'declined' }, both)).toEqual([]);
    expect(starts(FUNDS, { code: 'blocked' }, both)).toEqual([]);
    const other = [{ id: 'w', topic: 'advertising.funds.received' }];
    expect(expectedOf({ topic: FUNDS, payload: {} }, other)).toEqual([]);
  });
});

describe('the counts', () => {
  it('are all 0 when every event started its runs once', () => {
    expect(countsOf(sound())).toEqual({ ...NONE, expected: 4 });
  });

  const after = (change: (facts: Facts) => void) => {
    const facts = sound();
    change(facts);
    return countsOf(facts);
  };

  it('missing: a run that is not there', () => {
    expect(after((f) => f.runs.splice(1, 1))).toEqual({ ...NONE, expected: 4, missing: 1 });
  });

  it('missing: also for an event nobody took', () => {
    const counts = after((f) => {
      f.events.push(event('e5', 'b', { chargeId: 'q' }, false));
    });
    expect(counts).toEqual({ ...NONE, expected: 5, missing: 1 });
  });

  it('double: a second run of the same event and workflow', () => {
    const counts = after((f) => {
      f.runs.push({ ...at(f.runs, 3), id: 'r5' });
      at(f.audits, 2).started.push({ workflowId: 'b1', runId: 'r5' });
    });
    expect(counts).toEqual({ ...NONE, expected: 4, double: 1 });
  });

  it('double: a run nothing asked for, because its where does not hold', () => {
    const counts = after((f) => {
      f.runs.push({ ...at(f.runs, 2), id: 'r5', workflowId: 'a2' });
      at(f.audits, 1).started.push({ workflowId: 'a2', runId: 'r5' });
    });
    expect(counts).toEqual({ ...NONE, expected: 4, double: 1, unasked: 1 });
  });

  it('double: a run whose key names no event', () => {
    const counts = after((f) => {
      f.runs.push({ ...at(f.runs, 3), id: 'r5', key: `evt:${FUNDS}` });
    });
    expect(counts).toEqual({ ...NONE, expected: 4, double: 1, unasked: 1 });
  });

  it('otherTenant: a run in another tenant than its event, which then misses its own', () => {
    const counts = after((f) => {
      at(f.runs, 3).tenant = 'c';
    });
    expect(counts).toEqual({ ...NONE, expected: 4, missing: 1, otherTenant: 1 });
  });

  it('otherTenant: a run in the tenant of the event of a workflow that is not its own', () => {
    const counts = after((f) => {
      f.runs.push({ ...at(f.runs, 3), id: 'r5', workflowId: 'a1' });
    });
    expect(counts).toEqual({ ...NONE, expected: 4, otherTenant: 1 });
  });

  it('wrongInput: a value that differs, one that is absent, one too many', () => {
    const wrong = (input: Payload) =>
      after((f) => {
        at(f.runs, 0).input = input;
      });
    const one = { ...NONE, expected: 4, wrongInput: 1 };
    expect(wrong({ charge_id: 'x', code: 'blocked' })).toEqual(one);
    expect(wrong({ charge_id: 'x' })).toEqual(one);
    expect(wrong({ charge_id: 'x', code: 'expired', n: 1 })).toEqual(one);
  });

  it('unnamed: a run no audit row of its own event names as started', () => {
    const one = { ...NONE, expected: 4, unnamed: 1 };
    expect(after((f) => at(f.audits, 2).started.pop())).toEqual(one);
    // Named by the row of another event of the tenant, or by a row in another tenant.
    const moved = after((f) => {
      at(f.audits, 1).started.push(...at(f.audits, 0).started.splice(0, 1));
    });
    expect(moved).toEqual(one);
    const elsewhere = after((f) => {
      at(f.audits, 2).tenant = 'a';
    });
    expect(elsewhere).toEqual(one);
  });

  it('unnamed: a run two audit rows of its event name', () => {
    const counts = after((f) => {
      f.audits.push({ ...at(f.audits, 2) });
    });
    expect(counts).toEqual({ ...NONE, expected: 4, unnamed: 1 });
  });

  it('of some events only: what belongs to the others is left out', () => {
    const facts = sound();
    at(facts.audits, 0).started.pop();
    at(facts.audits, 2).started.pop();
    expect(countsOf(facts)).toMatchObject({ unnamed: 2, expected: 4 });
    const some = { ...factsOf(facts, new Set(['e2', 'e3'])), workflows };
    expect(countsOf(some)).toEqual({ ...NONE, expected: 2, unnamed: 1 });
  });

  it('settled: an event still open misses neither its run nor its name yet', () => {
    const facts = sound();
    facts.events.push(event('e5', 'b', { chargeId: 'q' }, false));
    at(facts.events, 0).processed = false;
    facts.audits.splice(0, 1);
    expect(countsOf({ ...facts, settled: true })).toEqual({ ...NONE, expected: 5 });
    expect(countsOf(facts)).toMatchObject({ missing: 1, unnamed: 2 });
  });
});

const KILL = { pid: 9, gone: true, effects: 4, open: 2, between: 0, left: 30 };
const kills = (n: number, more = {}) => Array.from({ length: n }, () => ({ ...KILL, ...more }));

describe('the reading of KAD20', () => {
  const good = () => ({
    seed: 7,
    events: EVENTS,
    kills: kills(KILLS),
    counts: { ...NONE, expected: 6000 },
    deliveries: { again: 500, twice: 500, together: 400 },
  });

  it('passes with five counts of 0, and holds seed, events and kills', () => {
    const r = kad20Reading({ ...good(), kills: [...kills(KILLS), ...kills(3, { open: 0 })] });
    expect(r.pass).toBe(true);
    expect(r.value).toEqual({
      seed: 7,
      events: EVENTS,
      kills: KILLS,
      missing: 0,
      double: 0,
      otherTenant: 0,
      wrongInput: 0,
      unnamed: 0,
    });
    expect(r.detail).toContain('seed 7');
    expect(r.detail).toContain('3 more kills hit no such job');
  });

  it.each(COUNTS)('fails on one %s', (name) => {
    const r = kad20Reading({ ...good(), counts: { ...NONE, expected: 6000, [name]: 1 } });
    expect(r.pass).toBe(false);
    expect(r.value).toMatchObject({ [name]: 1 });
  });

  it('is refused below 10,000 events', () => {
    expect(() => kad20Reading({ ...good(), events: EVENTS - 1 })).toThrow(/no measurement.*fewer/);
  });

  it('is refused below 100 kills that hit a process with work open', () => {
    expect(() => kad20Reading({ ...good(), kills: kills(KILLS - 1) })).toThrow(/no measurement/);
    for (const idle of [{ gone: false }, { effects: 0 }, { open: 0 }, { left: 0 }]) {
      expect(hit({ ...KILL, ...idle })).toBe(false);
      const list = [...kills(KILLS - 1), ...kills(5, idle)];
      expect(() => kad20Reading({ ...good(), kills: list })).toThrow(/99 kills/);
    }
  });

  it('is a miss, not refused, when a lost event could not be delivered again', () => {
    const deliveries = { ...good().deliveries, again: 499 };
    const counts = { ...NONE, expected: 6000, missing: 1 };
    expect(kad20Reading({ ...good(), deliveries, counts })).toMatchObject({ pass: false });
  });

  it('is refused when an event was not delivered twice, or nothing was to start', () => {
    for (const less of [{ again: 499 }, { twice: 499 }, { together: 0 }]) {
      const deliveries = { ...good().deliveries, ...less };
      expect(() => kad20Reading({ ...good(), deliveries })).toThrow(/no measurement/);
    }
    const counts = { ...NONE, expected: 0 };
    expect(() => kad20Reading({ ...good(), counts })).toThrow(/no measurement/);
  });
});

describe('the verdict on a planted fault', () => {
  it('finds each by its own count only', () => {
    for (const [plant, { count }] of Object.entries(PLANTS)) {
      const many = kills(PLANT_KILLS, { between: 1 });
      const found = plantReading({ plant, kills: many, counts: { ...NONE, [count]: 2 } });
      expect(found).toMatchObject({ found: true, n: 2, kills: PLANT_KILLS });
      const others = Object.fromEntries(COUNTS.map((name) => [name, name === count ? 0 : 3]));
      expect(plantReading({ plant, kills: many, counts: others }).found).toBe(false);
    }
  });

  it('is refused below 5 kills, for commit_after_start only those between the two commits', () => {
    const counts = { ...NONE, missing: 1, unnamed: 1 };
    const verdict = (plant: string, list: object[]) => () =>
      plantReading({ plant, kills: list, counts });
    expect(verdict('key_without_event', kills(PLANT_KILLS - 1))).toThrow(/no measurement/);
    expect(verdict('key_without_event', kills(PLANT_KILLS))).not.toThrow();
    const outside = [...kills(PLANT_KILLS - 1, { between: 1 }), ...kills(20)];
    expect(verdict('commit_after_start', outside)).toThrow(/4 kills hit between the two commits/);
    expect(hitWindow({ ...KILL, between: 1, gone: false })).toBe(false);
  });
});

describe('the load of KAD21', () => {
  const plan = loadPlanOf({ seed: 7 });

  it('is 100,000 events of 5,000 tenants, 20 each, 1,500 of them with one workflow', () => {
    expect(plan.tenants).toHaveLength(5000);
    expect(plan.events).toHaveLength(100_000);
    const each = new Map<number, number>();
    for (const { tenant } of plan.events) each.set(tenant, (each.get(tenant) ?? 0) + 1);
    expect(each.size).toBe(5000);
    expect(new Set(each.values())).toEqual(new Set([20]));
    const waiting = plan.tenants.filter((t) => t.workflows.length > 0);
    expect(waiting).toHaveLength(1500);
    expect(new Set(waiting.map((t) => t.workflows[0]?.topic))).toEqual(
      new Set(Object.keys(INPUTS)),
    );
  });

  it('has 30,000 events that start a run, each of a tenant whose workflow waits for it', () => {
    const starts = plan.events.filter((e) => {
      const workflows = at(plan.tenants, e.tenant).workflows.map((w) => ({ id: 'w', ...w }));
      return expectedOf(e, workflows).length === 1;
    });
    expect(starts).toHaveLength(30_000);
    expect(starts.every((e) => e.tenant % 10 < 3)).toBe(true);
  });

  it('lets every tenant have its turn before one comes again, so the index of 1,000 never helps', () => {
    for (const turn of [0, 7, 19]) {
      const part = plan.events.slice(turn * 5000, (turn + 1) * 5000);
      expect(new Set(part.map((e) => e.tenant)).size).toBe(5000);
    }
  });

  it('is the same for the same seed, also when more events follow', () => {
    const more = loadPlanOf({ seed: 7, events: 101_000 });
    expect(more.events.slice(0, 100_000)).toEqual(plan.events);
    expect(more.events[100_500]?.payload.n).toBe(100_500);
    expect(loadPlanOf({ seed: 8 }).events[0]).not.toEqual(plan.events[0]);
  });
});

describe('the time from an event to its run', () => {
  it('is that of the event the key names, and only of the events that count', () => {
    const events = [
      { id: 'a', at: 1000, payload: { n: 1 } },
      { id: 'b', at: 2000, payload: { n: 200 } },
    ];
    const runs = [
      { key: 'evt:a', at: 1500, stepAt: 1900 },
      { key: 'evt:b', at: 9000, stepAt: null },
    ];
    expect(waitsOf({ events, runs })).toEqual({ runs: [500, 7000], steps: [900] });
    const counted = (e: { payload: { n: number } }) => e.payload.n < 100;
    expect(waitsOf({ events, runs }, counted)).toEqual({ runs: [500], steps: [900] });
  });
});

/** The facts of a run of KAD21 that meets everything. */
const load = () => ({
  seed: 7,
  minutes: 60,
  tenants: LOAD_TENANTS,
  waiting: 1500,
  events: LOAD_EVENTS,
  sent: LOAD_EVENTS + 5000,
  undone: 0,
  lateMs: 40,
  counts: { ...NONE, expected: 31_500 },
  waits: { runs: Array(30_000).fill(900), steps: Array(30_000).fill(1500) },
  rounds: [40, 41, 90, 40, 42].map((ms) => ({
    before: Array(CALLS).fill(ms),
    during: Array(CALLS).fill(ms + 1),
    busyBefore: 10,
    busyDuring: 45,
  })),
  needPerSecond: 36.1,
  cores: 4,
  worker: {
    eventJobs: LOAD_EVENTS + 5000,
    indexMax: INDEX_ENTRIES_MAX,
    reads: 100_000,
    readsMax: 1,
    rssMb: 700,
    perSecond: 36.1,
    allPerSecond: 50,
    core: 0.4,
  },
});
type Load = ReturnType<typeof load>;
const readingOf = (change: (facts: Load) => void) => {
  const facts = load();
  change(facts);
  return eventsReading(facts);
};
/** Rounds whose p95 is `before` without the load and `during` with it. */
const roundsOf = (pairs: [number, number][]) =>
  pairs.map(([before, during]) => ({
    ...at(load().rounds, 0),
    before: Array(CALLS).fill(before),
    during: Array(CALLS).fill(during),
  }));

describe('the reading of the first half of KAD21', () => {
  it('is correct and meets both time targets', () => {
    const { correct, value, detail } = readingOf(() => {});
    expect(correct).toBe(true);
    expect(value).toMatchObject({ missing: 0, indexEntries: 1000, configReadsPerEvent: 1 });
    // The medians of the rounds, 41 and 42: the slow third round does not decide.
    expect(value.targets.list).toMatchObject({ verdict: 'met', beforeMs: 41, duringMs: 42 });
    expect(value.targets.wait).toMatchObject({ verdict: 'met', p95S: 0.9, largestS: 0.9 });
    expect(value.targets.wait).not.toHaveProperty('cause');
    expect(detail).toContain('one worker, which takes 4 jobs of queue automation at once');
    expect(detail).toContain('in 60 minutes and');
    expect(readingOf((f) => (f.minutes = 20)).detail).toContain('in 20 minutes instead of 60');
  });

  it.each(COUNTS)('is not correct with one %s', (name) => {
    const r = readingOf((f) => (f.counts = { ...f.counts, [name]: 1 }));
    expect(r.correct).toBe(false);
    expect(r.value).toMatchObject({ [name]: 1, correct: false });
  });

  it('is not correct when the index held one tenant too many, or an event read twice', () => {
    expect(readingOf((f) => (f.worker.indexMax = INDEX_ENTRIES_MAX + 1)).correct).toBe(false);
    expect(readingOf((f) => (f.worker.readsMax = 2)).correct).toBe(false);
  });

  it('a run that never came is missing, and its time is MISSED whatever the others took', () => {
    const r = readingOf((f) => {
      f.counts.missing = 1;
      f.undone = 1;
      f.waits.runs.pop();
    });
    expect(r.correct).toBe(false);
    expect(r.value.targets.wait).toMatchObject({ verdict: 'MISSED', cause: '1 runs never came' });
  });

  it('one run after more than 5 minutes is MISSED with a cause, and no failure of the gate', () => {
    expect(readingOf((f) => (f.waits.runs[5] = 300_000)).value.targets.wait.verdict).toBe('met');
    const r = readingOf((f) => (f.waits.runs[5] = 300_001));
    expect(r.correct).toBe(true);
    expect(r.value.targets.wait.verdict).toBe('MISSED');
    expect(r.value.targets.wait.cause).toContain('36.1');
  });

  it('a list 1.05 times as slow is met, more is MISSED with a cause, and no failure', () => {
    const list = (during: number) => {
      const r = readingOf((f) => {
        f.rounds = roundsOf([
          [100, during],
          [100, during],
          [100, 100],
        ]);
      });
      expect(r.correct).toBe(true);
      return r.value.targets.list;
    };
    expect(list(105)).toMatchObject({ verdict: 'met', ratio: 1.05 });
    // Not rounded to 1.05 first.
    expect(list(105.01).verdict).toBe('MISSED');
    expect(list(150)).toMatchObject({ verdict: 'MISSED', ratio: 1.5 });
    expect(list(150).cause).toContain('45 % busy');
  });

  it.each<[string, (f: Load) => void]>([
    ['too few events', (f) => (f.events = LOAD_EVENTS - 1)],
    ['too few tenants', (f) => (f.tenants = LOAD_TENANTS - 1)],
    ['a writer behind its times', (f) => (f.lateMs = LATE_MAX_MS + 1)],
    ['two rounds', (f) => (f.rounds = f.rounds.slice(0, 2))],
    ['a round with too few calls', (f) => at(f.rounds, 1).during.pop()],
    ['events nobody did', (f) => (f.undone = 1)],
    ['event jobs the worker did not see', (f) => f.worker.eventJobs--],
    ['an index that was never full', (f) => (f.worker.indexMax = INDEX_ENTRIES_MAX - 1)],
    ['no configuration read seen', (f) => (f.worker.reads = 0)],
    ['nothing to start', (f) => (f.counts.expected = 0)],
    ['no time of any run', (f) => (f.waits.runs = [])],
  ])('is refused with %s', (_what, change) => {
    expect(() => readingOf(change)).toThrow(/no measurement/);
  });
});

describe('the reading of the cron alone', () => {
  const pass = { ran: true, dispatched: 100, jobs: 150, failed: 0, ms: 12_000 };
  const facts = { seed: 7, minutes: 60, sent: 16_670, done: 1000 };

  it('is the events a minute, without a target', () => {
    const { value } = cronReading({ ...facts, passes: Array(CRON_MINUTES).fill(pass) });
    expect(value).toMatchObject({ passes: 10, eventsPerMinute: 100, sentPerMinute: 1667 });
    expect(value).not.toHaveProperty('targets');
  });

  it('is refused with a pass too few, or one a live worker kept away', () => {
    const nine = Array(CRON_MINUTES - 1).fill(pass);
    expect(() => cronReading({ ...facts, passes: nine })).toThrow(/no measurement/);
    const kept = [...nine, { ...pass, ran: false, jobs: 0 }];
    expect(() => cronReading({ ...facts, passes: kept })).toThrow(/no measurement/);
  });
});

describe('the entry of KAD21', () => {
  const good = () => readingOf(() => {});
  const slow = () => readingOf((f) => (f.waits.runs[0] = 400_000));

  it('is no pass while the second half is not measured', () => {
    const entry = kad21Entry(undefined, { events: good() });
    expect(entry.pass).toBe(false);
    expect(entry.value).toMatchObject({ rest: NOT_MEASURED, cron: NOT_MEASURED });
    expect(entry.value.events.targets.wait.verdict).toBe('met');
    expect(entry.detail).toContain(`rest: ${NOT_MEASURED}`);
  });

  it('is a pass with both halves correct and no target missed, whatever the cron carries', () => {
    const cron = { value: { eventsPerMinute: 1 }, detail: 'the cron' };
    const first = kad21Entry(undefined, { events: good(), cron });
    const both = kad21Entry(first, { rest: good() });
    expect(both.pass).toBe(true);
    expect(both.value.cron).toMatchObject({ eventsPerMinute: 1 });
    expect(both.detail).toContain('targets missed: none');
  });

  it('is no pass with a target missed or a half that is not correct', () => {
    const missed = kad21Entry(undefined, { events: slow(), rest: good() });
    expect(missed.pass).toBe(false);
    expect(missed.detail).toContain('targets missed: wait');
    expect(missed.value.events.targets.wait.verdict).toBe('MISSED');
    const wrong = readingOf((f) => (f.counts.double = 1));
    expect(kad21Entry(undefined, { events: good(), rest: wrong }).pass).toBe(false);
  });

  it('keeps the parts that were not measured again', () => {
    const old = kad21Entry(undefined, { events: slow() });
    const next = kad21Entry(old, { cron: { value: { eventsPerMinute: 3 }, detail: 'd' } });
    expect(next.value.events).toEqual(old.value.events);
    expect(next.pass).toBe(false);
  });
});

describe('the arguments', () => {
  it('reads them, and refuses what it does not know', () => {
    const none = { events: null, seed: null, plant: null, part: null, minutes: null, gate: false };
    const args = parseArgs(['--only', 'KAD20', '--seed', '0', '--plant', 'all', '--gate']);
    expect(args).toEqual({ ...none, only: 'KAD20', seed: 0, plant: 'all', gate: true });
    const half = parseArgs(['--only', 'KAD21', '--part', 'events', '--minutes', '20', '--gate']);
    expect(half).toEqual({ ...none, only: 'KAD21', part: 'events', minutes: 20, gate: true });
    for (const bad of [
      [],
      ['--only', 'KAD19'],
      ['--only', 'KAD20', '--sede', '1'],
      ['--only', 'KAD20', '--seed', 'x'],
      ['--only', 'KAD20', '--plant', 'other'],
      ['--only', 'KAD20', '--plant', 'all', '--events', '1001'],
      ['--only', 'KAD20', '--minutes', '20'],
      ['--only', 'KAD20', '--part', 'events'],
      ['--only', 'KAD21'],
      ['--only', 'KAD21', '--part', 'other'],
      ['--only', 'KAD21', '--part', 'events', '--minutes', '0'],
      ['--only', 'KAD21', '--part', 'events', '--plant', 'all'],
      ['--only', 'KAD21', '--part', 'cron', '--gate'],
    ]) {
      expect(() => parseArgs(bad), bad.join(' ')).toThrow();
    }
  });
});
