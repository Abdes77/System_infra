// KWS11 (./kws11.mjs): the websites of a lane, in the real app, and what PostgreSQL says of them.
// Every count reads the tables itself, with names from the catalog, as the owner of the tables or,
// for the audit log and the events, as `erp_admin`; nothing here asks the product what it kept.
import { createHash } from 'node:crypto';
import type { SqlRunner, TestTenant } from '../../../packages/db/src/index.ts';
import { closeConnections, purgeTenant, withConn } from '../../../packages/db/src/testing.ts';
import { createSiteApp } from '../../../packages/server/src/sites/app.ts';
import { ASKS, NOT_ASKED } from '../../../packages/server/src/sites/consent/laws.ts';
import { consentRoutes } from '../../../packages/server/src/sites/consent/routes.ts';
import { registerSites } from '../../../packages/server/src/sites/register.ts';
import { siteRoutes } from '../../../packages/server/src/sites/routes.ts';
import { visitRoutes } from '../../../packages/server/src/sites/visits/route.ts';
import { keepingSite } from '../../../packages/server/test/sites/consent/answers-support.ts';
import {
  chooseDirect,
  removeDirectChoices,
} from '../../../packages/server/test/sites/consent/support.ts';
import {
  example,
  madeAssets,
  onlineSite,
  ownName,
  SITES,
} from '../../../packages/server/test/sites/serve-support.ts';
import {
  nameSite,
  removeSiteNames,
  setFeatures,
} from '../../../packages/server/test/sites/support.ts';
import { AUDIT_ALL, OUTBOX_ALL } from '../lib.mjs';
import { type App, serverNow } from './kws11-browser.ts';
import type { Countries, HostKey } from './kws11-plan.ts';
import type { Tally } from './kws11-tally.ts';

export const COUNTRIES: Countries = { asks: Object.keys(ASKS), free: Object.keys(NOT_ASKED) };
/** The pages a visitor opens, of the example `consultancy`. */
export const PATHS = ['/', '/services', '/contact', '/team'] as const;

export interface Site {
  t: TestTenant;
  siteId: string;
  versionId: string;
  /** As the product takes one. */
  ref: { tenantId: string; siteId: string; host: string };
}
export interface Lane {
  sites: Readonly<Record<HostKey, Site>>;
  tenantIds: readonly [string, string];
  /** As the owner of the tables, whom no row security holds back. */
  owner: SqlRunner;
  admin: SqlRunner;
  /** The visitors of visits that are over. */
  known: Set<string>;
}

/**
 * The app as apps/site puts it together, with the built script and the clock of whoever asks. What
 * the database ended for another change is not run again, so that a deadlock is seen.
 */
export function newApp(script: string): App {
  const assets = madeAssets(script);
  const door = { now: serverNow };
  return createSiteApp({
    routes: [
      ...siteRoutes({ assets: () => assets, door, now: serverNow }),
      ...consentRoutes({ assets: () => assets, door, tries: 1 }),
      ...visitRoutes({ now: serverNow }),
    ],
    assets,
    now: serverNow,
    reportError: (error) => {
      console.error('kws11: the app failed:', error);
    },
  });
}

/**
 * Two companies with five websites, all of which keep visits: the first site of both has the very
 * same id, and so has the one on a domain of its own.
 */
export async function openLane<T>(work: (lane: Lane) => Promise<T>): Promise<T> {
  // The free addresses of the sites that are made here lie below it.
  process.env.SITES_DOMAIN = SITES;
  registerSites();
  const made: TestTenant[] = [];
  try {
    const doc = example('consultancy');
    const a1 = await keepingSite();
    made.push(a1.t);
    const a2 = await onlineSite(doc, { t: a1.t });
    const a3 = await onlineSite(doc, { t: a1.t });
    const b1 = await onlineSite(doc, { siteId: a1.siteId });
    made.push(b1.t);
    const b3 = await onlineSite(doc, { t: b1.t, siteId: a3.siteId });
    await setFeatures(b1.t.tenantId, { 'sites.tracking': true });
    await chooseDirect(b1.t.tenantId, true);
    const own = await nameSite(a1.t.tenantId, a3.siteId, ownName(), 'custom');
    const direct = await nameSite(b1.t.tenantId, b3.siteId, ownName(), 'custom');
    const at = ({ t, siteId, versionId, host }: typeof a1, name = host): Site => ({
      t,
      siteId,
      versionId,
      ref: { tenantId: t.tenantId, siteId, host: name },
    });
    const sites = {
      a1: at(a1),
      a2: at(a2),
      'a-own': at(a3, own),
      b1: at(b1),
      'b-direct': at(b3, direct),
    };
    return await withConn('migrator', 'tenant', (owner) =>
      withConn('admin', 'tenant', (admin) =>
        work({
          sites,
          tenantIds: [a1.t.tenantId, b1.t.tenantId],
          owner,
          admin,
          known: new Set(),
        }),
      ),
    );
  } finally {
    for (const { tenantId } of made) await purgeTenant(tenantId);
  }
}
/** Takes away what the lanes put into the database of the platform; ends every connection. */
export async function closeWorld(): Promise<void> {
  await removeSiteNames();
  await removeDirectChoices();
  await closeConnections();
}

