// Sending domains of a workspace (design part 9, 2.26 to 2.29 and 4.4). The domain row lives in
// `platform.email_domains`, reached only through the `platform_api.email_domain_*` functions;
// the domain is registered with the email provider, which gives the DNS records to create; the
// senders on a domain are tenant rows. Every change writes an audit row and an outbox row in the
// tenant's database through `commitChange` (`email_domain.add`, `email_domain.verify` once per
// check with its result, `email_domain.remove`).
//
// Refusals are `EmailDomainRefused` (a code of the `VALIDATION` issue on path `domain`) and
// `EmailDomainConflict` (`domain_taken`); a domain the tenant does not hold is `null`. The
// procedures of `../procedures/email.ts` map them to the API's errors.
import {
  type Actor,
  commitChange,
  type EmailDomain,
  getTenantDb,
  type Json,
  OUTBOX_SOURCE,
  PlatformApiError,
  platformApi,
} from '@erp/db';
import {
  type EmailProvider,
  emailProvider,
  emailRegion,
  type ProviderDomainRecord,
} from '../adapters/email-provider.ts';
import { scrubError } from '../adapters/scrub.ts';
import { appDomain, tenantDomain } from '../domain.ts';
import { checkDmarc, type DmarcVerdict, type TxtResolver } from './dmarc.ts';
import { emailLimit } from './limits.ts';

/** The issue codes of the `VALIDATION` refusals of domains (and of senders, T09CS16). */
export type EmailDomainRefusal =
  | 'invalid_domain'
  | 'reserved_domain'
  | 'too_many_domains'
  | 'trial_no_domain'
  | 'provider_error'
  | 'rate_limited';

/** A refused domain change: the code of the issue on path `domain`. */
export class EmailDomainRefused extends Error {
  constructor(readonly code: EmailDomainRefusal) {
    super(`email: domain refused (${code})`);
    this.name = 'EmailDomainRefused';
  }
}

/** A domain another workspace (or this one) holds already. */
export class EmailDomainConflict extends Error {
  constructor(readonly reason: 'domain_taken') {
    super(`email: domain conflict (${reason})`);
    this.name = 'EmailDomainConflict';
  }
}

/** A domain as the API shows it. */
export interface EmailDomainView {
  domain: string;
  status: 'pending' | 'verified' | 'failed';
  records: ProviderDomainRecord[];
  dmarc: DmarcVerdict | null;
  verifiedAt: string | null;
  checkedAt: string | null;
  failedSince: string | null;
}

/** What tests may replace: the provider and the DNS lookup of DMARC. */
export interface EmailDomainDeps {
  /** Default: `emailProvider()`. */
  provider?: EmailProvider;
  /** Default: the fake without RESEND_API_KEY, else `node:dns/promises`. */
  resolveTxt?: TxtResolver;
  /** How long the provider may take to answer one check; default `CHECK_PROVIDER_TIMEOUT_MS`. */
  providerTimeoutMs?: number;
}

/** At most this many checks of one domain in an hour. */
export const CHECKS_PER_HOUR = 20;
/**
 * How long the provider may take to answer one check. The check's tenant transaction is open
 * meanwhile, on a connection of the pool that every tenant of the database shares, and the
 * provider's client sets no time limit of its own: a provider that hangs must not keep that
 * connection, so after this long the check ends as `provider_error`.
 */
export const CHECK_PROVIDER_TIMEOUT_MS = 10_000;
/** A pending or failed domain is checked again after an hour, a verified one after a day. */
const HOUR_MS = 60 * 60 * 1000;
const DAY_MS = 24 * HOUR_MS;

