// What of a visit counts, and the sums of the day it is added to (track TWS3, step TWS3S09;
// autobuild/SPEC.md Q45.306). Decided here and nowhere else: the script and the route are a
// stranger's. `site_visits.counted` is the memory of a visit: with it nothing is added twice,
// whatever is sent how often and in however many changes, and it holds less than its column takes.
//
// A visit belongs to the UTC day it began, everything else to the day it happened.
import type { TenantWriteTx } from '@erp/db';
import { BEACON, type Channel, type SiteEvent } from '@erp/site';
import type { Utm, VisitSource } from './source.ts';

const MINUTE_MS = 60_000;
/** Two messages with at most this between them belong to one visit. */
export const VISIT_GAP_MS = 30 * MINUTE_MS;
/** Of so many minutes a visit knows how many messages came: late ones come within seconds. */
const MINUTES_KEPT = 60;
/** What is counted under when a page has no room for one more link. */
const OTHER = 'other';

/** What a visit has added to the sums already. */
export interface Counted {
  views: number;
  clicks: number;
  /** `<kind> <version> <page> <ref>`, and of an arrival `arrival <click> <campaign>`. */
  once: string[];
  /** `<version> <page>`. */
  pages: string[];
  /** The newest minutes (since 1970) and their messages. */
  minutes: [minute: number, messages: number][];
  /** The time of the message the visit has its source from. */
  sourceAt: number;
}

/** A row of `tenant.site_visits`, without the outcome; times in milliseconds. */
export interface Visit {
  id: string;
  siteId: string;
  visitorId: string;
  startedAt: number;
  endedAt: number;
  pages: number;
  firstPage: string;
  versionId: string;
  landingPage: string | null;
  landing: string | null;
  utm: Utm;
  platform: string | null;
  /** Null until a message says where the visitor came from. */
  channel: Channel | null;
  referrerHost: string | null;
  counted: Counted;
}

/** One message of a page, with what this site has of it. */
export interface Told {
  at: number;
  versionId: string;
  pageKey: string;
  events: readonly SiteEvent[];
  source: VisitSource | null;
  /** The whole address, of a visitor with advertising alone. */
  landing: string | null;
}

/** `counted` as the row has it: `{}` when it is new or was emptied. */
export const countedOf = (stored: Partial<Counted>): Counted => ({
  views: 0,
  clicks: 0,
  once: [],
  pages: [],
  minutes: [],
  sourceAt: 0,
  ...stored,
});

/** The day (UTC) of a time. */
export const dayOf = (at: number): string => new Date(at).toISOString().slice(0, 10);

/** A page of a version of a site on a day. */
export interface PageDay {
  site_id: string;
  day: string;
  version_id: string;
  page_key: string;
}
interface Sum extends PageDay {
  kind: string;
  ref: string;
  n: number;
}
const pageOf = ({ site_id, day, version_id, page_key }: PageDay): string =>
  `${site_id} ${day} ${version_id} ${page_key}`;

const SUM_COLUMNS = `site_id uuid, day date, version_id uuid, page_key text, kind text, ref text,
  n bigint`;
const ADD = `insert into tenant.site_days
    (tenant_id, site_id, day, version_id, page_key, kind, ref, n)
  select $1::uuid, r.site_id, r.day, r.version_id, r.page_key, r.kind, r.ref, r.n
    from jsonb_to_recordset($2::jsonb) as r (${SUM_COLUMNS})
   order by r.site_id, r.day, r.version_id, r.page_key, r.kind, r.ref
  on conflict (tenant_id, site_id, day, version_id, page_key, kind, ref)
  do update set n = site_days.n + excluded.n`;
const MOVE_AWAY = `update tenant.site_days d set n = d.n + r.n
    from jsonb_to_recordset($2::jsonb) as r (${SUM_COLUMNS})
   where d.tenant_id = $1::uuid and d.site_id = r.site_id and d.day = r.day
     and d.version_id = r.version_id and d.page_key = r.page_key and d.kind = r.kind
     and d.ref = r.ref`;