// ---------- what the database holds ----------

const asTenant = (conn: SqlRunner, tenantId: string) =>
  conn.query(`select set_config('app.tenant_id', $1, false)`, [tenantId]);

export const hashOf = (token: string): string => createHash('sha256').update(token).digest('hex');

export type VisitorRow = {
  id: string;
  tenant_id: string;
  site_id: string;
  token_hash: string;
  basis: string;
  marketing: boolean;
  landing: string | null;
};
/** The visitors of the lane that were not there when this visit began. */
export async function newVisitors({ owner, tenantIds, known }: Lane): Promise<VisitorRow[]> {
  const found: VisitorRow[] = [];
  for (const tenantId of tenantIds) {
    await asTenant(owner, tenantId);
    const rows = await owner.query<VisitorRow>(
      `select id::text as id, tenant_id::text as tenant_id, site_id::text as site_id, token_hash,
              basis, marketing, landing
         from tenant.site_visitors where tenant_id = $1::uuid`,
      [tenantId],
    );
    found.push(...rows.filter(({ id }) => !known.has(id)));
  }
  return found;
}

/** How many page views wait at a site, or at every one of the lane, of whomever. */
export async function beaconsAt({ owner, tenantIds }: Lane, site?: Site): Promise<number> {
  let sum = 0;
  for (const tenantId of site ? [site.t.tenantId] : tenantIds) {
    await asTenant(owner, tenantId);
    const [row] = await owner.query<{ n: number }>(
      `select count(*)::int as n from tenant.site_beacons
        where tenant_id = $1::uuid and ($2::uuid is null or site_id = $2::uuid)`,
      [tenantId, site?.siteId ?? null],
    );
    sum += row?.n ?? 0;
  }
  return sum;
}

/** The views in the visits of this visitor, and those that wait. */
export async function viewsOf({ owner }: Lane, site: Site, visitorId: string): Promise<number> {
  await asTenant(owner, site.t.tenantId);
  const [row] = await owner.query<{ n: number }>(
    `select ((select count(*) from tenant.site_beacons
               where tenant_id = $1::uuid and visitor_id = $2::uuid and events ? 'view')
           + (select coalesce(sum((counted ->> 'views')::int), 0) from tenant.site_visits
               where tenant_id = $1::uuid and visitor_id = $2::uuid))::int as n`,
    [site.t.tenantId, visitorId],
  );
  return row?.n ?? 0;
}

