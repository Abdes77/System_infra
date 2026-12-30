// The job `automations.results` (TSI1S07): the figures of units whose time is over, and the totals
// of every day with a unit written lately. Time passes on a clock of the test. Made-up automations
// with rows on the real platform; for the figure of `knowledge.extract` a stand-in, because its key
// is shared by every test.
import { commitChange, getTenantDb, type Json, type TenantDb } from '@erp/db';
import { newId } from '@erp/db/id';
import { createTestTenant, type ScratchQueue, scratchQueue, withConn } from '@erp/db/testing';
import {
  type JobContext,
  jobByName,
  jobEvent,
  registeredSchedules,
  runSchedules,
  syncSchedules,
} from '@erp/jobs';
import { closeJobsHarness, resetJobs, runJobsUntilIdle } from '@erp/jobs/testing';
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  automationHooks,
  resetAutomationMemoryForTests,
  resetAutomationsForTests,
  type UnitFigure,
  type UnitRow,
} from '../../src/automations/index.ts';
import {
  AUTOMATIONS_RESULTS_JOB,
  automationsResultsRun,
  type ResultsOptions,
} from '../../src/automations/results-job.ts';
import { registerServerJobs } from '../../src/index.ts';
import { KNOWLEDGE_EXTRACT } from '../../src/knowledge/automation.ts';
import { registerKnowledgeExtract, unitOfPage } from '../../src/knowledge/automation-run.ts';
import { grantFeatures, inChange } from '../inbox/support.ts';
import {
  aChange,
  auditOf,
  goodRun,
  never,
  newKey,
  type Platform,
  planted,
  secretError,
  stateRow,
  totalsOf,
  ZERO,
} from './support.ts';

const HOUR = 3_600_000;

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
  resetJobs();
});
afterAll(closeJobsHarness);

/** The context of one run, as the runner gives it; its commits through commitChange. */
function runContext(tenantId: string, over: Partial<JobContext> = {}): JobContext {
  const db = getTenantDb(tenantId);
  return {
    job: AUTOMATIONS_RESULTS_JOB,
    tenantId,
    attempt: 1,
    lastAttempt: false,
    signal: new AbortController().signal,
    db,
    actor: { userId: null, staffId: null, requestId: `job:${newId()}` },
    idempotencyKey: `${AUTOMATIONS_RESULTS_JOB}:${tenantId}:test`,
    commit: (change) => commitChange(db, change),
    ...over,
  };
}
const run = (tenantId: string, options: ResultsOptions = {}) =>
  automationsResultsRun(runContext(tenantId), options);
const later = (hours: number) => ({ now: new Date(Date.now() + hours * HOUR) });

interface Planted {
  unit?: string;
  number?: number;
  trialId?: string;
  arm?: 'new' | 'old' | null;
  hoursAgo?: number;
  /** When it was written last; default: when it began. */
  writtenHoursAgo?: number;
  figures?: Record<string, UnitFigure>;
}
/** A row of a unit that ran once. */
const addUnit = (tenantId: string, key: string, u: Planted = {}) =>
  inChange(getTenantDb(tenantId), (tx) =>
    tx.query(
      `insert into tenant.automation_units
         (tenant_id, key, unit, number, trial_id, arm, runs, began_at, updated_at, figures)
       values ($1::uuid, $2, $3, $4::int, $5::uuid, $6, 1, now() - $7::float8 * interval '1 hour',
               now() - $8::float8 * interval '1 hour', $9::text::jsonb)`,
      [
        tx.tenantId,
        key,
        u.unit ?? 'u1',
        u.number ?? 1,
        u.trialId ?? ZERO,
        u.arm ?? null,
        u.hoursAgo ?? 0,
        u.writtenHoursAgo ?? u.hoursAgo ?? 0,
        JSON.stringify(u.figures ?? {}),
      ],
    ),
  );
const figuresOf = async (tenantId: string, key: string) => {
  const found = await getTenantDb(tenantId).read((tx) =>
    tx.query<{ unit: string; figures: Record<string, UnitFigure> }>(
      `select unit, figures from tenant.automation_units
        where tenant_id = $1::uuid and key = $2 order by unit, number, trial_id`,
      [tx.tenantId, key],
    ),
  );
  return found.map(({ unit, figures }) => ({
    unit,
    ...Object.fromEntries(
      Object.entries(figures).map(([name, { at: _, ...figure }]) => [name, figure]),
    ),
  }));
};
const dayText = (hoursAgo: number) =>
  new Date(Date.now() - hoursAgo * HOUR).toISOString().slice(0, 10);
