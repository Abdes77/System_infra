// What the tests of folding (step TWS3S09) share: a site with a document of known parts, the context
// of a run, page views as the route writes them, and what stands in the tables afterwards.

import { createHash } from 'node:crypto';
import { type Change, commitChange, getTenantDb, insertBeacon, type TenantWriteTx } from '@erp/db';
import { newId } from '@erp/db/id';
import type { TestTenant } from '@erp/db/testing';
import type { JobContext } from '@erp/jobs';
import { canonicalSite, type SiteDoc } from '@erp/site';
import { foldBeacons } from '../../../src/sites/visits/fold.ts';
import { SITES_VISITS_JOB } from '../../../src/sites/visits/jobs.ts';
import { example } from '../serve-support.ts';
import { rowsOf } from '../store-support.ts';
import { siteStatement, tenantSql } from '../support.ts';

export type Tenant = Pick<TestTenant, 'tenantId' | 'target'>;
/** A site, or what of one is needed here. */
export interface At {
  t: Tenant;
  siteId: string;
  versionId: string;
}
export const MINUTE = 60_000;
export const HOUR = 60 * MINUTE;

/** The pages `home` and `about` with the parts `hero`, `offer` and `contact`, `contact` on `home` only. */
export function smallDoc(): SiteDoc {
  const doc = example('consultancy');
  const [page] = doc.pages;
  const [section] = page?.sections ?? [];
  if (!page || !section) throw new Error('no such example');
  const made = (key: string, ids: readonly string[]) => ({
    ...page,
    key,
    path: `/${key}`,
    sections: ids.map((id) => ({ ...section, id })),
  });
  return {
    ...doc,
    pages: [made('home', ['hero', 'offer', 'contact']), made('about', ['hero', 'offer'])],
  };
}

/** Adds a version with this document to the site. */
export async function addVersion(t: Tenant, siteId: string, number = 1): Promise<string> {
  const versionId = newId();
  const doc = smallDoc();
  const sha256 = createHash('sha256').update(canonicalSite(doc), 'utf8').digest('hex');
  await tenantSql(t, 'client', [
    [
      `insert into tenant.site_versions (tenant_id, id, site_id, number, origin, doc, sha256)
       values ($1::uuid, $2::uuid, $3::uuid, $4, 'person', $5::jsonb, $6)`,
      [t.tenantId, versionId, siteId, number, JSON.stringify(doc), sha256],
    ],
  ]);
  return versionId;
}
export async function addSite(t: Tenant): Promise<At> {
  const siteId = newId();
  await tenantSql(t, 'client', [siteStatement(t.tenantId, siteId)]);
  return { t, siteId, versionId: await addVersion(t, siteId) };
}

type Query = TenantWriteTx['query'];
/** The context of one run. `query` stands around every statement of its changes. */
export function context(
  t: Tenant,
  query?: (run: () => Promise<unknown>, text: string) => Promise<unknown>,
): JobContext {
  const db = getTenantDb(t.tenantId);
  const commit = (change: Change<unknown>) =>
    commitChange(
      db,
      query === undefined
        ? change
        : {
            ...change,
            apply: (tx) =>
              change.apply({
                ...tx,
                query: ((text, params) => query(() => tx.query(text, params), text)) as Query,
              }),
          },
    );
  return {
    job: SITES_VISITS_JOB,
    tenantId: t.tenantId,
    attempt: 1,
    lastAttempt: false,
    signal: new AbortController().signal,
    db,
    actor: { userId: null, staffId: null, requestId: `job:${newId()}` },
    idempotencyKey: `${SITES_VISITS_JOB}:${t.tenantId}:test`,
    commit: commit as JobContext['commit'],
  };
}

/** Runs the job until it asks for no further run. */
export async function foldAll(
  t: Tenant,
  options: Parameters<typeof foldBeacons>[1] = {},
): Promise<void> {
  while ((await foldBeacons(context(t), options)) !== undefined);
}

export interface Message {
  visitorId: string;
  at: number;
  events: readonly string[];
  versionId?: string;
  page?: string;
  from?: string | null;
  ref?: string | null;
}
/** Writes messages as the route does. */
export async function tell(site: At, messages: readonly Message[]): Promise<void> {
  const db = getTenantDb(site.t.tenantId);
  for (let i = 0; i < messages.length; i += 500) {
    const rows = messages.slice(i, i + 500).map((m) => {
      const source =
        m.from === undefined && m.ref === undefined
          ? null
          : { from: m.from ?? null, ref: m.ref ?? null };
      return {
        siteId: site.siteId,
        visitorId: m.visitorId,
        versionId: m.versionId ?? site.versionId,
        pageKey: m.page ?? 'home',
        at: new Date(m.at),
        events: m.events,
        whole: source,
        cut: source,
      };
    });
    await insertBeacon(db, rows);
  }
}

export type VisitRow = {
  id: string;
  visitor_id: string;
  started_at: Date;
  ended_at: Date;
  pages: number;
  first_page: string;
  version_id: string;
  landing_page: string | null;
  landing: string | null;
  counted: { once?: string[]; views?: number; clicks?: number; pages?: string[] };
  utm: Record<string, string>;
  platform: string | null;
  channel: string | null;
  referrer_host: string | null;
  outcome: string | null;
};
export const visitsIn = ({ t, siteId }: At): Promise<VisitRow[]> =>
  rowsOf<VisitRow>(
    t,
    `select * from tenant.site_visits where tenant_id = $1::uuid and site_id = $2::uuid
      order by started_at, visitor_id`,
    [t.tenantId, siteId],
  );

/** The sums of a site: `<day> <page> <kind> <ref>` to the number; of another version with its id. */
export async function sumsIn({ t, siteId, versionId }: At): Promise<Record<string, number>> {
  const rows = await rowsOf<{ key: string; n: number }>(
    t,
    `select concat_ws(' ', day, case when version_id <> $3::uuid then version_id end, page_key, kind,
              nullif(ref, '')) as key, n::int as n
       from tenant.site_days where tenant_id = $1::uuid and site_id = $2::uuid and n > 0`,
    [t.tenantId, siteId, versionId],
  );
  return Object.fromEntries(rows.map(({ key, n }) => [key, n]));
}
export const beaconsLeft = async (t: Tenant): Promise<number> =>
  (await rowsOf(t, 'select 1 from tenant.site_beacons where tenant_id = $1::uuid', [t.tenantId]))
    .length;

type Counts = {
  beacons: number;
  visits: number;
  views: number;
  dropped: Record<string, number>;
  strange: number;
};
/** What the audit rows of the job say. */
export async function auditOf(t: Tenant): Promise<Counts[]> {
  const rows = await rowsOf<{ detail: Counts }>(
    t,
    `select detail from (
       select id, detail from tenant.audit_log_v2 where tenant_id = $1::uuid and action = 'site.visits.fold'
       union all
       select id, detail from tenant.audit_log where tenant_id = $1::uuid and action = 'site.visits.fold') a
      order by id`,
    [t.tenantId],
  );
  return rows.map(({ detail }) => detail);
}
