// What the tests of the undo job share (TIMPS2S03; docs/design/part-40-core.md 5.6): a workspace
// with a record type whose records point at each other with every delete rule, finished loads of it
// (`loaded-run.ts`), and an undo run from its start to its end: slice by slice, stopped at a chosen
// commit, or with something happening between the reading of a page and the turn of a row.
//
// The undo is started with `startIntakeRun`, since the procedure that starts one is a later step.
import { type ConfigObject, FEATURE_KEYS } from '@erp/config';
import { resetLoaderCaches } from '@erp/config/server';
import { commitChange, registerPreCommitCheck } from '@erp/db';
import { newId } from '@erp/db/id';
import type { JobContext, JobResult } from '@erp/jobs';
import { saveOrgUnit, setMembership, setUserRoles } from '@erp/permissions/server';
import type { RecordStore } from '@erp/records';
import { startIntakeRun, UNDO_JOB } from '../../src/intake/store.ts';
import { type IntakeUndoOptions, runIntakeUndo } from '../../src/jobs/intake-undo.ts';
import { principalOf } from '../../src/workflows/principal.ts';
import { overrideFeatures } from '../permissions/support.ts';
import { type PrintWorkspace, republish } from '../print/support.ts';
import { ROLE_IDS } from '../procedures/support.ts';
import { BULK_READER, exportWorkspace, reportObjects } from '../reports/support.ts';
import { type LoadedRun, type LoadOf, type LoadRow, loadedRun } from './loaded-run.ts';
import { inChange, sql } from './support.ts';

export type Values = LoadRow['values'];

// ---------- the workspace ----------

export const ITEM = newId();
/** A type that a later version of the configuration does not hold any more. */
export const OLD = newId();
export const F = {
  name: newId(),
  block: newId(),
  clear: newId(),
  cascade: newId(),
  list: newId(),
  branch: newId(),
  oldName: newId(),
  serial: newId(),
};
/** `keeper` deletes nothing, `blind` reads nothing, `placed` deletes what is of their own unit. */
export const ROLES = { all: newId(), keeper: newId(), blind: newId(), placed: newId() };

const en = (text: string) => ({ en: text });
const object = (id: string, kind: string, key: string, body: object) =>
  ({ id, kind, key: `x_undo_${key}`, rev: 1, body }) as ConfigObject;
const type = (id: string, key: string, labelFieldId: string) =>
  object(id, 'record_type', key, {
    ...{ name: en(key), pluralName: en(key), storage: 'json', labelFieldId },
  });
const field = (typeId: string, id: string, key: string, body: object = { type: 'text' }) =>
  object(id, 'field', key, { typeId, name: en(key), order: 10, ...body });
const pointer = (id: string, onDelete: string, list = false) =>
  field(ITEM, id, list ? 'list' : onDelete, {
    ...{ type: list ? 'multiReference' : 'reference', targetTypeId: ITEM, onDelete },
  });
const yes = { allow: true };
function role(id: string, key: string, rule: object, old: boolean): ConfigObject {
  const rules = { [ITEM]: rule, ...(old ? { [OLD]: rule } : {}) };
  return object(id, 'role', key, { name: en(key), grants: {}, rules });
}
/** A workflow of one step that starts when an item is created or deleted. */
function workflow(on: string): ConfigObject {
  const start = newId();
  return object(newId(), 'workflow', `on_${on}`, {
    ...{ name: en(on), enabled: true, runAs: { kind: 'trigger' }, start },
    trigger: { kind: 'record', typeId: ITEM, on: [on] },
    steps: [{ id: start, type: 'condition', when: { formula: '1 = 1' } }],
  });
}
const WORKFLOWS = [workflow('created'), workflow('deleted')];

