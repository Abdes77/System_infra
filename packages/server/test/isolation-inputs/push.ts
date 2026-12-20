// Isolation inputs of `push.*`: the owner's device endpoint of tenant B in place of A's. `subscribe`
// carries no id of the tenant: a fresh endpoint on a listed host each call (the world's lookup
// seam answers a public address); it stores a row of the caller in the request's tenant only.
// `unsubscribe` with B's endpoint finds no row of the caller and changes nothing.
import { newId } from '@erp/db/id';
import type { ProcedureInputs } from './types.ts';

export const procedures: ProcedureInputs = {
  'push.subscribe': {
    input: () => ({ endpoint: `https://fcm.googleapis.com/fcm/send/k1-${newId()}` }),
    swap: {},
  },
  'push.unsubscribe': {
    input: (t) => ({ endpoint: t.pushEndpoint }),
    swap: { pushEndpoint: 'pushEndpoint' },
  },
};
