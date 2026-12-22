// `signin` company sign-on, verified domains (docs/design/part-12.md 2.17 and 4.3, step T12ES05).
// These procedures are merged into the `signin` namespace (`contract/index.ts`), so their paths
// are `signin.domainAdd`, `signin.domainCheck` and `signin.domainRemove`. All three need the grant
// `manageMembers` and a sign-in no older than 15 minutes (`SIGNIN_REQUIRED`, `reason: 'fresh'`).
// Verified domains serve both company sign-on and SCIM, so the tenant needs the feature
// `signin.sso` or `signin.scim`: a procedure's `meta.feature` names one key only, so the meta
// names `core` and the handler answers `NOT_FOUND` for a tenant holding neither.
import { z } from 'zod';
import { procedure } from '../meta.ts';

const change = {
  scope: 'tenant',
  grant: 'manageMembers',
  feature: 'core',
  effect: 'change',
} as const;

const domainInput = z.object({ domain: z.string() });

/** The DNS record the tenant creates to prove it owns a domain. */
export const ssoDomainRecordSchema = z.object({
  type: z.literal('TXT'),
  name: z.string(),
  value: z.string(),
});

export const signinCompany = {
  /**
   * Adds a domain the company claims for its people and returns the TXT record that proves it
   * (`verifiedAt` null until `domainCheck` finds it). `VALIDATION` (path `domain`) with the issue
   * codes `invalid_domain`, `platform_domain`, `tenant_domain`, `too_many_domains` (20) and
   * `duplicate`; `SIGNIN_REQUIRED` (`reason: 'fresh'`) for a sign-in older than 15 minutes;
   * `NOT_FOUND` for a tenant with neither `signin.sso` nor `signin.scim`.
   */
  domainAdd: procedure(change)
    .input(domainInput)
    .output(
      z.object({
        domain: z.string(),
        record: ssoDomainRecordSchema,
        verifiedAt: z.string().nullable(),
      }),
    ),
  /**
   * Looks for the TXT record of a domain of the tenant and, when it is there, sets `verifiedAt`.
   * `found` says whether the record was there now; a failed lookup counts as not found.
   * `NOT_FOUND` for a domain the tenant does not have.
   */
  domainCheck: procedure(change)
    .input(domainInput)
    .output(
      z.object({
        domain: z.string(),
        verifiedAt: z.string().nullable(),
        found: z.boolean(),
      }),
    ),
  /** Removes a domain of the tenant; `NOT_FOUND` for a domain the tenant does not have. */
  domainRemove: procedure(change)
    .input(domainInput)
    .output(z.object({ domain: z.string() })),
};
