// Page views of websites on their way into `tenant.site_beacons` (track TWS3, autobuild/SPEC.md
// Q45.305; migration 4522): the one statement of `insertBeacon` and the look at what it is given.
// The transaction itself is in write-path.ts, the only file that opens one. They are written without
// an audit row (docs/contracts/tenancy.md 5.1): a page view is a working row that lives at most 25
// hours, and the job that makes visits of them writes one audit row for all it makes.
import { newId } from './id.ts';

/** Where a visit came from: `from` is path and query of the page, `ref` the host it came from. */
export interface BeaconSource {
  from: string | null;
  ref: string | null;
}

/** One message of a page. */
export interface BeaconRow {
  siteId: string;
  visitorId: string;
  versionId: string;
  pageKey: string;
  at: Date;
  /** `view`, `seen:<section>` and so on; whether the page has them is looked at later. */
  events: readonly string[];
  /** The source as it came, stored only for a visitor whose consent to advertising holds. */
  whole: BeaconSource | null;
  /** The source without what needs that consent (a click id). */
  cut: BeaconSource | null;
}

/** The most rows of one call. */
const ROWS_MAX = 500;
/** As the checks of 4522 have them. */
const PAGE_KEY_MAX = 100;
const EVENTS_MAX_BYTES = 4_000;
const FROM_MAX = 2_000;
const HOST_MAX = 253;

/**
 * The rows of $2 whose visitor is there, of the tenant $1 and of the site they name. The visitor's
 * row is locked until the transaction ends, and `marketing` is read from the row as it is once the
 * lock is held: after a wait PostgreSQL evaluates the join and the select list again on the newest
 * row, and a row deleted meanwhile is left out. Several visitors are locked in the order of their
 * ids, as every writer does.
 */
export const INSERT_BEACONS = `insert into tenant.site_beacons
    (tenant_id, id, site_id, visitor_id, version_id, page_key, at, events, source)
  select v.tenant_id, r.id, v.site_id, v.id, r.version_id, r.page_key, r.at, r.events,
      case when v.marketing then coalesce(r.whole, r.cut) else r.cut end
    from jsonb_to_recordset($2::jsonb) as r (id uuid, site_id uuid, visitor_id uuid,
        version_id uuid, page_key text, at timestamptz, events jsonb, whole jsonb, cut jsonb)
    join tenant.site_visitors v
      on v.tenant_id = $1::uuid and v.site_id = r.site_id and v.id = r.visitor_id
   order by v.id
     for share of v
  returning 1 as written`;

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** A refusal names the member and never the value: what a stranger sent stays out of every log. */
const refuse = (what: string, rule: string) => new TypeError(`insertBeacon: ${what} ${rule}`);

function objectOf(value: unknown, what: string): Record<string, unknown> {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    throw refuse(what, 'must be an object');
  }
  return value as Record<string, unknown>;
}

function idOf(value: unknown, what: string): string {
  if (typeof value !== 'string' || !UUID.test(value)) throw refuse(what, 'must be a UUID');
  return value;
}

/** A text PostgreSQL can store: its JSON takes neither a zero character nor half a pair. */
function textOf(value: unknown, what: string): string {
  if (typeof value !== 'string' || value.includes('\0') || /\p{Surrogate}/u.test(value)) {
    throw refuse(what, 'must be a text');
  }
  return value;
}

function timeOf(value: unknown, what: string): string {
  // `getTime` is NaN for an invalid date; beyond four digits of the year PostgreSQL reads no ISO text.
  const year = value instanceof Date ? value.getUTCFullYear() : Number.NaN;
  if (!(year >= 1 && year <= 9999)) throw refuse(what, 'must be a valid Date');
  return (value as Date).toISOString();
}

function eventsOf(value: unknown, what: string): string[] {
  if (!Array.isArray(value)) throw refuse(what, 'must be a list');
  const events = Array.from(value, (event, i) => textOf(event, `${what}[${i}]`));
  // As PostgreSQL writes it, with a blank behind each comma.
  const bytes = Buffer.byteLength(JSON.stringify(events)) + Math.max(events.length - 1, 0);
  if (bytes > EVENTS_MAX_BYTES) throw refuse(what, `must be at most ${EVENTS_MAX_BYTES} bytes`);
  return events;
}

function sourceOf(value: unknown, what: string): BeaconSource | null {
  if (value === null) return null;
  const source = objectOf(value, what);
  const part = (name: 'from' | 'ref', max: number): string | null => {
    if (source[name] === null) return null;
    const text = textOf(source[name], `${what}.${name}`);
    if (text.length > max) throw refuse(`${what}.${name}`, `must be at most ${max} characters`);
    return text;
  };
  return { from: part('from', FROM_MAX), ref: part('ref', HOST_MAX) };
}

/**
 * The second parameter of `INSERT_BEACONS`: the rows as JSON, each with an id of its own. Only the
 * members of `BeaconRow` are taken, whatever else a row carries. A row the table could not hold is a
 * `TypeError`.
 */
export function beaconRowsJson(rows: unknown): string {
  if (!Array.isArray(rows)) throw refuse('the rows', 'must be a list');
  if (rows.length < 1 || rows.length > ROWS_MAX) {
    throw new RangeError(`insertBeacon: give 1 to ${ROWS_MAX} rows`);
  }
  return JSON.stringify(
    Array.from(rows, (given: unknown, i) => {
      const at = `rows[${i}]`;
      const row = objectOf(given, at);
      const pageKey = textOf(row.pageKey, `${at}.pageKey`);
      if (pageKey.length < 1 || pageKey.length > PAGE_KEY_MAX) {
        throw refuse(`${at}.pageKey`, `must have 1 to ${PAGE_KEY_MAX} characters`);
      }
      return {
        id: newId(),
        site_id: idOf(row.siteId, `${at}.siteId`),
        visitor_id: idOf(row.visitorId, `${at}.visitorId`),
        version_id: idOf(row.versionId, `${at}.versionId`),
        page_key: pageKey,
        at: timeOf(row.at, `${at}.at`),
        events: eventsOf(row.events, `${at}.events`),
        whole: sourceOf(row.whole, `${at}.whole`),
        cut: sourceOf(row.cut, `${at}.cut`),
      };
    }),
  );
}
