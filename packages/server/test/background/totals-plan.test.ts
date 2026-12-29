// TS9BS09: `totals.plan` gives a tenant exactly the stored totals its published figures and charts
// over large record types need. The configuration is published for real; the jobs run through the
// real runner: on their event (`publish`, then the queue until idle) or as the daily schedule starts
// them, alone, on a scratch queue. A type is large from three records on here.
import type { BlockNode, ConfigObject, DraftOp, EffectiveConfig } from '@erp/config';
import { applyDraftOps, commitVersion, getDraft, publish } from '@erp/config/server';
import type { TenantDb } from '@erp/db';
import { newId } from '@erp/db/id';
import { closeConnections, pollUntil, withConn } from '@erp/db/testing';
import { jobByName, registeredSchedules, subscribersOf } from '@erp/jobs';
import { runJobsUntilIdle } from '@erp/jobs/testing';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { TOTALS_UNUSED_DAYS } from '../../../records/src/rollup/index.ts';
import {
  insertRollup,
  lockTotals,
  type StoredRollup,
  setRollupState,
  storedRollups,
} from '../../../records/src/store/rollup/index.ts';
import {
  ACTOR,
  definition,
  expectedRows,
  inChange,
  putRecords,
  record,
  rowsOf,
  type TestRecord,
} from '../../../records/test/rollup/support.ts';
import { RECORD_COUNTS_JOB } from '../../src/jobs/records-counts.ts';
import { TOTALS_CHECK_JOB } from '../../src/jobs/totals-check.ts';
import { TOTALS_PLAN_JOB } from '../../src/jobs/totals-plan.ts';
import { TOTALS_SYNC_JOB } from '../../src/jobs/totals-sync.ts';
import { defaultSchemaOf, publishedConfigOf } from '../../src/usage-sweep.ts';
import {
  auditOf,
  loopQueue,
  runByEvent,
  runs,
  seams,
  setKey,
  tenantWith,
  totalsJobs,
} from './totals-support.ts';

// This file shares its worker: it starts and ends with fresh modules (vitest.config.ts).
vi.hoisted(() => vi.resetModules());
afterAll(async () => {
  await closeConnections();
  vi.resetModules();
});

const DAY_MS = 86_400_000;
const en = (text: string) => ({ en: text });
const F = {
  amount: newId(),
  hours: newId(),
  status: newId(),
  due: newId(),
  unit: newId(),
};
const TYPE_ID = newId();
const FIGURE_PAGE = newId();
const CHART_PAGE = newId();
const ROLE = newId();
type Settings = BlockNode['settings'];

const field = (key: keyof typeof F, type: string, more: object = {}) =>
  ({
    id: F[key],
    kind: 'field',
    key: `x_${key}`,
    rev: 1,
    body: { typeId: TYPE_ID, type, name: en(key), order: 1, ...more },
  }) as ConfigObject;

const block = (type: string, settings: Settings, more: Partial<BlockNode> = {}): BlockNode => ({
  id: newId(),
  type,
  v: 1,
  settings,
  ...more,
});
const pageBody = (root: BlockNode, more: object = {}) => ({
  title: en('Page'),
  params: [],
  vars: [],
  root,
  ...more,
});
const page = (id: string, key: string, body: ReturnType<typeof pageBody>) =>
  ({ id, kind: 'page', key, rev: 1, body }) as ConfigObject;

const where = (root: unknown) => ({ v: 1, root });
const OPEN = { op: 'eq', left: { field: F.status }, right: { value: 'open' } };
/** The sum of `measured` over the open records of a period of `due`. */
const figure = (measured: keyof typeof F = 'amount') =>
  block('figure', {
    typeId: TYPE_ID,
    measure: { fn: 'sum', field: F[measured] },
    filter: where({
      op: 'and',
      args: [OPEN, { op: 'gte', left: { field: F.due }, right: { value: '2026-01-01' } }],
    }),
  } as Settings);
