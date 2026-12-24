// The totals of a tenant's day (TSI1S06): counted from the rows and set as a whole, whatever order
// the rows, the figures, the quiet reasons and the calls come in; and the tenant's own mean.
import { type AutomationTotals, getTenantDb, platformApi, type SqlRunner } from '@erp/db';
import { newId } from '@erp/db/id';
import { createTestTenant, withConn } from '@erp/db/testing';
import * as fc from 'fast-check';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  automationHooks,
  meanBefore,
  putTotals,
  resetAutomationMemoryForTests,
  resetAutomationsForTests,
  type UnitFigure,
} from '../../src/automations/index.ts';
import {
  addVersion,
  automation,
  goodRun,
  never,
  newKey,
  type Platform,
  planted,
  pointTo,
  secretError,
  totalsOf,
  unitsOf,
  ZERO,
} from './support.ts';

let logged: string[] = [];
beforeEach(() => {
  logged = [];
  vi.spyOn(console, 'warn').mockImplementation((...args) => {
    const line = args.join(' ');
    if (line.startsWith('automations.')) logged.push(line);
  });
});
afterEach(() => {
  vi.restoreAllMocks();
  automationHooks.platform = null;
  resetAutomationMemoryForTests();
  resetAutomationsForTests();
});

const HOUR = 3_600_000;
const DAY = 24 * HOUR;
/** The start of the UTC day `ago` days before today, in milliseconds. */
const dayStart = (ago: number) => Math.floor(Date.now() / DAY) * DAY - ago * DAY;
const dayText = (ms: number) => new Date(ms).toISOString().slice(0, 10);

interface Model {
  unit: string;
  number: number;
  trialId: string;
  arm: 'new' | 'old' | null;
  stage: number;
  beganAt: number;
  runs: number;
  failures: number;
  touches: number;
  mosts: number;
  quiet: string[];
  figures: Record<string, UnitFigure>;
}
const model = (over: Partial<Model> = {}): Model => ({
  unit: newId(),
  number: 1,
  trialId: ZERO,
  arm: null,
  stage: 0,
  beganAt: dayStart(1) + HOUR,
  runs: 1,
  failures: 0,
  touches: 0,
  mosts: 0,
  quiet: [],
  figures: {},
  ...over,
});
/** Writes the row as it is now. */
const store = (db: SqlRunner, tenantId: string, key: string, r: Model) =>
  db.query(
    `insert into tenant.automation_units (tenant_id, key, unit, number, trial_id, arm, stage,
       began_at, runs, failures, touches, mosts, quiet, figures)
     values ($1::uuid, $2, $3, $4::int, $5::uuid, $6, $7::int, $8::text::timestamptz, $9::int,
       $10::int, $11::int, $12::int, array(select jsonb_array_elements_text($13::text::jsonb)),
       $14::text::jsonb)
     on conflict (tenant_id, key, unit, number, trial_id) do update set runs = excluded.runs,
       failures = excluded.failures, touches = excluded.touches, mosts = excluded.mosts,
       quiet = excluded.quiet, figures = excluded.figures`,
    [
      tenantId,
      key,
      r.unit,
      r.number,
      r.trialId,
      r.arm,
      r.stage,
      new Date(r.beganAt).toISOString(),
      r.runs,
      r.failures,
      r.touches,
      r.mosts,
      JSON.stringify(r.quiet),
      JSON.stringify(r.figures),
    ],
  );
/** A connection on which the tenant is set, for many small writes. */
const asTenant = <T>(tenantId: string, fn: (db: SqlRunner) => Promise<T>): Promise<T> =>
  withConn('client', 'tenant', async (db) => {
    await db.query(`select set_config('app.tenant_id', $1, false)`, [tenantId]);
    return fn(db);
  });
const storeAll = (tenantId: string, key: string, rows: Model[]) =>
  asTenant(tenantId, async (db) => {
    for (const row of rows) await store(db, tenantId, key, row);
  });

