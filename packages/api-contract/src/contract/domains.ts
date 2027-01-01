// `domains`: the custom domain of a workspace (SPEC R61). A tenant admin enters a domain, sees
// the DNS record to create, and after verification the workspace answers on that domain.
// Needs the feature `domains.custom` and the grant `customize`.
import { z } from 'zod';
import { procedure } from '../meta.ts';

const manage = { feature: 'domains.custom', scope: 'tenant', grant: 'customize' } as const;

export const dnsRecordSchema = z.object({
  type: z.enum(['CNAME', 'A', 'TXT']),
  /** The name the record is created at. */
  name: z.string(),
  value: z.string(),
});

export const domainSchema = z.object({
  hostname: z.string(),
  /** `pending` until its DNS record verifies; only an `active` domain resolves. */
  status: z.enum(['pending', 'active']),
  verifiedAt: z.string().nullable(),
  /** Since when the DNS check of an active domain fails (ISO time); null when it does not. */
  failingSince: z.string().nullable(),
  /** When a pending request expires (7 days after it was made); null for an active domain. */
  expiresAt: z.string().nullable(),
  /** The record to create; null for an active domain, or when the host could not be asked. */
  record: dnsRecordSchema.nullable(),
});

export const hostnameInput = z.object({ hostname: z.string() });

export const domains = {
  list: procedure({ ...manage, effect: 'read' }).output(
    z.object({ domains: z.array(domainSchema) }),
  ),
  /**
   * Adds a pending domain. `VALIDATION` (path `hostname`, code `invalid`, `reserved` or
   * `too_many`) for a name that is not allowed; `CONFLICT` (reason `hostname_taken`) when any
   * workspace has it or the hosting already holds it; `CONFLICT` (reason `hostname_proof`) when
   * another workspace held it before: `record` is the TXT record to create, then ask again.
   */
  request: procedure({ ...manage, effect: 'change' })
    .input(hostnameInput)
    .output(domainSchema),
  /** Checks the DNS record and activates the domain when it verifies; `NOT_FOUND` for an unknown one. */
  verify: procedure({ ...manage, effect: 'change' })
    .input(hostnameInput)
    .output(domainSchema),
  /** Removes the domain, active or not; the workspace stops answering on it. */
  remove: procedure({ ...manage, effect: 'change' })
    .input(hostnameInput)
    .output(hostnameInput),
};