const own = async (tenantId: string) =>
  (await auditOf(tenantId)).filter((a) => a.action.startsWith('automations.results'));
const eventsOf = (tenantId: string, topic: string) =>
  withConn('migrator', 'tenant', async (c) => {
    await c.query(`select set_config('app.tenant_id', $1, false)`, [tenantId]);
    return c.query<{ payload: { [key: string]: Json } }>(
      `select payload from (select id, payload from tenant.outbox
                             where tenant_id = $1::uuid and topic = $2
                            union all
                            select id, payload from tenant.outbox_v2
                             where tenant_id = $1::uuid and topic = $2) e order by id`,
      [tenantId, topic],
    );
  }).then((rows) => rows.map((r) => r.payload));
/** Every unit's every due figure has this value. */
const all = (value: number, raw?: number) => async (_db: TenantDb, units: readonly UnitRow[]) =>
  units.flatMap((unit) =>
    unit.due.map((figure) => ({ unit, figure, value, ...(raw === undefined ? {} : { raw }) })),
  );

// ---------- kept_facts ----------

describe('the figure of knowledge.extract', () => {
  const { key } = KNOWLEDGE_EXTRACT;
  type Put = Parameters<Platform['automation_totals_put']>;
  let puts: Put[] = [];
  beforeEach(() => {
    puts = [];
    automationHooks.platform = {
      automation_state: async () => stateRow({ number: 1, content: KNOWLEDGE_EXTRACT.base }),
      automation_content: never,
      automation_totals_put: async (...args) => {
        puts.push(args);
        return true;
      },
    };
    registerKnowledgeExtract();
  });

  /** A page read now, from which `facts` facts were stored; five earlier ones had `mean` each. */
  async function pageWith(facts: number, mean: number): Promise<string> {
    const { tenantId } = await createTestTenant();
    const sourceId = newId();
    const url = 'https://summit.example.com/';
    for (let i = 0; i < 5; i++) {
      const figures = { kept_facts: { value: 1, at: new Date().toISOString(), raw: mean } };
      await addUnit(tenantId, key, { unit: `old${i}`, hoursAgo: 500 + i, figures });
    }
    await addUnit(tenantId, key, { unit: unitOfPage(sourceId, url) });
    await inChange(getTenantDb(tenantId), async (tx) => {
      await tx.query(
        `insert into tenant.knowledge_sources (tenant_id, id, url, host, status)
         values ($1::uuid, $2::uuid, $3, 'summit.example.com', 'ready')`,
        [tx.tenantId, sourceId, url],
      );
      for (let i = 0; i < facts; i++) {
        await tx.query(
          `insert into tenant.knowledge_items (tenant_id, id, source_id, origin, category, title,
             content, quote, page_url, key)
           values ($1::uuid, $2::uuid, $3::uuid, 'website', 'faq', $4, 'It is so.', 'a b c', $5, $6)`,
          [tx.tenantId, newId(), sourceId, `Fact ${i}`, url, `website:faq:fact-${i}`],
        );
      }
    });
    return tenantId;
  }
  const newest = async (tenantId: string) =>
    (await figuresOf(tenantId, key)).find((u) => !u.unit.startsWith('old'));

  it('appears after 336 hours, is the number expected, and stays when the job runs again', async () => {
    const tenantId = await pageWith(3, 2);
    await run(tenantId, later(335.9));
    expect(await newest(tenantId)).not.toHaveProperty('kept_facts');
    expect(await own(tenantId)).toEqual([]);

    await run(tenantId, later(336.1));
    expect(await newest(tenantId)).toMatchObject({ kept_facts: { value: 1.5, raw: 3 } });
    const one = { n: 1, sum: 1.5, squares: 2.25, nonZero: 1 };
    const last = puts.at(-1);
    expect(last?.slice(0, 6)).toEqual([tenantId, key, 1, ZERO, 0, dayText(0)]);
    expect(last?.[7]).toMatchObject({
      dueAt: null,
      figures: { kept_facts: { all: one, counted: { n: 0 } } },
    });

    const [before, sent] = [await figuresOf(tenantId, key), puts.length];
    await run(tenantId, later(336.2));
    expect(await figuresOf(tenantId, key)).toEqual(before);
    expect(await own(tenantId)).toHaveLength(1);
    // The same totals are set again.
    expect(puts.length).toBeGreaterThan(sent);
    expect(puts.at(-1)).toEqual(last);
    expect(logged).toEqual([]);
  });

  it('is cut off at 10; the raw number is not', async () => {
    const tenantId = await pageWith(60, 0.5);
    await run(tenantId, later(337));
    expect(await newest(tenantId)).toMatchObject({ kept_facts: { value: 10, raw: 60 } });
    expect(puts.at(-1)?.[7].figures.kept_facts?.all).toMatchObject({ sum: 10, squares: 100 });
  });
});