/** The definition's figures (support.ts): hours after which each is finished; a grade has none. */
const AFTER: Record<string, number> = { kept: 336, opened: 24 };
const FIGURES = ['kept', 'opened', 'grade'];

/** The totals of one group, counted one row after the other. */
function count(rows: Model[]): AutomationTotals & { seq: number } {
  const totals: AutomationTotals & { seq: number } = {
    units: 0,
    counted: 0,
    runs: 0,
    failures: 0,
    touches: 0,
    mosts: 0,
    quiet: {},
    dueAt: null,
    pairs: 0,
    figures: {},
    seq: 0,
  };
  let due = Number.POSITIVE_INFINITY;
  for (const r of rows) {
    totals.units += 1;
    if (r.arm !== null) totals.counted += 1;
    totals.runs += r.runs;
    if (r.failures > 0) totals.failures += 1;
    if (r.touches > 0) totals.touches += 1;
    if (r.mosts > 0) totals.mosts += 1;
    for (const reason of r.quiet) totals.quiet[reason] = (totals.quiet[reason] ?? 0) + 1;
    totals.seq += r.runs + r.quiet.length + Object.keys(r.figures).length;
    for (const [figure, hours] of Object.entries(AFTER)) {
      if (!(figure in r.figures)) due = Math.min(due, r.beganAt + hours * HOUR);
    }
    for (const figure of FIGURES) {
      const value = r.figures[figure]?.value;
      if (value === null || value === undefined) continue;
      totals.figures[figure] ??= {
        counted: { n: 0, sum: 0, squares: 0, nonZero: 0 },
        all: { n: 0, sum: 0, squares: 0, nonZero: 0 },
      };
      const { counted, all } = totals.figures[figure];
      for (const t of r.arm === null ? [all] : [all, counted]) {
        t.n += 1;
        t.sum += value;
        t.squares += value * value;
        if (value !== 0) t.nonZero += 1;
      }
    }
  }
  totals.dueAt = Number.isFinite(due) ? new Date(due).toISOString() : null;
  return totals;
}
const groupOf = (r: Pick<Model, 'number' | 'trialId' | 'stage'>) =>
  `${r.number} ${r.trialId} ${r.stage}`;
function plainCount(rows: Model[]): Record<string, unknown> {
  const groups = new Map<string, Model[]>();
  for (const r of rows) groups.set(groupOf(r), [...(groups.get(groupOf(r)) ?? []), r]);
  return Object.fromEntries([...groups].map(([name, own]) => [name, count(own)]));
}
async function stored(key: string, tenantId: string, day: string) {
  const rows = (await totalsOf(key, tenantId)).filter((t) => t.day === day);
  return Object.fromEntries(
    rows.map(({ number, trial, stage, day: _, ...totals }) => [
      groupOf({ number, trialId: trial, stage }),
      totals,
    ]),
  );
}

// ---------- the property ----------

const TRIAL = newId();
// Values with few binary digits, so that a sum does not depend on the order it is made in.
const value = fc.option(fc.integer({ min: 0, max: 80 }).map((n) => n / 8));
const change = fc.oneof(
  fc.record({ do: fc.constant('run' as const), row: fc.nat(), kind: fc.nat({ max: 3 }) }),
  fc.record({
    do: fc.constant('quiet' as const),
    row: fc.nat(),
    reason: fc.constantFrom('stop', 'taken_over'),
  }),
  fc.record({
    do: fc.constant('figure' as const),
    row: fc.nat(),
    figure: fc.constantFrom(...FIGURES),
    value,
  }),
);
const row = fc.record({
  do: fc.constant('row' as const),
  number: fc.integer({ min: 1, max: 2 }),
  side: fc.constantFrom(
    { trialId: ZERO, arm: null, stage: 0 },
    { trialId: ZERO, arm: null, stage: 0 },
    { trialId: TRIAL, arm: 'new' as const, stage: 1 },
    { trialId: TRIAL, arm: 'old' as const, stage: 1 },
    { trialId: TRIAL, arm: 'old' as const, stage: 2 },
  ),
  at: fc.oneof(fc.constantFrom(0, DAY - 1), fc.integer({ min: 0, max: DAY - 1 })),
});
const history = fc.record({
  steps: fc.tuple(row, fc.array(fc.oneof(row, change), { maxLength: 9 })),
  /** After which steps the totals are computed, and in which order those calls arrive. */
  sends: fc.array(fc.boolean(), { minLength: 10, maxLength: 10 }),
  order: fc.array(fc.nat(), { minLength: 40, maxLength: 40 }),
});

