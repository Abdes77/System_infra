// Attack case 18 of the import of a customer's data, the half of the undo (TIMPS2S04; docs/design/
// part-40-core.md section 6; autobuild/SPEC.md Q40.163, Q40.165, Q40.166): a restore of the
// workspace brings back what an undo had taken back, while the command log still knows the ids it
// did that with. A new undo has to do the whole work again.
//
// Three projects in a tenant of each record layout, all captured at one moment (one capture, tag
// `admin-restore-intake-undo`): `before`, a load whose undo has not begun; `middle`, a load in the
// middle of its undo; `inside`, a load that is still at work. Then all three go on to their end, and
// the tenant goes back through the staff job. A third tenant is never restored.
//
// The undo that is made again is started by its procedure, as its person would; the others with
// `startIntakeRun`, as `undo-run.ts` does.
import type { ConfigDoc } from '@erp/config';
import { commitVersion } from '@erp/config/server';
import { getTenantDb, type JsonObject, setDbRole } from '@erp/db';
import { newId } from '@erp/db/id';
import { setRecordStorage } from '@erp/db/storage';
import { closeConnections, grantTenantFeature } from '@erp/db/testing';
import { jobEvent } from '@erp/jobs';
import { closeJobsHarness, resetJobs, runJobsUntilIdle } from '@erp/jobs/testing';
import { setUserRoles } from '@erp/permissions/server';
import { createRecordStore, type RecordStore } from '@erp/records';
import { systemPolicy } from '@erp/records/system';
import { signInAs } from '@erp/server/testing';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { publishedSchema } from '../../../server/src/inbox/binding.ts';
import {
  type LoadedRun,
  type LoadOf,
  type LoadRow,
  loadedRun,
} from '../../../server/test/intake/loaded-run.ts';
import { call, okOf, sql } from '../../../server/test/intake/support.ts';
import {
  during,
  endedLongAgo,
  endsOf,
  finish,
  runRow,
  slice,
  startUndo,
  type UndoPlace,
  undoIds,
} from '../../../server/test/intake/undo-run.ts';
import {
  registerTenantRestoreJob,
  setRestoreRuntime,
  TENANT_RESTORE_JOB,
} from '../../src/jobs/tenant-restore.ts';
import {
  type DryRunRequest,
  loadRestoreRun,
  type RealRunRequest,
  type RestoreRun,
  requestRun,
} from '../../src/restore/engine.ts';
import {
  type RestoreStaff,
  type RestoreTestTenant,
  restoreKit,
  restoreStaffOwner,
  seedRestoreTenant,
} from './support.ts';

// This file shares its worker: it starts and ends with fresh modules (vitest.config.ts).
vi.hoisted(() => vi.resetModules());
afterAll(async () => {
  await closeConnections();
  vi.resetModules();
});

const kit = restoreKit('admin-restore-intake-undo');
const HOOK_MS = 120_000;
const CASE_MS = 120_000;
const LAYOUTS = ['split', 'legacy'] as const;
type Layout = (typeof LAYOUTS)[number];
const actor = { userId: null, staffId: null, requestId: 'restore-intake-undo' };

// ---------- a workspace ----------

const [ITEM, NAME, PHONE, ALL] = [newId(), newId(), newId(), newId()] as const;
const en = (text: string) => ({ en: text });
const yes = { allow: true };
const object = (id: string, kind: string, key: string, body: object) => ({
  ...{ id, kind, key: `x_undo_${key}`, rev: 1 },
  body: { name: en(key), ...body },
});
const DOC = [
  object(ITEM, 'record_type', 'item', {
    ...{ pluralName: en('items'), storage: 'json', labelFieldId: NAME },
  }),
  object(NAME, 'field', 'name', { typeId: ITEM, order: 1, type: 'text' }),
  object(PHONE, 'field', 'phone', { typeId: ITEM, order: 2, type: 'phone' }),
  object(ALL, 'role', 'all', {
    ...{ grants: {}, rules: { [ITEM]: { read: yes, create: yes, update: yes, delete: yes } } },
  }),
];
const PLAN = {
  version: 1,
  objects: [
    {
      ...{ source: 'People', target: { typeKey: 'x_undo_item' }, sourceId: 'Id' },
      match: { by: 'link' },
      fields: [
        {
          ...{ to: { fieldKey: 'x_undo_name' }, from: { column: 'Name' } },
          ...{ transform: { kind: 'text' }, onError: 'skip_value' },
        },
      ],
    },
  ],
} as LoadOf['plan'];

