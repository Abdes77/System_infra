// A restore of a tenant with a record type that has a table of its own, or gets one (TS10BS28;
// docs/design/part-33.md 2.12). The moves are the product's own, stage by stage, the restores the real
// engine with its swap. A generated table may exist in no shared test database, so everything is in a
// scratch layout of this file (`scratch.ts`). Each tenant has a type of its own (`moved-support.ts`).
// Three captures: `empty`, before the records of `versions`; `point`, where nearly every case goes back
// to; `undo`, after what people did then and before any restore. Nothing is kept deleted here: a record
// deleted since the point comes back.
import { toSchemaView } from '@erp/config';
import { commitVersion } from '@erp/config/server';
import { commitChange, type JsonObject } from '@erp/db';
import { newId } from '@erp/db/id';
import { closeConnections, restoreProcessEnv, withConn } from '@erp/db/testing';
import { jobEvent } from '@erp/jobs';
import { closeJobsHarness, resetJobs, runJobsUntilIdle } from '@erp/jobs/testing';
import {
  ConflictError,
  cleanMoved,
  fillSlice,
  NotFoundError,
  type RecordTypeDef,
  requestFields,
  revertType,
} from '@erp/records';
import { storedRollups } from '@erp/records/rollup-maintenance';
import { publishedConfigOf, registerServerJobs, TOTALS_SYNC_JOB } from '@erp/server';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { lines, served as servedTotals } from '../../../records/test/rollup/store-support.ts';
import {
  buildAll,
  definition,
  expectedRows,
  faults,
  putRecords,
  record,
  rowsOf,
  SOUND,
  startRollup,
  type TestRecord,
} from '../../../records/test/rollup/support.ts';
import {
  type AdvanceOptions,
  advanceRun,
  loadRestoreRun,
  type RestoreRun,
  requestRun,
} from '../../src/restore/engine.ts';
import { registerRestoreReplay } from '../../src/restore/replay.ts';
import { APPLIED_ACTION, RUN_OBJECT } from '../../src/restore/swap.ts';
import { loggedVersions } from '../../src/restore/versions.ts';
import {
  columnState,
  createTable,
  dealType,
  fieldId,
  inChange,
  LATER,
  type Mover,
  makeColumns,
  moverOf,
  moveWhole,
  moving,
  newMover,
  placementOf,
  rawRows,
  runStage,
  SHARED,
  served,
  setState,
  toCopying,
  toMoved,
  toReady,
  valuesOf,
} from './moved-support.ts';
import {
  createScratchLayout,
  databasesStartingWith,
  psqlRows,
  SCRATCH_LAYOUT_TIMEOUT_MS,
  type ScratchLayout,
  TRST1_DB_PREFIX,
} from './scratch.ts';
import { type RestoreKit, type RestoreStaff, restoreKit, restoreStaffOwner } from './support.ts';
import {
  appliedEntries,
  backendOf,
  captureOf,
  liveRows,
  onTenant,
  snapshotRows,
  waiterOf,
} from './swap-support.ts';

// This file shares its worker: it starts and ends with fresh modules (vitest.config.ts).
const envBefore = vi.hoisted(() => {
  vi.resetModules();
  return { ...process.env };
});
afterAll(async () => {
  restoreProcessEnv(envBefore);
  await closeConnections();
  vi.resetModules();
});

const LABEL = `mv${(process.env.ERP_TEST_ENV ?? 'one').replaceAll(/[^a-z]/g, '').slice(0, 8)}`;
const HOOK_MS = 3 * SCRATCH_LAYOUT_TIMEOUT_MS;
const CASE_MS = 120_000;

let layout: ScratchLayout | undefined;
let kit: RestoreKit;
let staff: RestoreStaff;
let captures: string[] = [];
/** The restore points, each half a minute after its capture. */
const at = {} as Record<'empty' | 'point' | 'undo', Date>;

/** A promise that the test settles itself. */
function deferred<T>() {
  let [resolve, reject] = [(_value: T) => {}, (_reason?: unknown) => {}];
  const promise = new Promise<T>((yes, no) => {
    [resolve, reject] = [yes, no];
  });
  return { promise, resolve, reject };
}

// ---------- runs ----------

