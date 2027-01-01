// What the tests of the undo job share (TIMPS2S03; docs/design/part-40-core.md 5.6): a workspace
// with a record type whose records point at each other with every delete rule, finished loads of it
// (`loaded-run.ts`), and the undo of one (`undo-run.ts`).
import { type ConfigObject, FEATURE_KEYS } from '@erp/config';
import { resetLoaderCaches } from '@erp/config/server';
import { newId } from '@erp/db/id';
import { saveOrgUnit, setMembership, setUserRoles } from '@erp/permissions/server';
import type { RecordStore } from '@erp/records';
import { principalOf } from '../../src/workflows/principal.ts';
import { overrideFeatures } from '../permissions/support.ts';
import { type PrintWorkspace, republish } from '../print/support.ts';
import { ROLE_IDS } from '../procedures/support.ts';
import { BULK_READER, exportWorkspace, reportObjects } from '../reports/support.ts';
import { type LoadedRun, type LoadOf, type LoadRow, loadedRun } from './loaded-run.ts';
import { during, undo } from './undo-run.ts';

export * from './undo-run.ts';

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
export const field = (typeId: string, id: string, key: string, body: object = { type: 'text' }) =>
  object(id, 'field', key, { typeId, name: en(key), order: 10, ...body });
const pointer = (id: string, onDelete: string, list = false) =>
  field(ITEM, id, list ? 'list' : onDelete, {
    ...{ type: list ? 'multiReference' : 'reference', targetTypeId: ITEM, onDelete },
  });
const yes = { allow: true };
export function role(id: string, key: string, rule: object, old: boolean): ConfigObject {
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

/** What a version of the configuration holds beside the common objects. */
export interface Published {
  /** The type `OLD`; default yes. */
  old?: boolean;
  /** The numbered field; default no. */
  serial?: boolean;
  /** More fields and roles. */
  more?: readonly ConfigObject[];
}
function objects({ old = true, serial = false, more = [] }: Published = {}): ConfigObject[] {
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
    ...more,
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
/** Publishes the configuration again, with more or fewer objects. */
export async function publishWith(ws: UndoWorkspace, what: Published): Promise<void> {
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

/** Undoes `run`; `then` happens after the page was read, in the delete of its newest record. */
export const undoWhile = (
  ws: UndoWorkspace,
  run: LoadedRun,
  then: () => Promise<unknown>,
): Promise<string> =>
  during({ action: 'record.delete', objectId: run.rows.at(-1)?.recordId as string }, then, () =>
    undo(ws, run),
  );

/** The versions of those of `ids` that are there. */
export const versionsOf = async (ws: UndoWorkspace, ids: string[]) =>
  Object.fromEntries((await ws.colleague.getMany(ITEM, ids)).map((r) => [r.id, r.version]));
