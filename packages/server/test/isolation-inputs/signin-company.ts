// Isolation inputs of the verified-domain procedures `signin.domainAdd`, `domainCheck` and
// `domainRemove` (docs/design/part-12.md 2.17; T12ES05). The domain carries a tenant's mark
// (its subdomain), so the call that swaps B's mark in names a domain A does not have: a plain
// NOT_FOUND for `domainCheck` and `domainRemove`, and nothing of B is read or changed. `domainAdd`
// has no swap case: it would succeed for A and say nothing of B. The lookup is the injected fake
// (no live DNS), which finds no record; `prepare` adds A's own domain for the calls that need one.
import { setSsoTxtResolverForTests } from '../../src/sso/domains.ts';
import type { ProcedureEntry, ProcedureInputs, TenantIds } from './types.ts';

const domainOf = (t: TenantIds): string => `corp.${t.subdomain}.example.com`;

const own: ProcedureEntry = {
  input: (t) => ({ domain: domainOf(t) }),
  swap: { subdomain: 'subdomain' },
  prepare: async (call, t) => {
    setSsoTxtResolverForTests(async () => []);
    // A repeat answers 422 (`duplicate`), which is fine: the domain is there.
    await call('signin.domainAdd', { domain: domainOf(t) });
  },
};

export const procedures: ProcedureInputs = {
  'signin.domainAdd': {
    input: (t) => ({ domain: domainOf(t) }),
    swap: {},
    valid: [200, 422],
  },
  'signin.domainCheck': own,
  'signin.domainRemove': own,
};
