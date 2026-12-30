// The replay hook `intake.stop` (docs/design/part-40-core.md section 3; autobuild/SPEC.md Q40.111;
// TIMPS1S10b): after a restore no import of a customer's data goes on by itself and nothing staged
// is previewed. A restore point inside a running collect and a load that had written one of its
// three rows; afterwards both went on. A goes back through `requestRun` and the staff job, C
// through `pnpm tenant:restore`, B is never restored. One capture (tag `admin-restore-intake`).
//
// D has a real project (TIMPS1S10c), collected from three files before the point and changed after
// it: what its owner sees and may do after the restore, through the API and the jobs of the intake.
//
// E and F (TIMPS1S11b), one in each record layout: what the links and the ledger of an import say of
// its records after a restore, which gives every record a new version, and after a second one.
//
// A, C, E and F also changed what an import may send to the AI provider (`ai.sends`) after the
// point (TIMPS1S12), A and C what of a document (`documents.sends`, TIMPUS01b): a restore never
// loosens either. D's plan was saved again after the point.
import { readdirSync, readFileSync } from 'node:fs';
import { getTenantDb, type JsonObject, platformApi, setDbRole } from '@erp/db';
import { newId } from '@erp/db/id';
import { setRecordStorage } from '@erp/db/storage';
import { grantTenantFeature, withConn } from '@erp/db/testing';
import { enqueueJob, jobEvent } from '@erp/jobs';
import { closeJobsHarness, resetJobs, runJobsUntilIdle } from '@erp/jobs/testing';
import { createRecordStore, type RecordStore } from '@erp/records';
import { systemPolicy } from '@erp/records/system';
import { sampleSchema } from '@erp/records/testing';
import { signInAs, type TestSession } from '@erp/server/testing';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { main } from '../../../../tools/tenant-restore/cli.ts';
import { insertSql } from '../../../db/test/contract/support.ts';
import { tenantRows } from '../../../db/test/tenant-rows.ts';
import { registerIntakeJobs } from '../../../server/src/intake/jobs.ts';
import {
  AI_SENDS_KEY,
  DOCUMENT_SENDS_KEY,
  INTAKE_MODULE,
} from '../../../server/src/intake/settings.ts';
import { ledgerOf, settleRun } from '../../../server/src/intake/settle.ts';
import { runAtWork, SWEEP_JOB } from '../../../server/src/intake/store.ts';
import {
  createModuleSettingsReader,
  resetTenantValue,
  SettingConflictError,
  setTenantValue,
} from '../../../server/src/settings-module/index.ts';
import { bytesOf, useLocalStore } from '../../../server/test/files/support.ts';
import {
  call,
  inChange,
  type LogRow,
  okOf,
  type Reply,
  refusalOf,
  sql,
  upload,
} from '../../../server/test/intake/support.ts';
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
import { INTAKE_STOP, intakeStop, removeIntakeStop } from '../../src/restore/intake.ts';
import { registerRestoreReplay } from '../../src/restore/replay.ts';
import {
  type RestoreStaff,
  type RestoreTestTenant,
  restoreKit,
  restoreStaffOwner,
  seedRestoreTenant,
} from './support.ts';
import { appliedEntries, onTenant } from './swap-support.ts';

const kit = restoreKit('admin-restore-intake');
const HOOK_MS = 120_000;
const CASE_MS = 120_000;
const REASON = 'intake test restore';
const [TYPE] = sampleSchema().types;
const TYPE_ID = String(TYPE?.id);
const TEXT = String(TYPE?.fields[0]?.id);

let staff: RestoreStaff;
let a: RestoreTestTenant;
let b: RestoreTestTenant;
let c: RestoreTestTenant;
let at: Date;

// ---- the rows of the intake ----

const TABLES = [
  'intake_projects',
  'intake_runs',
  'intake_sources',
  'intake_objects',
  'intake_rows',
  'intake_documents',
  'intake_document_parts',
  'intake_links',
  'intake_writes',
] as const;
type Table = (typeof TABLES)[number];
type Fields = JsonObject;

/** Writes one row of a table: the factory's, with `fields` instead. */
async function add(tenant: RestoreTestTenant, table: Table | 'imports', fields: Fields) {
  const factory = tenantRows[table];
  if (!factory) throw new Error(`no row factory for ${table}`);
  // A project's plan was saved once, so that a restore has a version to raise.
  const saved: Fields = table === 'intake_projects' ? { version: 1 } : {};
  const { row } = factory(tenant.tenantId);
  const { text, params } = insertSql(table, { ...row, ...saved, ...fields });
  await onTenant(tenant.tenantId, (q) => q(text, params));
}

/** What names a row of a table in the maps below. */
const KEY: Record<Table, string> = {
  intake_projects: 't.id::text',
  intake_runs: 't.id::text',
  intake_sources: 't.id::text',
  intake_objects: `t.project_id::text || ' ' || t.object_no`,
  intake_rows: `t.project_id::text || ' ' || t.object_no || ' ' || t.row_no`,
  intake_documents: 't.source_id::text',
  intake_document_parts: `t.source_id::text || ' ' || t.part_no`,
  intake_links: 't.source_key',
  intake_writes: 't.command_id::text',
};
type Rows = Record<Table, Record<string, Fields>>;

/** Every row of the intake the tenant has, whole. */
const rowsOf = (tenant: RestoreTestTenant): Promise<Rows> =>
  onTenant(tenant.tenantId, async (q) => {
    const out = {} as Rows;
    for (const table of TABLES) {
      const rows = await q(
        `select ${KEY[table]} as key, to_jsonb(t) as row from tenant.${table} t
          where t.tenant_id = $1::uuid`,
        [tenant.tenantId],
      );
      out[table] = Object.fromEntries(rows.map((r) => [String(r.key), r.row as Fields]));
    }
    return out;
  });

const storeOf = (tenant: RestoreTestTenant): RecordStore =>
  createRecordStore({
    db: getTenantDb(tenant.tenantId, 'client'),
    schema: sampleSchema(),
    policy: systemPolicy(),
    actor: { userId: tenant.ownerId, staffId: null, requestId: 'restore-intake-load' },
  });
/** A row of the load's hand-over, written as the import writes it. */
const write = (tenant: RestoreTestTenant, row: { commandId: string; recordId: string }) =>
  storeOf(tenant).create(TYPE_ID, {
    id: row.recordId,
    commandId: row.commandId,
    values: { [TEXT]: 'imported' },
  });