interface Workspace extends UndoPlace {
  tenant: RestoreTestTenant;
  ownerId: string;
  /** Writes as the owner of the projects. */
  store: RecordStore;
  /** Somebody else. */
  colleague: RecordStore;
}
async function workspace(tenant: RestoreTestTenant, layout: Layout): Promise<Workspace> {
  const { tenantId, ownerId } = tenant;
  for (const feature of ['tenant_restore', 'core', 'intake.core'])
    await grantTenantFeature(tenantId, feature);
  await setRecordStorage(tenantId, layout);
  const db = getTenantDb(tenantId, 'client');
  await commitVersion(db, actor, {
    ...{ source: 'provision', expectedVersion: null, pins: [] },
    doc: { schemaVersion: 1, objects: DOC } as unknown as ConfigDoc,
  });
  await setUserRoles(db, actor, ownerId, [ALL]);
  const schema = await publishedSchema(tenantId);
  const storeOf = (userId: string): RecordStore =>
    createRecordStore({
      ...{ db, schema, policy: systemPolicy() },
      actor: { userId, staffId: null, requestId: 'restore-intake-undo-load' },
    });
  return {
    ...{ tenant, tenantId, db, ownerId, store: storeOf(ownerId), colleague: storeOf(newId()) },
  };
}

// ---------- the three projects ----------

/** The records of a project by what the load did, and what else happened to them before the point. */
const ROWS = {
  before: ['new1', 'new2', 'old1', 'oldChanged', 'oldBeside'],
  middle: ['oldChanged', 'old1', 'new1', 'old2', 'new2', 'new3'],
  inside: ['new1', 'old1', 'newLater', 'oldLater'],
} as const;
type Project = keyof typeof ROWS;
const PROJECTS = Object.keys(ROWS) as Project[];
interface Loaded {
  run: LoadedRun;
  ids: Record<string, string>;
}
const isOld = (key: string): boolean => key.startsWith('old');

type Values = LoadRow['values'];
const name = (value: string) => ({ [NAME]: value }) as Values;
/** Saves a record as somebody else than the owner. */
async function save(ws: Workspace, id: string, values: Values): Promise<void> {
  const now = await ws.colleague.get(ITEM, id);
  await ws.colleague.update(ITEM, id, { expectedVersion: Number(now?.version), values });
}

/** Loads the rows `keys` of a project; those that are `old` were there before. */
async function loadOf(ws: Workspace, keys: readonly string[], unsettled = false): Promise<Loaded> {
  const ids: Record<string, string> = {};
  const rows: LoadRow[] = [];
  for (const key of keys) {
    const id = isOld(key)
      ? (await ws.colleague.create(ITEM, { values: name(`${key} before`) })).id
      : newId();
    ids[key] = id;
    rows.push({ object: 'People', key, typeId: ITEM, recordId: id, values: name('Imported') });
  }
  const { tenantId, store, ownerId } = ws;
  return { ids, run: await loadedRun({ tenantId, store, ownerId, plan: PLAN, rows, unsettled }) };
}

interface Case {
  ws: Workspace;
  loads: Record<Project, Loaded>;
  /** The undo of `middle`. */
  undoRun: string;
  /** The writes of `inside` that came after the point, by the name of the row. */
  later: Record<string, string>;
  /** How it all was at the point, and right before the restore. */
  atPoint: State;
  live: State;
}
type Row = JsonObject & { id: string };
interface State {
  /** The records that are there, by id. */
  records: Record<string, { version: number; values: Values }>;
  ledger: Record<Project, { ends: string[]; ids: (string | null)[] }>;
}

async function stateOf(ws: Workspace, loads: Case['loads']): Promise<State> {
  const ids = PROJECTS.flatMap((key) => Object.values(loads[key].ids));
  const records = await ws.colleague.getMany(ITEM, ids);
  const ledger = {} as State['ledger'];
  for (const key of PROJECTS) {
    const { runId } = loads[key].run;
    ledger[key] = { ends: await endsOf(ws, runId), ids: await undoIds(ws, runId) };
  }
  return {
    records: Object.fromEntries(
      records.map(({ id, version, values }) => [id, { version, values }]),
    ),
    ledger,
  };
}

