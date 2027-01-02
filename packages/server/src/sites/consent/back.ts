// Taking back a yes, or what was kept where nobody was asked (track TWS3; autobuild/SPEC.md Q45.309).
// `takeBack` is the one way: it runs in the caller's change and locks the visitor's row before
// anything else. Whoever writes down a trace asks `visitorNow` or `insertBeacon` under the same lock:
// what was written before is there to be cleared, and what comes after finds nobody. It names this
// track's tables alone; every other table clears itself by its line of `onConsentBack`.
//
// What stays is the proof: the rows of `tenant.site_consents`, which keep the id of a visitor who is
// gone and so name nobody any more. The caller adds one of them (`addConsent`) in the same change.
import type { BeaconSource, TenantWriteTx } from '@erp/db';
import { WORDING } from '@erp/site';
import { keyedList } from '../keyed.ts';
import { outcomeLeadsOf } from '../outcomes.ts';
import { consentTakenBack, cutLanding } from '../visitor.ts';
import { withoutClicks } from '../visits/days.ts';
import { type Basis, forgetVisitor } from './visitors.ts';

/** What runs with the leads of a visitor who took something back, whether all or advertising. */
export type OnTakenBack = (
  tx: TenantWriteTx,
  leads: readonly { typeId: string; recordId: string }[],
) => Promise<void>;

const runs = keyedList<OnTakenBack>('onTakenBack');

/** Adds a line; a key given twice is a `TypeError`. The list may be empty: then nothing runs. */
export function onTakenBack(key: string, run: OnTakenBack): void {
  runs.add(key, run);
}

/** The keys of the list, sorted. */
export const backKeys = (): string[] => runs.keys();

const OF_VISITOR = 'tenant_id = $1::uuid and site_id = $2::uuid and visitor_id = $3::uuid';
const THE_VISITOR = 'tenant_id = $1::uuid and site_id = $2::uuid and id = $3::uuid';

/**
 * Cuts the addresses of page views no visit was made of yet. Such a row is never updated
 * (migration 4522), so it is written once more, under its own id.
 */
async function cutBeacons(tx: TenantWriteTx, of: readonly string[]): Promise<void> {
  const rows = await tx.query<{ id: string; source: BeaconSource }>(
    `select id::text as id, source from tenant.site_beacons
      where ${OF_VISITOR} and source is not null order by id for update`,
    [...of],
  );
  const cut = rows.flatMap(({ id, source }) => {
    const from = cutLanding(source.from);
    return from === source.from ? [] : [{ id, source: { ...source, from } }];
  });
  if (cut.length === 0) return;
  await tx.query(
    `with new as (select * from jsonb_to_recordset($4::jsonb) as c(id uuid, source jsonb)),
      old as (
        delete from tenant.site_beacons where ${OF_VISITOR} and id in (select id from new)
        returning *)
     insert into tenant.site_beacons
       (tenant_id, id, site_id, visitor_id, version_id, page_key, at, events, source)
     select o.tenant_id, o.id, o.site_id, o.visitor_id, o.version_id, o.page_key, o.at, o.events,
            new.source
       from old o join new on new.id = o.id`,
    [...of, JSON.stringify(cut)],
  );
}

/**
 * Takes the whole address from the visits, and from what they remember the marks of click ids. A visit
 * keeps its path and its campaign in columns of their own.
 */
async function cutVisits(tx: TenantWriteTx, of: readonly string[]): Promise<void> {
  await tx.query(
    `update tenant.site_visits set landing = null where ${OF_VISITOR} and landing is not null`,
    [...of],
  );
  const rows = await tx.query<{ id: string; once: string[] }>(
    `select id::text as id, counted -> 'once' as once from tenant.site_visits
      where ${OF_VISITOR} and jsonb_typeof(counted -> 'once') = 'array'`,
    [...of],
  );
  const cut = rows.flatMap(({ id, once }) => {
    const kept = withoutClicks(once);
    return kept.some((entry, i) => entry !== once[i]) ? [{ id, once: kept }] : [];
  });
  if (cut.length === 0) return;
  await tx.query(
    `update tenant.site_visits v set counted = jsonb_set(v.counted, '{once}', c.once)
       from jsonb_to_recordset($4::jsonb) as c(id uuid, once jsonb)
      where ${OF_VISITOR} and v.id = c.id`,
    [...of, JSON.stringify(cut)],
  );
}

