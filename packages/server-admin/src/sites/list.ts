// The list of every tenant's websites (Q45.1201): from `platform.site_states`, the copy the jobs of
// packages/server/src/sites/state-job.ts keep, with the names of `platform.site_domains`. It reads
// platform tables only, opens no tenant database and so leaves no row of access.
import type { StaffSite, StaffSiteStatus } from '@erp/api-contract-admin';
import { authDb } from '@erp/db';
import { MICRO_TIME, microTimeExists } from '../keyset.ts';

/** How many websites a page holds. */
export const SITES_PAGE = 50;

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

// ---------- the cursor ----------

/** The place of a row in the list. The tenant is part of it: two tenants may have a site of one id. */
export interface SitesCursor {
  /** `changed_at`, to the microsecond. */
  at: string;
  siteId: string;
  tenantId: string;
}

export const encodeSitesCursor = ({ at, siteId, tenantId }: SitesCursor): string =>
  Buffer.from(JSON.stringify([at, siteId, tenantId]), 'utf8').toString('base64url');

/** The cursor in `text`; null when this list did not write it. */
export function decodeSitesCursor(text: string): SitesCursor | null {
  try {
    const parts: unknown = JSON.parse(Buffer.from(text, 'base64url').toString('utf8'));
    if (!Array.isArray(parts) || parts.length !== 3) return null;
    const [at, siteId, tenantId] = parts as unknown[];
    if (typeof at !== 'string' || !MICRO_TIME.test(at) || !microTimeExists(at)) return null;
    if (typeof siteId !== 'string' || !UUID.test(siteId)) return null;
    if (typeof tenantId !== 'string' || !UUID.test(tenantId)) return null;
    return { at, siteId, tenantId };
  } catch {
    return null;
  }
}

// ---------- the addresses ----------

export interface SiteAddress {
  tenantId: string;
  siteId: string;
  hostname: string;
  kind: 'subdomain' | 'custom';
  status: 'pending' | 'active';
  requestedAt: Date;
  verifiedAt: Date | null;
  failingSince: Date | null;
}

/** The names of these websites, the oldest first. */
export async function addressesOf(
  sites: readonly { tenantId: string; siteId: string }[],
): Promise<SiteAddress[]> {
  if (sites.length === 0) return [];
  return authDb('admin').query<SiteAddress & Record<string, unknown>>(
    `select d.tenant_id::text as "tenantId", d.site_id::text as "siteId", d.hostname, d.kind, d.status,
            d.requested_at as "requestedAt", d.verified_at as "verifiedAt",
            d.failing_since as "failingSince"
       from unnest($1::uuid[], $2::uuid[]) as k (tenant_id, site_id)
       join platform.site_domains d on d.tenant_id = k.tenant_id and d.site_id = k.site_id
      order by d.requested_at, d.hostname`,
    [sites.map((s) => s.tenantId), sites.map((s) => s.siteId)],
  );
}

/**
 * Where a website is found, from its names with the oldest first: its free address, and where
 * visitors are led, which is the active own name that was verified first, as `platform_api.site_host`
 * has it. Whether the company's plan still serves own names is not asked here.
 */
export function mainAndFree(
  names: readonly SiteAddress[],
): Pick<StaffSite, 'mainAddress' | 'freeAddress'> {
  const freeAddress = names.find((name) => name.kind === 'subdomain')?.hostname ?? null;
  const [own] = names
    .filter((name) => name.kind === 'custom' && name.status === 'active')
    .sort((a, b) => Number(a.verifiedAt) - Number(b.verifiedAt));
  return { mainAddress: own?.hostname ?? freeAddress, freeAddress };
}

// ---------- the list ----------

export interface SitesFilter {
  tenantId?: string | undefined;
  status?: StaffSiteStatus | undefined;
  flagged?: boolean | undefined;
  /** A whole hostname, normalised. */
  address?: string | undefined;
}

/**
 * The statement of one page, with one row more than it holds. The page is cut on an index of
 * migration 4566 and only then given the names of its tenants.
 */
export function sitesPageQuery(
  filter: SitesFilter,
  cursor: SitesCursor | null,
): { text: string; params: unknown[] } {
  const where: string[] = [];
  const params: unknown[] = [];
  const param = (value: unknown): string => {
    params.push(value);
    return `$${params.length}`;
  };
  if (filter.tenantId !== undefined) where.push(`s.tenant_id = ${param(filter.tenantId)}::uuid`);
  if (filter.status !== undefined) where.push(`s.status = ${param(filter.status)}`);
  // Written out and no parameter: only so the planner knows that the partial index holds them all.
  if (filter.flagged !== undefined) where.push(filter.flagged ? 's.flagged' : 'not s.flagged');
  if (filter.address !== undefined) {
    where.push(`(s.tenant_id, s.site_id) = (
      select d.tenant_id, d.site_id from platform.site_domains d
       where d.hostname = ${param(filter.address)})`);
  }
  if (cursor) {
    const at = param(cursor.at);
    // The first condition alone lets the index begin at the place; the second is the place itself.
    where.push(`s.changed_at <= ${at}::timestamptz`);
    where.push(`(s.changed_at < ${at}::timestamptz
      or (s.site_id, s.tenant_id) > (${param(cursor.siteId)}::uuid, ${param(cursor.tenantId)}::uuid))`);
  }
  const text = `select p.tenant_id::text as tenant_id, t.name as tenant_name, p.site_id::text as site_id,
       p.status, p.stopped_code, p.flagged, p.live_at, p.changed_at,
       to_char(p.changed_at at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"') as place
  from (select s.tenant_id, s.site_id, s.status, s.stopped_code, s.flagged, s.live_at, s.changed_at
          from platform.site_states s
         ${where.length > 0 ? `where ${where.join(' and ')}` : ''}
         order by s.changed_at desc, s.site_id, s.tenant_id
         limit ${param(SITES_PAGE + 1)}) p
  join platform.tenants t on t.id = p.tenant_id
 order by p.changed_at desc, p.site_id, p.tenant_id`;
  return { text, params };
}

type PageRow = {
  tenant_id: string;
  tenant_name: string;
  site_id: string;
  status: StaffSiteStatus;
  stopped_code: string | null;
  flagged: boolean;
  live_at: Date | null;
  changed_at: Date;
  place: string;
};

/** One page of the websites, the newest change first. */
export async function listStaffSites(
  filter: SitesFilter,
  cursor: SitesCursor | null,
): Promise<{ sites: StaffSite[]; nextCursor: string | null }> {
  const { text, params } = sitesPageQuery(filter, cursor);
  const found = await authDb('admin').query<PageRow>(text, params);
  const rows = found.slice(0, SITES_PAGE);
  const names = await addressesOf(
    rows.map((row) => ({ tenantId: row.tenant_id, siteId: row.site_id })),
  );
  const sites = rows.map(
    (row): StaffSite => ({
      tenantId: row.tenant_id,
      tenantName: row.tenant_name,
      siteId: row.site_id,
      ...mainAndFree(names.filter((n) => n.tenantId === row.tenant_id && n.siteId === row.site_id)),
      status: row.status,
      stoppedCode: row.stopped_code,
      flagged: row.flagged,
      liveAt: row.live_at?.toISOString() ?? null,
      changedAt: row.changed_at.toISOString(),
    }),
  );
  const last = rows.at(-1);
  const nextCursor =
    last && found.length > SITES_PAGE
      ? encodeSitesCursor({ at: last.place, siteId: last.site_id, tenantId: last.tenant_id })
      : null;
  return { sites, nextCursor };
}
