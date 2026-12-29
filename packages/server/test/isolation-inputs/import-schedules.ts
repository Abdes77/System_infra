// Isolation inputs of `importSchedules.*` (K1 case 1 of docs/design/part-09.md section 5): B's
// schedule as A is one that does not exist, and so are B's connection and B's own record type, which
// are refused before any call and before anything is stored. `prepare` makes sure A's connection and
// schedule are there (a valid `remove` may have deleted them; a repeat answers 409, which is fine).
// `remove` comes last.
import { newId } from '@erp/db/id';
import { ensureConnection } from './connections.ts';
import type { ProcedureEntry, ProcedureInputs, TenantIds } from './types.ts';

const definition = (t: TenantIds) => ({
  connectionId: t.connectionId,
  operation: 'request',
  input: { method: 'GET', path: '/items' },
  rows: { format: 'json', pointer: '/items' },
  mapping: [{ from: '/name', fieldId: t.nameFieldId }],
  typeId: t.sharedTypeId,
});
const scheduled = (t: TenantIds) => ({
  ...definition(t),
  name: `${t.subdomain} schedule`,
  schedule: { every: 'month', monthDay: 1, hour: 3, minute: 0, timeZone: 'UTC' },
});
const SWAP = { connectionId: 'connectionId', sharedTypeId: 'typeId' } as const;

const ensureSchedule: ProcedureEntry['prepare'] = async (call, t) => {
  await ensureConnection?.(call, t);
  await call('importSchedules.create', { ...scheduled(t), id: t.importScheduleId });
};
const byId = (extra: (t: TenantIds) => Record<string, unknown> = () => ({})): ProcedureEntry => ({
  input: (t) => ({ id: t.importScheduleId, ...extra(t) }),
  swap: { importScheduleId: 'importScheduleId' },
  prepare: ensureSchedule,
});
const atVersion = (t: TenantIds) => ({ expectedVersion: t.importScheduleVersion });

export const procedures: ProcedureInputs = {
  'importSchedules.preview': {
    input: definition,
    swap: SWAP,
    prepare: ensureConnection,
    // Never 200: the connection's host ends in `.test`, a name the gate calls nowhere, so the valid
    // call passes the judge of the definition and is refused at the gate (`rows`, `host_blocked`).
    valid: [422],
  },
  'importSchedules.list': { input: () => undefined, swap: {} },
  // The valid call adds a second schedule of the tenant with a fresh id.
  'importSchedules.create': {
    input: (t) => ({ ...scheduled(t), id: newId() }),
    swap: SWAP,
    prepare: ensureConnection,
  },
  'importSchedules.update': {
    ...byId((t) => ({ ...scheduled(t), ...atVersion(t) })),
    swap: { importScheduleId: 'importScheduleId', ...SWAP },
  },
  'importSchedules.resume': byId(atVersion),
  'importSchedules.pause': byId(),
  // Only an active schedule fires. The version sent may be the one before: it is active then.
  'importSchedules.runNow': {
    ...byId(),
    prepare: async (call, t) => {
      await ensureSchedule?.(call, t);
      await call('importSchedules.resume', { id: t.importScheduleId, ...atVersion(t) });
    },
  },
  'importSchedules.remove': byId(),
};
