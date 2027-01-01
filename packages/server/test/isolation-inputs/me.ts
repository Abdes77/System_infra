// Isolation inputs of `me.*`.
import type { ProcedureInputs } from './types.ts';

export const procedures: ProcedureInputs = {
  'me.get': { input: () => undefined, swap: {} },
  // The world's people have names, and a name is set only once: so the valid call is refused.
  'me.setName': {
    input: (t) => ({ userId: t.ownerId, name: 'K1 self' }),
    swap: { userId: 'ownerId' },
    valid: [409],
  },
  'me.nameLater': { input: (t) => ({ userId: t.ownerId }), swap: { userId: 'ownerId' } },
};