const chart = () =>
  block('chart', {
    typeId: TYPE_ID,
    measure: { fn: 'avg', field: F.hours },
    groupBy: { field: F.due, period: 'month' },
  } as Settings);
/** The figure inside a slot, as a header page holds its blocks. */
const figurePage = (measured?: keyof typeof F) =>
  pageBody(block('stack', {}, { slots: { header: [figure(measured)] } }));
const noFigure = () => pageBody(block('stack', {}));

const roleBody = (when?: unknown) => ({
  name: en('Role'),
  grants: {},
  rules: { [TYPE_ID]: { read: { allow: true, ...(when ? { when: where(when) } : {}) } } },
});
const OWN = { op: 'eq', left: { field: 'ownerId' }, right: { var: 'user.id' } };
const inUnits = (...right: object[]) => ({ op: 'in', left: { field: F.unit }, right });

/** The definition both blocks need together, with the scope fields `scope`. */
const both = (...scope: string[]) => ({
  dateField: F.due,
  grain: 'day',
  dims: [F.status, ...scope].sort(),
  measures: [F.amount, F.hours].sort(),
});
const measuring = (measured: keyof typeof F) => ({ ...both(), measures: [F[measured]] });

const RECORDS: TestRecord[] = ['open', 'open', 'won', 'open'].map((status, i) =>
  record({
    x_status: status,
    x_due: `2026-0${i + 1}-05`,
    x_hours: i + 1,
    x_amount: { amount: 100 * (i + 1), currency: 'EUR' },
  }),
);

interface Setup {
  role?: unknown;
  records?: number;
  key?: 'on' | 'off';
}

/**
 * A tenant whose first version has the type, the role, the figure on one page and the chart, inside
 * a container, on another that is for the role alone; with records, counted by `records.counts`.
 */
async function deals({ role, records = 4, key = 'on' }: Setup = {}): Promise<TenantDb> {
  const db = await tenantWith(key);
  const objects = [
    {
      id: TYPE_ID,
      kind: 'record_type',
      key: 'x_deal',
      rev: 1,
      body: { name: en('Deal'), pluralName: en('Deals'), storage: 'json' },
    } as ConfigObject,
    field('amount', 'money'),
    field('hours', 'number'),
    field('status', 'choice', {
      options: ['open', 'won'].map((id) => ({ id, label: en(id) })),
    }),
    field('due', 'date'),
    field('unit', 'orgUnit'),
    { id: ROLE, kind: 'role', key: 'x_role', rev: 1, body: roleBody(role) } as ConfigObject,
    page(FIGURE_PAGE, 'x_header', figurePage()),
    page(
      CHART_PAGE,
      'x_charts',
      pageBody(block('stack', {}, { children: [chart()] }), { roles: [ROLE] }),
    ),
  ];
  await commitVersion(db, ACTOR, {
    source: 'provision',
    expectedVersion: null,
    pins: [],
    doc: { schemaVersion: 1, objects },
  } as Parameters<typeof commitVersion>[2]);
  await putRecords(db, await typeOf(db), RECORDS.slice(0, records));
  expect((await runByEvent(db, RECORD_COUNTS_JOB)).outcomes).toEqual(['done']);
  return db;
}

async function typeOf(db: TenantDb) {
  const type = (await defaultSchemaOf(db.tenantId)).types.find((t) => t.id === TYPE_ID);
  if (!type) throw new Error('the type is not published');
  return type;
}

/** Publishes new bodies of objects; their `config.published` waits in the outbox. */
async function publishBodies(db: TenantDb, bodies: Record<string, object>): Promise<void> {
  const draft = await getDraft(db);
  const ops = Object.entries(bodies).map(([id, body]) => ({ op: 'update', id, body }));
  const after = await applyDraftOps(db, ACTOR, {
    expectedRev: draft?.rev ?? 0,
    ops: ops as DraftOp[],
  });
  await publish(db, ACTOR, { baseVersion: after.baseVersion, expectedRev: after.rev });
}