/** The tenant at the restore point. */
async function prepare(ws: Workspace): Promise<Case> {
  // Not begun: its load is over, and people have changed two of the records since.
  const before = await loadOf(ws, ROWS.before);
  await save(ws, before.ids.oldChanged as string, name('By hand'));
  await save(ws, before.ids.oldBeside as string, { [PHONE]: '+31201234567' } as Values);

  // In the middle: the newest record is gone and recorded; the next slice was cut off after it had
  // deleted one record and given another its old value back, and had recorded neither.
  const middle = await loadOf(ws, ROWS.middle);
  await save(ws, middle.ids.oldChanged as string, name('By hand'));
  const undoRun = await startUndo(ws, middle.run);
  while (!(await endsOf(ws, middle.run.runId)).includes('undone'))
    await slice(ws, undoRun, { sliceMs: 0 });
  const runner = new AbortController();
  await expect(
    during(
      { action: 'record.update', objectId: middle.ids.old2 },
      async () => runner.abort(),
      () => slice(ws, undoRun, {}, { signal: runner.signal }),
    ),
  ).rejects.toThrow('the slice was cut off');

  // Inside a load: four rows are handed over with one import, which has written two of them.
  const inside = await loadOf(ws, ['new1', 'old1'], true);
  const { runId } = inside.run;
  const old = await ws.colleague.create(ITEM, { values: name('oldLater before') });
  Object.assign(inside.ids, { newLater: newId(), oldLater: old.id });
  const later: Record<string, string> = {};
  for (const [i, key] of ['newLater', 'oldLater'].entries()) {
    later[key] = newId();
    await sql(
      ws,
      `insert into tenant.intake_writes
         (tenant_id, command_id, run_id, seq, import_id, line, object_no, row_no, type_id,
          record_id, source_object, source_key)
       select tenant_id, $3::uuid, run_id, $4::int, import_id, $4::int, object_no, $4::int, type_id,
              $5::uuid, source_object, $6
         from tenant.intake_writes where tenant_id = $1::uuid and run_id = $2::uuid and seq = 1`,
      [runId, later[key], i + 3, inside.ids[key], key],
    );
  }
  await sql(
    ws,
    `insert into tenant.imports (tenant_id, id, type_id, mode, status, header, rows, created_by)
     select distinct $1::uuid, import_id, $3::uuid, 'upsert', 'running', '["id"]'::jsonb, 4, $4::uuid
       from tenant.intake_writes where tenant_id = $1::uuid and run_id = $2::uuid`,
    [runId, ITEM, ws.ownerId],
  );
  await sql(
    ws,
    `update tenant.intake_runs set state = 'running', finished_at = null
      where tenant_id = $1::uuid and id = $2::uuid`,
    [runId],
  );
  const loads = { before, middle, inside };
  return { ws, loads, undoRun, later, atPoint: await stateOf(ws, loads), live: {} as State };
}

/** How it all went on after the point: both undos and the load come to their end. */
async function goOn(c: Case): Promise<void> {
  const { ws, loads, undoRun, later } = c;
  await finish(ws, await startUndo(ws, loads.before.run));
  await finish(ws, undoRun);
  expect(await runRow(ws, undoRun)).toMatchObject({ state: 'done' });
  const { ids, run } = loads.inside;
  await ws.store.create(ITEM, {
    ...{ id: ids.newLater as string, values: name('Imported') },
    commandId: later.newLater as string,
  });
  await ws.store.update(ITEM, ids.oldLater as string, {
    ...{ expectedVersion: 1, values: name('Imported') },
    commandId: later.oldLater as string,
  });
  await sql(
    ws,
    `update tenant.imports set status = 'done', finished_at = now() where tenant_id = $1::uuid`,
  );
  await sql(
    ws,
    `update tenant.intake_runs set state = 'done', finished_at = now()
      where tenant_id = $1::uuid and id = $2::uuid`,
    [run.runId],
  );
  c.live = await stateOf(ws, loads);
}

// ---------- the restore ----------

