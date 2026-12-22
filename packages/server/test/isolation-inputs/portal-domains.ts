// Isolation inputs of `portalDomains.*` (T20E): the portal name is derived from the subdomain of
// the tenant whose ids are given, `help.<subdomain>.example.test`, a name of its own (never the
// `shop.` name of `domains.ts`, which is a workspace name). `verify` and `remove` swap B's
// subdomain in: the name under B's subdomain is no portal name of A (nor of B, which has none), so
// the answer is a plain NOT_FOUND. `request` has no swap case: it would succeed and echo the name.
// `prepare` makes A's own pending portal name exist for the calls that need one (a repeat answers
// 409, which is fine).
import type { ProcedureEntry, ProcedureInputs, TenantIds } from './types.ts';

const portalName = (t: TenantIds): string => `help.${t.subdomain}.example.test`;

const hostname: ProcedureEntry = {
  input: (t) => ({ hostname: portalName(t) }),
  swap: { subdomain: 'subdomain' },
  prepare: async (call, t) => {
    await call('portalDomains.request', { hostname: portalName(t) });
  },
};

export const procedures: ProcedureInputs = {
  'portalDomains.list': { input: () => undefined, swap: {} },
  // The valid call adds a pending portal name; it needs no prepared state.
  'portalDomains.request': { input: hostname.input, swap: {} },
  'portalDomains.verify': hostname,
  'portalDomains.remove': hostname,
};