let ahead = 0;
const engine = (budgetMs: number): AdvanceOptions => {
  ahead += 61_000;
  const offset = ahead;
  return {
    leaseOwner: newId(),
    now: () => new Date(Date.now() + offset),
    source: kit.source,
    objectStore: null,
    budgetMs,
  };
};

async function toEnd(runId: string): Promise<RestoreRun> {
  for (let i = 0; i < 20; i++) {
    const res = await advanceRun(runId, engine(20_000));
    if (res.done || res.state === 'needs_command') break;
  }
  return (await loadRestoreRun(runId)) as RestoreRun;
}

/** Asks for a restore to `to` and runs the dry run to its end. */
async function preview(m: Mover, to: Date): Promise<RestoreRun> {
  const { runId } = await requestRun(
    { tenantId: m.tenantId, at: to.toISOString(), reason: 'moved types test' },
    staff.actor(),
    { source: kit.source },
  );
  return toEnd(runId);
}

/** The real run after its dry run; it has not begun. */
async function begin(m: Mover, to: Date): Promise<string> {
  const dry = await preview(m, to);
  expect([dry.state, dry.errorCode]).toEqual(['done', null]);
  const { runId } = await requestRun(
    {
      previewRunId: dry.id,
      confirmSubdomain: m.tenant.subdomain,
      confirmAccessChanges: true,
      confirmDeleted: true,
    },
    staff.actor(),
    { source: kit.source },
  );
  return runId;
}

/** The real run up to its swap: checked, counted and staged, and nothing replaced yet. */
async function beginSwap(m: Mover, to: Date): Promise<string> {
  const runId = await begin(m, to);
  for (let i = 0; i < 2_000; i++) {
    const { state } = await advanceRun(runId, engine(0));
    if (state === 'swapping') return runId;
  }
  throw new Error('the run does not come to its swap');
}

interface Restored {
  run: RestoreRun;
  versions: Record<string, number>;
}
async function restored(m: Mover, runId: string): Promise<Restored> {
  const run = await toEnd(runId);
  expect([run.state, run.errorCode]).toEqual(['done', null]);
  const [detail, ...more] = (await appliedEntries(m.tenantId, runId)) as JsonObject[];
  expect(more).toEqual([]);
  return { run, versions: detail?.versions as Record<string, number> };
}
const restoreTo = async (m: Mover, to: Date): Promise<Restored> => restored(m, await begin(m, to));

/** How a restore to `to` ends before it changed anything. */
async function refusal(m: Mover, to: Date): Promise<unknown[]> {
  const run = await preview(m, to);
  return [run.state, run.errorCode];
}

// ---------- records ----------

const text = (m: Mover, id: string) =>
  m.store.get(m.type.id, id).then((r) => r?.values[fieldId(m.type, 'name')] ?? null);
const create = async (m: Mover, values: Record<string, unknown>): Promise<string> =>
  (await m.store.create(m.type.id, { values: valuesOf(m.type, values) })).id;
const versionOf = async (m: Mover, id: string): Promise<number> => {
  const row = await m.store.get(m.type.id, id);
  if (!row) throw new Error('the record is gone');
  return row.version;
};
/** A save as a client makes it: with the version it read, by default the one of now. */
async function save(
  m: Mover,
  id: string,
  values: Record<string, unknown>,
  expectedVersion?: number,
): Promise<number> {
  const row = await m.store.update(m.type.id, id, {
    expectedVersion: expectedVersion ?? (await versionOf(m, id)),
    values: valuesOf(m.type, values),
  });
  return row.version;
}
const remove = async (m: Mover, id: string) =>
  m.store.remove(m.type.id, id, { expectedVersion: await versionOf(m, id) });
/** The id of every live record of the type, from the store. */
async function allIds(m: Mover): Promise<string[]> {
  const { rows } = await m.store.list({ typeId: m.type.id, limit: 200 });
  return rows.map((r) => r.id).sort();
}
const valuesById = async (m: Mover, ids: readonly string[]) =>
  Object.fromEntries(Object.entries(await served(m, ids)).map(([id, r]) => [id, r?.values]));

