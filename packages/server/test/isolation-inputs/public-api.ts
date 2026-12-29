// Isolation inputs of `publicApi.*`: no input carries an id. Both answer an API key only, so a
// member's session gets `NOT_FOUND` (the calls with real keys of two tenants are T09AS11's).
import type { ProcedureInputs } from './types.ts';

export const procedures: ProcedureInputs = {
  'publicApi.self': { input: () => undefined, swap: {}, valid: [404] },
  'publicApi.schema': { input: () => undefined, swap: {}, valid: [404] },
};