const idle = (db: TenantDb) => runJobsUntilIdle({ tenantIds: [db.tenantId] });
const stored = (db: TenantDb) => db.read((tx) => storedRollups(tx));
const activeOf = async (db: TenantDb) =>
  (await stored(db)).filter((r) => r.state === 'building' || r.state === 'live');
const shapeOf = ({ dateField, grain, dims, measures }: StoredRollup) => ({
  dateField,
  grain,
  dims,
  measures,
});
/** The definitions of the active rollups, each checked to be of the type. */
const shapesOf = async (db: TenantDb) =>
  (await activeOf(db)).map((r) => {
    expect(r.typeId).toBe(TYPE_ID);
    return shapeOf(r);
  });
const one = async (db: TenantDb): Promise<StoredRollup> => {
  const active = await activeOf(db);
  expect(active).toHaveLength(1);
  return active[0] as StoredRollup;
};
const byRollupId = async (db: TenantDb, id: string) =>
  (await stored(db)).find((r) => r.id === id) as StoredRollup;
const plans = (db: TenantDb) => auditOf(db, TOTALS_PLAN_JOB);

/** The day of the runs: a whole number of days after `start`. */
const start = Date.now();
const onDay = (days: number, ms = 0) => {
  seams.now = () => new Date(start + days * DAY_MS + ms);
};

totalsJobs();
const daily = loopQueue(TOTALS_PLAN_JOB);
beforeAll(() => {
  delete seams.schemaOf;
});
beforeEach(() => {
  seams.from = 3;
});
afterEach(() => {
  delete seams.now;
  delete seams.configOf;
});

/** The run the daily schedule starts, and no other job. */
async function planOnce(db: TenantDb): Promise<void> {
  await daily.start(db);
  expect(await daily.next(db)).toMatchObject({ outcome: 'done' });
}

