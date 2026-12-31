// The verified domains of a tenant (docs/design/part-12.md 2.17, 3.2 `tenant.sso_domains`,
// step T12ES05): a company proves it owns an email domain with a DNS TXT record
// `_vanyre-verify.<domain>` holding the domain's token, and only then do company sign-on and SCIM
// accept an address of that domain. This file holds the rules, the store and the DNS check; the
// procedures are `../procedures/signin-sso.ts`, the daily recheck is
// `../jobs/sso-domains-recheck.ts`. Every write is a `commitChange` (audit row and outbox entry).
//
// The DNS check reuses `TxtResolver` of `../email/dmarc.ts` (no second resolver). The default is
// the real lookup (`dnsTxtResolver()`, 3 seconds); tests inject another through
// `setSsoTxtResolverForTests`, so no test asks live DNS. A lookup that fails counts as "not
// found", never as a throw.
import { randomBytes } from 'node:crypto';
import {
  type Actor,
  type Change,
  commitChange,
  platformApi,
  type TenantDb,
  type TenantWriteTx,
  type ValidationIssue,
} from '@erp/db';
import { appDomain, domainOf, isHostname, tenantDomain } from '../domain.ts';
import { dnsTxtResolver, type TxtResolver } from '../email/dmarc.ts';

/** The most domains one tenant holds. */
export const MAX_SSO_DOMAINS = 20;
/** The name the record lives at is this prefix and the domain. */
export const VERIFY_PREFIX = '_vanyre-verify.';

/** A stored domain. */
export interface SsoDomain {
  domain: string;
  token: string;
  verifiedAt: Date | null;
  lastCheckedAt: Date | null;
  createdAt: Date;
}

/** The record the tenant creates for a domain. */
export interface SsoDomainRecord {
  type: 'TXT';
  name: string;
  value: string;
}

/** A refusal of the rules: the issue codes (path `domain`) of the VALIDATION answer. */
export class SsoDomainRefused extends Error {
  constructor(readonly code: SsoDomainIssueCode) {
    super(`sso domain refused: ${code}`);
    this.name = 'SsoDomainRefused';
  }
  get issues(): ValidationIssue[] {
    return [{ path: 'domain', code: this.code }];
  }
}

export type SsoDomainIssueCode =
  | 'invalid_domain'
  | 'platform_domain'
  | 'tenant_domain'
  | 'too_many_domains'
  | 'duplicate';

/** The domain as it is stored and compared: trimmed, lower case, one trailing dot removed. */
export function normaliseDomain(value: string): string {
  const text = value.trim().toLowerCase();
  return text.endsWith('.') ? text.slice(0, -1) : text;
}

/** The record name of a domain. */
export const recordName = (domain: string): string => `${VERIFY_PREFIX}${domain}`;

/** The record the tenant creates for `domain` with `token`. */
export const recordOf = (domain: string, token: string): SsoDomainRecord => ({
  type: 'TXT',
  name: recordName(domain),
  value: token,
});

/** 32 random bytes, hex. */
export const newToken = (): string => randomBytes(32).toString('hex');

const isUnder = (name: string, outer: string): boolean => name.endsWith(`.${outer}`);

/**
 * The first rule a normalised name breaks that needs no tenant data: a hostname with at least
 * one dot and a top-level label that is not all digits (`invalid_domain`), and not the platform's
 * own domains nor a name under them (`platform_domain`). Null when none is broken.
 */
export function domainRuleBroken(domain: string): SsoDomainIssueCode | null {
  if (!isHostname(domain) || !domain.includes('.')) return 'invalid_domain';
  // `1.2.3.4` is an address, not a domain of email addresses.
  if (/^[0-9]+$/.test(domain.slice(domain.lastIndexOf('.') + 1))) return 'invalid_domain';
  for (const own of [appDomain(), tenantDomain()]) {
    if (own !== '' && (domain === own || isUnder(domain, own))) return 'platform_domain';
  }
  return null;
}

/** The tenant's own hostnames: its workspace host and its custom domains, lower case. */
export async function tenantHostnames(tenantId: string): Promise<Set<string>> {
  const api = platformApi();
  const [info, custom] = await Promise.all([
    api.email_tenant_info(tenantId),
    api.domain_list(tenantId),
  ]);
  const names = new Set<string>(custom.map((d) => domainOf(d.hostname)));
  const base = tenantDomain();
  if (base !== '') names.add(`${info.subdomain.toLowerCase()}.${base}`);
  return names;
}

// ---------- reading ----------

type Row = {
  domain: string;
  token: string;
  verified_at: Date | null;
  last_checked_at: Date | null;
  created_at: Date;
};

const COLUMNS = 'domain, token, verified_at, last_checked_at, created_at';

const viewOf = (r: Row): SsoDomain => ({
  domain: r.domain,
  token: r.token,
  verifiedAt: r.verified_at,
  lastCheckedAt: r.last_checked_at,
  createdAt: r.created_at,
});