/** A tenant that begins to move only after the point: what it holds then, and what is done since. */
interface Later {
  m: Mover;
  ids: string[];
  values: Record<string, unknown>;
}
async function later(label: string): Promise<Later> {
  const m = await newMover(label, 8);
  const ids = await allIds(m);
  return { m, ids, values: await valuesById(m, ids) };
}
/** One record changed, one deleted, one created: what the restore undoes. */
async function changeSince({ m, ids }: Later): Promise<void> {
  await save(m, ids[0] as string, { name: 'changed since' });
  await remove(m, ids[1] as string);
  await create(m, { name: 'made since' });
}
/** Every record of the point and no other, with every value, in the type's own table. */
async function expectWhole({ m, ids, values }: Later, more: readonly string[] = []) {
  expect(await placementOf(m)).toMatchObject({ state: 'moved' });
  const own = await rawRows(m, m.table);
  expect(own.filter((r) => r.deleted_at === null).map((r) => r.id)).toEqual(
    [...ids, ...more].sort(),
  );
  expect(await valuesById(m, ids)).toEqual(values);
}

// ---------- the tenants ----------

/** Moved with records left behind, links and a history. */
let whole: Mover;
const of = {} as Record<'parent' | 'child' | 'since' | 'late', string>;
let historyThen: unknown;
/** Moved without a record. */
let versions: Mover;
let saves: Mover;
let savesId = '';
const gone = {} as Record<
  'moved' | 'back' | 'switching' | 'switched' | 'reverting' | 'cleaned' | 'column',
  Mover
>;
const pending = {} as Record<'copying' | 'ready' | 'between' | 'open' | 'waits', Later>;
let plain: Mover;

const history = async (m: Mover, id: string) => (await m.store.history(m.type.id, id)).entries;

/** One capture of all tenants as they are now, for a moment `secondsAgo`. */
async function capture(name: keyof typeof at, secondsAgo: number): Promise<void> {
  const takenAt = new Date(Date.now() - secondsAgo * 1_000);
  captures = await kit.capture(takenAt);
  at[name] = new Date(takenAt.getTime() + 30_000);
}
let pointCaptures: string[] = [];

// ---------- a tenant with stored totals ----------

const F = { region: newId(), amount: newId() };
let totals: Mover;
let totalsRecords: TestRecord[];
const BY_REGION = {
  measures: [{ fn: 'count' as const }, { fn: 'sum' as const, field: F.amount }],
  groupBy: { field: F.region },
};
const deal = (region: string, i: number): TestRecord =>
  record({ x_region: region, x_amount: { amount: 100 + i, currency: i % 3 ? 'EUR' : 'USD' } });

async function newTotals(): Promise<void> {
  const en = (word: string) => ({ en: word });
  const typeId = newId();
  const field = (id: string, key: string, type: string) => ({
    ...{ id, kind: 'field', key: `x_${key}`, rev: 1 },
    body: { typeId, type, name: en(key), order: 1 },
  });
  const body = { name: en('deal'), pluralName: en('deals'), storage: 'json' };
  const objects = [
    { id: typeId, kind: 'record_type', key: 'x_deal', rev: 1, body },
    field(F.region, 'region', 'text'),
    field(F.amount, 'amount', 'money'),
  ];
  totals = await moverOf('mt', async (db, tenantId) => {
    await withConn('migrator', 'platform', (c) =>
      c.query(
        `insert into platform.tenant_overrides (tenant_id, features)
         values ($1::uuid, '{"core": true, "totals.rollups": true}')
         on conflict (tenant_id) do update set features = excluded.features`,
        [tenantId],
      ),
    );
    await commitVersion(db, { userId: null, staffId: null, requestId: 'test.totals' }, {
      ...{ source: 'provision', expectedVersion: null, pins: [] },
      doc: { schemaVersion: 1, objects },
    } as Parameters<typeof commitVersion>[2]);
    const { types } = toSchemaView(await publishedConfigOf(tenantId));
    return types.find((t) => t.id === typeId) as RecordTypeDef;
  });
  totalsRecords = [1, 2, 3, 4, 5].map((i) => deal(i % 2 ? 'north' : 'south', i));
  await putRecords(totals.db, totals.type, totalsRecords);
  await moveWhole(totals);
}