const ids = () => ({
  /** Its collect is at work; it had a preview and a table to ask the model about. */
  collecting: newId(),
  collect: newId(),
  staged: newId(),
  waiting: newId(),
  failedFile: newId(),
  /** The finished preview of `collecting`. */
  preview: newId(),
  /** Its load is at work; `rows` are handed over. */
  loading: newId(),
  load: newId(),
  importId: newId(),
  rows: [1, 2, 3].map(() => ({ commandId: newId(), recordId: newId() })),
  /** Projects with a proposal that waits for its job, and with a run that waits for the person. */
  queued: newId(),
  queuedRun: newId(),
  paused: newId(),
  pausedRun: newId(),
  /** A project nothing runs in, and one made after the restore point. */
  idle: newId(),
  late: newId(),
  lateRun: newId(),
});
type Ids = ReturnType<typeof ids>;

/** The imports of a tenant at the restore point. */
async function before(tenant: RestoreTestTenant, i: Ids): Promise<void> {
  const own = (project_id: string, id: string, fields: Fields) => ({ project_id, id, ...fields });
  const started = '2026-12-01T10:00:00Z';
  await add(tenant, 'intake_projects', {
    id: i.collecting,
    preview_run_id: i.preview,
    plan_to_ask: ['contacts'],
    // What a person settled goes back with its plan: the hook leaves it as it was.
    plan_settled: [{ table: 'contacts', column: 'Id', by: tenant.ownerId, at: started }],
  });
  await add(tenant, 'intake_projects', { id: i.loading, preview_run_id: newId() });
  await add(tenant, 'intake_projects', { id: i.queued, plan_to_ask: ['deals'] });
  await add(tenant, 'intake_projects', { id: i.paused });
  await add(tenant, 'intake_projects', { id: i.idle });
  await add(
    tenant,
    'intake_runs',
    own(i.collecting, i.preview, { kind: 'preview', state: 'done', finished_at: started }),
  );
  await add(
    tenant,
    'intake_runs',
    own(i.collecting, i.collect, {
      state: 'running',
      started_at: started,
      asked_at: started,
      progress: { next: 1 },
    }),
  );
  await add(
    tenant,
    'intake_runs',
    own(i.queued, i.queuedRun, { kind: 'propose', state: 'queued' }),
  );
  await add(
    tenant,
    'intake_runs',
    own(i.paused, i.pausedRun, { state: 'paused', error_code: 'signed_out', started_at: started }),
  );
  const file = (id: string, state: string, fields: Fields = {}) =>
    add(tenant, 'intake_sources', own(i.collecting, id, { state, ...fields }));
  // Both were pasted; the text of the first is read, the second is in the middle of it.
  await file(i.staged, 'staged', { read_as: 'text' });
  await file(i.waiting, 'uploaded', { read_as: 'html' });
  for (const source_id of [i.staged, i.waiting]) {
    await add(tenant, 'intake_documents', { project_id: i.collecting, source_id });
    await add(tenant, 'intake_document_parts', { project_id: i.collecting, source_id });
  }
  await file(i.failedFile, 'failed', { error_code: 'infected' });
  const table = (project_id: string, object_no: number, state: string) =>
    add(tenant, 'intake_objects', { project_id, object_no, object_key: `t${object_no}`, state });
  await table(i.collecting, 1, 'ready');
  await add(tenant, 'intake_rows', { project_id: i.collecting });
  await table(i.idle, 1, 'stale');

  // The load: three rows handed over with one import, the first of them written.
  await add(tenant, 'imports', { id: i.importId, type_id: TYPE_ID, status: 'running' });
  await add(
    tenant,
    'intake_runs',
    own(i.loading, i.load, {
      kind: 'load',
      state: 'running',
      started_at: started,
      batch_import_id: i.importId,
    }),
  );
  for (const [n, row] of i.rows.entries()) {
    await add(tenant, 'intake_writes', {
      command_id: row.commandId,
      record_id: row.recordId,
      run_id: i.load,
      import_id: i.importId,
      line: n + 1,
      seq: n + 1,
      type_id: TYPE_ID,
      source_object: 'contacts',
      source_key: `i:${n + 1}`,
      state: 'handed',
      action: null,
      written_version: null,
    });
  }
  await write(tenant, i.rows[0] as Ids['rows'][number]);
}

/** How both went on after the restore point. */
async function after(tenant: RestoreTestTenant, i: Ids): Promise<void> {
  await write(tenant, i.rows[1] as Ids['rows'][number]);
  await onTenant(tenant.tenantId, async (q) => {
    await q(
      `update tenant.intake_sources set state = 'staged' where tenant_id = $1::uuid and id = $2::uuid`,
      [tenant.tenantId, i.waiting],
    );
    await q(
      `update tenant.intake_runs set progress = '{"next": 2}'
        where tenant_id = $1::uuid and id = $2::uuid`,
      [tenant.tenantId, i.collect],
    );
  });
  await add(tenant, 'intake_objects', {
    project_id: i.collecting,
    object_no: 2,
    object_key: 't2',
    state: 'staging',
  });
  await add(tenant, 'intake_document_parts', {
    project_id: i.collecting,
    source_id: i.waiting,
    part_no: 2,
  });
  await add(tenant, 'intake_projects', { id: i.late });
  await add(tenant, 'intake_documents', { project_id: i.late });
  await add(tenant, 'intake_runs', { project_id: i.late, id: i.lateRun, state: 'running' });
  await add(tenant, 'intake_objects', { project_id: i.late, object_key: 'late' });
}

// ---- the real project of D ----

/** Each table begins with its header; no two are alike, so that a corrected file finds its own. */
const people = [
  ['First name', 'Email'],
  ['Ada', 'ada@example.com'],
  ['Bo', 'bo@example.com'],
];
const firms = [
  ['Company', 'Email'],
  ['Acme', 'info@acme.example'],
  ['Bolt', 'info@bolt.example'],
];
const deals = [
  ['Deal', 'Stage'],
  ['Roof', 'New'],
];
const csv = (rows: string[][]) => bytesOf(rows.map((row) => `${row.join(',')}\n`).join(''));

let d: RestoreTestTenant;
let owner: TestSession;
let projectId: string;
const ask = (path: string, input: object = {}): Promise<Reply> =>
  call(d, owner, `intake.${path}`, { projectId, ...input });
