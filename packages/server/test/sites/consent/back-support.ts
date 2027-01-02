// What the tests of a withdrawal (step TWS3S06) share: a visitor who left a trace wherever one is kept,
// the search for an id in every table of a tenant, and a place to stop a change while it is open.
import { getTenantDb, insertBeacon, type Json } from '@erp/db';
import { newId } from '@erp/db/id';
import { recordSiteOutcome } from '../../../src/sites/index.ts';
import { inChange, type OutcomeRow, outcome, outcomesOf } from '../seams-support.ts';
import type { Online } from '../serve-support.ts';
import { rowsOf } from '../store-support.ts';
import { addVisit, addVisitor } from './support.ts';

export const LANDING = '/offer?utm_source=paper&gclid=Click987';
export const CUT = '/offer?utm_source=paper';

type At = Pick<Online, 't' | 'siteId' | 'versionId' | 'approvalId'>;

export const beaconOf = (at: At, visitorId: string) => ({
  siteId: at.siteId,
  visitorId,
  versionId: at.versionId,
  pageKey: 'home',
  at: new Date(),
  events: ['view'],
  whole: { from: LANDING, ref: 'www.example.test' },
  cut: { from: CUT, ref: 'www.example.test' },
});
export const sendBeacon = (at: At, visitorId: string): Promise<number> =>
  insertBeacon(getTenantDb(at.t.tenantId), [beaconOf(at, visitorId)]);

/** An outcome of this visitor, all of it allowed; a booking has no lead yet. */
export const outcomeFor = (at: At, visitorId: string, kind: 'lead' | 'booking' = 'lead') =>
  outcome(at, {
    kind,
    via: kind === 'lead' ? 'form' : 'booking',
    visitorId,
    landingUrl: LANDING,
    consent: 'granted',
  });

/** A visitor with two visits, a page view that waits, a lead and a booking. */
export async function busyVisitor(at: At, over: Parameters<typeof addVisitor>[2] = {}) {
  const visitor = await addVisitor(at.t, at.siteId, { landing: LANDING, ...over });
  await addVisit(at.t, at.siteId, visitor.id, '2026-12-30T10:00:00Z', LANDING);
  await addVisit(at.t, at.siteId, visitor.id, '2026-12-31T10:00:00Z', null);
  await sendBeacon(at, visitor.id);
  const lead = outcomeFor(at, visitor.id);
  const made = await inChange(at.t, async (tx) => ({
    lead: (await recordSiteOutcome(tx, lead)).id,
    booking: (await recordSiteOutcome(tx, outcomeFor(at, visitor.id, 'booking'))).id,
  }));
  return { ...visitor, ...made, leadOf: { typeId: lead.typeId, recordId: lead.recordId } };
}

/**
 * Where the tenant's rows hold `text`, as `table.column`, sorted: every column of a uuid, a text or
 * JSON, and of lists of them, in every table of the schema `tenant`, as the catalog has them now.
 */
export async function placesOf({ t }: Pick<Online, 't'>, text: string): Promise<string[]> {
  const columns = await rowsOf<{ name: string; col: string; own: boolean }>(
    t,
    `select c.relname as name, a.attname as col,
            exists (select 1 from pg_attribute i where i.attrelid = c.oid
                     and i.attname = 'tenant_id' and not i.attisdropped) as own
       from pg_class c
       join pg_attribute a on a.attrelid = c.oid and a.attnum > 0 and not a.attisdropped
       join pg_type y on y.oid = a.atttypid
      where c.relnamespace = 'tenant'::regnamespace and c.relkind in ('r', 'p')
        and not c.relispartition
        and ltrim(y.typname, '_') in
          ('uuid', 'text', 'varchar', 'bpchar', 'citext', 'name', 'json', 'jsonb')
      order by 1, 2`,
  );
  const tables = new Map<string, { own: boolean; cols: string[] }>();
  for (const { name, col, own } of columns) {
    const table = tables.get(name) ?? { own, cols: [] };
    table.cols.push(col);
    tables.set(name, table);
  }
  const parts = [...tables].map(([name, { own, cols }]) => {
    const looks = cols.map((col) => `bool_or(strpos("${col}"::text, $2) > 0) as "${col}"`);
    const where = own ? 'where tenant_id = $1::uuid' : '';
    return `select '${name}' as name, to_jsonb(x) as has
              from (select ${looks.join(', ')} from tenant."${name}" ${where}) x`;
  });
  if (parts.length < 50) throw new Error('the catalog was not read');
  const found: string[] = [];
  for (let from = 0; from < parts.length; from += 50) {
    const rows = await rowsOf<{ name: string; has: { [col: string]: Json } }>(
      t,
      `select * from (${parts.slice(from, from + 50).join(' union all ')}) y
        where $1::uuid is not null and $2::text is not null`,
      [t.tenantId, text],
    );
    for (const { name, has } of rows) {
      for (const [col, there] of Object.entries(has)) {
        if (there === true) found.push(`${name}.${col}`);
      }
    }
  }
  return found.sort();
}

/** What is left of the visitor beside the proof: nothing, when all was taken back. */
export async function leftOf(at: At, visitorId: string) {
  const places = await placesOf(at, visitorId);
  const outcomes = (await outcomesOf(at.t)).filter(
    (row: OutcomeRow) =>
      row.landing !== null || row.visitor_id !== null || row.consent !== 'denied',
  );
  return { places: places.filter((place) => place !== 'site_consents.visitor_id'), outcomes };
}
export const NOTHING = { places: [], outcomes: [] };

/** Stops the first change that comes by after `arm`, until it is let go. */
export function gate() {
  let armed: { entered: () => void; go: Promise<void> } | null = null;
  return {
    /** For the lines and the changes of a test. */
    async pass(): Promise<void> {
      const here = armed;
      armed = null;
      if (here === null) return;
      here.entered();
      await here.go;
    },
    arm(): { entered: Promise<void>; release: () => void } {
      let entered = (): void => {};
      let release = (): void => {};
      const arrived = new Promise<void>((resolve) => {
        entered = resolve;
      });
      const go = new Promise<void>((resolve) => {
        release = resolve;
      });
      armed = { entered, go };
      return { entered: arrived, release };
    },
  };
}

export const newTicket = (at: At, command = newId(), digest = 'd'.repeat(32)) => ({
  id: newId(),
  command,
  door: 'consent-back',
  digest,
  versionId: at.versionId,
  pageKey: 'home',
  sectionId: 'consent',
});