beforeAll(async () => {
  layout = createScratchLayout(LABEL);
  Object.assign(process.env, layout.env);
  kit = restoreKit(`admin-restore-moved-${LABEL}`, layout.env);
  await kit.cleanUp();
  resetJobs();
  registerServerJobs();
  await withConn('migrator', 'platform', (c) =>
    c.query(
      `insert into platform.features (key) values ('core'), ('totals.rollups')
       on conflict do nothing`,
    ),
  );
  staff = await restoreStaffOwner();

  versions = await newMover('mv');
  await moveWhole(versions);
  await capture('empty', 360);

  whole = await newMover('mw', 5);
  of.parent = await create(whole, { name: 'parent', amount: { amount: 5, currency: 'EUR' } });
  of.child = await create(whole, { name: 'child', parent: of.parent });
  await save(whole, of.parent, { name: 'parent, changed' });
  await moveWhole(whole);
  // After the move: only the own table has these.
  await save(whole, of.parent, { name: 'parent at the point' });
  of.since = await create(whole, { name: 'made after the move', parent: of.child });
  historyThen = await history(whole, of.parent);

  saves = await newMover('ms');
  savesId = await create(saves, { name: 'created' });
  await moveWhole(saves);
  await save(saves, savesId, { name: 'at the point' });

  for (const name of ['back', 'reverting', 'cleaned', 'column'] as const) {
    gone[name] = await newMover(`m${name[0]}`, 3);
    await moveWhole(gone[name]);
  }
  gone.moved = await newMover('mo', 3);
  gone.switching = await newMover('mi', 3);
  gone.switched = await newMover('mq', 3);
  await createTable(gone.switched);
  for (const state of ['copying', 'ready', 'switching']) await setState(gone.switched, state);
  for (const name of ['copying', 'ready', 'between', 'open', 'waits'] as const) {
    pending[name] = await later(`m${name[0]}`);
  }
  plain = await newMover('mp', 4);
  await newTotals();
  const id = await create(versions, { name: 'created' });
  await save(versions, id, { name: 'at the point' });
  await capture('point', 240);
  pointCaptures = captures;

  // What people did since.
  await save(whole, of.parent, { name: 'since', amount: null });
  await save(whole, of.child, { parent: null });
  await remove(whole, of.since);
  of.late = await create(whole, { name: 'late', parent: of.parent });
  await save(saves, savesId, { name: 'once' });
  await save(saves, savesId, { name: 'twice' });
  await save(versions, id, { name: 'once' });
  await save(versions, id, { name: 'twice' });
  const second = await create(versions, { name: 'second' });
  await save(versions, second, { name: 'second, at the undo' });
  await capture('undo', 120);
}, HOOK_MS);

afterAll(async () => {
  resetJobs();
  try {
    await closeJobsHarness();
    await kit.cleanUp();
    expect(await kit.leftovers()).toEqual([]);
  } finally {
    const mine = layout?.databases ?? [];
    await closeConnections();
    layout?.drop();
    expect(databasesStartingWith(TRST1_DB_PREFIX).filter((d) => mine.includes(d))).toEqual([]);
  }
}, HOOK_MS);

// ---------- the cases ----------

