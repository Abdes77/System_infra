// Isolation inputs of `builder.*`: object ids and version numbers of tenant B in A's draft. The
// valid calls run in this order: discard the open draft, change it again, publish, roll back.
// `themeUpload` names no id: the tenant is the host's, and the file is stored among its rows.
import { newId } from '@erp/db/id';
import type { PrepareCall, ProcedureInputs, TenantIds } from './types.ts';

/** Opens (or extends) A's draft with a record type of its own; answers the draft's rev. */
async function openDraftRev(call: PrepareCall, expectedRev: number): Promise<number> {
  const id = newId();
  const object = {
    id,
    kind: 'record_type',
    key: `x_k1${id.slice(-8)}`,
    body: { name: { en: 'K1' }, pluralName: { en: 'K1' }, storage: 'json' },
  };
  const res = await call('builder.draftApply', {
    expectedRev,
    ops: [{ op: 'add', object }],
  });
  if (res.status !== 200) throw new Error(`opening a draft answered ${res.status}`);
  return (res as { data?: { rev?: number } }).data?.rev ?? expectedRev + 1;
}
const openDraft = async (call: PrepareCall, t: TenantIds): Promise<void> => {
  await openDraftRev(call, t.draftRev);
};

/**
 * Publishes a version of A after the one it was built with, so there is a version to roll back to
 * whether or not a case before this one published (the valid calls run in a test file of their own).
 */
async function publishAfterFirst(call: PrepareCall, t: TenantIds): Promise<void> {
  if (t.latestVersion > t.version) return;
  const expectedRev = await openDraftRev(call, t.draftRev);
  const res = await call('builder.publish', {
    baseVersion: t.latestVersion,
    expectedRev,
    note: 'K1',
  });
  if (res.status !== 200) throw new Error(`publishing a version answered ${res.status}`);
}

/** The smallest PNG header (signature and IHDR) of a 192 by 192 image. */
const ICON_192 = Buffer.from([
  0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x00, 0x00, 0x0d, 0x49, 0x48, 0x44, 0x52,
  0x00, 0x00, 0x00, 0xc0, 0x00, 0x00, 0x00, 0xc0, 0x08, 0x06, 0x00, 0x00, 0x00,
]).toString('base64');

export const procedures: ProcedureInputs = {
  'builder.draftGet': { input: () => undefined, swap: {} },
  'builder.versions': { input: () => undefined, swap: {} },
  'builder.draftDiscard': {
    input: (t) => ({ expectedRev: t.draftRev }),
    swap: {},
    prepare: openDraft,
  },
  'builder.draftApply': {
    input: (t) => ({
      expectedRev: t.draftRev,
      ops: [
        { op: 'remove', id: t.pageId },
        { op: 'remove', id: t.fieldId },
      ],
    }),
    swap: { pageId: 'pageId', fieldId: 'fieldId' },
  },
  'builder.publish': {
    input: (t) => ({ baseVersion: t.latestVersion, expectedRev: t.draftRev, note: 'K1' }),
    swap: {},
    prepare: openDraft,
  },
  'builder.rollback': {
    input: (t) => ({ toVersion: t.version, note: 'K1' }),
    swap: { version: 'version' },
    prepare: publishAfterFirst,
  },
  'builder.themeUpload': {
    input: () => ({ purpose: 'icon192', contentType: 'image/png', data: ICON_192 }),
    swap: {},
  },
};