function apply(
  rows: Model[],
  step: { do: string } & Record<string, unknown>,
  start: number,
): Model {
  if (step.do === 'row') {
    const { number, side, at } = step as unknown as {
      number: number;
      side: Pick<Model, 'trialId' | 'arm' | 'stage'>;
      at: number;
    };
    const made = model({ number, ...side, beganAt: start + at });
    rows.push(made);
    return made;
  }
  const r = rows[(step.row as number) % rows.length] as Model;
  if (step.do === 'run') {
    r.runs += 1;
    if (step.kind === 1) r.failures += 1;
    if (step.kind === 2) r.touches += 1;
    if (step.kind === 3) r.mosts += 2;
  } else if (step.do === 'quiet') {
    if (!r.quiet.includes(step.reason as string)) r.quiet.push(step.reason as string);
  } else {
    r.figures[step.figure as string] ??= {
      value: step.value as number | null,
      at: new Date(start).toISOString(),
      raw: 3,
    };
  }
  return r;
}

describe('the totals of a day', () => {
  // 200 days in eight parts, each a tenant with a day of its own per history.
  it.each([1, 2, 3, 4, 5, 6, 7, 8])(
    'equal a plain count, whatever order the calls arrive in (25 made-up days, part %i)',
    async (part) => {
      const { key } = await planted();
      const { tenantId } = await createTestTenant();
      const db = getTenantDb(tenantId);
      let ago = 0;
      await asTenant(tenantId, (conn) =>
        fc.assert(
          fc.asyncProperty(history, async ({ steps: [first, more], sends, order }) => {
            ago = (ago + 1) % 170;
            const start = dayStart(ago);
            // The day of a history that is tried again smaller begins empty.
            const at = [tenantId, key, new Date(start).toISOString()];
            await conn.query(
              `delete from tenant.automation_units where tenant_id = $1::uuid and key = $2
                  and began_at >= $3::text::timestamptz
                  and began_at < $3::text::timestamptz + interval '1 day'`,
              at,
            );
            type Put = Parameters<Platform['automation_totals_put']>;
            const puts: Put[] = [];
            automationHooks.platform = {
              automation_state: never,
              automation_content: never,
              automation_totals_put: async (...args) => {
                puts.push(args);
                return true;
              },
            };
            const rows: Model[] = [];
            const steps = [first, ...more];
            for (const [i, step] of steps.entries()) {
              await store(conn, tenantId, key, apply(rows, step, start));
              if (sends[i] || i === steps.length - 1) await putTotals(db, key, dayText(start));
            }
            // The calls reach the platform in an order of their own.
            const mixed = puts
              .map((put, i) => ({ put, place: order[i % order.length] ?? 0 }))
              .sort((a, b) => a.place - b.place);
            for (const { put } of mixed) await platformApi().automation_totals_put(...put);
            expect(await stored(key, tenantId, dayText(start))).toEqual(plainCount(rows));
          }),
          { numRuns: 25, seed: 20261224 + part },
        ),
      );
      expect(logged).toEqual([]);
    },
  );

  it('are those of the day in UTC on which the units began, for one tenant and automation', async () => {
    const { key } = await planted();
    const other = await planted();
    const [one, two] = [await createTestTenant(), await createTestTenant()];
    const start = dayStart(40);
    await storeAll(one.tenantId, key, [
      model({ beganAt: start - 1 }),
      model({ beganAt: start }),
      model({ beganAt: start + DAY - 1 }),
      model({ beganAt: start + DAY }),
    ]);
    await storeAll(one.tenantId, other.key, [model({ beganAt: start })]);
    await storeAll(two.tenantId, key, [model({ beganAt: start })]);
    await putTotals(getTenantDb(one.tenantId), key, dayText(start));
    expect(await totalsOf(key, one.tenantId)).toMatchObject([{ day: dayText(start), units: 2 }]);
    expect(await totalsOf(other.key, one.tenantId)).toEqual([]);
    expect(await totalsOf(key, two.tenantId)).toEqual([]);
  });

  it('are due at the next figure that is missing; a grade is not waited for', async () => {
    const { key } = await planted();
    const { tenantId } = await createTestTenant();
    const start = dayStart(3);
    const done = { value: null, at: new Date(start).toISOString() };
    const due = async (figures: Model['figures']) => {
      const r = model({ unit: 'u', beganAt: start, figures });
      await storeAll(tenantId, key, [r]);
      await putTotals(getTenantDb(tenantId), key, dayText(start));
      return (await totalsOf(key, tenantId))[0]?.dueAt;
    };
    expect(await due({})).toBe(new Date(start + 24 * HOUR).toISOString());
    expect(await due({ opened: done })).toBe(new Date(start + 336 * HOUR).toISOString());
    expect(await due({ opened: done, kept: done })).toBeNull();
  });

  it('pass over a figure and a reason the definition has no longer', async () => {
    const { key } = await planted();
    const { tenantId } = await createTestTenant();
    const start = dayStart(3);
    const at = new Date(start).toISOString();
    const figures = Object.fromEntries(
      ['old_one', 'Old 2', 'x', 'y', 'opened'].map((name) => [name, { value: 1, at }]),
    );
    await storeAll(tenantId, key, [model({ beganAt: start, quiet: ['Bored 1', 'stop'], figures })]);
    await putTotals(getTenantDb(tenantId), key, dayText(start));
    const one = { n: 1, sum: 1, squares: 1, nonZero: 1 };
    const none = { n: 0, sum: 0, squares: 0, nonZero: 0 };
    // `seq` counts them all the same: it only has to rise with every write.
    expect(await totalsOf(key, tenantId)).toMatchObject([{ seq: 8, quiet: { stop: 1 } }]);
    expect((await totalsOf(key, tenantId))[0]?.figures).toEqual({
      opened: { counted: none, all: one },
    });
    expect(logged).toEqual([]);
  });
});