interface Table {
  name: string;
  own: boolean;
  cols: string[];
}
let tables: Promise<Table[]> | undefined;
/** Every table of the schema `tenant` with its columns of a uuid, a text or JSON, and lists of them. */
async function readTables(owner: SqlRunner): Promise<Table[]> {
  const rows = await owner.query<{ name: string; col: string; own: boolean }>(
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
  const found = new Map<string, Table>();
  for (const { name, col, own } of rows) {
    const table = found.get(name) ?? { name, own, cols: [] };
    table.cols.push(col);
    found.set(name, table);
  }
  for (const name of [
    'site_visitors',
    'site_visits',
    'site_beacons',
    'site_outcomes',
    'site_steps',
  ]) {
    if (!found.has(name)) throw new Error(`the catalog has no table ${name}`);
  }
  if (!found.has('command_log') || found.size < 50) throw new Error('the catalog was not read');
  return [...found.values()];
}

export interface Place {
  /** `table.column`. */
  at: string;
  text: string;
}
/** Where the rows of the tenant hold one of the texts: every column of every table. */
export async function placesOf(
  { owner }: Pick<Lane, 'owner'>,
  tenantId: string,
  texts: readonly string[],
): Promise<Place[]> {
  tables ??= readTables(owner);
  const all = await tables;
  await asTenant(owner, tenantId);
  const found: Place[] = [];
  const list = texts.map((_text, i) => `$${i + 2}::text`);
  for (let from = 0; from < all.length; from += 60) {
    const parts = all.slice(from, from + 60).map(({ name, own, cols }) => {
      const row = cols.map((col) => `x."${col}"::text`).join(', ');
      const where = own ? 'x.tenant_id = $1::uuid and ' : '';
      // First the rows, then the column: nearly every table has none.
      return `select '${name}' as name, to_jsonb(x) as row from tenant."${name}" x
        where ${where}concat_ws(' ', ${row}) like any (array[${list.join(', ')}])`;
    });
    const rows = await owner.query<{ name: string; row: Record<string, unknown> }>(
      `select * from (${parts.join(' union all ')}) y where $1::uuid is not null`,
      [tenantId, ...texts.map((text) => `%${text}%`)],
    );
    for (const { name, row } of rows) {
      for (const [col, value] of Object.entries(row)) {
        const said = JSON.stringify(value) ?? '';
        for (const text of texts)
          if (said.includes(text)) found.push({ at: `${name}.${col}`, text });
      }
    }
  }
  return found;
}

export type OutcomeRow = { consent: string; visitor_id: string | null; landing: string | null };
export async function outcomeOf(
  { owner }: Pick<Lane, 'owner'>,
  tenantId: string,
  sourceId: string,
): Promise<OutcomeRow | undefined> {
  await asTenant(owner, tenantId);
  const [row] = await owner.query<OutcomeRow>(
    `select consent, visitor_id::text as visitor_id, landing from tenant.site_outcomes
      where tenant_id = $1::uuid and source_id = $2::uuid`,
    [tenantId, sourceId],
  );
  return row;
}
/** Whether there is a proof that somebody took everything back. */
export async function refusalProven(
  { owner }: Pick<Lane, 'owner'>,
  site: Site,
  visitorId: string,
): Promise<boolean> {
  await asTenant(owner, site.t.tenantId);
  const rows = await owner.query(
    `select 1 as proof from tenant.site_consents
      where tenant_id = $1::uuid and site_id = $2::uuid and visitor_id = $3::uuid
        and basis in ('no', 'signal', 'on_request') and not statistics and not marketing`,
    [site.t.tenantId, site.siteId, visitorId],
  );
  return rows.length > 0;
}
/** What each visit of somebody led to. */
export async function outcomesOfVisits(
  { owner }: Pick<Lane, 'owner'>,
  site: Site,
  visitorId: string,
): Promise<(string | null)[]> {
  await asTenant(owner, site.t.tenantId);
  const rows = await owner.query<{ outcome: string | null }>(
    `select outcome from tenant.site_visits
      where tenant_id = $1::uuid and site_id = $2::uuid and visitor_id = $3::uuid`,
    [site.t.tenantId, site.siteId, visitorId],
  );
  return rows.map(({ outcome }) => outcome);
}
export async function stepVisitors(
  { owner }: Pick<Lane, 'owner'>,
  tenantId: string,
  subjectId: string,
): Promise<{ visitor: string | null; visit: string | null }[]> {
  await asTenant(owner, tenantId);
  return owner.query<{ visitor: string | null; visit: string | null }>(
    `select visitor_id::text as visitor, visit_id::text as visit from tenant.site_steps
      where tenant_id = $1::uuid and subject_id = $2::uuid`,
    [tenantId, subjectId],
  );
}

// ---------- the logs ----------

const UUID = /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/gi;
const COMMANDS = 'the log of commands';
/** What of this track may stand in a log: numbers, ids, and words of ours. */
const CODE = /^(?:[a-z][a-z0-9_]{0,40}|[0-9a-f-]{36})$/;
const codesOnly = (value: unknown): boolean => {
  if (typeof value === 'string') return CODE.test(value);
  if (typeof value === 'object' && value !== null) return Object.values(value).every(codesOnly);
  return true;
};

/**
 * Reads the audit log and the events of the lane as `erp_admin`, and the log of commands: nowhere
 * may there be a visitor, whether gone or not, a token, its hash, or anything the browser sent.
 */
export async function readLogs(lane: Lane, tally: Tally, marks: RegExp): Promise<void> {
  const { owner, admin, tenantIds } = lane;
  for (const tenantId of tenantIds) {
    const visitors = new Set(lane.known);
    await asTenant(owner, tenantId);
    // Also those of whom only the proof is left.
    const proofs = await owner.query<{ id: string | null; basis: string }>(
      `select distinct visitor_id::text as id, basis from tenant.site_consents
        where tenant_id = $1::uuid`,
      [tenantId],
    );
    for (const { id } of proofs) if (id !== null) visitors.add(id);
    await asTenant(admin, tenantId);
    const logs: [string, { row: Record<string, unknown> }[]][] = [
      [
        'the audit log',
        await admin.query(
          `select to_jsonb(a) as row from ${AUDIT_ALL} a where a.tenant_id = $1::uuid`,
          [tenantId],
        ),
      ],
      [
        'the events',
        await admin.query(
          `select to_jsonb(o) as row from ${OUTBOX_ALL} o where o.tenant_id = $1::uuid`,
          [tenantId],
        ),
      ],
      [
        COMMANDS,
        await owner.query(
          `select to_jsonb(l) as row from tenant.command_log l where l.tenant_id = $1::uuid`,
          [tenantId],
        ),
      ],
    ];
    for (const [name, rows] of logs) {
      // Only an answer of a browser claims a ticket: what a company asks for is no command.
      const some =
        name === COMMANDS ? proofs.some(({ basis }) => basis !== 'on_request') : proofs.length > 0;
      if (rows.length === 0 && some) throw new Error(`nothing was read of ${name}`);
      tally.saw('logRows', rows.length);
      for (const { row } of rows) {
        const text = JSON.stringify(row);
        const what = String(row.action ?? row.topic);
        if ((text.match(UUID) ?? []).some((id) => visitors.has(id.toLowerCase()))) {
          tally.miss('logs', `a visitor in ${name}, ${what}`);
        } else if (marks.test(text)) {
          tally.miss('logs', `what the browser sent in ${name}, ${what}`);
        } else if (!codesOnly(row.detail ?? row.payload ?? null)) {
          tally.miss('logs', `more than ids and codes in ${name}, ${what}`);
        }
      }
    }
  }
}
