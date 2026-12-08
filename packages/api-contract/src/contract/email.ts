// `emailDomains`: the sending domains of a workspace (design part 9, 2.26 to 2.28 and 4.4). A
// tenant admin adds a domain, creates the DNS records the email provider asks for, and checks
// it; once verified, the workspace's mail can go from its own addresses. Needs the feature
// `email.domains` and the grant `customize` (design 2.47: the grant `domains.*` uses).
//
// Errors (the existing codes only; T09CS16 and T09CS08 use the same mapping): `VALIDATION` with
// one issue on path `domain` and the code `invalid_domain`, `reserved_domain`, `too_many_domains`,
// `trial_no_domain`, `provider_error`, `rate_limited` or `domain_not_verified`; `CONFLICT` with
// the reason `domain_taken`, `address_taken` or `stale_version`; `NOT_FOUND` for a domain or
// sender the tenant does not hold.
import { z } from 'zod';
import { procedure } from '../meta.ts';

const manage = { feature: 'email.domains', scope: 'tenant', grant: 'customize' } as const;

/** A DNS record the provider asks for, with the provider's status of it. */
export const emailDomainRecordSchema = z.object({
  type: z.string(),
  /** The full host name the record is created at. */
  name: z.string(),
  value: z.string(),
  priority: z.number().optional(),
  /** The provider's status of this record (`pending`, `verified`, ...). */
  status: z.string(),
});

/** The DMARC verdict of `_dmarc.<domain>`; null before the first check. */
export const dmarcVerdictSchema = z.enum(['missing', 'none', 'quarantine', 'reject', 'invalid']);

export const emailDomainSchema = z.object({
  domain: z.string(),
  /** `pending` until the provider verifies its records; only a `verified` domain sends mail. */
  status: z.enum(['pending', 'verified', 'failed']),
  records: z.array(emailDomainRecordSchema),
  dmarc: dmarcVerdictSchema.nullable(),
  verifiedAt: z.string().nullable(),
  checkedAt: z.string().nullable(),
  failedSince: z.string().nullable(),
});

const domainInput = z.object({ domain: z.string() });

export const emailDomains = {
  /** The tenant's sending domains by name, and how many it may hold (`email.domains_max`). */
  list: procedure(manage).output(
    z.object({ items: z.array(emailDomainSchema), limit: z.number().int() }),
  ),
  /**
   * Adds a pending domain and registers it with the email provider. `VALIDATION` (path `domain`):
   * `invalid_domain`, `reserved_domain`, `too_many_domains`, `trial_no_domain`, `provider_error`
   * (nothing is kept); `CONFLICT` (reason `domain_taken`) when any workspace holds it.
   */
  add: procedure(manage).input(domainInput).output(emailDomainSchema),
  /**
   * Asks the provider to verify the domain, reads its status and records, and checks DMARC. At
   * most 20 checks an hour per domain (`VALIDATION` `rate_limited`); `provider_error` when the
   * provider could not be asked; `NOT_FOUND` for a domain the tenant does not hold.
   */
  check: procedure(manage).input(domainInput).output(emailDomainSchema),
  /** Removes the domain and its senders; `NOT_FOUND` for a domain the tenant does not hold. */
  remove: procedure(manage)
    .input(domainInput)
    .output(z.object({ ok: z.literal(true) })),
};
