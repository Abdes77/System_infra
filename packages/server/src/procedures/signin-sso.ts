// `signin.domainAdd`, `signin.domainCheck` and `signin.domainRemove` (docs/design/part-12.md 2.17
// and 4.3; step T12ES05), merged into the `signin` implementation (`./index.ts`). The request path
// has checked the grant `manageMembers`; the feature is `core` in the meta and the handler answers
// `NOT_FOUND` unless the tenant holds `signin.sso` or `signin.scim` (`../sso/features.ts`). Each
// needs a sign-in no older than 15 minutes (`SIGNIN_REQUIRED`, `reason: 'fresh'`). The rules, the
// store and the DNS check are `../sso/domains.ts`.
import { assertFreshSignIn, SIGNIN_FRESH_SECONDS } from '../auth/index.ts';
import { type TenantContext, tenantContext } from '../middleware/context.ts';
import {
  addDomain,
  findDomain,
  markFound,
  normaliseDomain,
  recordFound,
  removeDomain,
  SsoDomainRefused,
} from '../sso/domains.ts';
import { DOMAIN_FEATURES, FeatureOff, requireAnyFeature } from '../sso/features.ts';
import { impl } from './base.ts';

type Raise = Record<string, (options?: { data?: unknown }) => Error>;

/** The tenant's context after the feature gate and the step-up, in this order. */
function gated(context: Parameters<typeof tenantContext>[0]): TenantContext {
  const t = tenantContext(context);
  requireAnyFeature(t, DOMAIN_FEATURES);
  // An absent sign-in time (a context without a sign-in) is stale.
  assertFreshSignIn(
    { authenticatedAt: t.session.authenticatedAt ?? new Date(0) },
    SIGNIN_FRESH_SECONDS,
  );
  return t;
}

/** Runs a handler; the gate's and the rules' errors become the contract's errors. */
async function mapped<T>(errors: unknown, run: () => Promise<T>): Promise<T> {
  const raise = errors as Raise;
  try {
    return await run();
  } catch (error) {
    if (error instanceof FeatureOff) throw raise.NOT_FOUND?.();
    if (error instanceof SsoDomainRefused) {
      throw raise.VALIDATION?.({ data: { issues: error.issues } });
    }
    throw error;
  }
}

export const signinCompany = {
  domainAdd: impl.signin.domainAdd.handler(({ input, context, errors }) =>
    mapped(errors, async () => {
      const t = gated(context);
      const added = await addDomain(t.db, t.actor, input.domain);
      return { domain: added.domain, record: added.record, verifiedAt: null };
    }),
  ),

  domainCheck: impl.signin.domainCheck.handler(({ input, context, errors }) =>
    mapped(errors, async () => {
      const t = gated(context);
      const domain = normaliseDomain(input.domain);
      const row = await findDomain(t.db, domain);
      if (!row) throw (errors as Raise).NOT_FOUND?.();
      // A row removed, or removed and added again, during the lookup is not the one found.
      const found =
        (await recordFound(row.domain, row.token)) && (await markFound(t.db, t.actor, row));
      const after = await findDomain(t.db, domain);
      if (!after) throw (errors as Raise).NOT_FOUND?.();
      return { domain, verifiedAt: after.verifiedAt?.toISOString() ?? null, found };
    }),
  ),

  domainRemove: impl.signin.domainRemove.handler(({ input, context, errors }) =>
    mapped(errors, async () => {
      const t = gated(context);
      const domain = normaliseDomain(input.domain);
      if (!(await findDomain(t.db, domain))) throw (errors as Raise).NOT_FOUND?.();
      if (!(await removeDomain(t.db, t.actor, domain))) throw (errors as Raise).NOT_FOUND?.();
      return { domain };
    }),
  ),
};
