// Isolation inputs of `signin.*` (docs/design/part-05.md 5.2, case 2): the policy procedures carry
// no id (the tenant is the host's), so they have only the valid call and the calls on B's host;
// `sessionsEnd` swaps B's member in for A's, who is no member of A: a plain NOT_FOUND.
import type { ProcedureEntry, ProcedureInputs } from './types.ts';

/** The stored version of A's policy, read by `prepare` before the valid call of `policySet`. */
let version = 0;

/** The policy the valid call sets: what the dormant deployment allows, nobody's session ended. */
const policy = {
  methods: ['email-code'],
  secondFactor: 'optional',
  idleMinutes: 43200,
  rememberIdleDays: 30,
  absoluteHours: 2160,
};

const policySet: ProcedureEntry = {
  input: () => ({ policy, version }),
  swap: {},
  prepare: async (call) => {
    // `call` answers the whole answer, as `callAs` does; the type names only the status.
    const answer = (await call('signin.policyGet')) as { status: number; data?: unknown };
    version = (answer.data as { version?: number } | undefined)?.version ?? 0;
  },
};

export const procedures: ProcedureInputs = {
  'signin.policyGet': { input: () => undefined, swap: {} },
  'signin.policySet': policySet,
  'signin.sessionsEnd': {
    input: (t) => ({ userId: t.memberId }),
    swap: { memberId: 'memberId' },
  },
};