// ---------- the figures ----------

describe('the figures', () => {
  it('are asked for when their time is over; a grade never, nor a unit older than 180 days', async () => {
    const asked: Record<string, unknown>[] = [];
    const { key } = await planted(async (db, units) => {
      asked.push(...units.map(({ unit, due }) => ({ unit, due: [...due].sort() })));
      return all(1)(db, units);
    });
    const other = await planted();
    const [one, two] = [await createTestTenant(), await createTestTenant()];
    const at = new Date().toISOString();
    await addUnit(one.tenantId, key, { unit: 'gone', hoursAgo: 180 * 24 + 1 });
    await addUnit(one.tenantId, key, { unit: 'last', hoursAgo: 180 * 24 - 1 });
    await addUnit(one.tenantId, key, { unit: 'both', hoursAgo: 337 });
    await addUnit(one.tenantId, key, {
      unit: 'half',
      hoursAgo: 337,
      figures: { opened: { value: 0, at } },
    });
    await addUnit(one.tenantId, key, { unit: 'early', hoursAgo: 25 });
    await addUnit(one.tenantId, key, { unit: 'young', hoursAgo: 23 });
    await addUnit(one.tenantId, other.key, { hoursAgo: 25 });
    await addUnit(two.tenantId, key, { unit: 'both', hoursAgo: 337 });
    expect(await run(one.tenantId)).toBeUndefined();
    expect(asked).toHaveLength(4);
    expect(asked[0]).toEqual({ unit: 'last', due: ['kept', 'opened'] });
    expect(asked).toContainEqual({ unit: 'both', due: ['kept', 'opened'] });
    expect(asked).toContainEqual({ unit: 'half', due: ['kept'] });
    expect(asked[3]).toEqual({ unit: 'early', due: ['opened'] });
    // The other automation gave no answer: finished without a value.
    expect(await figuresOf(one.tenantId, other.key)).toEqual([
      { unit: 'u1', opened: { value: null } },
    ]);
    expect(await figuresOf(two.tenantId, key)).toEqual([{ unit: 'both' }]);
  });

  it('are those of the answer; a missing or odd one is null, one nobody asked for is dropped', async () => {
    const { key } = await planted(async (_db, units) => {
      const [a, b, c] = units as [UnitRow, UnitRow, UnitRow];
      return [
        { unit: a, figure: 'opened', value: 12, raw: 12 },
        { unit: a, figure: 'kept', value: 12, raw: 12 },
        { unit: a, figure: 'grade', value: 1 },
        { unit: { ...b, unit: 'stranger' }, figure: 'opened', value: 1 },
        { unit: { ...b, number: 2 }, figure: 'opened', value: 1 },
        { unit: { ...b, trialId: newId() }, figure: 'opened', value: 1 },
        { unit: { ...b, key: newKey() }, figure: 'opened', value: 1 },
        { unit: c, figure: 'opened', value: Number.NaN, raw: Number.POSITIVE_INFINITY },
      ];
    });
    const { tenantId } = await createTestTenant();
    await addUnit(tenantId, key, { unit: 'a', hoursAgo: 340 });
    await addUnit(tenantId, key, { unit: 'b', hoursAgo: 339 });
    await addUnit(tenantId, key, { unit: 'c', hoursAgo: 338 });
    await run(tenantId);
    const none = { kept: { value: null }, opened: { value: null } };
    expect(await figuresOf(tenantId, key)).toEqual([
      // Only a ratio is cut off.
      { unit: 'a', kept: { value: 10, raw: 12 }, opened: { value: 12, raw: 12 } },
      { unit: 'b', ...none },
      { unit: 'c', ...none },
    ]);
    const detail = { key, units: 3, values: 2 };
    expect(await own(tenantId)).toEqual([
      { action: AUTOMATIONS_RESULTS_JOB, object_kind: 'automation', object_id: key, detail },
    ]);
    expect(await eventsOf(tenantId, 'automations.results.written')).toEqual([detail]);
  });

  it('that came in while the automation was asked stay as they are', async () => {
    const { key } = await planted(async (db, units) => {
      await inChange(db, (tx) =>
        tx.query(
          `update tenant.automation_units set figures = '{"opened": {"value": 0.25, "at": "x"}}'
            where tenant_id = $1::uuid and key = $2`,
          [tx.tenantId, key],
        ),
      );
      return all(1)(db, units);
    });
    const { tenantId } = await createTestTenant();
    await addUnit(tenantId, key, { hoursAgo: 337 });
    await run(tenantId);
    expect(await figuresOf(tenantId, key)).toEqual([
      { unit: 'u1', opened: { value: 0.25 }, kept: { value: 1 } },
    ]);
  });

  it('of a unit that was deleted meanwhile are written nowhere', async () => {
    const { key } = await planted(async (db, units) => {
      await inChange(db, (tx) =>
        tx.query('delete from tenant.automation_units where tenant_id = $1::uuid and key = $2', [
          tx.tenantId,
          key,
        ]),
      );
      return all(1)(db, units);
    });
    const { tenantId } = await createTestTenant();
    await addUnit(tenantId, key, { hoursAgo: 25 });
    expect(await run(tenantId)).toBeUndefined();
    expect(await figuresOf(tenantId, key)).toEqual([]);
  });

  it('of 450 units take three runs, the oldest first', async () => {
    const batches: UnitRow[][] = [];
    const { key } = await planted(async (db, units) => {
      batches.push([...units]);
      return all(1)(db, units);
    });
    const { tenantId } = await createTestTenant();
    await inChange(getTenantDb(tenantId), (tx) =>
      tx.query(
        `insert into tenant.automation_units (tenant_id, key, unit, number, runs, began_at)
         select $1::uuid, $2, 'u' || n, 1, 1, now() - interval '3 days' - n * interval '1 minute'
           from generate_series(1, 450) n`,
        [tx.tenantId, key],
      ),
    );
    const again = { again: { afterSeconds: 1 } };
    expect([await run(tenantId), await run(tenantId), await run(tenantId)]).toEqual([
      again,
      again,
      undefined,
    ]);
    expect(batches.map((b) => b.length)).toEqual([200, 200, 50]);
    const order = batches.flat().map((u) => u.unit);
    expect(order).toEqual(Array.from({ length: 450 }, (_, i) => `u${450 - i}`));
    const totals = await totalsOf(key, tenantId);
    expect(totals.reduce((n, t) => n + (t.figures.opened?.all.n ?? 0), 0)).toBe(450);
  });

  it('of the other automations are written when one throws; the run fails at its end', async () => {
    const [first, second] = [newKey(), newKey()].sort() as [string, string];
    await planted(async () => {
      throw secretError('E_DOWN');
    }, first);
    await planted(all(1), second);
    const { tenantId } = await createTestTenant();
    await addUnit(tenantId, first, { hoursAgo: 25 });
    await addUnit(tenantId, second, { hoursAgo: 25 });
    await expect(run(tenantId)).rejects.toMatchObject({ code: 'results_failed' });
    expect(logged).toEqual([
      `automations.results_failed {"key":"${first}","tenantId":"${tenantId}","code":"E_DOWN"}`,
    ]);
    expect(await figuresOf(tenantId, first)).toEqual([{ unit: 'u1' }]);
    expect(await figuresOf(tenantId, second)).toEqual([{ unit: 'u1', opened: { value: 1 } }]);
    // Its units are counted all the same.
    expect(await totalsOf(first, tenantId)).toMatchObject([{ units: 1, figures: {} }]);
    expect(await totalsOf(second, tenantId)).toMatchObject([{ figures: { opened: {} } }]);
  });
});

