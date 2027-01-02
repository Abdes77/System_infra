// One website as staff see it (Q45.1201), read in the tenant's database that the caller opened with
// `staffTenantDb`. What leaves here is the site's own state, codes, times and sums. Never read into
// the answer: who said yes, a visitor, the page somebody came to, and the entry, order or record of
// an outcome. Each statement names the columns it takes, so a new column does not show by itself.
import type { StaffSiteDetail } from '@erp/api-contract-admin';
import { authDb, type TenantDb, type TenantReadTx } from '@erp/db';
import {
  readSite,
  siteBuilder,
  visitsOfSites,
  WAITS_FOR_STAFF,
  YES_HOLDS,
} from '@erp/server/sites';
import { addressesOf, mainAndFree } from './list.ts';

/** The days the sums go back. */
const SUM_DAYS = 30;
/** The most versions that wait in one answer. */
const WAITING_MOST = 50;

const KINDS = ['lead', 'booking', 'sale'] as const;
type Kind = (typeof KINDS)[number];

const iso = (at: Date | string): string => new Date(at).toISOString();

type Facts = {
  live_at: Date | null;
  changed_at: Date;
  yes_at: Date | null;
  yes_purpose: 'go_live' | 'test' | null;
};

/** The times of the site: of its live yes, its last change, and the newest yes with its purpose. */
async function factsOf(tx: TenantReadTx, siteId: string): Promise<Facts | undefined> {
  const [row] = await tx.query<Facts>(
    `select (select l.at from tenant.site_approvals l
              where l.tenant_id = s.tenant_id and l.site_id = s.id
                and l.id = s.live_approval_id) as live_at,
            greatest(s.updated_at, (
              select max(f.at) from tenant.site_flags f
               where f.tenant_id = s.tenant_id and f.site_id = s.id)) as changed_at,
            y.at as yes_at, y.purpose as yes_purpose
       from tenant.sites s
       left join lateral (
         select a.at, a.purpose from tenant.site_approvals a
          where a.tenant_id = s.tenant_id and a.site_id = s.id and a.decision = 'yes'
          order by a.at desc limit 1) y on true
      where s.tenant_id = $1::uuid and s.id = $2::uuid`,
    [tx.tenantId, siteId],
  );
  return row;
}

type WaitingRow = {
  version_id: string;
  number: number;
  created_at: Date;
  agreed: boolean;
  codes: string[];
  flag_id: string;
  flagged_at: Date;
};

/** The versions that wait, with what was found in every flag since staff last cleared them. */
function waitingOf(tx: TenantReadTx, siteId: string): Promise<WaitingRow[]> {
  return tx.query<WaitingRow>(
    `select w.id::text as version_id, w.number, w.created_at, w.agreed, c.codes,
            n.id::text as flag_id, n.at as flagged_at
       from (select v.tenant_id, v.id, v.number, v.created_at,
                    exists (select from tenant.site_approvals a
                             where a.tenant_id = v.tenant_id and a.version_id = v.id
                               and ${YES_HOLDS}) as agreed,
                    (select max(k.at) from tenant.site_approvals k
                      where k.tenant_id = v.tenant_id and k.version_id = v.id
                        and k.decision = 'staff_cleared') as cleared_at
               from tenant.site_versions v
              where v.tenant_id = $1::uuid and v.site_id = $2::uuid and ${WAITS_FOR_STAFF}) w
      cross join lateral (
        select f.id, f.at from tenant.site_flags f
         where f.tenant_id = w.tenant_id and f.version_id = w.id
         order by f.at desc, f.id desc limit 1) n
      cross join lateral (
        select array_agg(distinct x.code order by x.code) as codes
          from tenant.site_flags f cross join unnest(f.codes) as x (code)
         where f.tenant_id = w.tenant_id and f.version_id = w.id
           and (w.cleared_at is null or f.at >= w.cleared_at)) c
      order by w.agreed desc, w.number desc
      limit $3::int`,
    [tx.tenantId, siteId, WAITING_MOST],
  );
}

type SumRow = { kind: Kind; currency: string | null; n: string; minor: string | null };

/**
 * The sums. Each amount may be as large as a safe integer, and the contract refuses an answer with a
 * larger one: without the limit two absurd orders would keep staff from seeing the website at all.
 */
const sumsOf = (tx: TenantReadTx, siteId: string): Promise<SumRow[]> =>
  tx.query<SumRow>(
    `select o.kind, o.currency, count(*)::text as n,
            least(sum(o.amount_minor), $4::bigint)::text as minor
       from tenant.site_outcomes o
      where o.tenant_id = $1::uuid and o.site_id = $2::uuid and o.state = 'counted'
        and o.at > now() - make_interval(days => $3::int)
      group by o.kind, o.currency
      order by o.kind, o.currency`,
    [tx.tenantId, siteId, SUM_DAYS, String(Number.MAX_SAFE_INTEGER)],
  );

