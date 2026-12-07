// Isolation input of `ai.ask`: the call carries no id, the tenant is the host's and the tools read
// through the record store of the caller's own tenant (test/ai holds the tools to it). The valid
// call runs the scripted mock model, which describes the schema and counts its first type.
import type { ProcedureInputs } from './types.ts';

export const procedures: ProcedureInputs = {
  'ai.ask': {
    input: () => ({ messages: [{ role: 'user', content: 'How many records are there?' }] }),
    swap: {},
  },
};