// ---------- the totals ----------

describe('the totals', () => {
  it('that a killed run did not send are sent by the next one', async () => {
    const { key } = await planted(all(1));
    const { tenantId } = await createTestTenant();
    await addUnit(tenantId, key, { hoursAgo: 25 });
    // A run asks its signal inside the change, and again before the first total: there it ends.
    const { signal } = new AbortController();
    const asked = vi.spyOn(signal, 'throwIfAborted');
    asked.mockImplementationOnce(() => {});
    asked.mockImplementationOnce(() => {
      throw new Error('killed');
    });
    await expect(automationsResultsRun(runContext(tenantId, { signal }))).rejects.toThrow('killed');
    expect(await figuresOf(tenantId, key)).toEqual([{ unit: 'u1', opened: { value: 1 } }]);
    expect(await totalsOf(key, tenantId)).toEqual([]);

    expect(await run(tenantId)).toBeUndefined();
    expect(await totalsOf(key, tenantId)).toMatchObject([
      { day: dayText(25), units: 1, seq: 2, figures: { opened: { all: { n: 1, sum: 1 } } } },
    ]);
    expect(await own(tenantId)).toHaveLength(1);
  });

  it('of the day 60 days back are right after a unit of it ran again yesterday', async () => {
    const { key } = await planted(all(1));
    const { tenantId } = await createTestTenant();
    const began = 60 * 24;
    // It ran twice; the totals of the second run were never sent.
    await addUnit(tenantId, key, { hoursAgo: began, writtenHoursAgo: 24 });
    // Nothing of this one was written lately, so its day is left alone.
    const at = new Date().toISOString();
    const done = { opened: { value: 1, at }, kept: { value: 1, at } };
    await addUnit(tenantId, key, { unit: 'u2', hoursAgo: 50 * 24, figures: done });
    await run(tenantId);
    const totals = await totalsOf(key, tenantId);
    expect(totals).toMatchObject([{ day: dayText(began), units: 1, dueAt: null }]);
    expect(Object.keys(totals[0]?.figures ?? {}).sort()).toEqual(['kept', 'opened']);
  });

  it('go on where a run stopped for want of time, and each day is computed once', async () => {
    const keys = [newKey(), newKey(), newKey()].sort();
    const { tenantId } = await createTestTenant();
    for (const key of keys) {
      await planted(all(1), key);
      for (const days of [2, 5, 170]) {
        await addUnit(tenantId, key, { unit: `d${days}`, hoursAgo: days * 24 });
      }
    }
    const topic = `job.${AUTOMATIONS_RESULTS_JOB}`;
    let event: JobContext['event'];
    let runs = 0;
    for (;;) {
      runs += 1;
      const ctx = runContext(tenantId, event ? { event } : {});
      expect(await automationsResultsRun(ctx, { budgetMs: 0 })).toBeUndefined();
      const left = await eventsOf(tenantId, topic);
      // Every run comes further than the one before.
      expect(new Set(left.map((payload) => JSON.stringify(payload))).size).toBe(left.length);
      if (left.length < runs) break;
      event = { id: newId(), topic, payload: left.at(-1) ?? null, createdAt: new Date() };
    }
    // Per automation: its figures, then its three days one by one; the last day ends the last run.
    expect(runs).toBe(12);
    for (const key of keys) {
      expect((await totalsOf(key, tenantId)).map((t) => t.day)).toEqual(
        [170, 5, 2].map((days) => dayText(days * 24)),
      );
    }
  });

  it('go on after a failed automation only from the last try, so that the queue tries it again', async () => {
    const [first, second] = [newKey(), newKey()].sort() as [string, string];
    let down = true;
    let asked = 0;
    await planted(async (db, units) => {
      asked += 1;
      if (down) throw secretError('E_DOWN');
      return all(1)(db, units);
    }, first);
    await planted(all(1), second);
    const { tenantId } = await createTestTenant();
    await addUnit(tenantId, first, { hoursAgo: 25 });
    await addUnit(tenantId, second, { hoursAgo: 25 });
    const topic = `job.${AUTOMATIONS_RESULTS_JOB}`;
    const attempt = (lastAttempt: boolean) =>
      automationsResultsRun(runContext(tenantId, { lastAttempt }), { budgetMs: 0 });
    const failed = { code: 'results_failed' };
    await expect(attempt(false)).rejects.toMatchObject(failed);
    await expect(attempt(false)).rejects.toMatchObject(failed);
    expect(asked).toBe(2);
    expect(await eventsOf(tenantId, topic)).toEqual([]);
    // The last try leaves the rest to a run of its own, once.
    await expect(attempt(true)).rejects.toMatchObject(failed);
    const rest = { key: first, day: dayText(25) };
    expect(await eventsOf(tenantId, topic)).toEqual([rest]);
    // A try that succeeds goes on as ever.
    down = false;
    expect(await attempt(false)).toBeUndefined();
    expect(await figuresOf(tenantId, first)).toEqual([{ unit: 'u1', opened: { value: 1 } }]);
    expect(await eventsOf(tenantId, topic)).toEqual([rest, rest]);
  });

  it('are not made for a day older than they are kept', async () => {
    const { key } = await planted(all(1));
    const { tenantId } = await createTestTenant();
    await addUnit(tenantId, key, { hoursAgo: 181 * 24, writtenHoursAgo: 1 });
    await addUnit(tenantId, key, { unit: 'u2', hoursAgo: 179 * 24, writtenHoursAgo: 1 });
    await run(tenantId);
    expect((await totalsOf(key, tenantId)).map((t) => t.day)).toEqual([dayText(179 * 24)]);
  });
});