const outcomesOf = (rows: readonly SumRow[]): StaffSiteDetail['sums']['outcomes'] =>
  KINDS.map((kind) => {
    const mine = rows.filter((row) => row.kind === kind);
    return {
      kind,
      count: mine.reduce((sum, row) => sum + Number(row.n), 0),
      money: mine.flatMap(({ currency, minor }) =>
        currency === null ? [] : [{ currency, amountMinor: Number(minor) }],
      ),
    };
  });

/** The hours the numbers of a website go back, the one that runs among them. */
const MEASURED_HOURS = 24;

async function measuresOf(tenantId: string, siteId: string): Promise<StaffSiteDetail['measures']> {
  const rows = await authDb('admin').query<{ kind: string; n: string }>(
    `select kind, sum(count)::text as n from platform.site_measures
      where tenant_id = $1::uuid and site_id = $2::uuid
        and hour > date_trunc('hour', now()) - make_interval(hours => $3::int)
      group by kind`,
    [tenantId, siteId, MEASURED_HOURS],
  );
  const of = (kind: string) => Number(rows.find((row) => row.kind === kind)?.n ?? 0);
  return {
    hours: MEASURED_HOURS,
    requests: of('requests'),
    errors: of('errors'),
    slow: of('slow'),
    refused: of('refused'),
    failedEntries: of('failed_entries'),
  };
}

/** The website `siteId` of the tenant `db` is of; `NotFoundError` when the tenant has none of this id. */
export async function readStaffSite(
  db: TenantDb,
  tenantName: string,
  siteId: string,
): Promise<StaffSiteDetail> {
  const { tenantId } = db;
  const site = await readSite(db, siteId);
  const pointed = [site.live, site.previous].flatMap((version) =>
    version === null ? [] : [version.versionId],
  );
  const { facts, waiting, sums, visits, saved } = await db.read(async (tx) => ({
    facts: await factsOf(tx, siteId),
    waiting: await waitingOf(tx, siteId),
    sums: await sumsOf(tx, siteId),
    visits: await visitsOfSites(tx, [siteId], SUM_DAYS),
    saved: await tx.query<{ id: string; created_at: Date }>(
      `select id::text as id, created_at from tenant.site_versions
        where tenant_id = $1::uuid and id = any($2::uuid[])`,
      [tx.tenantId, pointed],
    ),
  }));
  // The rows of a site are deleted with their tenant alone.
  if (!facts) throw new Error('sites: the site went away while it was read');
  const names = await addressesOf([{ tenantId, siteId }]);
  const version = (at: typeof site.live): StaffSiteDetail['live'] => {
    const row = at && saved.find((one) => one.id === at.versionId);
    return at && row ? { number: at.number, createdAt: iso(row.created_at) } : null;
  };
  return {
    tenantId,
    tenantName,
    siteId: site.id,
    ...mainAndFree(names),
    status: site.status,
    stoppedCode: site.stoppedCode,
    // As the list has it (packages/server/src/sites/state-job.ts): `readSite` asks about the newest,
    // the live and the previous version; one that is shown in a test is none of them.
    flagged: site.waitsForStaff || waiting.some((row) => row.agreed),
    liveAt: facts.live_at && iso(facts.live_at),
    changedAt: iso(facts.changed_at),
    name: site.name,
    rev: site.rev,
    addresses: names.map((name) => ({
      hostname: name.hostname,
      kind: name.kind,
      status: name.status,
      requestedAt: iso(name.requestedAt),
      verifiedAt: name.verifiedAt && iso(name.verifiedAt),
      failingSince: name.failingSince && iso(name.failingSince),
    })),
    live: version(site.live),
    previous: version(site.previous),
    lastYes:
      facts.yes_at && facts.yes_purpose
        ? { at: iso(facts.yes_at), purpose: facts.yes_purpose }
        : null,
    waiting: waiting.map((row) => ({
      versionId: row.version_id,
      number: Number(row.number),
      createdAt: iso(row.created_at),
      codes: row.codes,
      flagId: row.flag_id,
      flaggedAt: iso(row.flagged_at),
    })),
    sums: { days: SUM_DAYS, outcomes: outcomesOf(sums), visits: visits.get(siteId) ?? null },
    measures: await measuresOf(tenantId, siteId),
    canBuild: siteBuilder() !== null,
  };
}