function objects({ old = true, serial = false } = {}): ConfigObject[] {
  const may = { read: yes, create: yes, update: yes, delete: yes };
  const ofUnit = { op: 'in', left: { field: F.branch }, right: [{ var: 'user.orgUnitsBelow' }] };
  return [
    type(ITEM, 'item', F.name),
    field(ITEM, F.name, 'name'),
    pointer(F.block, 'block'),
    pointer(F.clear, 'clear'),
    pointer(F.cascade, 'cascade'),
    pointer(F.list, 'clear', true),
    field(ITEM, F.branch, 'branch', { type: 'orgUnit' }),
    ...(serial ? [field(ITEM, F.serial, 'serial', { type: 'text', autoNumber: {} })] : []),
    ...(old ? [type(OLD, 'old', F.oldName), field(OLD, F.oldName, 'old_name')] : []),
    role(ROLES.all, 'all', may, old),
    role(ROLES.keeper, 'keeper', { read: yes, create: yes, update: yes }, old),
    role(ROLES.blind, 'blind', { create: yes, update: yes, delete: yes }, old),
    // Of the items alone: the type `OLD` has no unit.
    role(
      ROLES.placed,
      'placed',
      { ...may, delete: { allow: true, when: { v: 1, root: ofUnit } } },
      false,
    ),
    ...WORKFLOWS,
  ];
}

export interface UndoWorkspace extends PrintWorkspace {
  ownerId: string;
  /** Writes as the owner of the projects, whatever roles the owner has now. */
  store: RecordStore;
  /** Somebody else who may do everything. */
  colleague: RecordStore;
}
const actor = { userId: null, staffId: null, requestId: 'undo-support' };

/** The roles of the owner. What keeps roles for 30 seconds in this process still has those before. */
export const roleOfOwner = (ws: UndoWorkspace, roleId: string): Promise<unknown> =>
  setUserRoles(ws.db, actor, ws.ownerId, [ROLE_IDS.admin, BULK_READER, roleId]);

/** Puts the owner into a new unit, whose id it gives: the attributes change, the roles do not. */
export async function moveOwner(ws: UndoWorkspace): Promise<string> {
  const name = en(`Unit ${newId().slice(-8)}`);
  const { id } = await saveOrgUnit(ws.db, actor, { parentId: null, kind: 'department', name });
  await setMembership(ws.db, actor, ws.ownerId, [{ orgUnitId: id, isPrimary: true }]);
  return id;
}

/** Stores of the configuration as it is now. */
async function openStores(ws: UndoWorkspace): Promise<void> {
  resetLoaderCaches();
  const storeOf = async (userId: string) => {
    const principal = { kind: 'user', userId, roleId: null } as const;
    return (await principalOf(ws.db, principal, 'undo-test')).store;
  };
  ws.store = await storeOf(ws.ownerId);
  ws.colleague = await storeOf(ws.mover.userId);
}

/** A workspace that can export too; the administrator is the owner of the projects. */
export async function undoWorkspace(): Promise<UndoWorkspace> {
  const base = await exportWorkspace(objects());
  const on = ['intake.core', ...FEATURE_KEYS.filter((key) => key.startsWith('workflows.'))];
  await overrideFeatures(base.tenantId, Object.fromEntries(on.map((key) => [key, true])));
  const none = undefined as unknown as RecordStore;
  const ws = { ...base, ownerId: base.members.admin.userId, store: none, colleague: none };
  await roleOfOwner(ws, ROLES.all);
  await setUserRoles(ws.db, actor, ws.mover.userId, [ROLES.all]);
  await openStores(ws);
  return ws;
}
/** Publishes the configuration again, with a numbered field or without the type `OLD`. */
export async function publishWith(
  ws: UndoWorkspace,
  what: { old?: boolean; serial?: boolean },
): Promise<void> {
  await republish(ws, [...reportObjects(), ...objects(what)]);
  await openStores(ws);
}

// ---------- loads ----------

let made = 0;
/** A row of a load that makes an item; its key at the source is an e-mail address. */
export const item = (
  values: Record<string, unknown> = {},
  more: Partial<LoadRow> = {},
): LoadRow => {
  made += 1;
  return {
    object: 'Secret table',
    key: `secret-${made}@example.test`,
    typeId: ITEM,
    values: { [F.name]: `Secret name ${made}`, ...values } as Values,
    ...more,
  };
};
export const load = (
  ws: UndoWorkspace,
  rows: readonly LoadRow[],
  more: Partial<LoadOf> = {},
): Promise<LoadedRun> =>
  loadedRun({
    ...{ tenantId: ws.tenantId, store: ws.store, ownerId: ws.ownerId, plan: null, rows },
    ...more,
  });
/** A load of `n` new items. */
export const items = (ws: UndoWorkspace, n: number, more: Partial<LoadOf> = {}) =>
  load(
    ws,
    Array.from({ length: n }, () => item()),
    more,
  );