/**
 * Takes back what a visitor of a site had allowed, in the caller's change. `all`: afterwards there is
 * no visitor, no visit and no page view; otherwise advertising alone ends, and with it every whole
 * address and every mark of a click id. False when the visitor is gone already, which is no error:
 * nothing is changed then.
 */
export async function takeBack(
  tx: TenantWriteTx,
  who: { siteId: string; visitorId: string; all: boolean },
): Promise<boolean> {
  const { siteId, visitorId, all } = who;
  const of = [tx.tenantId, siteId, visitorId];
  const [visitor] = await tx.query<{ landing: string | null }>(
    `select landing from tenant.site_visitors where ${THE_VISITOR} for update`,
    of,
  );
  if (visitor === undefined) return false;
  // Before the list empties what leads to them.
  const leads = await outcomeLeadsOf(tx, { siteId, visitorId });
  await consentTakenBack(tx, { siteId, visitorId, all });
  // A `keyedList` throws when an empty one is run.
  if (backKeys().length > 0) for (const run of runs.inOrder()) await run(tx, leads);
  if (all) {
    await tx.query(`delete from tenant.site_beacons where ${OF_VISITOR}`, of);
    await tx.query(`delete from tenant.site_visits where ${OF_VISITOR}`, of);
    await tx.query(`delete from tenant.site_visitors where ${THE_VISITOR}`, of);
  } else {
    await cutBeacons(tx, of);
    await cutVisits(tx, of);
    await tx.query(
      `update tenant.site_visitors set marketing = false, landing = $4 where ${THE_VISITOR}`,
      [...of, cutLanding(visitor.landing)],
    );
  }
  forgetVisitor({ tenantId: tx.tenantId, siteId }, visitorId);
  return true;
}

/** An answer as it is kept for the proof. */
export interface ConsentProof {
  id: string;
  siteId: string;
  /** Null for a refusal by somebody who was no visitor. */
  visitorId: string | null;
  at: Date;
  basis: Basis | 'no' | 'signal' | 'on_request';
  /** What is allowed from now on. */
  statistics: boolean;
  marketing: boolean;
  language: string;
  country: string | null;
}

/** Adds the proof of an answer, in the change that carries the answer out. */
export async function addConsent(tx: TenantWriteTx, proof: ConsentProof): Promise<void> {
  await tx.query(
    `insert into tenant.site_consents
       (tenant_id, id, site_id, visitor_id, at, basis, statistics, marketing, wording, language,
        country)
     values ($1::uuid, $2::uuid, $3::uuid, $4::uuid, $5, $6, $7, $8, $9, $10, $11)`,
    [
      tx.tenantId,
      proof.id,
      proof.siteId,
      proof.visitorId,
      proof.at,
      proof.basis,
      proof.statistics,
      proof.marketing,
      WORDING,
      proof.language,
      proof.country,
    ],
  );
}

/** How often a change the database ended is run, the first time included. */
export const TRIES = 3;
/** A deadlock and a serialisation failure: nothing of the change was done, and it may run again. */
const CLASHES: readonly unknown[] = ['40P01', '40001'];

/**
 * Runs a change, and again when the database ended it for another one: a net, for every writer takes
 * its locks in one order. The tests of a race give 1, so that a clash is seen.
 */
export async function withTries<T>(run: () => Promise<T>, tries: number): Promise<T> {
  for (let left = tries; ; left -= 1) {
    try {
      return await run();
    } catch (error) {
      if (left <= 1 || !CLASHES.includes((error as { code?: unknown } | null)?.code)) throw error;
    }
  }
}
