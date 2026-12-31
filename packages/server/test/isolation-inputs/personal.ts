// Isolation inputs of `personal.*` (TUP1S06, K1): B's page in place of A's, and B's field as the
// entry that is hidden. The page of the world is one text, so nothing can be arranged on it: the
// valid `change` is refused with `unknown_id`, B's page with `NOT_FOUND`; that a change of a page
// is taken is shown by personal/layout.test.ts. `undo` answers an empty layout for a page nobody
// arranged. `reset` names no id: it removes everything the caller arranged, and the suite holds
// B's own arrangement of the menu (the world's row of `personal_layouts`) to what it was.
// `admin.reset` answers a member of B, who is no member of A, as it answers its own: `{ ok: true }`.
import type { ProcedureInputs } from './types.ts';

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
};