export const idsIn = (run: LoadedRun): string[] => run.rows.map((row) => row.recordId);

/** Saves the record as `store`'s person; the version it has then. */
export async function save(
  store: RecordStore,
  id: string,
  values: Record<string, unknown> = { [F.name]: `Saved ${newId()}` },
  commandId?: string,
): Promise<number> {
  const now = await store.get(ITEM, id);
  if (!now) throw new Error('undo-support: no such record');
  const input = { expectedVersion: now.version, values: values as Values };
  return (await store.update(ITEM, id, { ...input, ...(commandId ? { commandId } : {}) })).version;
}
export const create = async (store: RecordStore, values: Record<string, unknown> = {}) =>
  (await store.create(ITEM, { values: { [F.name]: 'By hand', ...values } as Values })).id;

// ---------- the undo ----------

/** Starts an undo of `run`, as the procedure will. */
export const startUndo = (
  ws: UndoWorkspace,
  run: Pick<LoadedRun, 'projectId'> & { runId?: string },
): Promise<string> =>
  inChange(ws, (tx) =>
    startIntakeRun(tx, {
      projectId: run.projectId,
      kind: 'undo',
      ...(run.runId === undefined ? {} : { undoesRunId: run.runId }),
    }),
  );

/** One slice of the undo, outside the queue; `context` is what the runner says of the attempt. */
export function slice(
  ws: UndoWorkspace,
  runId: string,
  options: IntakeUndoOptions = {},
  context: Partial<JobContext> = {},
): Promise<JobResult> {
  const id = newId();
  return runIntakeUndo(
    {
      job: UNDO_JOB,
      tenantId: ws.tenantId,
      attempt: 1,
      lastAttempt: false,
      signal: new AbortController().signal,
      db: ws.db,
      actor: { userId: null, staffId: null, requestId: `job:${id}` },
      event: { id, topic: `job.${UNDO_JOB}`, payload: { runId }, createdAt: new Date() },
      idempotencyKey: `${UNDO_JOB}:${id}`,
      commit: (change) => commitChange(ws.db, change),
      ...context,
    },
    options,
  );
}
/** Slices until the run is over; how many. It must not have to wait for anything. */
export async function finish(
  ws: UndoWorkspace,
  runId: string,
  options: IntakeUndoOptions = {},
): Promise<number> {
  for (let n = 1; ; n++) {
    const result = await slice(ws, runId, options);
    if (!result) return n;
    if (result.again.afterSeconds !== 0) {
      throw new Error(`undo-support: the undo waits ${result.again.afterSeconds} s`);
    }
    if (n > 500) throw new Error('undo-support: the undo comes to no end');
  }
}
/** Starts an undo of `run` and brings it to its end. */
export async function undo(
  ws: UndoWorkspace,
  run: LoadedRun,
  options: IntakeUndoOptions = {},
): Promise<string> {
  const runId = await startUndo(ws, run);
  await finish(ws, runId, options);
  return runId;
}

/** A process that dies. */
export class Stopped extends Error {}
/** The commits of the undo of `ws`: its own and those of the record store. */
const isOfUndo = (action: string): boolean =>
  action === 'record.delete' || action.startsWith('intake.run.');

/**
 * Lets the `n`th commit of `fn` that belongs to an undo fail, as when the process dies right before
 * it; `on` counts the commits of one action alone. Answers how many there were, up to that one.
 */
export async function stopAt(
  n: number,
  fn: () => Promise<unknown>,
  on?: string,
): Promise<{ commits: number; stopped: boolean }> {
  let commits = 0;
  const off = registerPreCommitCheck(async ({ action }) => {
    if (on === undefined ? !isOfUndo(action) : action !== on) return;
    commits += 1;
    if (commits === n) throw new Stopped();
  });
  try {
    await fn();
    return { commits, stopped: false };
  } catch (error) {
    if (!(error instanceof Stopped)) throw error;
    return { commits, stopped: true };
  } finally {
    off();
  }
}

/**
 * Runs `fn` with `then` happening once, inside the commit of `action` on `objectId`: in the delete
 * of a newer record, that is after the page was read and before the turn of an older one.
 */