const ok = async (path: string, input: object = {}) => okOf(await ask(path, input));
const send = async (name: string, rows: string[][]): Promise<string> => {
  const { sourceId, completed } = await upload(d, owner, projectId, name, csv(rows));
  expect(completed.status).toBe(200);
  return sourceId;
};
const jobsOfD = () => runJobsUntilIdle({ tenantIds: [d.tenantId] });
async function collected(): Promise<Reply['data']> {
  const { runId } = await ok('collect.start');
  await jobsOfD();
  return ok('runs.get', { runId });
}
/** The client's process: its role and its jobs. The staff job is registered again after `fn`. */
async function asClient<T>(fn: () => Promise<T>): Promise<T> {
  setDbRole('client');
  resetJobs();
  registerIntakeJobs();
  try {
    return await fn();
  } finally {
    setDbRole('admin');
    resetJobs();
    registerTenantRestoreJob();
  }
}
/** The project as its owner sees it: its files with their state, its tables with theirs. */
async function seen() {
  const { name, sources, objects } = await ok('projects.get');
  return {
    name,
    files: sources.map((f: LogRow['detail']) => `${f.name} ${f.errorCode ?? f.state}`).sort(),
    tables: objects.map((o: LogRow['detail']) => `${o.key} ${o.state} ${o.rows}`).sort(),
  };
}
const tableOf = (object: string) => ask('tables.get', { object, rows: 20 });
/** The staged rows of D by the state of their table. */
const stagedRows = () =>
  sql(
    d,
    `select o.object_key as key, o.state, count(r.row_no)::int as rows
       from tenant.intake_objects o
       left join tenant.intake_rows r on r.tenant_id = o.tenant_id
        and r.project_id = o.project_id and r.object_no = o.object_no
      where o.tenant_id = $1::uuid group by 1, 2 order by 1, 2`,
  );

/** The version D's plan had in a tab that was open when it was restored. */
let planHeld = 0;
const PLAN = { version: 1, objects: [] };

// ---- what may leave for the AI provider (TIMPS1S12) ----

type Sends = 'off' | 'names' | 'examples' | 'rows' | 'none' | 'text' | 'all';
const SENDS = { module: INTAKE_MODULE, key: AI_SENDS_KEY };
const DOCUMENTS = { module: INTAKE_MODULE, key: DOCUMENT_SENDS_KEY };
/** When A's administrator made it stricter. */
let setAt: string | undefined;
/** The tenant's own row of the setting, or none. */
const sendsRow = async (tenant: RestoreTestTenant, { key } = SENDS) =>
  (
    await sql<{
      value: Sends | null;
      cleared: boolean;
      version: number;
      by: string | null;
      at: string;
    }>(
      tenant,
      `select value, cleared_at is not null as cleared, version, updated_by::text as by,
              date_trunc('milliseconds', updated_at)::text as at
         from tenant.module_settings
        where tenant_id = $1::uuid and module = '${INTAKE_MODULE}' and key = '${key}'`,
    )
  )[0];
/** Sets the tenant's own value as its administrator does; null: takes it back. */
async function setSends(
  tenant: RestoreTestTenant,
  value: Sends | null,
  setting = SENDS,
): Promise<void> {
  const db = getTenantDb(tenant.tenantId, 'client');
  const actor = { userId: tenant.ownerId, staffId: null, requestId: newId() };
  const expectedVersion = (await sendsRow(tenant, setting))?.version ?? null;
  if (value !== null) await setTenantValue(db, actor, { ...setting, value, expectedVersion });
  else await resetTenantValue(db, actor, { ...setting, expectedVersion: Number(expectedVersion) });
}
/** What is in force for the tenant, as a turn of the model asks it. */
async function sendsNow({ tenantId }: RestoreTestTenant, setting = SENDS): Promise<Sends> {
  const runtime = await platformApi().tenant_runtime(tenantId);
  return createModuleSettingsReader({
    db: getTenantDb(tenantId, 'client'),
    planKey: String(runtime?.planKey),
  }).value<Sends>(setting.module, setting.key);
}

const own = { a: ids(), b: ids(), c: ids() };
/** What A and C had at the restore point, and B when the restores begin. */
const then = {} as Record<'a' | 'b' | 'c', Rows>;

// ---- the two ways into a restore ----

/** `requestRun` with the job's event, then the staff job until the run stops. */
async function throughJob(
  request: DryRunRequest | RealRunRequest,
  tenant = a,
): Promise<RestoreRun> {
  const { runId } = await requestRun(request, staff.actor(), {
    source: kit.source,
    events: (id) => [jobEvent(TENANT_RESTORE_JOB, { runId: id })],
  });
  for (let waited = 0; waited < 45_000; waited += 200) {
    await runJobsUntilIdle({ tenantIds: [tenant.tenantId] });
    const run = (await loadRestoreRun(runId)) as RestoreRun;
    if (['done', 'failed', 'needs_command'].includes(run.state)) return run;
    await new Promise((resolve) => setTimeout(resolve, 200));
  }
  throw new Error('the run did not stop');
}
const dryRunOf = (tenant: RestoreTestTenant) =>
  throughJob({ tenantId: tenant.tenantId, at: at.toISOString(), reason: REASON }, tenant);
const dryRunOfA = () => dryRunOf(a);

/** `pnpm tenant:restore` in this process; the run it made. */
async function throughCommand(...argv: string[]): Promise<RestoreRun> {
  const out: string[] = [];
  const err: string[] = [];
  const code = await main([...argv, '--staff', staff.email], {
    source: kit.source,
    io: { out: (line) => out.push(line), err: (line) => err.push(line) },
  });
  expect([code, err], out.join('\n')).toEqual([0, []]);
  const runId = /^tenant:restore ([0-9a-f-]{36}): done/.exec(out.at(-1) ?? '')?.[1];
  return (await loadRestoreRun(String(runId))) as RestoreRun;
}

// ---- the versions an import remembers (TIMPS1S11b) ----

type Layout = 'split' | 'legacy';
const LAYOUTS: readonly Layout[] = ['split', 'legacy'];
/** What an import knows of one record: `<key>` is its source key, and so the name of its link. */
type Known =
  /** Made by the import, or changed by it after a person had; nobody touched it since. */
  | 'made'
  | 'updated'
  /** As `made`, in a typed table; and one whose id a record of the typed table has too. */
  | 'typed'
  | 'sameId'
  /** A person changed it after the import, before the restore point, in either kind of table. */
  | 'changed'
  | 'typedChanged'
  /** A person changed it after the restore point. */
  | 'changedLater'
  | 'deleted'
  | 'gone'
  /** Written, but the run had not settled it: a new record, a change, a change a person changed. */
  | 'lateMade'
  | 'lateUpdated'
  | 'lateChanged';