describe('totals that cannot be sent', () => {
  const failing = (put: Platform['automation_totals_put']) => {
    const { automation_state, automation_content } = platformApi();
    automationHooks.platform = { automation_state, automation_content, automation_totals_put: put };
  };
  const line = (key: string, tenantId: string, code: string) =>
    `automations.totals_failed {"key":"${key}","tenantId":"${tenantId}","code":"${code}"}`;

  it('are one log line, and the totals of another version still arrive', async () => {
    const { key } = await planted();
    const { tenantId } = await createTestTenant();
    await storeAll(tenantId, key, [model({ number: 1 }), model({ number: 2 })]);
    failing(async (...args) => {
      if (args[2] === 1) throw secretError();
      return platformApi().automation_totals_put(...args);
    });
    await putTotals(getTenantDb(tenantId), key, dayText(dayStart(1)));
    expect((await totalsOf(key, tenantId)).map((t) => t.number)).toEqual([2]);
    expect(logged).toEqual([line(key, tenantId, 'ECONNREFUSED')]);
  });

  it('are given up after two seconds; the run has its result, and nothing is sent later', async () => {
    const { key } = await planted();
    const { tenantId } = await createTestTenant();
    let release: (written: boolean) => void = () => {};
    const sent: number[] = [];
    failing((_tenant, _key, number) => {
      sent.push(number);
      return new Promise((resolve) => {
        release = resolve;
      });
    });
    await storeAll(tenantId, key, [model({ number: 1, beganAt: Date.now() })]);
    const started = performance.now();
    expect(await goodRun(key, tenantId)).toBe(2);
    const waited = performance.now() - started;
    expect(waited).toBeGreaterThan(1_900);
    expect(waited).toBeLessThan(3_500);
    expect(logged).toEqual([line(key, tenantId, 'timeout')]);
    release(true);
    await new Promise((resolve) => setImmediate(resolve));
    expect(sent).toEqual([1]);
    expect(await unitsOf(key, tenantId)).toHaveLength(2);
  });

  it('of an unknown tenant, day or automation: a log line, no error', async () => {
    const { key } = await planted();
    const [gone, { tenantId }] = [newId(), await createTestTenant()];
    await putTotals(getTenantDb(gone), key, dayText(dayStart(0)));
    await putTotals(getTenantDb(tenantId), key, 'no day');
    const unknown = newKey();
    await putTotals(getTenantDb(tenantId), unknown, dayText(dayStart(0)));
    expect(logged).toEqual([
      line(key, gone, 'TENANT_NOT_FOUND'),
      line(key, tenantId, '22007'),
      line(unknown, tenantId, 'not_registered'),
    ]);
  });
});