let staff: RestoreStaff;
let at: Date;

/** `requestRun` with the job's event, then the staff job until the run stops. */
async function throughJob(
  request: DryRunRequest | RealRunRequest,
  tenantId: string,
): Promise<RestoreRun> {
  const { runId } = await requestRun(request, staff.actor(), {
    source: kit.source,
    events: (id) => [jobEvent(TENANT_RESTORE_JOB, { runId: id })],
  });
  for (let waited = 0; waited < 45_000; waited += 200) {
    await runJobsUntilIdle({ tenantIds: [tenantId] });
    const run = (await loadRestoreRun(runId)) as RestoreRun;
    if (['done', 'failed', 'needs_command'].includes(run.state)) return run;
    await new Promise((resolve) => setTimeout(resolve, 200));
  }
  throw new Error('the run did not stop');
}
/** Restores the tenant to the point as the staff's process does; then it is the client's again. */
async function restore({ tenantId, subdomain }: RestoreTestTenant): Promise<void> {
  setDbRole('admin');
  resetJobs();
  registerTenantRestoreJob();
  try {
    const request = { tenantId, at: at.toISOString(), reason: 'undo of an import' };
    const dry = await throughJob(request, tenantId);
    expect([dry.state, dry.errorCode]).toEqual(['done', null]);
    // What the undos deleted since is to come back.
    const confirmed = {
      ...{ confirmSubdomain: subdomain, confirmAccessChanges: true, confirmDeleted: true },
    };
    const run = await throughJob({ previewRunId: dry.id, ...confirmed }, tenantId);
    expect([run.state, run.errorCode, run.dryRun]).toEqual(['done', null, false]);
  } finally {
    setDbRole('client');
    resetJobs();
  }
}

const cases = {} as Record<Layout, Case>;
let other: Workspace;
/** All the intake and the records of the tenant that is not restored, whole rows. */
async function everythingOf(ws: Workspace): Promise<Record<string, Row[]>> {
  const out: Record<string, Row[]> = {};
  for (const table of [
    ...['intake_projects', 'intake_runs', 'intake_links', 'intake_writes', 'imports'],
    ...['records_v2', 'records', 'record_versions', 'command_log'],
  ]) {
    out[table] = await sql<Row>(
      ws,
      `select to_jsonb(t) as row from tenant.${table} t where t.tenant_id = $1::uuid
        order by to_jsonb(t)::text`,
    );
  }
  return out;
}

beforeAll(async () => {
  await kit.cleanUp();
  const [owner, split, legacy, third] = await Promise.all([
    restoreStaffOwner(),
    seedRestoreTenant('us'),
    seedRestoreTenant('ul'),
    seedRestoreTenant('uo'),
  ]);
  staff = owner;
  cases.split = await prepare(await workspace(split, 'split'));
  cases.legacy = await prepare(await workspace(legacy, 'legacy'));
  other = await workspace(third, 'split');
  await prepare(other);
  const takenAt = new Date(Date.now() - 180_000);
  at = new Date(takenAt.getTime() + 30_000);
  await kit.capture(takenAt);
  await goOn(cases.split);
  await goOn(cases.legacy);
  setRestoreRuntime({ source: kit.source });
}, HOOK_MS);

afterAll(async () => {
  setRestoreRuntime({});
  setDbRole('client');
  resetJobs();
  await closeJobsHarness();
  await kit.cleanUp();
  expect(await kit.leftovers()).toEqual([]);
}, HOOK_MS);

// ---------- what a new undo does ----------