interface Remembered {
  tenant: RestoreTestTenant;
  projectId: string;
  runId: string;
  records: Record<Known, string>;
}
const remembered = {} as Record<Layout, Remembered>;
const TYPED = sampleSchema().types[1];
const TYPED_ID = String(TYPED?.id);
const isTyped = (key: Known) => key.startsWith('typed');
const typeIdOf = (key: Known) => (isTyped(key) ? TYPED_ID : TYPE_ID);
const textOf = (typeId: string, text: string) => ({
  [typeId === TYPED_ID ? String(TYPED?.fields[0]?.id) : TEXT]: text,
});

/** Changes a record from the version it is at; `commandId`: as an import does. */
async function edit(m: Remembered, key: Known, commandId?: string): Promise<number> {
  const store = storeOf(m.tenant);
  const typeId = typeIdOf(key);
  const now = await store.get(typeId, m.records[key]);
  const { version } = await store.update(typeId, m.records[key], {
    expectedVersion: Number(now?.version),
    values: textOf(typeId, `changed ${newId()}`),
    ...(commandId ? { commandId } : {}),
  });
  return version;
}
let handedOver = 0;
/** A row of the ledger of `runId`; without `version` its write is not settled. */
async function hand(m: Remembered, key: string, recordId: string, more: Fields): Promise<string> {
  const commandId = newId();
  handedOver += 1;
  await add(m.tenant, 'intake_writes', {
    command_id: commandId,
    run_id: m.runId,
    seq: handedOver,
    type_id: TYPE_ID,
    record_id: recordId,
    source_object: 'contacts',
    source_key: key,
    state: 'handed',
    action: null,
    written_version: null,
    ...more,
  });
  return commandId;
}

/** What the import of a tenant knew at the restore point. */
async function remember(tenant: RestoreTestTenant): Promise<Remembered> {
  const fresh = Object.fromEntries(
    [
      ...['made', 'updated', 'typed', 'sameId', 'changed', 'typedChanged', 'changedLater'],
      ...['deleted', 'gone', 'lateMade', 'lateUpdated', 'lateChanged'],
    ].map((key) => [key, newId()]),
  ) as Record<Known, string>;
  const m = { tenant, projectId: newId(), runId: newId(), records: fresh };
  await add(tenant, 'intake_projects', { id: m.projectId });
  await add(tenant, 'intake_runs', {
    ...{ id: m.runId, project_id: m.projectId, kind: 'load', state: 'done' },
    finished_at: '2026-12-01T10:00:00Z',
  });
  const store = storeOf(tenant);
  const make = (typeId: string, id: string, commandId?: string) =>
    store.create(typeId, {
      id,
      values: textOf(typeId, 'new'),
      ...(commandId ? { commandId } : {}),
    });
  const link = (key: Known, version: number) =>
    add(tenant, 'intake_links', {
      project_id: m.projectId,
      run_id: m.runId,
      source_object: 'contacts',
      source_key: key,
      type_id: typeIdOf(key),
      record_id: m.records[key],
      record_version: version,
    });
  const written = (key: Known, action: string, written_version: number) =>
    hand(m, key, m.records[key], {
      type_id: typeIdOf(key),
      state: 'written',
      action,
      written_version,
    });
  for (const key of Object.keys(fresh) as Known[]) {
    if (key === 'gone' || key === 'lateMade') continue;
    await make(typeIdOf(key), fresh[key]);
    if (key === 'updated') continue;
    await written(key, 'create', 1);
    await link(key, 1);
  }
  // The record of the typed table with the id of `sameId`: a person changed that one, not this one.
  await make(TYPED_ID, fresh.sameId);
  await store.update(TYPED_ID, fresh.sameId, {
    expectedVersion: 1,
    values: textOf(TYPED_ID, 'changed'),
  });
  await edit(m, 'updated');
  await edit(m, 'updated');
  await written('updated', 'update', 3);
  await link('updated', 3);
  await edit(m, 'changed');
  await edit(m, 'typedChanged');
  await store.remove(TYPE_ID, fresh.deleted, { expectedVersion: 1 });
  await link('gone', 1);
  await hand(m, 'gone', fresh.gone, { state: 'refused' });
  // What the import wrote last and never settled.
  await make(TYPE_ID, fresh.lateMade, await hand(m, 'lateMade', fresh.lateMade, {}));
  for (const key of ['lateUpdated', 'lateChanged'] as const) {
    await edit(m, key, await hand(m, key, fresh[key], {}));
  }
  await edit(m, 'lateChanged');
  return m;
}

/**
 * What the links tell of the records, by source key: `untouched` (the link is at the record's
 * version), else the link's own number, and `none` for a record that is not there.
 */
const told = (m: Remembered): Promise<Record<string, unknown>> =>
  onTenant(m.tenant.tenantId, async (q) => {
    const split = m === remembered.split;
    const rows = await q(
      `select l.source_key as key, l.record_version as link, r.version
         from tenant.intake_links l
         left join (select id, type_id, version from tenant.${split ? 'records_v2' : 'records'}
                     where tenant_id = $1::uuid
                    union all
                    select id, type_id, version from tenant.rt_sample where tenant_id = $1::uuid) r
           on r.id = l.record_id and r.type_id = l.type_id
        where l.tenant_id = $1::uuid and l.project_id = $2::uuid`,
      [m.tenant.tenantId, m.projectId],
    );
    return Object.fromEntries(
      rows.map(({ key, link, version }) => [
        key,
        version === null ? `none ${link}` : link === version ? 'untouched' : link,
      ]),
    );
  });
/** The version each row of the ledger says its write made. */
const writtenVersions = async (m: Remembered) =>
  Object.fromEntries(
    Object.entries((await rowsOf(m.tenant)).intake_writes).map(([id, row]) => [
      `${row.source_key} ${id}`,
      row.written_version,
    ]),
  );
const settleAs = { userId: null, staffId: null, requestId: 'restore-intake-remember' };
const settleNow = (m: Remembered, runId: string) =>
  settleRun(getTenantDb(m.tenant.tenantId, 'client'), settleAs, runId);