export async function during<T>(
  at: { action: string; objectId?: string },
  then: () => Promise<unknown>,
  fn: () => Promise<T>,
): Promise<T> {
  let happened = false;
  const off = registerPreCommitCheck(async ({ action, object }) => {
    if (happened || action !== at.action) return;
    if (at.objectId !== undefined && object.id !== at.objectId) return;
    happened = true;
    await then();
  });
  try {
    const result = await fn();
    if (!happened) throw new Error(`undo-support: no commit of ${at.action}`);
    return result;
  } finally {
    off();
  }
}
/** Undoes `run`; `then` happens after the page was read, in the delete of its newest record. */
export const undoWhile = (
  ws: UndoWorkspace,
  run: LoadedRun,
  then: () => Promise<unknown>,
): Promise<string> =>
  during({ action: 'record.delete', objectId: run.rows.at(-1)?.recordId as string }, then, () =>
    undo(ws, run),
  );

// ---------- what became of it ----------

/** The ledger of a load: each row's state and the reason it was kept, in the order of the load. */
export const endsOf = async (ws: UndoWorkspace, loadId: string): Promise<string[]> =>
  (
    await sql<{ became: string }>(
      ws,
      `select state || coalesce(' ' || kept_reason, '') as became from tenant.intake_writes
        where tenant_id = $1::uuid and run_id = $2::uuid order by seq`,
      [loadId],
    )
  ).map((row) => row.became);
/** The undo ids of a load's rows, in the order of the load. */
export const undoIds = async (ws: UndoWorkspace, loadId: string): Promise<(string | null)[]> =>
  (
    await sql<{ id: string | null }>(
      ws,
      `select undo_command_id::text as id from tenant.intake_writes
        where tenant_id = $1::uuid and run_id = $2::uuid order by seq`,
      [loadId],
    )
  ).map((row) => row.id);
export const undoIdOf = async (ws: UndoWorkspace, recordId: string): Promise<string> => {
  const [row] = await sql<{ id: string }>(
    ws,
    `select undo_command_id::text as id from tenant.intake_writes
      where tenant_id = $1::uuid and record_id = $2::uuid`,
    [recordId],
  );
  if (!row?.id) throw new Error('undo-support: no undo id');
  return row.id;
};
/** The versions of those of `ids` that are there. */
export const versionsOf = async (ws: UndoWorkspace, ids: string[]) =>
  Object.fromEntries((await ws.colleague.getMany(ITEM, ids)).map((r) => [r.id, r.version]));
/** The records the history says were deleted, in the order it happened; one twice stands twice. */
export const deletedOf = async (ws: UndoWorkspace, ids: string[]): Promise<string[]> =>
  (
    await sql<{ id: string }>(
      ws,
      `select record_id::text as id from tenant.record_versions
        where tenant_id = $1::uuid and record_id = any($2::uuid[]) and action = 'delete'
        order by at, version`,
      [ids],
    )
  ).map((row) => row.id);
/** The projects that hold a link of the record. */
export const linkedIn = async (ws: UndoWorkspace, recordId: string): Promise<string[]> =>
  (
    await sql<{ id: string }>(
      ws,
      `select project_id::text as id from tenant.intake_links
        where tenant_id = $1::uuid and record_id = $2::uuid order by project_id, source_key`,
      [recordId],
    )
  ).map((row) => row.id);

export interface UndoRun {
  state: string;
  error: string | null;
  undo: { removed: number; restored: number; kept: Record<string, number> } | null;
  cursor: { phase?: string; done?: number; total?: number };
  undoneBy: string | null;
}
export async function runRow(ws: UndoWorkspace, runId: string): Promise<UndoRun> {
  const [row] = await sql<UndoRun>(
    ws,
    `select state, error_code as error, counts->'undo' as undo, cursor,
            undone_by_run_id::text as "undoneBy"
       from tenant.intake_runs where tenant_id = $1::uuid and id = $2::uuid`,
    [runId],
  );
  if (!row) throw new Error('undo-support: no such run');
  return row;
}
/** Moves the end of a run back, so that nothing of it can still be under way. */
export const endedLongAgo = (ws: UndoWorkspace, runId: string) =>
  sql(
    ws,
    `update tenant.intake_runs set finished_at = finished_at - interval '1 hour'
      where tenant_id = $1::uuid and id = $2::uuid`,
    [runId],
  );
/** The command log forgets every id, as its sweep does after 14 days. */
export const forgetCommands = (ws: UndoWorkspace) =>
  sql(ws, 'delete from tenant.command_log where tenant_id = $1::uuid');