/** The value of each record of a project by its name, null for one that is not there. */
async function namesOf({ ws, loads }: Case, project: Project) {
  const { ids } = loads[project];
  const found = await ws.colleague.getMany(ITEM, Object.values(ids));
  const byId = new Map(found.map((r) => [r.id, r.values[NAME]]));
  return Object.fromEntries(Object.entries(ids).map(([key, id]) => [key, byId.get(id) ?? null]));
}
/** The links of a project whose record is there: whether each is at the record's version. */
async function linksOf({ ws, loads }: Case, project: Project) {
  const { ids, run } = loads[project];
  const found = await ws.colleague.getMany(ITEM, Object.values(ids));
  const versions = new Map(found.map((r) => [r.id, r.version]));
  const links = await sql<{ key: string; id: string; version: number; hash: boolean }>(
    ws,
    `select source_key as key, record_id::text as id, record_version as version,
            content_hash is not null as hash
       from tenant.intake_links where tenant_id = $1::uuid and project_id = $2::uuid`,
    [run.projectId],
  );
  return Object.fromEntries(
    links.map((l) => [
      l.key,
      [versions.get(l.id) === l.version ? 'untouched' : 'changed', l.hash ? 'known' : 'forgotten'],
    ]),
  );
}
/** Which of these ids the command log knows. */
const inCommandLog = async (ws: Workspace, ids: (string | null)[]): Promise<number> =>
  (
    await sql(
      ws,
      `select 1 from tenant.command_log where tenant_id = $1::uuid and command_id = any($2::uuid[])`,
      [ids.filter((id) => id !== null)],
    )
  ).length;

