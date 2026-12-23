// Isolation inputs of `screens.shared*` (docs/design/part-46.md 4.6, step TAS5S05). Each tenant's
// owner has two links without addresses, made through `createShare`, whose title, note and screen
// carry the sentinel:
// - `screens.sharedList` takes no id: the answer to A holds A's shares and nothing of B.
// - `screens.sharedRevoke` takes back `spareSharedScreenId`; B's in its place, a link B's owner
//   could take back in B, is `NOT_FOUND` and stays open.
import type { ProcedureInputs } from './types.ts';

export const procedures: ProcedureInputs = {
  'screens.sharedList': { input: () => ({ limit: 50 }), swap: {} },
  'screens.sharedRevoke': {
    input: (t) => ({ id: t.spareSharedScreenId }),
    swap: { spareSharedScreenId: 'spareSharedScreenId' },
  },
};