async function restoreTo(m: Remembered, point: Date): Promise<void> {
  const { tenantId, subdomain } = m.tenant;
  const dry = await throughJob({ tenantId, at: point.toISOString(), reason: REASON }, m.tenant);
  expect([dry.state, dry.errorCode]).toEqual(['done', null]);
  const run = await throughJob(
    { previewRunId: dry.id, confirmSubdomain: subdomain, confirmAccessChanges: true },
    m.tenant,
  );
  expect([run.state, run.errorCode, run.dryRun]).toEqual(['done', null, false]);
}

beforeAll(async () => {
  await kit.cleanUp();
  let e: RestoreTestTenant;
  let f: RestoreTestTenant;
  [staff, a, b, c, d, e, f] = await Promise.all([
    restoreStaffOwner(),
    seedRestoreTenant('na'),
    seedRestoreTenant('nb'),
    seedRestoreTenant('nc'),
    seedRestoreTenant('nd'),
    seedRestoreTenant('ne'),
    seedRestoreTenant('nf'),
  ]);
  const all = [
    ['a', a],
    ['b', b],
    ['c', c],
  ] as const;
  await Promise.all(
    all.map(async ([name, tenant]) => {
      await grantTenantFeature(tenant.tenantId, 'tenant_restore');
      await before(tenant, own[name]);
      then[name] = await rowsOf(tenant);
    }),
  );
  await Promise.all(
    (
      [
        ['split', e],
        ['legacy', f],
      ] as const
    ).map(async ([layout, tenant]) => {
      await grantTenantFeature(tenant.tenantId, 'tenant_restore');
      await setRecordStorage(tenant.tenantId, layout);
      remembered[layout] = await remember(tenant);
    }),
  );
  await remember(b);
  await Promise.all([setSends(c, 'names'), setSends(e, 'rows'), setSends(f, 'rows')]);
  await setSends(c, 'text', DOCUMENTS);
  useLocalStore();
  for (const feature of ['tenant_restore', 'core', 'intake.core'])
    await grantTenantFeature(d.tenantId, feature);
  owner = await signInAs(d.ownerEmail, d.host);
  resetJobs();
  registerIntakeJobs();
  ({ projectId } = okOf(await call(d, owner, 'intake.projects.create', { name: 'Old system' })));
  await send('people.csv', people);
  await send('firms.csv', firms);
  const dealsFile = await send('deals.csv', deals);
  expect((await collected()).state).toBe('done');
  expect(await ok('plan.save', { expectedVersion: 0, plan: PLAN })).toMatchObject({
    planVersion: 1,
  });

  const takenAt = new Date(Date.now() - 180_000);
  at = new Date(takenAt.getTime() + 30_000);
  await kit.capture(takenAt);
  await Promise.all(all.map(([name, tenant]) => after(tenant, own[name])));
  then.b = await rowsOf(b);
  for (const m of Object.values(remembered)) await edit(m, 'changedLater');
  // A had no value of its own, C a stricter one, E and F the loosest.
  await Promise.all([setSends(a, 'off'), setSends(c, 'rows'), setSends(e, 'off')]);
  await setSends(f, null);
  await Promise.all([setSends(a, 'none', DOCUMENTS), setSends(c, 'all', DOCUMENTS)]);
  setAt = (await sendsRow(a))?.at;
  // D went on: a corrected file in the place of the old one, a file taken out, another name.
  await send('firms new.csv', [...firms, ['Cog', 'info@cog.example']]);
  expect(await collected()).toMatchObject({ state: 'done', replaced: { count: 1 } });
  await ok('files.remove', { sourceId: dealsFile });
  await ok('projects.update', { name: 'Renamed' });
  // Two tabs: one saves the plan, the other holds the version that save gave.
  const { planVersion } = await ok('plan.save', { expectedVersion: 1, plan: PLAN });
  planHeld = Number(planVersion);
  await jobsOfD();
  setRestoreRuntime({ source: kit.source });
  // The admin process's role: the staff job's event is queued from staff code only.
  setDbRole('admin');
  resetJobs();
  registerTenantRestoreJob();
}, HOOK_MS);

afterAll(async () => {
  setRestoreRuntime({});
  setDbRole('client');
  resetJobs();
  await closeJobsHarness();
  vi.unstubAllEnvs();
  await kit.cleanUp();
  expect(await kit.leftovers()).toEqual([]);
}, HOOK_MS);

/** The rows of the restore point `was`, stopped: what each row must be after the restore. */
function stopped(was: Rows, now: Rows, i: Ids): Rows {
  const out = structuredClone(was);
  for (const project of [i.collecting, i.loading, i.queued]) {
    Object.assign(out.intake_projects[project] as Fields, {
      preview_run_id: null,
      plan_to_ask: [],
    });
  }
  // The lock of a save: one new number for all, above every one there was.
  for (const [id, project] of Object.entries(out.intake_projects)) {
    expect([id, project.version]).toEqual([id, 1]);
    project.version = 2;
    expect(now.intake_projects[id]?.version).toBe(2);
  }
  for (const run of [i.collect, i.load, i.queuedRun, i.pausedRun]) {
    const { finished_at } = now.intake_runs[run] as Fields;
    expect(Date.now() - Date.parse(String(finished_at))).toBeLessThan(CASE_MS);
    Object.assign(out.intake_runs[run] as Fields, {
      state: 'failed',
      error_code: 'restored',
      asked_at: null,
      finished_at,
    });
  }
  (out.intake_sources[i.staged] as Fields).state = 'uploaded';
  // What was read of a document goes, that a text was pasted stays.
  expect(Object.keys(was.intake_documents)).toHaveLength(2);
  out.intake_documents = {};
  out.intake_document_parts = {};
  expect(now.intake_sources[i.staged]?.read_as).toBe('text');
  expect(now.intake_sources[i.waiting]?.read_as).toBe('html');
  // Staging is not restored: what was staged after the point is still there, and stale as all.
  out.intake_rows = now.intake_rows;
  const keys = [`${i.collecting} 1`, `${i.collecting} 2`, `${i.idle} 1`, `${i.late} 1`];
  expect(Object.keys(now.intake_objects).sort()).toEqual(keys.sort());
  out.intake_objects = now.intake_objects;
  expect(Object.values(now.intake_objects).map((o) => o.state)).toEqual(keys.map(() => 'stale'));
  return out;
}

