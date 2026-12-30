// Isolation inputs of the portal contract (T20AS14, T20BS05b, T20BS05c; docs/design/part-20.md 4.3 and 5.2): the
// procedures `createPortalApp` serves under `/api/rpc` of a portal host, called by
// isolation/portal.test.ts through `portalApp().as(portalSession, portalHost)` as the tenant's
// signed-in portal user (`portalActiveUserId`, who holds `portalRoleId` and stands for
// `portalRecordId`). Each is the valid call as A's portal user, which answers nothing of B, the call
// with A's portal session on B's portal host, and per `swap` entry B's record, type or field in
// place of A's. The record type and its fields are the same in both tenants, so a record id of B is
// a real record of that type, only in another tenant.
// A `prepare` gets calls of the portal API as A's portal user, not of A's owner. The writes leave the
// tenant as the reads expect it: `update` writes the name the record has, and `remove` takes away what
// `create` made, so the portal user's list is again the record they stand for alone.
// Exported as `portalProcedures`, not `procedures`: procedures.test.ts takes every `procedures`
// entry for a path of the tenant contract.
import type { PrepareCall, ProcedureInputs, TenantIds } from './types.ts';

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
/** The attachment `portalRecordId` holds: record, type and field, and for a download the file. */
const heldFile = (t: TenantIds) => ({
  typeId: t.sharedTypeId,
  recordId: t.portalRecordId,
  fieldId: t.attachmentFieldId,
});
const fileSwap = { ...recordSwap, attachmentFieldId: 'fieldId' } as const;

/** `portalRecordId` of a tenant to the record of its portal user's own that `remove` takes away. */
const removable = new Map<string, string>();

/** Leaves the portal user one record of their own, made now when there is none, for `remove`. */
async function oneOfTheirOwn(call: PrepareCall, t: TenantIds): Promise<void> {
  const ask = async <T>(path: string, input: unknown): Promise<T> => {
    const answer = (await call(path, input)) as { status: number; data?: unknown };
    if (answer.status !== 200) throw new Error(`${path} answered ${answer.status}`);
    return answer.data as T;
  };
  const typeId = t.sharedTypeId;
  const { rows } = await ask<{ rows: { id: string; version: number }[] }>('portal.records.list', {
    typeId,
  });
  const [last, ...older] = rows.filter((r) => r.id !== t.portalRecordId);
  for (const { id, version } of older) {
    await ask('portal.records.remove', { typeId, id, expectedVersion: version });
  }
  const values = { [t.nameFieldId]: `${t.subdomain} to remove` };
  const { id } = last ?? (await ask<{ id: string }>('portal.records.create', { typeId, values }));
  removable.set(t.portalRecordId, id);
}
const fieldSwap = { ...recordSwap, nameFieldId: 'fieldId' } as const;

export const portalProcedures: ProcedureInputs = {
  'portal.me': { input: () => undefined, swap: {} },
  // A portal user has no link, so their valid call finds none; links are called in the cases T20D of
  // isolation/portal.test.ts.
  'portal.linkOpen': { input: () => undefined, swap: {}, valid: [404] },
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
  'portal.records.create': {
    input: (t) => ({
      typeId: t.sharedTypeId,
      values: { [t.nameFieldId]: `${t.subdomain} by the portal user` },
    }),
    swap: { sharedTypeId: 'typeId', nameFieldId: 'fieldId' },
  },
  'portal.records.update': {
    input: (t) => ({
      typeId: t.sharedTypeId,
      id: t.portalRecordId,
      expectedVersion: t.recordVersion,
      values: { [t.nameFieldId]: `${t.subdomain} record` },
    }),
    swap: fieldSwap,
  },
  'portal.records.remove': {
    input: (t) => ({
      typeId: t.sharedTypeId,
      id: removable.get(t.portalRecordId) ?? t.portalRecordId,
      expectedVersion: 1,
    }),
    swap: recordSwap,
    prepare: oneOfTheirOwn,
  },
  'portal.files.info': { input: heldFile, swap: fileSwap },
  'portal.files.download': {
    input: (t) => ({ ...heldFile(t), fileId: t.attachmentFileId }),
    swap: { ...fileSwap, attachmentFileId: 'attachmentFileId' },
  },
};