/** The pattern of `platform.email_domains.domain` (design 3.3). */
const DOMAIN = /^([a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]([a-z0-9-]{0,61}[a-z0-9])?$/;
const MAX_DOMAIN = 253;

/** The name as the platform keeps it: trimmed, in lower case, without a final dot. */
export const normaliseEmailDomain = (domain: string): string =>
  domain.trim().toLowerCase().replace(/\.$/, '');

/** True for a name the platform function would take. */
export const validEmailDomain = (domain: string): boolean =>
  domain.length > 0 && domain.length <= MAX_DOMAIN && DOMAIN.test(domain);

/**
 * The platform's own domains, which no workspace may send from (design part 9, the row of
 * `email_domain_add`): `APP_DOMAIN`, `TENANT_DOMAIN` (the workspaces' `<name>.<TENANT_DOMAIN>`,
 * track T01A) and `FALLBACK_EMAIL_DOMAIN` when set; each in lower case without a port or a final
 * dot. (The design's `FILES_DOMAIN` is no setting of the product yet.)
 */
export function reservedEmailDomains(): string[] {
  const names = [appDomain(), tenantDomain(), process.env.FALLBACK_EMAIL_DOMAIN ?? ''].map(
    normaliseEmailDomain,
  );
  return [...new Set(names.filter((n) => n !== ''))];
}

/** True when `domain` (normalised) equals or lies under one of the platform's own domains. */
export function isReservedEmailDomain(domain: string): boolean {
  const name = normaliseEmailDomain(domain);
  return reservedEmailDomains().some((r) => name === r || name.endsWith(`.${r}`));
}

const iso = (d: Date | null): string | null => (d ? d.toISOString() : null);

/** The stored records in the provider's shape; anything else in the column is left out. */
function recordsOf(records: readonly Json[]): ProviderDomainRecord[] {
  const out: ProviderDomainRecord[] = [];
  for (const r of records ?? []) {
    if (!r || typeof r !== 'object' || Array.isArray(r)) continue;
    const { type, name, value, priority, status } = r as Record<string, Json>;
    if (typeof type !== 'string' || typeof name !== 'string' || typeof value !== 'string') continue;
    const record: ProviderDomainRecord = {
      type,
      name,
      value,
      status: typeof status === 'string' ? status : 'pending',
    };
    if (typeof priority === 'number') record.priority = priority;
    out.push(record);
  }
  return out;
}

export const recordsJson = (records: readonly ProviderDomainRecord[]): Json[] =>
  records.map((r) => ({
    type: r.type,
    name: r.name,
    value: r.value,
    status: r.status,
    ...(typeof r.priority === 'number' ? { priority: r.priority } : {}),
  }));

export const emailDomainView = (d: EmailDomain): EmailDomainView => ({
  domain: d.domain,
  status: d.status,
  records: recordsOf(d.records),
  dmarc: d.dmarc,
  verifiedAt: iso(d.verifiedAt),
  checkedAt: iso(d.checkedAt),
  failedSince: iso(d.failedSince),
});

type AuditAction = 'email_domain.add' | 'email_domain.verify' | 'email_domain.remove';

/** One audit row and one event with the domain's identifiers. */
async function audit(
  tenantId: string,
  actor: Actor,
  action: AuditAction,
  detail: { domain: string } & Record<string, Json>,
): Promise<void> {
  await commitChange(getTenantDb(tenantId), {
    actor,
    action,
    object: { kind: 'email_domain', id: detail.domain },
    authorize: async () => {},
    validate: async () => {},
    apply: async () => detail,
    audit: (result) => result,
    events: (result) => [{ topic: action, payload: result }],
  });
}

/** The tenant's sending domains, by name. */
export function emailDomainsOf(tenantId: string): Promise<EmailDomain[]> {
  return platformApi().email_domains_of(tenantId);
}

/** The tenant's limits of email (`platform_api.tenant_runtime`). */
async function limitsOf(tenantId: string): Promise<Record<string, number> | null> {
  return (await platformApi().tenant_runtime(tenantId))?.limits ?? null;
}

/** The tenant's sending domains and how many it may hold. */
export async function listEmailDomains(
  tenantId: string,
): Promise<{ items: EmailDomainView[]; limit: number }> {
  const [domains, limits] = await Promise.all([emailDomainsOf(tenantId), limitsOf(tenantId)]);
  return { items: domains.map(emailDomainView), limit: emailLimit(limits, 'email.domains_max') };
}

/** The tenant's own domain of that name, or null. */
async function heldDomain(tenantId: string, name: string): Promise<EmailDomain | null> {
  if (!validEmailDomain(name)) return null;
  return (await emailDomainsOf(tenantId)).find((d) => d.domain === name) ?? null;
}

/**
 * Adds a pending domain and registers it with the provider. Refused for a trial (limit
 * `email.external` is 0), a name that is no domain, one of the platform's own domains, or a
 * tenant at its `email.domains_max`; `EmailDomainConflict` when any workspace holds the name. A
 * provider error removes the row again (`provider_error`): nothing is left half done.
 */
export async function addEmailDomain(
  tenantId: string,
  actor: Actor,
  domain: string,
  deps: EmailDomainDeps = {},
): Promise<EmailDomainView> {
  const name = normaliseEmailDomain(domain);
  const limits = await limitsOf(tenantId);
  if (emailLimit(limits, 'email.external') === 0) throw new EmailDomainRefused('trial_no_domain');
  if (!validEmailDomain(name)) throw new EmailDomainRefused('invalid_domain');
  if (isReservedEmailDomain(name)) throw new EmailDomainRefused('reserved_domain');
  const held = await emailDomainsOf(tenantId);
  if (held.some((d) => d.domain === name)) throw new EmailDomainConflict('domain_taken');
  if (held.length >= emailLimit(limits, 'email.domains_max')) {
    throw new EmailDomainRefused('too_many_domains');
  }
  const provider = deps.provider ?? emailProvider();
  try {
    await platformApi().email_domain_add(tenantId, name, provider.name);
  } catch (error) {
    if (error instanceof PlatformApiError) {
      if (error.code === 'INVALID_DOMAIN') throw new EmailDomainRefused('invalid_domain');
      if (error.code === 'TOO_MANY_DOMAINS') throw new EmailDomainRefused('too_many_domains');
      if (error.code === 'DOMAIN_TAKEN') throw new EmailDomainConflict('domain_taken');
    }
    throw error;
  }
  let providerId: string | null = null;
  try {
    let registered: Awaited<ReturnType<EmailProvider['createDomain']>>;
    try {
      registered = await provider.createDomain(name, { region: emailRegion() });
    } catch (error) {
      console.error('email: the provider did not register a domain', scrubError(error));
      throw new EmailDomainRefused('provider_error');
    }
    providerId = registered.providerId;
    const stored = await platformApi().email_domain_set(tenantId, name, {
      providerId: registered.providerId,
      records: recordsJson(registered.records),
    });
    if (!stored) throw new Error('email: the new domain row is gone');
    await audit(tenantId, actor, 'email_domain.add', { domain: name, provider: provider.name });
    return emailDomainView(stored);
  } catch (error) {
    // The row goes again, and the provider's domain with it when it was registered. A failure
    // of this clean-up is logged and never replaces the error that caused it.
    try {
      await platformApi().email_domain_remove(tenantId, name);
    } catch (cleanup) {
      console.error('email: the new domain row could not be removed', scrubError(cleanup));
    }
    if (providerId) await removeAtProvider(provider, providerId);
    throw error;
  }
}

/** `work`, or a rejection once `ms` have passed; the work itself is no longer waited for. */
async function within<T>(work: Promise<T>, ms: number): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const late = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new Error('email: the provider did not answer in time')), ms);
  });
  try {
    return await Promise.race([work, late]);
  } finally {
    clearTimeout(timer);
  }
}

