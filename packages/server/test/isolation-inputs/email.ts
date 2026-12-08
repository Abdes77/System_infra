// Isolation inputs of `emailDomains.*`: the sending domain is derived from the subdomain of the
// tenant whose ids are given, as `domains.ts` does. `check` and `remove` swap B's subdomain in:
// the name under B's subdomain is no domain of A (nor of B, which adds none), so the answer is a
// plain NOT_FOUND. `add` has no swap case: it would succeed and echo the name. `prepare` makes
// A's own domain exist for the calls that need one (a repeat answers 409, which is fine).
import type { ProcedureEntry, ProcedureInputs, TenantIds } from './types.ts';

const sendingDomain = (t: TenantIds): string => `mail.${t.subdomain}.example.test`;

const domain: ProcedureEntry = {
  input: (t) => ({ domain: sendingDomain(t) }),
  swap: { subdomain: 'subdomain' },
  prepare: async (call, t) => {
    await call('emailDomains.add', { domain: sendingDomain(t) });
  },
};

export const procedures: ProcedureInputs = {
  'emailDomains.list': { input: () => undefined, swap: {} },
  // The valid call adds a pending domain; it needs no prepared state.
  'emailDomains.add': { input: domain.input, swap: {} },
  'emailDomains.check': domain,
  'emailDomains.remove': domain,
};