/** What a restore made of a tenant's imports. */
async function expectStopped(
  tenant: RestoreTestTenant,
  name: 'a' | 'c',
  run: RestoreRun,
): Promise<void> {
  expect([run.state, run.errorCode, run.dryRun]).toEqual(['done', null, false]);
  const [detail] = (await appliedEntries(tenant.tenantId, run.id)) as { replays: string[] }[];
  expect(detail?.replays.at(-1)).toBe(INTAKE_STOP);
  const i = own[name];
  // Whole rows: the finished run, the other files, the idle project, the ledger and
  // `batch_import_id` are as they were at the point.
  const now = await rowsOf(tenant);
  expect(now).toEqual(stopped(then[name], now, i));

  // Nothing goes on by itself: a job of that time finds no run to work on.
  const db = getTenantDb(tenant.tenantId, 'client');
  expect(await runAtWork(db, i.collect, 'collect')).toBeNull();
  expect(await runAtWork(db, i.queuedRun, 'propose')).toBeNull();

  // The ledger is settled from the restored history: the second row was written after the point,
  // and its record is gone, although the command log still knows its id.
  const actor = { userId: null, staffId: null, requestId: 'restore-intake-settle' };
  expect(await settleRun(db, actor, i.load)).toEqual({ done: true, written: 1, refused: 2 });
  const ends = (await ledgerOf(db, i.load)).map((r) => [r.sourceKey, r.state, r.version]);
  expect(ends).toEqual([
    ['i:1', 'written', 1],
    ['i:2', 'refused', null],
    ['i:3', 'refused', null],
  ]);
  const { intake_links: links } = await rowsOf(tenant);
  expect(Object.entries(links).map(([key, l]) => [key, l.record_id])).toEqual([
    ['i:1', i.rows[0]?.recordId],
  ]);
  const known = await onTenant(tenant.tenantId, (q) =>
    q(
      `select command_id::text as id from tenant.command_log
        where tenant_id = $1::uuid and command_id = $2::uuid`,
      [tenant.tenantId, i.rows[1]?.commandId],
    ),
  );
  expect(known).toHaveLength(1);
  const store = storeOf(tenant);
  expect(await store.get(TYPE_ID, String(i.rows[0]?.recordId))).not.toBeNull();
  expect(await store.get(TYPE_ID, String(i.rows[1]?.recordId))).toBeNull();
}

describe('a restore to a moment inside an import', () => {
  it(
    'without the hook a run is refused at its check phase, and nothing is changed',
    async () => {
      const live = await rowsOf(a);
      removeIntakeStop();
      try {
        const run = await dryRunOfA();
        expect([run.state, run.errorCode]).toEqual(['failed', `replay_missing:${INTAKE_STOP}`]);
      } finally {
        registerRestoreReplay(intakeStop);
      }
      expect(await rowsOf(a)).toEqual(live);
    },
    CASE_MS,
  );

  it(
    'through the staff job: the runs end `restored`, nothing staged counts, the ledger settles',
    async () => {
      const live = await rowsOf(a);
      const dry = await dryRunOfA();
      expect([dry.state, dry.errorCode, dry.dryRun]).toEqual(['done', null, true]);
      expect(await rowsOf(a)).toEqual(live);
      const run = await throughJob({
        previewRunId: dry.id,
        confirmSubdomain: a.subdomain,
        confirmAccessChanges: true,
      });
      await expectStopped(a, 'a', run);
    },
    CASE_MS,
  );

  it(
    'through `pnpm tenant:restore`: the same',
    async () => {
      const dry = await throughCommand(
        ...['preview', '--tenant', c.tenantId, '--at', at.toISOString(), '--reason', REASON],
      );
      const run = await throughCommand(
        ...['start', '--preview', dry.id, '--confirm', c.subdomain, '--confirm-access-changes'],
      );
      expect(run.via).toBe('command');
      await expectStopped(c, 'c', run);
    },
    CASE_MS,
  );

  it('another tenant’s imports, at work and staged, are as they were', async () => {
    expect(await rowsOf(b)).toEqual(then.b);
    expect(then.b.intake_runs[own.b.collect]?.state).toBe('running');
    expect(then.b.intake_objects[`${own.b.collecting} 1`]?.state).toBe('ready');
    // Two of the time of the restore point and one read since; three parts likewise.
    expect(Object.keys(then.b.intake_documents)).toHaveLength(3);
    expect(Object.keys(then.b.intake_document_parts)).toHaveLength(3);
  });
});

describe('a real import after a restore to a point before its last changes', () => {
  const FILES = ['deals.csv', 'firms.csv', 'people.csv'];

  it(
    'its files are to be read again, and none of its tables is given',
    async () => {
      await asClient(async () => {
        expect(await seen()).toEqual({
          name: 'Renamed',
          files: ['firms new.csv staged', 'firms.csv staged', 'people.csv staged'],
          tables: ['deals stale 1', 'firms ready 3', 'people ready 2'],
        });
      });
      const dry = await dryRunOf(d);
      expect([dry.state, dry.errorCode]).toEqual(['done', null]);
      const run = await throughJob(
        { previewRunId: dry.id, confirmSubdomain: d.subdomain, confirmAccessChanges: true },
        d,
      );
      expect([run.state, run.errorCode, run.dryRun]).toEqual(['done', null, false]);
      await asClient(async () => {
        // A restore signs everybody out.
        expect(refusalOf(await ask('projects.get'))).toBe('UNAUTHENTICATED');
        owner = await signInAs(d.ownerEmail, d.host);
        const now = await seen();
        expect(now.name).toBe('Old system');
        expect(now.files).toEqual(FILES.map((name) => `${name} uploaded`));
        const rows = await stagedRows();
        expect(rows).not.toEqual([]);
        expect(rows.map(({ state }) => state)).toEqual(rows.map(() => 'stale'));
        for (const table of ['deals', 'firms', 'people'])
          expect(refusalOf(await tableOf(table)), table).toBe('CONFLICT object_stale');
        const { plan, planVersion } = await ok('plan.get');
        expect(plan).toEqual(PLAN);
        expect(refusalOf(await ask('plan.propose', { expectedVersion: planVersion }))).toBe(
          'CONFLICT nothing_staged',
        );
      });
    },
    CASE_MS,
  );

  it(
    'a collect reads them again: the tables are as at first, a file without bytes is `file_gone`',
    async () => {
      await asClient(async () => {
        expect(await collected()).toMatchObject({ state: 'done', errorCode: null });
        const held = (await stagedRows()).filter(({ state }) => state === 'stale');
        expect(
          held.some(({ rows }) => Number(rows) > 0),
          'the sweep has work',
        ).toBe(true);
        expect(await seen()).toMatchObject({
          files: ['deals.csv file_gone', 'firms.csv staged', 'people.csv staged'],
        });
        for (const [table, rows] of [
          ['firms', firms],
          ['people', people],
        ] as const)
          expect(okOf(await tableOf(table))).toMatchObject({
            columns: rows[0],
            rows: rows.slice(1),
          });
        expect(refusalOf(await tableOf('deals'))).toBe('CONFLICT object_stale');
      });
    },
    CASE_MS,
  );

  it('a tab from before the restore cannot save over a plan it never saw', async () => {
    await asClient(async () => {
      const { planVersion } = await ok('plan.get');
      const theirs = await ok('plan.save', { expectedVersion: planVersion, plan: PLAN });
      const stale = await ask('plan.save', { expectedVersion: planHeld, plan: PLAN });
      expect({ held: planHeld, now: theirs.planVersion, answer: refusalOf(stale) }).toMatchObject({
        answer: 'CONFLICT version',
      });
      expect(planVersion).toBeGreaterThan(planHeld);
    });
  });

  it(
    'the sweep takes what is stale and leaves the tables read again',
    async () => {
      await asClient(async () => {
        await inChange(d, (tx) => enqueueJob(tx, SWEEP_JOB, {}));
        await jobsOfD();
        const rows = await stagedRows();
        expect(rows.filter(({ state }) => state === 'ready')).toEqual([
          { key: 'firms', state: 'ready', rows: 2 },
          { key: 'people', state: 'ready', rows: 2 },
        ]);
        const stale = rows.filter(({ state }) => state === 'stale');
        expect(stale).not.toEqual([]);
        expect(stale.map((table) => table.rows)).toEqual(stale.map(() => 0));
        expect(okOf(await tableOf('firms')).rows).toEqual(firms.slice(1));
      });
    },
    CASE_MS,
  );
});