// ---------- the job ----------

describe('the job', () => {
  it('is registered on queue bulk with its feature and a daily schedule, once', () => {
    registerServerJobs();
    registerServerJobs();
    expect(jobByName(AUTOMATIONS_RESULTS_JOB)).toMatchObject({
      queue: 'bulk',
      feature: 'automations.trials',
    });
    const schedules = registeredSchedules().filter((s) => s.name === AUTOMATIONS_RESULTS_JOB);
    expect(schedules.map((s) => s.everySeconds)).toEqual([86_400]);
  });

  describe('for a tenant without the feature', () => {
    let scratch: ScratchQueue;
    afterEach(async () => {
      await withConn('dispatch', 'tenant', (c) =>
        c.query('delete from jobs.schedules where name = $1', [AUTOMATIONS_RESULTS_JOB]),
      );
      await scratch?.drop();
    });

    it('is not queued by the schedule and does not run', async () => {
      registerServerJobs();
      const { key } = await planted(all(1));
      const [on, off] = [await createTestTenant(), await createTestTenant()];
      await grantFeatures(on.tenantId, ['automations.trials']);
      const tenantIds = [on.tenantId, off.tenantId];
      for (const tenantId of tenantIds) await addUnit(tenantId, key, { hoursAgo: 25 });
      scratch = await scratchQueue();
      const { queue } = scratch;
      await syncSchedules(queue, { scheduleNames: [AUTOMATIONS_RESULTS_JOB] });
      await withConn('dispatch', 'tenant', (c) =>
        c.query(`update jobs.schedules set next_run_at = now() - interval '1 s' where name = $1`, [
          AUTOMATIONS_RESULTS_JOB,
        ]),
      );
      await runSchedules(queue, { tenantIds, scheduleNames: [AUTOMATIONS_RESULTS_JOB] });
      const queued = await queue.fetch('bulk', { batchSize: 10 });
      expect(queued.map((j) => (j.data as { tenantId: string }).tenantId)).toEqual([on.tenantId]);

      for (const tenantId of tenantIds) {
        await commitChange(getTenantDb(tenantId), {
          ...aChange(async () => {}),
          events: () => [jobEvent(AUTOMATIONS_RESULTS_JOB, {})],
        });
      }
      const ran = (await runJobsUntilIdle({ tenantIds })).filter(
        (r) => r.job === AUTOMATIONS_RESULTS_JOB,
      );
      expect(Object.fromEntries(ran.map((r) => [r.tenantId, r.outcome]))).toEqual({
        [on.tenantId]: 'done',
        [off.tenantId]: 'skipped',
      });
      expect(await figuresOf(on.tenantId, key)).toEqual([{ unit: 'u1', opened: { value: 1 } }]);
      expect(await figuresOf(off.tenantId, key)).toEqual([{ unit: 'u1' }]);
    });
  });

  it('repairs through the queue what a run of withVersion could not send', async () => {
    registerServerJobs();
    const { key } = await planted(all(1));
    const { tenantId } = await createTestTenant();
    await grantFeatures(tenantId, ['automations.trials']);
    await goodRun(key, tenantId);
    await withConn('migrator', 'platform', (c) =>
      c.query('delete from platform.automation_totals where key = $1', [key]),
    );
    await commitChange(getTenantDb(tenantId), {
      ...aChange(async () => {}),
      events: () => [jobEvent(AUTOMATIONS_RESULTS_JOB, {})],
    });
    await runJobsUntilIdle({ tenantIds: [tenantId] });
    expect(await totalsOf(key, tenantId)).toMatchObject([{ number: 2, units: 1, runs: 1 }]);
  });
});