const CLICKED = `select d.site_id::text as site_id, d.day::text as day,
    d.version_id::text as version_id, d.page_key, d.ref
  from jsonb_to_recordset($2::jsonb) as r
    (site_id uuid, day date, version_id uuid, page_key text)
  join tenant.site_days d on d.tenant_id = $1::uuid and d.site_id = r.site_id and d.day = r.day
   and d.version_id = r.version_id and d.page_key = r.page_key and d.kind = 'click'`;

/** What one change adds to the sums. */
export class DaySums {
  readonly #sums = new Map<string, Sum>();

  add(page: PageDay, kind: string, ref: string, by = 1): void {
    const key = `${pageOf(page)} ${kind} ${ref}`;
    const sum = this.#sums.get(key);
    if (sum) sum.n += by;
    else this.#sums.set(key, { ...page, kind, ref, n: by });
  }

  /**
   * Adds them to `tenant.site_days`. A page, version and day has at most `BEACON.refsPerPageDay`
   * refs, and only links can be invented: `othersOf` says how many refs of other kinds a page can
   * have, for which room is kept, so that nobody can push the parts of a page out of the sums.
   */
  async write(tx: TenantWriteTx, othersOf: (page: PageDay) => number): Promise<void> {
    await this.#limitLinks(tx, othersOf);
    const sums = [...this.#sums.values()];
    const more = sums.filter(({ n }) => n > 0);
    const less = sums.filter(({ n }) => n < 0);
    if (more.length > 0) await tx.query(ADD, [tx.tenantId, JSON.stringify(more)]);
    // Rare: a late message made a visit begin earlier. These are `visit` rows, which the fold alone
    // writes, and one fold runs in a company: their order meets nobody else's.
    if (less.length > 0) await tx.query(MOVE_AWAY, [tx.tenantId, JSON.stringify(less)]);
  }

  async #limitLinks(tx: TenantWriteTx, othersOf: (page: PageDay) => number): Promise<void> {
    const clicks = [...this.#sums].filter(([, sum]) => sum.kind === 'click');
    if (clicks.length === 0) return;
    const pages = new Map<string, PageDay>();
    for (const [, { site_id, day, version_id, page_key }] of clicks) {
      const page = { site_id, day, version_id, page_key };
      pages.set(pageOf(page), page);
    }
    const links = new Map([...pages.keys()].map((page) => [page, new Set<string>()]));
    const rows = await tx.query<PageDay & { ref: string } & Record<string, unknown>>(CLICKED, [
      tx.tenantId,
      JSON.stringify([...pages.values()]),
    ]);
    for (const row of rows) if (row.ref !== OTHER) links.get(pageOf(row))?.add(row.ref);
    for (const [key, sum] of clicks) {
      const known = links.get(pageOf(sum)) as Set<string>;
      if (known.has(sum.ref)) continue;
      if (known.size < BEACON.refsPerPageDay - othersOf(sum)) {
        known.add(sum.ref);
      } else {
        this.#sums.delete(key);
        this.add(sum, 'click', OTHER, sum.n);
      }
    }
  }
}

/** The visit a message of this time goes on with: the one before it, else the one just after. */
function visitAt(visits: readonly Visit[], at: number): Visit | undefined {
  const near = visits.filter(
    (v) => at >= v.startedAt - VISIT_GAP_MS && at <= v.endedAt + VISIT_GAP_MS,
  );
  const before = near.filter((v) => v.startedAt <= at);
  return before.length > 0
    ? before.reduce((a, b) => (b.startedAt > a.startedAt ? b : a))
    : near.reduce<Visit | undefined>(
        (a, b) => (a && a.startedAt <= b.startedAt ? a : b),
        undefined,
      );
}

/** Counts a message of this minute; false when the visitor had all of them. */
function inMinute(counted: Counted, at: number): boolean {
  const minute = Math.floor(at / MINUTE_MS);
  const known = counted.minutes.find(([m]) => m === minute);
  if (known) {
    if (known[1] >= BEACON.perMinute) return false;
    known[1] += 1;
    return true;
  }
  counted.minutes = [...counted.minutes, [minute, 1] as [number, number]]
    .sort(([a], [b]) => b - a)
    .slice(0, MINUTES_KEPT);
  return true;
}

/** Whether `entry` is new to the visit, and remembers it; never beyond what one visit can add. */
function firstTime(counted: Counted, entry: string): boolean {
  if (counted.once.length >= BEACON.countedPerVisit || counted.once.includes(entry)) return false;
  counted.once.push(entry);
  return true;
}

/**
 * The list `counted.once` without the marks of click ids, as it must be when advertising is taken
 * back: a mark is made from an identifier that rested on that consent. Campaigns stay, and so does
 * the number of entries, so that a visit adds no more than before.
 */
export const withoutClicks = (once: readonly string[]): string[] =>
  once.map((entry) => entry.replace(/^arrival \S+ /, 'arrival  '));

/**
 * Whether a source is an arrival of its own: the first of the visit, or one with a click id or a
 * campaign this visit has not seen. A page loaded anew tells its source again, and that is none.
 */
function isArrival(visit: Visit, { click, campaign }: VisitSource): boolean {
  if (visit.channel === null) return true;
  const seen = visit.counted.once.filter((e) => e.startsWith('arrival ')).map((e) => e.split(' '));
  if (click !== '') return !seen.some(([, theirs]) => theirs === click);
  return campaign !== '' && !seen.some(([, , theirs]) => theirs === campaign);
}

/**
 * Adds a message to the visits of its visitor: to one of `visits`, or to a new one that is put
 * there. Null when it is above what a visitor may send in a minute: then nothing changed. Else the
 * visit, whether it is new, and how many page views were counted.
 */
export function takeMessage(
  visits: Visit[],
  who: { siteId: string; visitorId: string },
  told: Told,
  sums: DaySums,
  newVisitId: () => string,
): { visit: Visit; fresh: boolean; views: number } | null {
  const { at, versionId, pageKey } = told;
  const pageDay = (time: number, version: string, page: string): PageDay => ({
    site_id: who.siteId,
    day: dayOf(time),
    version_id: version,
    page_key: page,
  });
  const here = pageDay(at, versionId, pageKey);

  const known = visitAt(visits, at);
  if (known && !inMinute(known.counted, at)) return null;
  let visit = known;
  if (visit === undefined) {
    visit = {
      id: newVisitId(),
      ...who,
      startedAt: at,
      endedAt: at,
      pages: 0,
      firstPage: pageKey,
      versionId,
      landingPage: null,
      landing: null,
      utm: {},
      platform: null,
      channel: null,
      referrerHost: null,
      counted: countedOf({}),
    };
    inMinute(visit.counted, at);
    visits.push(visit);
    sums.add(here, 'visit', '');
  } else if (at < visit.startedAt) {
    sums.add(pageDay(visit.startedAt, visit.versionId, visit.firstPage), 'visit', '', -1);
    sums.add(here, 'visit', '');
    Object.assign(visit, { startedAt: at, firstPage: pageKey, versionId });
  }
  visit.endedAt = Math.max(visit.endedAt, at);

  const { counted } = visit;
  const page = `${versionId} ${pageKey}`;
  if (counted.pages.length < BEACON.viewsPerVisit && !counted.pages.includes(page)) {
    counted.pages.push(page);
    visit.pages += 1;
  }

  const { source } = told;
  if (
    source !== null &&
    isArrival(visit, source) &&
    firstTime(counted, `arrival ${source.click} ${source.campaign}`)
  ) {
    sums.add(here, 'arrival', source.channel);
    // The newest stands at the visit; one that comes late is counted alone.
    if (visit.channel === null || at >= counted.sourceAt) {
      counted.sourceAt = at;
      Object.assign(visit, {
        landingPage: source.path,
        landing: told.landing,
        utm: source.utm,
        platform: source.platform,
        channel: source.channel,
        referrerHost: source.host,
      });
    }
  }

  let views = 0;
  for (const { kind, ref } of told.events) {
    if (kind === 'view') {
      if (counted.views >= BEACON.viewsPerVisit) continue;
      counted.views += 1;
      views += 1;
    } else if (kind === 'click') {
      if (counted.clicks >= BEACON.clicksPerVisit) continue;
      counted.clicks += 1;
    } else if (!firstTime(counted, `${kind} ${page} ${ref}`)) continue;
    sums.add(here, kind, ref);
  }
  return { visit, fresh: known === undefined, views };
}