describe('what may leave for the AI provider after a restore', () => {
  it('a value made stricter after the point stays, one made looser goes back', async () => {
    // A: nothing of its own, then `off`. C: `names`, then `rows`.
    expect({ a: await sendsNow(a), c: await sendsNow(c) }).toEqual({ a: 'off', c: 'names' });
    // As its administrator set it, at the version the restore gave every setting of the tenant.
    expect(await sendsRow(a)).toEqual({
      value: 'off',
      cleared: false,
      version: 2,
      by: a.ownerId,
      at: setAt,
    });
    expect(await sendsRow(c)).toMatchObject({ value: 'names', version: 3 });
    // Of a document. A: nothing of its own, then `none`. C: `text`, then `all`.
    expect({ a: await sendsNow(a, DOCUMENTS), c: await sendsNow(c, DOCUMENTS) }).toEqual({
      a: 'none',
      c: 'text',
    });
    expect(await sendsRow(a, DOCUMENTS)).toMatchObject({ value: 'none', by: a.ownerId });
    // A form from before the restore cannot loosen it.
    const save = setTenantValue(
      getTenantDb(a.tenantId, 'client'),
      { userId: a.ownerId, staffId: null, requestId: newId() },
      { ...SENDS, value: 'rows', expectedVersion: 1 },
    );
    await expect(save).rejects.toBeInstanceOf(SettingConflictError);
  });

  // [at the point, live] as own values (null: none, the preset's `names` is in force) and what stays.
  type Case = [Sends | null, Sends | null, Sends | null];
  const CASES: Case[] = [
    ['rows', 'off', 'off'],
    ['off', 'rows', 'off'],
    [null, 'off', 'off'],
    [null, 'rows', null],
    ['rows', null, null],
    ['off', null, 'off'],
    // The default is `examples`, the preset stricter: so the preset has to be asked.
    ['examples', null, null],
    // As strict as each other: the row stays as the restore gave it.
    ['names', null, 'names'],
    [null, null, null],
    ['examples', 'examples', 'examples'],
  ];
  // The same with the preset's `text`; the default is `all`.
  const OF_DOCUMENTS: Case[] = [
    ['all', 'none', 'none'],
    ['none', 'all', 'none'],
    [null, 'none', 'none'],
    [null, 'all', null],
    ['all', null, null],
    ['none', null, 'none'],
    ['text', null, 'text'],
    [null, null, null],
    ['all', 'text', 'text'],
    ['text', 'all', 'text'],
  ];
  it.each([
    { setting: SENDS, inPreset: 'names', cases: CASES },
    { setting: DOCUMENTS, inPreset: 'text', cases: OF_DOCUMENTS },
  ])(
    'own values and the preset: the stricter of what was in force stays, $setting.key',
    async ({ setting, inPreset, cases }) => {
      const preset = `restore-${newId().slice(-12)}`;
      const onPlatform = (text: string, params: unknown[]) =>
        withConn('migrator', 'platform', (conn) => conn.query(text, params));
      await onPlatform(
        `insert into platform.module_setting_presets (preset, module, key, value)
         values ($1, $2, $3, to_jsonb($4::text))`,
        [preset, setting.module, setting.key, inPreset],
      );
      try {
        await onPlatform(
          `insert into platform.tenant_overrides (tenant_id, setting_preset) values ($1::uuid, $2)
           on conflict (tenant_id) do update set setting_preset = excluded.setting_preset`,
          [b.tenantId, preset],
        );
        expect(await sendsNow(b, setting)).toBe(inPreset);
        const context = { runId: newId(), tenantId: b.tenantId, at };
        const undo = new Error('undo');
        const kept: unknown[] = [];
        for (const [then, live] of cases) {
          const change = inChange(b, async (tx) => {
            const put = (value: Sends | null, version: number) =>
              tx.query(
                `insert into tenant.module_settings (tenant_id, module, key, value, cleared_at, version)
                 values ($1::uuid, $2, $3, $4::jsonb,
                         case when $4::text is null then now() end, $5::int)
                 on conflict (tenant_id, module, key) do update
                   set value = excluded.value, cleared_at = excluded.cleared_at,
                       version = excluded.version`,
                [b.tenantId, setting.module, setting.key, value && JSON.stringify(value), version],
              );
            await put(live, 4);
            const held = await intakeStop.before(tx);
            await put(then, 9);
            await intakeStop.run(tx, context, held);
            const [row] = await tx.query(
              `select value, version from tenant.module_settings
                where tenant_id = $1::uuid and module = $2 and key = $3`,
              [b.tenantId, setting.module, setting.key],
            );
            kept.push([then, live, row?.value]);
            expect(row?.version).toBe(9);
            throw undo;
          });
          await expect(change).rejects.toBe(undo);
        }
        expect(kept).toEqual(cases);
      } finally {
        await onPlatform(
          'update platform.tenant_overrides set setting_preset = null where tenant_id = $1::uuid',
          [b.tenantId],
        );
        await onPlatform('delete from platform.module_setting_presets where preset = $1', [preset]);
      }
    },
  );
});