describe.each(LAYOUTS)('TIMPS2 case 18, records in the %s layout', (layout) => {
  let c: Case;

  it(
    'TIMPS2 case 18: a restore ends the undo and the load, and brings back what they had done since',
    async () => {
      c = cases[layout];
      const { ws, loads, undoRun, atPoint, live } = c;
      // Before it: what the undos took back is gone, as far as it was theirs.
      expect(await namesOf(c, 'before')).toEqual({
        ...{ new1: null, new2: null, old1: 'old1 before' },
        ...{ oldChanged: 'By hand', oldBeside: 'oldBeside before' },
      });
      expect(await namesOf(c, 'middle')).toEqual({
        ...{ new1: null, new2: null, new3: null, oldChanged: 'By hand' },
        ...{ old1: 'old1 before', old2: 'old2 before' },
      });
      const untouched = await everythingOf(other);
      await restore(ws.tenant);
      expect(await everythingOf(other)).toEqual(untouched);

      expect(await runRow(ws, undoRun)).toMatchObject({ state: 'failed', error: 'restored' });
      const load = await runRow(ws, loads.inside.run.runId);
      expect(load).toMatchObject({ state: 'failed', error: 'restored', undoneBy: null });
      expect(await runRow(ws, loads.before.run.runId)).toMatchObject({ undoneBy: null });
      expect(await runRow(ws, loads.middle.run.runId)).toMatchObject({ undoneBy: null });

      // Every record as at the point, but at a version above every one it had.
      const now = await stateOf(ws, loads);
      expect(Object.keys(now.records).sort()).toEqual(Object.keys(atPoint.records).sort());
      for (const [id, was] of Object.entries(atPoint.records)) {
        expect(now.records[id]?.values).toEqual(was.values);
        const highest = Math.max(was.version, live.records[id]?.version ?? 0);
        expect(now.records[id]?.version).toBeGreaterThan(highest);
      }
      expect(now.ledger).toEqual(atPoint.ledger);
      expect(now.ledger.before.ids).toEqual(Array(5).fill(null));
      expect(now.ledger.middle.ends).toEqual([...Array(5).fill('written'), 'undone']);
      expect(now.ledger.middle.ids).toEqual(Array(6).fill(expect.any(String)));
      expect(now.ledger.inside.ends).toEqual(Array(4).fill('handed'));
      // The ids of the undo are not forgotten: sent again, they would write nothing. Those of
      // `middle` stand for its writes before and after the point, but for the record that was kept.
      const knew = live.ledger.before.ids.filter((id) => id !== null);
      expect(knew).toHaveLength(4);
      expect(await inCommandLog(ws, knew)).toBe(4);
      expect(await inCommandLog(ws, atPoint.ledger.middle.ids)).toBe(5);
    },
    CASE_MS,
  );

  it('TIMPS2 case 18: an undo that had not begun at the point does its whole work again', async () => {
    const { ws, loads, live } = c;
    const undoRun = await startUndo(ws, loads.before.run);
    await finish(ws, undoRun);
    expect(await runRow(ws, undoRun)).toMatchObject({
      state: 'done',
      undo: { removed: 2, restored: 2, kept: { changed: 1 } },
    });
    expect(await namesOf(c, 'before')).toEqual({
      ...{ new1: null, new2: null, old1: 'old1 before' },
      ...{ oldChanged: 'By hand', oldBeside: 'oldBeside before' },
    });
    const beside = await ws.colleague.get(ITEM, loads.before.ids.oldBeside as string);
    expect(beside?.values[PHONE]).toBe('+31201234567');
    const ids = await undoIds(ws, loads.before.run.runId);
    expect(ids).toEqual([...Array(3).fill(expect.any(String)), null, expect.any(String)]);
    for (const [i, id] of ids.entries()) {
      if (id !== null) expect(id).not.toBe(live.ledger.before.ids[i]);
    }
    expect(await linksOf(c, 'before')).toEqual({
      old1: ['untouched', 'forgotten'],
      oldChanged: ['changed', 'known'],
      oldBeside: ['changed', 'forgotten'],
    });
  });

  it('TIMPS2 case 18: an undo the point lies in is made again, with ids of its own for what is left', async () => {
    const { ws, loads, undoRun: first, atPoint } = c;
    // At the point: `new1` and `old1` were still to come, `new2` and `old2` done and not recorded.
    expect(await namesOf(c, 'middle')).toEqual({
      ...{ oldChanged: 'By hand', old1: 'Imported', new1: 'Imported' },
      ...{ old2: 'old2 before', new2: null, new3: null },
    });
    await endedLongAgo(ws, first);
    const { projectId, runId } = loads.middle.run;
    const { host, ownerEmail } = ws.tenant;
    const owner = await signInAs(ownerEmail, host);
    const started = await call({ host }, owner, 'intake.undo.start', { projectId, runId });
    const undoRun: string = okOf(started).runId;
    await finish(ws, undoRun);
    expect(await runRow(ws, undoRun)).toMatchObject({
      state: 'done',
      undo: { removed: 3, restored: 2, kept: { changed: 1 } },
    });
    expect(await runRow(ws, loads.middle.run.runId)).toMatchObject({ undoneBy: undoRun });
    expect(await namesOf(c, 'middle')).toEqual({
      ...{ oldChanged: 'By hand', old1: 'old1 before', new1: null },
      ...{ old2: 'old2 before', new2: null, new3: null },
    });
    const ids = await undoIds(ws, loads.middle.run.runId);
    const was = atPoint.ledger.middle.ids;
    expect(ids[0]).toBeNull();
    for (const i of [1, 2]) {
      expect(ids[i]).toEqual(expect.any(String));
      expect(ids[i]).not.toBe(was[i]);
    }
    expect(ids.slice(3)).toEqual(was.slice(3));
    // `old2` was written before the point and recorded after it: its link follows the restore.
    expect(await linksOf(c, 'middle')).toEqual({
      oldChanged: ['changed', 'known'],
      old1: ['untouched', 'forgotten'],
      old2: ['untouched', 'forgotten'],
    });
  });

  it('TIMPS2 case 18: a load the restore ended is settled first, and what it had written goes', async () => {
    const { ws, loads } = c;
    const { runId } = loads.inside.run;
    expect(await namesOf(c, 'inside')).toEqual({
      ...{ new1: 'Imported', old1: 'Imported', newLater: null, oldLater: 'oldLater before' },
    });
    const undoRun = await startUndo(ws, loads.inside.run);
    // Its import was cut off a moment ago as far as the undo can tell.
    expect(await slice(ws, undoRun)).toEqual({ again: { afterSeconds: 30 } });
    expect(await endsOf(ws, runId)).toEqual(Array(4).fill('handed'));
    await sql(
      ws,
      `update tenant.imports set finished_at = finished_at - interval '1 hour'
        where tenant_id = $1::uuid`,
    );
    await finish(ws, undoRun);
    expect(await endsOf(ws, runId)).toEqual(['undone', 'undone', 'refused', 'refused']);
    expect(await runRow(ws, undoRun)).toMatchObject({
      state: 'done',
      undo: { removed: 1, restored: 1, kept: {} },
    });
    expect(await runRow(ws, runId)).toMatchObject({ state: 'failed', undoneBy: undoRun });
    expect(await namesOf(c, 'inside')).toEqual({
      ...{ new1: null, old1: 'old1 before', newLater: null, oldLater: 'oldLater before' },
    });
    expect(await linksOf(c, 'inside')).toEqual({ old1: ['untouched', 'forgotten'] });
  });
});
