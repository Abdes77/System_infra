// Isolation inputs of `domains.*`: the hostname is derived from the subdomain of the tenant whose
// ids are given. `verify` and `remove` swap B's subdomain in: the name under B's subdomain is no
// domain of A (nor of B, which has no custom domain), so the answer is a plain NOT_FOUND. `request`
// has no swap case: it would succeed and echo the name. `prepare` makes A's own pending domain
// exist for the calls that need one (a repeat answers 409, which is fine).
import type { ProcedureEntry, ProcedureInputs, TenantIds } from './types.ts';

const customHost = (t: TenantIds): string => `shop.${t.subdomain}.example.test`;

const hostname: ProcedureEntry = {
  input: (t) => ({ hostname: customHost(t) }),
  swap: { subdomain: 'subdomain' },
  prepare: async (call, t) => {
    await call('domains.request', { hostname: customHost(t) });
  },
};

export const procedures: ProcedureInputs = {
  'domains.list': { input: () => undefined, swap: {} },
  // The valid call adds a pending domain; it needs no prepared state.
  'domains.request': { input: hostname.input, swap: {} },
  'domains.verify': hostname,
  'domains.remove': hostname,
};
