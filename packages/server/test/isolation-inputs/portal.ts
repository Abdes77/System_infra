// Isolation inputs of the portal contract (T20AS14, T20BS05b; docs/design/part-20.md 4.3 and 5.2): the
// procedures `createPortalApp` serves under `/api/rpc` of a portal host, called by
// isolation/portal.test.ts through `portalApp().as(portalSession, portalHost)` as the tenant's
// signed-in portal user (`portalActiveUserId`, who holds `portalRoleId` and stands for
// `portalRecordId`). Each is the valid call as A's portal user, which answers nothing of B, the call
// with A's portal session on B's portal host, and per `swap` entry B's record, type or field in
// place of A's. The record type and its fields are the same in both tenants, so a record id of B is
// a real record of that type, only in another tenant.
// Exported as `portalProcedures`, not `procedures`: procedures.test.ts takes every `procedures`
// entry for a path of the tenant contract.
import type { ProcedureInputs, TenantIds } from './types.ts';

/** The record the portal user stands for, when its name is not empty. */
const linkedRecord = (t: TenantIds) => ({
  v: 1,
  root: {
    op: 'and',
    args: [
      { op: 'eq', left: { field: 'id' }, right: { value: t.portalRecordId } },
      { op: 'not', arg: { op: 'empty', arg: { field: t.nameFieldId } } },
    ],
  },
});
const recordSwap = { portalRecordId: 'portalRecordId', sharedTypeId: 'typeId' } as const;
const fieldSwap = { ...recordSwap, nameFieldId: 'fieldId' } as const;

export const portalProcedures: ProcedureInputs = {
  'portal.me': { input: () => undefined, swap: {} },
  // The name the world gave A's portal user: the call writes and leaves it as it was.
  'portal.profileSet': { input: (t) => ({ name: `${t.subdomain} portal member` }), swap: {} },
  'portal.config': { input: () => undefined, swap: {} },
  'portal.records.list': {
    input: (t) => ({
      typeId: t.sharedTypeId,
      filter: linkedRecord(t),
      sort: [{ field: t.nameFieldId, dir: 'asc' }],
      limit: 50,
    }),
    swap: fieldSwap,
  },
  'portal.records.get': {
    input: (t) => ({ typeId: t.sharedTypeId, id: t.portalRecordId }),
    swap: recordSwap,
  },
  'portal.records.totals': {
    input: (t) => ({
      typeId: t.sharedTypeId,
      filter: linkedRecord(t),
      groupBy: { field: t.nameFieldId },
      measures: [{ fn: 'count' }],
    }),
    swap: fieldSwap,
  },
  'portal.records.labels': {
    input: (t) => ({ typeId: t.sharedTypeId, ids: [t.portalRecordId] }),
    swap: recordSwap,
  },
  'portal.records.computed': {
    input: (t) => ({
      typeId: t.sharedTypeId,
      ids: [t.portalRecordId],
      fieldIds: [t.nameFieldId],
    }),
    swap: fieldSwap,
  },
};
