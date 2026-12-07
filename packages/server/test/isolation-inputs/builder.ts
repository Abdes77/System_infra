// Isolation inputs of `builder.*`: object ids and version numbers of tenant B in A's draft. The
// valid calls run in this order: discard the open draft, change it again, publish, roll back.
import { newId } from '@erp/db/id';
import type { PrepareCall, ProcedureInputs, TenantIds } from './types.ts';

/** Opens (or extends) A's draft with a record type of its own. */
async function openDraft(call: PrepareCall, t: TenantIds): Promise<void> {
  const id = newId();
  const object = {
    id,
    kind: 'record_type',
    key: `x_k1${id.slice(-8)}`,
    body: { name: { en: 'K1' }, pluralName: { en: 'K1' }, storage: 'json' },
  };
  const res = await call('builder.draftApply', {
    expectedRev: t.draftRev,
    ops: [{ op: 'add', object }],
  });
  if (res.status !== 200) throw new Error(`opening a draft answered ${res.status}`);
}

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
  },
};
