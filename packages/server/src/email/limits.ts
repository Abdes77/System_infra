// The limits of tenant mail (design part 9, 2.29 and 10.1): the defaults of the tenant limits
// `email.perDay` and `email.domains_max`, the attachment limits of one message, and a reader of
// a tenant's limit with its default. `email.external` has no default: unset, external mail is
// not held; 0 (a trial, part 6) holds it. A tenant's limits are read with its billing state
// applied (`tenantMailLimits`): a trial's offer limits count here as in the request path.
import { platformApi } from '@erp/db';
import { tenantAllowance } from '../middleware/allowance.ts';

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

/**
 * The limits of one tenant (`platform_api.tenant_runtime`) with its billing state applied as the
 * request path applies it: during a trial the offer's limits are laid over (design part 6, 2.15;
 * `email.external` 0 by default). Null for a tenant that does not exist.
 */
export async function tenantMailLimits(tenantId: string): Promise<Record<string, number> | null> {
  const runtime = await platformApi().tenant_runtime(tenantId);
  if (!runtime) return null;
  return (await tenantAllowance(tenantId, runtime)).limits;
}

/** The limit `key` of one tenant (`tenantMailLimits`), with its default. */
export async function tenantEmailLimit(tenantId: string, key: EmailLimitKey): Promise<number> {
  return emailLimit(await tenantMailLimits(tenantId), key);
}