describe('a tenant whose type moved before the restore point', () => {
  let leftBefore: unknown;

  it('rule_of_restore takes a generated table: erp_admin holds the four rights', async () => {
    const [row] = await onTenant(whole.tenantId, (q) =>
      q(
        `select tenant_fn.rule_of_restore($1) as rule,
                array(select r from unnest(array['SELECT', 'INSERT', 'UPDATE', 'DELETE']) r
                       where has_table_privilege('erp_admin', format('tenant.%I', $1::text), r)) as rights`,
        [whole.table],
      ),
    );
    expect(row).toEqual({ rule: 'replace', rights: ['SELECT', 'INSERT', 'UPDATE', 'DELETE'] });
  });

  it(
    'a restore brings back the records of a moved type with their history and links',
    async () => {
      leftBefore = await rawRows(whole, SHARED);
      expect(leftBefore).toHaveLength(7);
      const { run, versions: given } = await restoreTo(whole, at.point);
      const compared = {
        // The swap gives every record a version of its own.
        [whole.table]: { leaveOut: ['version'] },
        [SHARED]: {},
        record_versions: {},
        record_links: {},
      };
      const live = await liveRows(whole.tenantId, compared);
      const capture = await captureOf(whole.tenantId, pointCaptures);
      expect(live).toEqual(await snapshotRows(whole.tenantId, capture, compared));
      expect(Object.keys(live[whole.table] ?? {})).toHaveLength(8);
      expect(Object.keys(live.record_links ?? {})).toHaveLength(2);
      expect(await history(whole, of.parent)).toEqual(historyThen);
      expect(given[whole.table]).toBe(await versionOf(whole, of.parent));
      // Counted per type in its own table alone, the late one too: the rows left behind are no records.
      expect((run.report.records as JsonObject)[whole.type.id]).toMatchObject({
        ...{ live: 9, snapshot: 8 },
      });
      expect(Object.keys(run.report.tables as JsonObject)).toEqual(
        expect.arrayContaining([whole.table, SHARED]),
      );
    },
    CASE_MS,
  );

  it('a record created after the moment is gone, a changed one is as it was', async () => {
    expect(await text(whole, of.late)).toBeNull();
    const row = await whole.store.get(whole.type.id, of.parent);
    expect(row?.values).toMatchObject(
      valuesOf(whole.type, {
        name: 'parent at the point',
        amount: { amount: 5, currency: 'EUR' },
      }),
    );
    const child = await whole.store.get(whole.type.id, of.child);
    expect(child?.values[fieldId(whole.type, 'parent')]).toBe(of.parent);
    // Deleted since, so it is back.
    expect(await text(whole, of.since)).toBe('made after the move');
  });

  it('the rows left behind keep their versions, and the cleaning after a restore ends', async () => {
    expect(await rawRows(whole, SHARED)).toEqual(leftBefore);
    const before = await rawRows(whole, whole.table);
    await runStage(moving(whole, LATER), cleanMoved);
    expect(await placementOf(whole)).toEqual({ state: 'moved', cleaned: true, lastError: null });
    expect(await rawRows(whole, SHARED)).toEqual([]);
    expect(await rawRows(whole, whole.table)).toEqual(before);
  });

  it(
    'every record of a restored moved type has a version above any its table ever gave',
    async () => {
      const m = versions;
      const [first, second] = (await allIds(m)) as [string, string];
      const tops: number[] = [];
      const all = async () => (await rawRows(m, m.table)).map((r) => Number(r.version));
      /** Every row has the one version, above all before it, and no older one saves. */
      const above = async (step: string, given: Record<string, number>, ids: string[]) => {
        const version = Number(given[m.table]);
        expect(version, step).toBeGreaterThan(Math.max(...tops));
        expect(await all(), step).toEqual(ids.map(() => version));
        for (const id of ids) {
          for (const old of new Set([1, 2, 3, 4, ...tops])) {
            const stale = save(m, id, { name: 'stale' }, old);
            await expect(stale, `${step}, ${old}`).rejects.toBeInstanceOf(ConflictError);
          }
        }
        tops.push(version);
      };

      // Deleted since the moment, so its last version is the greatest the table gave.
      await remove(m, first);
      tops.push(Math.max(...(await all())));
      expect(tops).toEqual([5]);
      await above('the restore', (await restoreTo(m, at.point)).versions, [first]);
      expect([await text(m, first), await text(m, second)]).toEqual(['at the point', null]);

      tops.push(await save(m, first, { name: 'between' }));
      await above('its undo', (await restoreTo(m, at.undo)).versions, [first, second]);
      expect([await text(m, first), await text(m, second)]).toEqual([
        'twice',
        'second, at the undo',
      ]);

      // Before its first record: only the entry of the swap still knows the number.
      const { versions: emptied } = await restoreTo(m, at.empty);
      expect(await all()).toEqual([]);
      await above('emptied', emptied, []);
      await expect(save(m, first, { name: 'x' }, 1)).rejects.toBeInstanceOf(NotFoundError);
      await above('filled again', (await restoreTo(m, at.point)).versions, [first]);

      // The number goes with the records: to the shared tables on the way back, and from them.
      const other = `rt_m_${'0'.repeat(40)}`;
      const counted = await onTenant(m.tenantId, (q) =>
        loggedVersions(q, m.tenantId, ['records', SHARED, m.table, other, 'org_units'], {
          kind: RUN_OBJECT,
          action: APPLIED_ACTION,
        }),
      );
      const top = Math.max(...tops);
      expect(Object.fromEntries(counted.versions)).toMatchObject({
        ...{ records: top, [SHARED]: top, [m.table]: top },
      });
      expect(counted.versions.get('org_units') ?? 0).toBeLessThan(top);
    },
    4 * CASE_MS,
  );

  it(
    'a save with a version read before the restore is refused on a moved type',
    async () => {
      const held = 3;
      expect(await versionOf(saves, savesId)).toBe(4);
      await restoreTo(saves, at.point);
      await expect(save(saves, savesId, { name: 'stale' }, held)).rejects.toBeInstanceOf(
        ConflictError,
      );
      await save(saves, savesId, { name: 'after the restore' });
      const between = await versionOf(saves, savesId);
      await restoreTo(saves, at.undo);
      expect(await text(saves, savesId)).toBe('twice');
      for (const version of [held, between]) {
        const stale = save(saves, savesId, { name: 'stale' }, version);
        await expect(stale, String(version)).rejects.toBeInstanceOf(ConflictError);
      }
      expect(await text(saves, savesId)).toBe('twice');
      await save(saves, savesId, { name: 'with the version of now' });
    },
    2 * CASE_MS,
  );

  it(
    'stored totals of a moved type are built again from its restored records',
    async () => {
      const { db, type, tenantId } = totals;
      const def = definition(type, { dims: [F.region], measures: [F.amount] });
      const id = await startRollup(db, def);
      await buildAll(db, id, type);
      const then = lines(await servedTotals(db, type, BY_REGION));
      await putRecords(db, type, [deal('undone', 1)]);
      await inChange(totals, (tx) =>
        tx.query(
          `delete from tenant.${totals.table} where tenant_id = $1::uuid and id = $2::uuid`,
          [tx.tenantId, totalsRecords[0]?.id],
        ),
      );

      const runId = await begin(totals, at.point);
      await restored(totals, runId);
      const [detail] = (await appliedEntries(tenantId, runId)) as JsonObject[];
      expect(detail?.totals).toEqual({ marked: 1 });
      await jobs(tenantId);

      const live = (await db.read((tx) => storedRollups(tx))).filter((r) => r.state === 'live');
      expect(live.map((r) => r.defHash)).toEqual([def.defHash]);
      const fresh = String(live[0]?.id);
      expect(fresh).not.toBe(id);
      expect(await rowsOf(db, fresh)).toEqual(expectedRows(type, def, totalsRecords));
      expect(await faults(db, fresh)).toEqual(SOUND);
      // Stored and live answers are the same, and both those of the moment.
      expect(lines(await servedTotals(db, type, BY_REGION))).toEqual(then);
    },
    CASE_MS,
  );
});