describe('totals.plan', () => {
  it('runs on queue bulk with its own feature, on a publish and once a day', () => {
    const job = jobByName(TOTALS_PLAN_JOB);
    expect(job).toMatchObject({ queue: 'bulk', feature: 'totals.rollups' });
    expect(subscribersOf('config.published')).toContain(job);
    expect(registeredSchedules().filter((s) => s.job === job)).toEqual([
      { name: TOTALS_PLAN_JOB, job, everySeconds: 86_400 },
    ]);
  });

  it('plan-figure: a published figure and a chart over a large type give one merged rollup, which `totals.sync`, queued by the same change, makes live', async () => {
    const db = await deals();
    // The publish of `deals` was handled before the records were counted.
    expect(await stored(db)).toEqual([]);
    await publishBodies(db, { [ROLE]: roleBody() });
    const before = runs.length;
    const ran = await idle(db);
    expect(ran.filter((r) => r.job === TOTALS_PLAN_JOB).map((r) => r.outcome)).toEqual(['done']);
    expect(ran.filter((r) => r.job === TOTALS_SYNC_JOB).map((r) => r.outcome)).toEqual(['done']);
    expect(runs.length).toBe(before + 1);

    const rollup = await one(db);
    expect(rollup).toMatchObject({ state: 'live', source: 'plan', typeId: TYPE_ID, ...both() });
    expect(await rowsOf(db, rollup.id)).toEqual(expectedRows(await typeOf(db), rollup, RECORDS));
    // Four counts, nothing else.
    expect(await plans(db)).toEqual([{ created: 1, kept: 0, unneeded: 0, disabled: 0 }]);
  }, 60_000);

  it('plan-own-records: a role that reads its own records adds the dimension `ownerId`', async () => {
    const db = await deals({ role: OWN });
    await planOnce(db);
    expect(await shapesOf(db)).toEqual([both('ownerId')]);
  }, 60_000);

  it('plan-role-variable: a rule on the unit variables adds the unit field, whichever of them it names; an unknown variable adds nothing and does not throw', async () => {
    const lists = inUnits({ var: 'user.orgUnits' }, { var: 'user.orgUnitsBelow' });
    const primary = { op: 'eq', left: { field: F.unit }, right: { var: 'user.primaryOrgUnit' } };
    for (const role of [lists, primary]) {
      const db = await deals({ role });
      await planOnce(db);
      expect(await shapesOf(db)).toEqual([both(F.unit)]);
    }

    // No publish lets an unknown variable through, so the configuration is changed after it.
    const db = await deals({ role: lists });
    seams.configOf = async (tenantId) => {
      const config = structuredClone(await publishedConfigOf(tenantId)) as EffectiveConfig;
      const role = config.objects.find((o) => o.id === ROLE);
      if (role?.kind !== 'role') throw new Error('no role');
      role.body = roleBody(inUnits({ var: 'user.shoeSize' })) as unknown as typeof role.body;
      return config;
    };
    await planOnce(db);
    expect(await shapesOf(db)).toEqual([both()]);
  }, 60_000);

  it('plan-again: a second run over an unchanged tenant writes nothing: no rollup, no audit row, no job', async () => {
    const db = await deals();
    await planOnce(db);
    await idle(db);
    const before = await stored(db);
    const count = runs.length;
    await planOnce(db);
    const { outcomes } = await runByEvent(db, TOTALS_PLAN_JOB);
    expect(outcomes).toEqual(['done']);
    expect(await stored(db)).toEqual(before);
    expect(await plans(db)).toHaveLength(1);
    expect(runs.length).toBe(count);
  }, 60_000);

  it('a run waits for the lock of the tenant and then decides anew: what another change did meanwhile is not done twice', async () => {
    const db = await deals();
    const def = definition(await typeOf(db), { ...both(), grain: 'day' });
    let release = () => {};
    const released = new Promise<void>((resolve) => {
      release = resolve;
    });
    let hold = () => {};
    const held = new Promise<void>((resolve) => {
      hold = resolve;
    });
    const other = inChange(db, async (tx) => {
      await lockTotals(tx);
      const id = await insertRollup(tx, def, 'plan');
      hold();
      await released;
      return id;
    });
    await held;
    const run = planOnce(db);
    try {
      await pollUntil(async () => {
        const [row] = await withConn('admin', 'tenant', (c) =>
          c.query<{ n: number }>(
            `select count(*)::int as n from pg_locks where locktype = 'advisory' and not granted`,
          ),
        );
        return Number(row?.n) > 0;
      });
    } finally {
      release();
    }
    await run;
    expect((await one(db)).id).toBe(await other);
    expect(await plans(db)).toEqual([]);
  }, 60_000);

  it('a publish between the configuration a run read and its change: the run decides anew, for what is published now', async () => {
    const db = await deals();
    let loads = 0;
    seams.configOf = async (tenantId) => {
      const config = await publishedConfigOf(tenantId);
      loads += 1;
      if (loads === 1) {
        await publishBodies(db, {
          [FIGURE_PAGE]: noFigure(),
          [CHART_PAGE]: pageBody(block('stack', {}, { children: [figure('hours')] })),
        });
      }
      return config;
    };
    await planOnce(db);
    expect(loads).toBe(2);
    expect((await stored(db)).map(shapeOf)).toEqual([measuring('hours')]);
    expect(await plans(db)).toEqual([{ created: 1, kept: 0, unneeded: 0, disabled: 0 }]);
  }, 60_000);

  it('plan-publish: a new measured field makes a new rollup and marks the old one; without any figure the rollup is marked; needed again, the mark goes', async () => {
    const db = await deals();
    await publishBodies(db, { [CHART_PAGE]: noFigure() });
    await idle(db);
    const first = await one(db);
    expect(shapeOf(first)).toEqual(measuring('amount'));

    await publishBodies(db, { [FIGURE_PAGE]: figurePage('hours') });
    await idle(db);
    const [old, second] = await stored(db);
    expect(old).toMatchObject({ id: first.id, state: 'live', unneededSince: expect.any(Date) });
    expect(second).toMatchObject({ state: 'live', unneededSince: null, ...measuring('hours') });
    expect((await plans(db)).at(-1)).toEqual({ created: 1, kept: 0, unneeded: 1, disabled: 0 });

    await publishBodies(db, { [FIGURE_PAGE]: noFigure() });
    await idle(db);
    expect((await activeOf(db)).map((r) => r.unneededSince)).toEqual([
      expect.any(Date),
      expect.any(Date),
    ]);
    expect((await plans(db)).at(-1)).toEqual({ created: 0, kept: 0, unneeded: 2, disabled: 0 });

    await publishBodies(db, { [FIGURE_PAGE]: figurePage('amount') });
    await idle(db);
    expect((await byRollupId(db, first.id)).unneededSince).toBeNull();
    expect((await plans(db)).at(-1)).toEqual({ created: 0, kept: 1, unneeded: 1, disabled: 0 });
    expect(await stored(db)).toHaveLength(2);
  }, 60_000);

  it('plan-unused: a planned rollup is switched off once it was not needed for 7 days, not before; a staff rollup never', async () => {
    const db = await deals();
    onDay(0);
    await planOnce(db);
    const planned = await one(db);
    const type = await typeOf(db);
    const byStatus = definition(type, { dims: [F.status] });
    const staff = await inChange(db, async (tx) => {
      await lockTotals(tx);
      return insertRollup(tx, byStatus, 'staff');
    });
    await publishBodies(db, { [FIGURE_PAGE]: noFigure(), [CHART_PAGE]: noFigure() });
    await planOnce(db);
    expect((await byRollupId(db, planned.id)).unneededSince).toEqual(new Date(start));

    onDay(TOTALS_UNUSED_DAYS, -1);
    await planOnce(db);
    expect((await byRollupId(db, planned.id)).state).toBe('building');
    const written = (await plans(db)).length;
    onDay(TOTALS_UNUSED_DAYS);
    await planOnce(db);
    expect(await byRollupId(db, planned.id)).toMatchObject({ state: 'disabled', reason: 'unused' });
    expect((await plans(db)).slice(written)).toEqual([
      { created: 0, kept: 0, unneeded: 0, disabled: 1 },
    ]);

    onDay(100);
    await planOnce(db);
    expect(await activeOf(db)).toMatchObject([
      { id: staff, source: 'staff', state: 'building', unneededSince: null },
    ]);
    expect(await plans(db)).toHaveLength(written + 1);
  }, 60_000);

  it('plan-config: a publish that gives a measured field a formula switches its rollup off in this run, and what is left gets a new one', async () => {
    const db = await deals();
    await planOnce(db);
    const old = await one(db);
    await publishBodies(db, {
      [F.hours]: {
        typeId: TYPE_ID,
        type: 'number',
        name: en('hours'),
        order: 1,
        computed: { formula: '1 + 1' },
      },
    });
    // This job alone: neither `totals.sync` nor the formula's own jobs have run.
    await planOnce(db);
    expect(await byRollupId(db, old.id)).toMatchObject({ state: 'disabled', reason: 'config' });
    expect(await shapesOf(db)).toEqual([measuring('amount')]);
    expect((await plans(db)).at(-1)).toEqual({ created: 1, kept: 0, unneeded: 0, disabled: 1 });
  }, 60_000);

  it('plan-small-type: below the number of records nothing is planned, and from it on something is', async () => {
    const db = await deals({ records: 2 });
    await publishBodies(db, { [ROLE]: roleBody(OWN) });
    const ran = await idle(db);
    expect(ran.filter((r) => r.job === TOTALS_PLAN_JOB).map((r) => r.outcome)).toEqual(['done']);
    expect(await stored(db)).toEqual([]);
    expect(await plans(db)).toEqual([]);

    await putRecords(db, await typeOf(db), RECORDS.slice(2, 3));
    await runByEvent(db, RECORD_COUNTS_JOB);
    delete seams.from; // The product's own number is far above three.
    await planOnce(db);
    expect(await stored(db)).toEqual([]);
    seams.from = 3;
    await planOnce(db);
    expect(await shapesOf(db)).toEqual([both('ownerId')]);
  }, 60_000);

  it('plan-key-back-on: without the key nothing is planned; with it again a staff rollup comes back as one, a planned one is planned anew, and one that staff then switched off stays off', async () => {
    const db = await deals();
    await planOnce(db);
    const type = await typeOf(db);
    const byStatus = definition(type, { dims: [F.status] });
    const addStaff = await inChange(db, async (tx) => {
      await lockTotals(tx);
      return insertRollup(tx, byStatus, 'staff');
    });
    expect(addStaff).not.toBeNull();
    await idle(db);
    await setKey(db, 'off');
    await runByEvent(db, TOTALS_CHECK_JOB);
    const off = await stored(db);
    expect(off.map((r) => [r.state, r.reason])).toEqual([
      ['disabled', 'feature_off'],
      ['disabled', 'feature_off'],
    ]);
    await publishBodies(db, { [ROLE]: roleBody() });
    await idle(db);
    expect(await stored(db)).toEqual(off);

    await setKey(db, 'on');
    await planOnce(db);
    const back = await activeOf(db);
    expect(back.map((r) => [r.source, shapeOf(r)])).toEqual([
      ['staff', { dateField: null, grain: 'none', dims: [F.status], measures: [] }],
      ['plan', both()],
    ]);
    expect(back.some((r) => off.some((o) => o.id === r.id))).toBe(false);
    expect((await plans(db)).at(-1)).toEqual({ created: 2, kept: 0, unneeded: 0, disabled: 0 });
    const written = (await plans(db)).length;
    await planOnce(db);
    expect(await plans(db)).toHaveLength(written);

    // The row of before the key went still says `feature_off`; staff's later word counts. (An empty
    // row is deleted when its definition is stored again, so this one is written back.)
    const [staff] = back as [StoredRollup];
    await inChange(db, async (tx) => {
      await lockTotals(tx);
      await tx.query(
        `insert into tenant.totals_rollups
         select (jsonb_populate_record(r, jsonb_build_object('id', $3::text, 'state', 'disabled',
                  'reason', 'feature_off'))).*
           from tenant.totals_rollups r where r.tenant_id = $1::uuid and r.id = $2::uuid`,
        [tx.tenantId, staff.id, addStaff],
      );
      await setRollupState(tx, [staff.id], 'disabled', 'staff');
    });
    await planOnce(db);
    expect((await activeOf(db)).map((r) => r.source)).toEqual(['plan']);
    expect(await plans(db)).toHaveLength(written);
  }, 60_000);

  it('plan-report-page: a page with a report table and a pivot over a large type gets the merged rollup; a page with only a report list gets none', async () => {
    const db = await deals();
    const report = (...blocks: BlockNode[]) =>
      pageBody(block('stack', {}, { children: blocks }), {
        vars: ['from', 'to'].map((name) => ({ name, type: 'date' })),
      });
    const list = block('report.list', {
      typeId: TYPE_ID,
      columns: [{ field: F.amount }],
    } as Settings);
    await publishBodies(db, { [FIGURE_PAGE]: noFigure(), [CHART_PAGE]: report(list) });
    await planOnce(db);
    expect(await stored(db)).toEqual([]);

    const table = block('report.table', {
      typeId: TYPE_ID,
      range: { fieldId: F.due, fromVar: 'from', toVar: 'to' },
      groupBy: { field: F.status },
      thenBy: { field: F.unit },
      measures: [{ key: 'amount', fn: 'sum', field: F.amount }],
    } as Settings);
    const pivot = block('report.pivot', {
      typeId: TYPE_ID,
      rows: { field: F.due, period: 'month' },
      columns: { field: F.status },
      measure: { fn: 'avg', field: F.hours },
    } as Settings);
    await publishBodies(db, { [CHART_PAGE]: report(table, pivot) });
    await planOnce(db);
    expect(await shapesOf(db)).toEqual([both(F.unit)]);
  }, 60_000);
});
