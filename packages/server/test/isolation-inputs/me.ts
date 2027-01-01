// Isolation inputs of `me.*`.
import type { ProcedureInputs } from './types.ts';

export const procedures: ProcedureInputs = {
  'me.get': { input: () => undefined, swap: {} },
  // A name is set only once: a second valid call is refused.
  'me.setName': {
    input: (t) => ({ userId: t.ownerId, name: 'K1 self' }),
    swap: { ownerId: 'ownerId' },
    valid: [200, 409],
  },
  'me.nameLater': { input: (t) => ({ userId: t.ownerId }), swap: { ownerId: 'ownerId' } },
};