/** Runs `totals.sync` for the tenant to its end. */
async function jobs(tenantId: string): Promise<void> {
  await commitChange(totals.db, {
    actor: { userId: null, staffId: null, requestId: 'test.totals' },
    action: 'test.enqueue',
    object: { kind: 'test', id: newId() },
    authorize: async () => {},
    validate: async () => {},
    apply: async () => null,
    audit: () => ({}),
    events: () => [jobEvent(TOTALS_SYNC_JOB, {})],
  });
  const ran = await runJobsUntilIdle({ tenantIds: [tenantId] });
  expect(ran.filter((r) => r.job === TOTALS_SYNC_JOB).map((r) => r.outcome)).toContain('done');
}

describe('a type whose place changed since the restore point', () => {
  it(
    'a type moved since the moment refuses with its id',
    async () => {
      const { moved, back } = gone;
      await moveWhole(moved);
      expect(await refusal(moved, at.point)).toEqual([
        'failed',
        `record_type_moved:${moved.type.id}`,
      ]);
      // The other way round: moved at that moment, back in the shared table now.
      await revertType({ tenantId: back.tenantId, typeId: back.type.id });
      expect(await refusal(back, at.point)).toEqual([
        'failed',
        `record_type_moved:${back.type.id}`,
      ]);
    },
    CASE_MS,
  );

  it(
    'a type that is switching or moving back refuses',
    async () => {
      const { switching, switched, reverting } = gone;
      await createTable(switching);
      for (const state of ['copying', 'ready', 'switching']) await setState(switching, state);
      await setState(reverting, 'reverting');
      // It was switching at that moment.
      await setState(switched, 'moved');
      for (const m of [switching, reverting, switched]) {
        expect(await refusal(m, at.point)).toEqual(['failed', 'record_type_moving']);
      }
    },
    CASE_MS,
  );

  it(
    'a restore to before the cleaning refuses',
    async () => {
      await runStage(moving(gone.cleaned, LATER), cleanMoved);
      expect(await placementOf(gone.cleaned)).toMatchObject({ cleaned: true });
      expect(await refusal(gone.cleaned, at.point)).toEqual([
        'failed',
        'changed_since:record_type_placements',
      ]);
    },
    CASE_MS,
  );

  it(
    'a restore to before a column was added refuses',
    async () => {
      const m = gone.column;
      const { fields } = dealType([{ key: 'note', type: 'text' }]);
      const note = fields.at(-1) as RecordTypeDef['fields'][number];
      m.type = { ...m.type, fields: [...m.type.fields, note] };
      await requestFields(moving(m), { types: [m.type] });
      await makeColumns(m);
      expect(await columnState(m, note.id)).toBe('added');
      const run = await preview(m, at.point);
      expect(run.state).toBe('failed');
      expect(run.errorCode).toMatch(/^changed_since:record_type_(columns|placements)$/);
      // Filled or not: the columns are other ones than at that moment.
      await runStage(moving(m, { now: () => new Date(Date.now() + 60_000) }), fillSlice);
      expect(await columnState(m, note.id)).toBe('live');
      expect((await preview(m, at.point)).errorCode).toBe(run.errorCode);
    },
    CASE_MS,
  );
});

