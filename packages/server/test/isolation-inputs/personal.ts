// Isolation inputs of `personal.*` (docs/design/part-47.md section 9, row 1). Each tenant's owner
// has two pages of their own whose titles and screens carry the sentinel:
// - `personal.pages.create` keeps a figure of A's own type and field. B's type or field in its
//   place is refused as an id nobody has (`not_available`), and nothing is stored.
// - `personal.pages.update` renames `personalPageId` at the version `prepare` read, and
//   `personal.pages.remove` deletes `sparePersonalPageId`; B's page in their place, which B's owner
//   could change in B, is `NOT_FOUND` and stays as it is.
// - `personal.pages.get` opens `personalPageId`, whose stored value is no screen: A is answered the
//   title and nothing else. B's page in its place is `NOT_FOUND`.
// - `personal.pages.list` takes no id: the answer to A holds A's pages and nothing of B.
// That a colleague gets nothing either is the matrix of test/personal.
import { newId } from '@erp/db/id';
import type { ProcedureInputs } from './types.ts';

/** The version `prepare` found on `personalPageId`, per tenant. */
const versions = new Map<string, number>();

export const procedures: ProcedureInputs = {
  'personal.pages.create': {
    input: (t) => ({
      title: `${t.subdomain} figures`,
      root: {
        id: newId(),
        type: 'figure',
        settings: { typeId: t.typeId, measure: { fn: 'count', field: t.fieldId } },
      },
      commandId: newId(),
    }),
    swap: { typeId: 'typeId', fieldId: 'fieldId' },
  },
  'personal.pages.get': {
    input: (t) => ({ id: t.personalPageId }),
    swap: { personalPageId: 'personalPageId' },
  },
  'personal.pages.list': { input: () => ({}), swap: {} },
  'personal.pages.update': {
    input: (t) => ({
      id: t.personalPageId,
      title: `${t.subdomain} renamed`,
      root: { id: newId(), type: 'text', settings: { text: { en: `${t.subdomain} text` } } },
      position: 1,
      expectedVersion: versions.get(t.tenantId) ?? 1,
    }),
    swap: { personalPageId: 'personalPageId' },
    prepare: async (call, t) => {
      const { data } = (await call('personal.pages.list', {})) as {
        data?: { pages?: { id: string; version: number }[] };
      };
      const page = data?.pages?.find(({ id }) => id === t.personalPageId);
      if (page) versions.set(t.tenantId, page.version);
    },
  },
  'personal.pages.remove': {
    input: (t) => ({ id: t.sparePersonalPageId }),
    swap: { sparePersonalPageId: 'sparePersonalPageId' },
  },
};