describe('meanBefore', () => {
  const at = '2026-12-01T00:00:00.000Z';
  const had = (hoursBefore: number, raw: number | undefined, over: Partial<Model> = {}) =>
    model({
      beganAt: Date.parse(at) - hoursBefore * HOUR,
      figures: { kept: { value: 1, at, ...(raw === undefined ? {} : { raw }) } },
      ...over,
    });

  it('is the mean of the raw numbers of the units that began before, of any version', async () => {
    const { key } = automation();
    const { tenantId } = await createTestTenant();
    const other = await createTestTenant();
    const db = getTenantDb(tenantId);
    await storeAll(other.tenantId, key, [had(1, 900)]);
    await storeAll(tenantId, newKey(), [had(1, 900)]);
    await storeAll(tenantId, key, [
      had(1, 1),
      had(2, 2, { number: 2 }),
      had(3, 0),
      had(4, 6, { trialId: newId(), arm: 'new', stage: 1 }),
      // None of these: no raw number, no figure, another figure, began at that time or later.
      had(5, undefined),
      had(5, 9, { figures: {} }),
      had(5, 9, { figures: { opened: { value: 1, at, raw: 9 } } }),
      had(0, 9),
      had(-1, 9),
    ]);
    expect(await meanBefore(db, key, 'kept', at)).toBeNull();
    await storeAll(tenantId, key, [had(6, 2.5)]);
    expect(await meanBefore(db, key, 'kept', at)).toBe(2.3);
  });

  it('is null when it is 0', async () => {
    const { key } = automation();
    const { tenantId } = await createTestTenant();
    await storeAll(
      tenantId,
      key,
      [1, 2, 3, 4, 5, 6].map((h) => had(h, 0)),
    );
    expect(await meanBefore(getTenantDb(tenantId), key, 'kept', at)).toBeNull();
  });

  it('takes the 200 newest', async () => {
    const { key } = automation();
    const { tenantId } = await createTestTenant();
    await storeAll(tenantId, key, [
      ...Array.from({ length: 200 }, (_, i) => had(1 + i, 3)),
      had(202, 5_000),
    ]);
    expect(await meanBefore(getTenantDb(tenantId), key, 'kept', at)).toBe(3);
  });
});

it('the made-up automations of these tests have their versions', async () => {
  // `planted` puts 1 and 2 there; without them the platform refuses totals silently.
  const def = automation();
  const { tenantId } = await createTestTenant();
  await storeAll(tenantId, def.key, [model({ number: 7 })]);
  await putTotals(getTenantDb(tenantId), def.key, dayText(dayStart(1)));
  expect(await totalsOf(def.key, tenantId)).toEqual([]);
  await pointTo(def.key, 7);
  await addVersion(def.key, 7, { prompt: 'seven' });
  await putTotals(getTenantDb(tenantId), def.key, dayText(dayStart(1)));
  expect(await totalsOf(def.key, tenantId)).toHaveLength(1);
});