describe('a type that moves around a restore', () => {
  it(
    'a tenant with a type in copying is restored and the move then ends with every value',
    async () => {
      const { m } = pending.copying;
      await toCopying(m);
      await changeSince(pending.copying);
      await restoreTo(m, at.point);
      expect(await placementOf(m)).toMatchObject({ state: 'copying' });
      await toReady(m);
      await toMoved(m);
      await expectWhole(pending.copying);
    },
    CASE_MS,
  );

  it(
    'a tenant with a type in ready is restored and the move then ends with every value',
    async () => {
      const { m } = pending.ready;
      await toCopying(m);
      await toReady(m);
      await changeSince(pending.ready);
      await restoreTo(m, at.point);
      expect(await placementOf(m)).toMatchObject({ state: 'ready' });
      await toMoved(m);
      await expectWhole(pending.ready);
    },
    CASE_MS,
  );

  it(
    'a type that moves between check and swap refuses',
    async () => {
      const { m, ids } = pending.between;
      await toCopying(m);
      await toReady(m);
      await save(m, ids[0] as string, { name: 'changed since' });
      const runId = await beginSwap(m, at.point);
      await toMoved(m);
      const before = [await rawRows(m, m.table), await rawRows(m, SHARED)];
      const run = await toEnd(runId);
      expect([run.state, run.errorCode]).toEqual(['failed', `record_type_moved:${m.type.id}`]);
      expect([await rawRows(m, m.table), await rawRows(m, SHARED)]).toEqual(before);
      expect(await text(m, ids[0] as string)).toBe('changed since');
    },
    CASE_MS,
  );

  /** How many deadlocks the tenants' database has ended; nobody else uses it. */
  const deadlocks = () =>
    Number(
      psqlRows(
        'postgres',
        `select coalesce(sum(deadlocks), 0) from pg_stat_database
          where datname in (${(layout as ScratchLayout).databases.map((d) => `'${d}'`).join(', ')})`,
      )[0]?.[0],
    );

  it(
    'a restore that meets an open window refuses, and a window that meets a restore waits and loses no save',
    async () => {
      const before = deadlocks();

      // 1. The window has the tenant's records lock when the swap asks for it.
      const open = pending.open;
      await toCopying(open.m);
      await toReady(open.m);
      const first = await beginSwap(open.m, at.point);
      const pid = deferred<number>();
      const met = deferred<void>();
      const ended = deferred<void>();
      const window = toMoved(open.m, {
        commit: async (change) => {
          if (change.action !== 'recordTypeMoves.openWindow') {
            // The type is `switching` for everybody until the swap has seen it.
            await ended.promise;
            return commitChange(open.m.db, change);
          }
          return commitChange(open.m.db, {
            ...change,
            apply: async (tx) => {
              const out = await change.apply(tx);
              pid.resolve(await backendOf((sql, params) => tx.query(sql, params ?? [])));
              await met.promise;
              return out;
            },
          });
        },
      });
      window.catch(pid.reject);
      const holder = await pid.promise;
      const meeting = toEnd(first);
      try {
        await waiterOf(open.m.tenantId, holder);
      } finally {
        met.resolve();
      }
      try {
        const run = await meeting;
        expect([run.state, run.errorCode]).toEqual(['failed', 'record_type_moving']);
      } finally {
        ended.resolve();
      }
      await window;
      await expectWhole(open);

      // 2. The swap has the lock when the window asks for it, and a save.
      const waits = pending.waits;
      const { m } = waits;
      await toCopying(m);
      await toReady(m);
      await changeSince(waits);
      const second = await beginSwap(m, at.point);
      const held = deferred<number>();
      const go = deferred<void>();
      const unregister = registerRestoreReplay({
        name: 'test.held',
        before: async (tx) => {
          held.resolve(await backendOf((sql, params) => tx.query(sql, params ?? [])));
          await go.promise;
        },
        run: async () => {},
      });
      let saved: Promise<string>;
      let moved: Promise<void>;
      const swap = restored(m, second);
      try {
        swap.catch(held.reject);
        const swapping = await held.promise;
        saved = create(m, { name: 'saved while it waited' });
        saved.catch(() => {});
        const save = await waiterOf(m.tenantId, swapping);
        moved = toMoved(m);
        moved.catch(() => {});
        await vi.waitFor(
          async () => {
            const rows = await onTenant(m.tenantId, (q) =>
              q(
                `select distinct pid from pg_locks
                  where not granted and pid <> $2::int and $1::int = any(pg_blocking_pids(pid))`,
                [swapping, save.pid],
              ),
            );
            expect(rows.length).toBeGreaterThan(0);
          },
          { timeout: 10_000, interval: 20 },
        );
      } finally {
        go.resolve();
        unregister();
      }
      await swap;
      const id = await saved;
      await moved;
      expect(await text(m, id)).toBe('saved while it waited');
      await expectWhole(waits, [id]);

      expect(deadlocks()).toBe(before);
    },
    2 * CASE_MS,
  );
});