/** The tenant's domains, oldest first. */
export function listDomains(db: TenantDb): Promise<SsoDomain[]> {
  return db.read(async (tx) =>
    (
      await tx.query<Row>(
        `select ${COLUMNS} from tenant.sso_domains
          where tenant_id = $1::uuid order by created_at, domain`,
        [tx.tenantId],
      )
    ).map(viewOf),
  );
}

/** One domain of the tenant, or null. No row holds a name that is no hostname: it is not looked up. */
export async function findDomain(db: TenantDb, domain: string): Promise<SsoDomain | null> {
  if (!isHostname(domain)) return null;
  return db.read(async (tx) => {
    const [row] = await tx.query<Row>(
      `select ${COLUMNS} from tenant.sso_domains where tenant_id = $1::uuid and domain = $2`,
      [tx.tenantId, domain],
    );
    return row ? viewOf(row) : null;
  });
}

/** The names of the tenant's verified domains. */
export function verifiedDomains(db: TenantDb): Promise<string[]> {
  return db.read(async (tx) =>
    (
      await tx.query<{ domain: string }>(
        `select domain from tenant.sso_domains
          where tenant_id = $1::uuid and verified_at is not null order by domain`,
        [tx.tenantId],
      )
    ).map((r) => r.domain),
  );
}

/**
 * The domain of an address: the part after the last `@`, lower case, exactly as the SQL of
 * `signin_sessions_sso_required` reads it (nothing is trimmed). Null when that part is not a
 * hostname in plain ASCII: `toLowerCase` turns the Kelvin sign into a `k`, so a look-alike must
 * be refused before it is lowered.
 */
export function domainOfAddress(email: string): string | null {
  const at = email.lastIndexOf('@');
  if (at < 0) return null;
  const part = email.slice(at + 1);
  if (!/^[A-Za-z0-9.-]+$/.test(part)) return null;
  const domain = part.toLowerCase();
  return isHostname(domain) ? domain : null;
}

/** True when the address belongs to a verified domain of the tenant. */
export async function isVerifiedAddress(db: TenantDb, email: string): Promise<boolean> {
  const domain = domainOfAddress(email);
  if (domain === null) return false;
  return db.read(async (tx) => {
    const rows = await tx.query(
      `select 1 from tenant.sso_domains
        where tenant_id = $1::uuid and domain = $2 and verified_at is not null`,
      [tx.tenantId, domain],
    );
    return rows.length > 0;
  });
}

// ---------- the DNS check ----------

let resolver: TxtResolver | null = null;

/** Tests: use `resolve` for every lookup of this module; null puts the real lookup back. */
export function setSsoTxtResolverForTests(resolve: TxtResolver | null): void {
  resolver = resolve;
}

const realResolver = dnsTxtResolver();

/**
 * True when one TXT record at `_vanyre-verify.<domain>` equals `token` (one of its strings, or
 * its strings joined: a long value is split into strings by the DNS). A failed lookup is false.
 */
export async function recordFound(domain: string, token: string): Promise<boolean> {
  try {
    const records = await (resolver ?? realResolver)(recordName(domain));
    return records.some(
      (strings) => strings.some((s) => s.trim() === token) || strings.join('').trim() === token,
    );
  } catch {
    return false;
  }
}

// ---------- writing ----------

const lockOf = (tx: TenantWriteTx): Promise<unknown> =>
  // One writer at a time per tenant, so the limit and the duplicate check cannot be raced.
  tx.query(`select pg_advisory_xact_lock(hashtextextended('sso_domains:' || $1::text, 0))`, [
    tx.tenantId,
  ]);

/**
 * Adds `domain` (any spelling) with a new token. Throws `SsoDomainRefused` for a rule it breaks;
 * the audit row and the event (`sso.domain.add`) name the domain, never the token.
 */
export async function addDomain(
  db: TenantDb,
  actor: Actor,
  input: string,
): Promise<{ domain: string; record: SsoDomainRecord }> {
  const domain = normaliseDomain(input);
  const broken = domainRuleBroken(domain);
  if (broken) throw new SsoDomainRefused(broken);
  if ((await tenantHostnames(db.tenantId)).has(domain)) throw new SsoDomainRefused('tenant_domain');
  const token = newToken();
  await commitChange(db, {
    actor,
    action: 'sso.domain.add',
    object: { kind: 'sso_domain', id: domain },
    authorize: async () => {},
    validate: async () => {},
    apply: async (tx) => {
      await lockOf(tx);
      const held = await tx.query<{ domain: string }>(
        'select domain from tenant.sso_domains where tenant_id = $1::uuid',
        [tx.tenantId],
      );
      if (held.some((r) => r.domain === domain)) throw new SsoDomainRefused('duplicate');
      if (held.length >= MAX_SSO_DOMAINS) throw new SsoDomainRefused('too_many_domains');
      await tx.query(
        `insert into tenant.sso_domains (tenant_id, domain, token) values ($1::uuid, $2, $3)`,
        [tx.tenantId, domain, token],
      );
      return { domain };
    },
    audit: (result) => result,
    events: (result) => [{ topic: 'sso.domain.add', payload: result }],
  });
  return { domain, record: recordOf(domain, token) };
}

