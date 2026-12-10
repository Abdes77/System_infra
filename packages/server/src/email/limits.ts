// The limits of tenant mail (design part 9, 2.29 and 10.1): the defaults of the tenant limits
// `email.perDay` and `email.domains_max`, the attachment limits of one message, and a reader of
// a tenant's limit with its default. `email.external` has no default: unset, external mail is
// not held; 0 (a trial, part 6) holds it.
import { platformApi } from '@erp/db';

/** At most this many attachments in one message, else the message is `invalid`. */
export const MAX_ATTACHMENTS = 10;
/** At most this many bytes of attachments in one message (10 MiB), else `invalid`. */
export const MAX_ATTACHMENT_BYTES = 10_485_760;

/** The tenant limits of email and their defaults. */
export const EMAIL_LIMIT_DEFAULTS = {
  /** External messages a tenant may send in one UTC day. */
  'email.perDay': 2000,
  /** Sending domains a tenant may add. */
  'email.domains_max': 5,
  /** 0 holds every external message (a trial); unset, nothing is held. */
  'email.external': Number.POSITIVE_INFINITY,
} as const;

export type EmailLimitKey = keyof typeof EMAIL_LIMIT_DEFAULTS;

/** The limit `key` of a tenant's limits: its value when it is a number of 0 or more, else the default. */
export function emailLimit(
  limits: Readonly<Record<string, number>> | null | undefined,
  key: EmailLimitKey,
): number {
  const value = limits?.[key];
  return typeof value === 'number' && Number.isFinite(value) && value >= 0
    ? Math.floor(value)
    : EMAIL_LIMIT_DEFAULTS[key];
}

/** The limit `key` of one tenant (`platform_api.tenant_runtime`), with its default. */
export async function tenantEmailLimit(tenantId: string, key: EmailLimitKey): Promise<number> {
  const runtime = await platformApi().tenant_runtime(tenantId);
  return emailLimit(runtime?.limits, key);
}