describe.each(LAYOUTS)('the versions an import remembers, records in the %s layout', (layout) => {
  const AT_POINT = {
    made: 'untouched',
    updated: 'untouched',
    typed: 'untouched',
    sameId: 'untouched',
    changed: 1,
    typedChanged: 1,
    changedLater: 'untouched',
    deleted: 1,
    gone: 'none 1',
    lateUpdated: 1,
    lateChanged: 1,
  };
  let m: Remembered;
  let ledger: Record<string, unknown>;

  it(
    'a restore: an untouched record is known as untouched, one a person changed is not',
    async () => {
      m = remembered[layout];
      ledger = await writtenVersions(m);
      expect(Object.values(ledger).filter((version) => version === null)).toHaveLength(4);
      expect(Object.values(ledger)).toContain(3);
      expect(await told(m)).toEqual({ ...AT_POINT, changedLater: 1 });
      await restoreTo(m, at);
      expect(await told(m)).toEqual(AT_POINT);
      // `rows` at the point. E had made it stricter, F had taken its own value back.
      const left = layout === 'split' ? 'off' : null;
      expect(await sendsRow(m.tenant)).toMatchObject({ value: left, cleared: left === null });
      expect(await sendsNow(m.tenant)).toBe(left ?? 'examples');
    },
    CASE_MS,
  );

  it('each row of the ledger says the version its write made, or none, as at the point', async () => {
    expect(await writtenVersions(m)).toEqual(ledger);
  });

  it('what was written before the point and is settled after it: known as untouched too', async () => {
    expect(await settleNow(m, m.runId)).toEqual({ done: true, written: 3, refused: 0 });
    expect(await told(m)).toEqual({
      ...AT_POINT,
      lateMade: 'untouched',
      lateUpdated: 'untouched',
      // The import wrote version 2, the person version 3.
      lateChanged: 2,
    });
  });

  it('the first import after it moves the link of a record only the import wrote', async () => {
    const next = { ...m, runId: newId() };
    await add(m.tenant, 'intake_runs', {
      ...{ id: next.runId, project_id: m.projectId, kind: 'load', state: 'done' },
    });
    // A person changes one record between the restore and the import, and one after the import.
    await edit(m, 'changedLater');
    for (const key of ['made', 'lateUpdated', 'updated', 'changed', 'changedLater'] as const) {
      await edit(m, key, await hand(next, key, m.records[key], {}));
    }
    await edit(m, 'updated');
    const { updated } = (await rowsOf(m.tenant)).intake_links;
    expect(await settleNow(m, next.runId)).toEqual({ done: true, written: 5, refused: 0 });
    const links = (await rowsOf(m.tenant)).intake_links;
    expect(await told(m)).toEqual({
      ...AT_POINT,
      lateMade: 'untouched',
      lateUpdated: 'untouched',
      lateChanged: 2,
      changedLater: links.changedLater?.record_version,
      updated: Number(updated?.record_version) + 1,
    });
    expect(links.changedLater?.record_version).toBe(updated?.record_version);
  });

  it(
    'a second restore: the same, also for a link that holds a number the first one gave',
    async () => {
      const before = await told(m);
      const was = await rowsOf(m.tenant);
      const writes = await writtenVersions(m);
      const point = new Date(at.getTime() + (layout === 'split' ? 20_000 : 60_000));
      await kit.capture(new Date(point.getTime() - 10_000));
      await edit(m, 'typed');
      expect(await told(m)).toMatchObject({ typed: was.intake_links.typed?.record_version });
      await restoreTo(m, point);
      expect(await told(m)).toEqual(before);
      expect(before).toMatchObject({ typed: 'untouched', made: 'untouched', changed: 1 });
      const { typed } = (await rowsOf(m.tenant)).intake_links;
      expect(typed?.record_version).toBeGreaterThan(Number(was.intake_links.typed?.record_version));
      expect(await writtenVersions(m)).toEqual(writes);
    },
    CASE_MS,
  );

  it("another tenant's links and ledger are as they were", async () => {
    const { intake_links, intake_writes } = await rowsOf(b);
    expect({ intake_links, intake_writes }).toEqual({
      intake_links: then.b.intake_links,
      intake_writes: then.b.intake_writes,
    });
    expect(Object.keys(intake_links)).toHaveLength(11);
    expect(intake_links.made?.record_version).toBe(1);
  });
});

it('the hook moves links of the tenant it is told to, not of whoever the transaction can see', async () => {
  const seen: unknown[] = [];
  const undo = new Error('undo');
  const change = inChange(b, async (tx) => {
    const table = tx.storage.records === 'split' ? 'records_v2' : 'records';
    await tx.query(`update tenant.${table} set version = 9 where tenant_id = $1::uuid`, [
      b.tenantId,
    ]);
    const query: typeof tx.query = (text, params) => tx.query(text, params);
    for (const tenantId of [a.tenantId, b.tenantId]) {
      const one = { query, tenantId, storage: tx.storage };
      const context = { runId: newId(), tenantId, at };
      await intakeStop.run(one, context, await intakeStop.before(one));
      const [row] = await tx.query<{ version: number }>(
        `select record_version as version from tenant.intake_links
          where tenant_id = $1::uuid and source_key = 'made'`,
        [b.tenantId],
      );
      seen.push(row?.version);
    }
    throw undo;
  });
  await expect(change).rejects.toBe(undo);
  expect(seen).toEqual([1, 9]);
});

it('the restore loads single entries of the server, never the whole of it', () => {
  // The restore command would load it all too: slower, and a package of it writes to stderr by itself.
  const folder = new URL('../../src/restore/', import.meta.url);
  const loads = (name: string) =>
    readdirSync(folder).filter((file) =>
      readFileSync(new URL(file, folder), 'utf8').includes(`'${name}'`),
    );
  expect(loads('@erp/server/intake/settings')).toEqual(['intake.ts']);
  expect(loads('@erp/server')).toEqual([]);
});
