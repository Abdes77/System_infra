// Tests of KAD20 (tools/kpi/ads-reach.mjs): the plan of a seed, the oracle, one made-up case per
// count that must fail, and the runs that are refused as no measurement. The measurement itself
// (worker processes, kills, the queue) is not run here.
import { describe, expect, it } from 'vitest';
import { WORKFLOW_EVENTS } from '../../../packages/workflow/src/index.ts';
import {
  COUNTS,
  countsOf,
  EVENTS,
  expectedOf,
  factsOf,
  hit,
  hitWindow,
  INPUTS,
  KILLS,
  kad20Reading,
  killsOf,
  PLANT_KILLS,
  PLANTS,
  parseArgs,
  planOf,
  plantReading,
  plantSleepMs,
  TENANTS,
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

describe('the arguments', () => {
  it('reads them, and refuses what it does not know', () => {
    const args = parseArgs(['--only', 'KAD20', '--seed', '0', '--plant', 'all', '--gate']);
    expect(args).toEqual({ only: 'KAD20', events: null, seed: 0, plant: 'all', gate: true });
    for (const bad of [
      [],
      ['--only', 'KAD19'],
      ['--only', 'KAD20', '--sede', '1'],
      ['--only', 'KAD20', '--seed', 'x'],
      ['--only', 'KAD20', '--plant', 'other'],
      ['--only', 'KAD20', '--plant', 'all', '--events', '1001'],
    ]) {
      expect(() => parseArgs(bad), bad.join(' ')).toThrow();
    }
  });
});