describe('a tenant whose types all stay in the shared table', () => {
  it(
    'a tenant without a placement is restored as before',
    async () => {
      const [first] = (await allIds(plain)) as [string];
      const then = await served(plain, await allIds(plain));
      await save(plain, first, { name: 'since' });
      const late = await create(plain, { name: 'late' });
      const { run, versions: given } = await restoreTo(plain, at.point);
      const compared = { [SHARED]: { leaveOut: ['version'] }, record_versions: {} };
      const capture = await captureOf(plain.tenantId, pointCaptures);
      expect(await liveRows(plain.tenantId, compared)).toEqual(
        await snapshotRows(plain.tenantId, capture, compared),
      );
      const now = await served(plain, Object.keys(then));
      for (const [id, row] of Object.entries(then)) {
        expect(now[id]).toEqual({ version: given[SHARED], values: row?.values });
      }
      expect(await text(plain, late)).toBeNull();
      expect((run.report.records as JsonObject)[plain.type.id]).toMatchObject({
        ...{ live: 5, snapshot: 4 },
      });
      // No table of another tenant's type is staged, counted or named.
      const named = [...Object.keys(run.report.tables as JsonObject), ...Object.keys(given)];
      expect(named.filter((name) => name.startsWith('rt_m_'))).toEqual([]);
    },
    CASE_MS,
  );
});