/** The key of the lock that lets one check of a tenant's domain run at a time. */
const checkLockKey = (tenantId: string, name: string): string =>
  `email_domain.check:${tenantId}:${name}`;

/** Thrown inside the check's change when the domain was removed meanwhile: rolls back. */
class DomainGone extends Error {}

/** What one check wrote: its audit detail, and the domain as it now is (null: provider error). */
interface CheckOutcome {
  detail: { domain: string } & Record<string, Json>;
  view: EmailDomainView | null;
}

/**
 * Asks the provider to verify one of the tenant's domains, reads its status and records, and
 * checks DMARC; null when the tenant holds no such domain. At most 20 checks an hour per domain
 * (`rate_limited`); each check writes `email_domain.verify` with its result, a provider error
 * (`provider_error`) included.
 *
 * The count and the check's own audit row are one `commitChange`, which first takes a
 * transaction lock of the tenant's domain (`pg_try_advisory_xact_lock`): checks of one domain
 * that arrive at the same time cannot all read the same count and all pass the limit; the one
 * that finds the lock taken is `rate_limited` at once rather than waiting for a connection. The
 * provider gets `CHECK_PROVIDER_TIMEOUT_MS` to answer (then `provider_error`), so the open
 * transaction never waits on a provider that hangs.
 */
