// Forgetting a person who asks the company instead of the website (track TWS3, step TWS3S11;
// autobuild/SPEC.md Q45.312): the same as a refusal on the site, for every visitor the outcomes of
// that person's record lead to. `eraseSitePerson` (../erase.ts) runs it before its list.
//
// The locks come in the order of every writer (Q45.301, "Locks"): the outcomes say who the visitors
// are, so they are read without a lock first; then the visitors are locked, in the order of their
// ids, then the outcomes, and read again.
import type { TenantWriteTx } from '@erp/db';
import { newId } from '@erp/db/id';
import { lockOutcomesOf, visitorsOfRecord } from '../outcomes.ts';
import { addConsent, takeBack } from './back.ts';

const SAVEPOINT = 'site_forget_visitors';

type Held = { id: string; site_id: string };

/** The visitors of the record's outcomes who are still there, with their rows and outcomes locked. */
async function lockVisitors(tx: TenantWriteTx, typeId: string, recordId: string): Promise<Held[]> {
  let named = await visitorsOfRecord(tx, typeId, recordId);
  while (named.length > 0) {
    await tx.query(`savepoint ${SAVEPOINT}`);
    const held = await tx.query<Held>(
      `select id::text as id, site_id::text as site_id from tenant.site_visitors
        where tenant_id = $1::uuid and id = any($2::uuid[])
        order by site_visitors.id for update`,
      [tx.tenantId, named],
    );
    await lockOutcomesOf(tx, typeId, recordId, named);
    const now = await visitorsOfRecord(tx, typeId, recordId);
    if (now.every((id) => named.includes(id))) {
      await tx.query(`release savepoint ${SAVEPOINT}`);
      return held.filter(({ id }) => now.includes(id));
    }
    // One more outcome of this record was written between the two readings, by another visitor. He or
    // she cannot be locked behind the others: all of them are let go and taken again in their order.
    await tx.query(`rollback to savepoint ${SAVEPOINT}`);
    await tx.query(`release savepoint ${SAVEPOINT}`);
    named = now;
  }
  return [];
}

/**
 * The first language of each site: of what visitors see, or else of its newest version. The proof
 * wants one, and a request to the company names none.
 */
async function languagesOf(
  tx: TenantWriteTx,
  siteIds: readonly string[],
): Promise<Map<string, string>> {
  const rows = await tx.query<{ id: string; language: string | null }>(
    `select s.id::text as id, (
        select v.doc -> 'languages' ->> 0 from tenant.site_versions v
          left join tenant.site_approvals a
            on a.tenant_id = v.tenant_id and a.version_id = v.id and a.id = s.live_approval_id
         where v.tenant_id = s.tenant_id and v.site_id = s.id
         order by a.id is null, v.number desc limit 1) as language
       from tenant.sites s where s.tenant_id = $1::uuid and s.id = any($2::uuid[])`,
    [tx.tenantId, siteIds],
  );
  return new Map(rows.map(({ id, language }) => [id, language ?? 'en']));
}

/**
 * Takes back everything the visitors behind this record's outcomes had allowed, in the caller's
 * change, whose audit row is the caller's: afterwards there is no such visitor, no visit and no page
 * view of theirs, at whatever site of the company, and of each one new proof, `on_request`. Everything
 * of a visitor goes, also where the same browser had led to another record: that outcome stays, and
 * names the visitor no more. How many visitors were forgotten; none is no error.
 *
 * It locks visitors, so the caller has locked no outcome, no step and no visit before it.
 */
export async function forgetVisitorsOf(
  tx: TenantWriteTx,
  typeId: string,
  recordId: string,
): Promise<number> {
  const visitors = await lockVisitors(tx, typeId, recordId);
  if (visitors.length === 0) return 0;
  const languages = await languagesOf(
    tx,
    visitors.map((visitor) => visitor.site_id),
  );
  const at = new Date();
  let forgotten = 0;
  for (const { id: visitorId, site_id: siteId } of visitors) {
    if (!(await takeBack(tx, { siteId, visitorId, all: true }))) continue;
    await addConsent(tx, {
      id: newId(),
      siteId,
      visitorId,
      at,
      basis: 'on_request',
      statistics: false,
      marketing: false,
      language: languages.get(siteId) ?? 'en',
      country: null,
    });
    forgotten += 1;
  }
  return forgotten;
}
