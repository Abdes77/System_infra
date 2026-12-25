// Isolation inputs of `screens.share` and `screens.shared*` (docs/design/part-46.md 4.6, steps
// TAS5S05 and TAS5S10r). Each tenant's owner has two links without addresses, made through
// `createShare`, whose title, note and screen carry the sentinel:
// - `screens.share` keeps a link of a figure of A's own type and field. B's type or field in its
//   place is refused as an id nobody has (`not_available`), and nothing is stored.
// - `screens.sharedGet` opens `sharedScreenId`; B's in its place, a link B's owner could open in B,
//   is `NOT_FOUND` with nothing of it in the answer.
// - `screens.sharedList` takes no id: the answer to A holds A's shares and nothing of B.
// - `screens.sharedRevoke` takes back `spareSharedScreenId`; B's in its place, a link B's owner
//   could take back in B, is `NOT_FOUND` and stays open.
import { newId } from '@erp/db/id';
import type { ProcedureInputs } from './types.ts';

export const procedures: ProcedureInputs = {
  'screens.share': {
    input: (t) => ({
      screen: {
        format: 1,
        title: '',
        root: {
          id: newId(),
          type: 'figure',
          v: 1,
          settings: { typeId: t.typeId, measure: { fn: 'count', field: t.fieldId } },
        },
      },
      to: 'link',
      kind: 'link',
      commandId: newId(),
    }),
    swap: { typeId: 'typeId', fieldId: 'fieldId' },
  },
  'screens.sharedGet': {
    input: (t) => ({ id: t.sharedScreenId }),
    swap: { sharedScreenId: 'sharedScreenId' },
  },
  'screens.sharedList': { input: () => ({ limit: 50 }), swap: {} },
  'screens.sharedRevoke': {
    input: (t) => ({ id: t.spareSharedScreenId }),
    swap: { spareSharedScreenId: 'spareSharedScreenId' },
  },
};