export async function checkEmailDomain(
  tenantId: string,
  actor: Actor,
  domain: string,
  deps: EmailDomainDeps = {},
): Promise<EmailDomainView | null> {
  const name = normaliseEmailDomain(domain);
  const found = await heldDomain(tenantId, name);
  if (!found) return null;
  const provider = deps.provider ?? emailProvider();
  let outcome: CheckOutcome;
  try {
    outcome = await commitChange(getTenantDb(tenantId), {
      actor,
      action: 'email_domain.verify',
      object: { kind: 'email_domain', id: name },
      authorize: async () => {},
      validate: async () => {},
      apply: async (tx): Promise<CheckOutcome> => {
        const [lock] = await tx.query<{ locked: boolean }>(
          `select pg_try_advisory_xact_lock(hashtextextended($1, 0)) as locked`,
          [checkLockKey(tx.tenantId, name)],
        );
        if (!lock?.locked) throw new EmailDomainRefused('rate_limited');
        // The audit log is append-only for the API's database role (tenancy.md §5.3: insert
        // only), so the count reads the event each check writes in the same transaction as its
        // audit row.
        const [count] = await tx.query<{ n: number }>(
          `select count(*)::int as n from ${OUTBOX_SOURCE} o
            where o.tenant_id = $1::uuid and o.topic = 'email_domain.verify'
              and o.payload->>'domain' = $2 and o.created_at > now() - interval '1 hour'`,
          [tx.tenantId, name],
        );
        if ((count?.n ?? 0) >= CHECKS_PER_HOUR) throw new EmailDomainRefused('rate_limited');
        let answer: Awaited<ReturnType<EmailProvider['getDomain']>>;
        try {
          const providerId = found.providerId;
          if (!providerId) throw new Error('email: the domain has no provider id');
          answer = await within(
            (async () => {
              await provider.verifyDomain(providerId);
              return provider.getDomain(providerId);
            })(),
            deps.providerTimeoutMs ?? CHECK_PROVIDER_TIMEOUT_MS,
          );
        } catch (error) {
          console.error('email: the provider could not check a domain', scrubError(error));
          return { detail: { domain: name, result: 'provider_error' }, view: null };
        }
        const dmarc = await checkDmarc(
          name,
          deps.resolveTxt ? { resolveTxt: deps.resolveTxt } : {},
        );
        const now = new Date();
        const verified = answer.status === 'verified';
        const updated = await platformApi().email_domain_set(tenantId, name, {
          status: answer.status,
          records: recordsJson(answer.records),
          dmarc,
          checkedAt: now,
          nextCheckAt: new Date(now.getTime() + (verified ? DAY_MS : HOUR_MS)),
          ...(verified && !found.verifiedAt ? { verifiedAt: now } : {}),
          ...(answer.status === 'failed'
            ? { failedSince: found.failedSince ?? now }
            : found.failedSince
              ? { failedSince: null }
              : {}),
        });
        // Removed by another request meanwhile: the tenant no longer holds it.
        if (!updated) throw new DomainGone();
        return {
          detail: { domain: name, result: answer.status, dmarc },
          view: emailDomainView(updated),
        };
      },
      audit: (result) => result.detail,
      events: (result) => [{ topic: 'email_domain.verify', payload: result.detail }],
    });
  } catch (error) {
    if (error instanceof DomainGone) return null;
    throw error;
  }
  if (!outcome.view) throw new EmailDomainRefused('provider_error');
  return outcome.view;
}

/** `removeDomain` at the provider, best effort: a failure is logged, never thrown. */
async function removeAtProvider(provider: EmailProvider, providerId: string): Promise<void> {
  try {
    await provider.removeDomain(providerId);
  } catch (error) {
    console.error('email: the provider did not remove a domain', scrubError(error));
  }
}

/**
 * Removes one of the tenant's domains: the platform row, then the domain's senders and the
 * audit row in one `commitChange`, then the provider's domain (best effort). False when the
 * tenant holds no such domain.
 */
export async function removeEmailDomain(
  tenantId: string,
  actor: Actor,
  domain: string,
  deps: EmailDomainDeps = {},
): Promise<boolean> {
  const name = normaliseEmailDomain(domain);
  const found = await heldDomain(tenantId, name);
  if (!found) return false;
  // The platform row first: from here on no mail goes from the domain, whatever happens next.
  if (!(await platformApi().email_domain_remove(tenantId, name))) return false;
  await commitChange(getTenantDb(tenantId), {
    actor,
    action: 'email_domain.remove',
    object: { kind: 'email_domain', id: name },
    authorize: async () => {},
    validate: async () => {},
    apply: async (tx) => {
      const removed = await tx.query<{ id: string }>(
        `delete from tenant.email_senders where tenant_id = $1::uuid and lower(domain) = $2
         returning id::text as id`,
        [tx.tenantId, name],
      );
      return { domain: name, senderIds: removed.map((r) => r.id) };
    },
    audit: (result) => result,
    events: (result) => [{ topic: 'email_domain.remove', payload: result }],
  });
  if (found.providerId) await removeAtProvider(deps.provider ?? emailProvider(), found.providerId);
  return true;
}
