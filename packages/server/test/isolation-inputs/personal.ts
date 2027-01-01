// Isolation inputs of `personal.*` (TUP1S06, K1): B's page in place of A's, and B's field as the
// entry that is hidden. The page of the world is one text, so nothing can be arranged on it: the
// valid `change` is refused with `unknown_id`, B's page with `NOT_FOUND`; that a change of a page
// is taken is shown by personal/layout.test.ts. `undo` answers an empty layout for a page nobody
// arranged. `reset` names no id: it removes everything the caller arranged, and the suite holds
// B's own arrangement of the menu (the world's row of `personal_layouts`) to what it was.
// `admin.reset` answers a member of B, who is no member of A, as it answers its own: `{ ok: true }`.
//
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
  'personal.admin.reset': {
    input: (t) => ({ userId: t.memberId }),
    swap: { memberId: 'memberId' },
  },
  'personal.layout.change': {
    input: (t) => ({
      target: t.pageId,
      ops: [{ op: 'hide', container: `${t.pageId}/children`, id: t.fieldId }],
    }),
    swap: { pageId: 'pageId', fieldId: 'fieldId' },
    valid: [422],
  },
  'personal.layout.undo': {
    input: (t) => ({ target: t.pageId }),
    swap: { pageId: 'pageId' },
  },
  'personal.layout.reset': { input: () => ({ target: null }), swap: {} },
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