/** Thrown inside the change when the tenant has no such domain: nothing is written then. */
class DomainMissing extends Error {}

/** Removes a domain; false when the tenant has none of that name (nothing is written then). */
export async function removeDomain(db: TenantDb, actor: Actor, domain: string): Promise<boolean> {
  try {
    await commitChange(db, {
      actor,
      action: 'sso.domain.remove',
      object: { kind: 'sso_domain', id: domain },
      authorize: async () => {},
      validate: async () => {},
      apply: async (tx) => {
        const rows = await tx.query(
          `delete from tenant.sso_domains where tenant_id = $1::uuid and domain = $2 returning 1`,
          [tx.tenantId, domain],
        );
        if (rows.length === 0) throw new DomainMissing();
        return { domain };
      },
      audit: (result) => result,
      events: (result) => [{ topic: 'sso.domain.remove', payload: result }],
    });
    return true;
  } catch (error) {
    if (error instanceof DomainMissing) return false;
    throw error;
  }
}

/** Thrown inside `foundChange` when none of the rows is there any more: nothing is written. */
export class NothingFound extends Error {}

/** A domain whose record was found, with the token the lookup was for. */
export interface FoundRecord {
  domain: string;
  token: string;
}

/**
 * The change for "the record of these domains was found now": `last_checked_at = now()` and, for a
 * domain not verified yet, `verified_at = now()` (`sso.domain.verify`). A row whose token is no
 * longer the one looked up (removed and added again meanwhile) is left as it is; when that is so
 * for every one it throws `NothingFound`, so no audit row says a domain was verified that was not.
 * The job runs it through `ctx.commit`, the procedure through `commitChange`.
 */
export function foundChange(
  tenantId: string,
  actor: Actor,
  found: readonly FoundRecord[],
): Change<{ domains: string[] }> {
  const only = found.length === 1 ? found[0] : undefined;
  return {
    actor,
    action: 'sso.domain.verify',
    object: { kind: 'sso_domain', id: only?.domain ?? tenantId },
    authorize: async () => {},
    validate: async () => {},
    apply: async (tx) => {
      const rows = await tx.query<{ domain: string }>(
        `update tenant.sso_domains d
            set last_checked_at = now(), verified_at = coalesce(d.verified_at, now())
           from unnest($2::text[], $3::text[]) as f(domain, token)
          where d.tenant_id = $1::uuid and d.domain = f.domain and d.token = f.token
        returning d.domain`,
        [tx.tenantId, found.map((f) => f.domain), found.map((f) => f.token)],
      );
      if (rows.length === 0) throw new NothingFound();
      return { domains: rows.map((r) => r.domain) };
    },
    audit: (result) => result,
    events: (result) => [{ topic: 'sso.domain.verify', payload: result }],
  };
}

/** Thrown inside `unverifyChange` when the domain is not to be unverified: nothing is written. */
export class NothingToUnverify extends Error {}

/**
 * The change for "a verified domain's record is gone for good": `verified_at = null`
 * (`sso.domain.unverify`). The row is judged again inside the change: when the record was found
 * after `foundBefore` meanwhile (a check of an admin), or the domain is gone or unverified, it
 * throws `NothingToUnverify`.
 */
export function unverifyChange(
  actor: Actor,
  domain: string,
  foundBefore: Date,
): Change<{ domain: string }> {
  return {
    actor,
    action: 'sso.domain.unverify',
    object: { kind: 'sso_domain', id: domain },
    authorize: async () => {},
    validate: async () => {},
    apply: async (tx) => {
      const rows = await tx.query(
        `update tenant.sso_domains set verified_at = null
          where tenant_id = $1::uuid and domain = $2 and verified_at is not null
            and coalesce(last_checked_at, verified_at) <= $3::timestamptz
          returning 1`,
        [tx.tenantId, domain, foundBefore.toISOString()],
      );
      if (rows.length === 0) throw new NothingToUnverify();
      return { domain };
    },
    audit: (result) => result,
    events: (result) => [{ topic: 'sso.domain.unverify', payload: result }],
  };
}

/**
 * Sets `last_checked_at` (and `verified_at` when it was null) of the domain found now; false when
 * the row looked up is gone or has another token (nothing is written then).
 */
export async function markFound(db: TenantDb, actor: Actor, found: FoundRecord): Promise<boolean> {
  try {
    await commitChange(db, foundChange(db.tenantId, actor, [found]));
    return true;
  } catch (error) {
    if (error instanceof NothingFound) return false;
    throw error;
  }
}
