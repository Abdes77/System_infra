// How the websites do, as numbers by website and hour (autobuild/SPEC.md Q45.1206, step TWS12S07b):
// requests, errors of ours, slow ones, those the door refused as robots, and entries that failed. The
// alarms of the staff read them (`platform.site_measures`, migration 4568).
//
// `measured(app)` stands around the site app and changes no answer: it hands on the very object the
// app gave, and counts after it. The counts are kept in this process and written by at most one
// statement in 30 seconds, after an answer and never waited for. It is a measure and no record: what
// cannot be written is tried once more with the next write, and then it is lost and the log says how
// many. A process that is ended or frozen takes its last half minute with it.
//
// Nothing here asks the database whose website a host is: a site is counted only when the gate found
// it for this very request or shortly before (`keptSiteHost`), so made-up hosts cost no statement and
// no memory. Numbers only: no path, no address, no host.
import { platformApi, type SiteMeasure, type SiteMeasureKind } from '@erp/db';
import { getPath } from 'hono/utils/url';
import { hostnameOf } from '../middleware/host.ts';
import { keptSiteHost, type SiteRef } from './host.ts';

/** An answer to a GET or HEAD that took longer than this is slow. */
export const SLOW_MS = 1_000;
/** The time between two writes of one process. */
export const MEASURES_EVERY_MS = 30_000;
/** How long a write may take: the door needs the same two connections. */
export const MEASURES_WRITE_MS = 1_500;
/** The most websites one process keeps counts of. */
export const MEASURES_SITES = 2_000;
/** The most rows of one write, which is what the function takes. */
const ROWS_MOST = 500;
/** What one row may count, which is what the function takes. */
const COUNT_MOST = 999_999_999;
/** A count that waited longer is dropped: the function refuses hours of more than a day ago. */
const HOURS_MOST = 23;
const HOUR_MS = 3_600_000;

/** The refusals of the door that speak of a robot, by the header `x-door`. */
const ROBOT = new Set(['refused', 'too_many', 'proof_needed']);
/**
 * Where the door asks people for a sum too: of the answers to the question on visits each one above
 * 5,000 an hour of a website (./door/rules.ts), which the page's script solves by itself. One busy
 * website would else be 1,000 "robots" an hour.
 */
const ASKS_PEOPLE = '/_s/c';
/**
 * What the page's script sends beside every page: no request here. They are many, cheap and nearly never
 * fail, so the share of pages that do would look small with them, and staff would be told later.
 */
const BESIDE_A_PAGE: ReadonlySet<string> = new Set(['/_s/v', '/_s/where']);
/** What the function takes; one row it refuses would take the whole write of every website with it. */
const KINDS: ReadonlySet<string> = new Set<SiteMeasureKind>([
  'requests',
  'errors',
  'slow',
  'refused',
  'failed_entries',
]);
const ID = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/;

/** A count for the hour it is added in. */
export type SiteCount = Omit<SiteMeasure, 'hour'>;

export interface SiteMeasures {
  /** Counts; never throws and never waits. */
  add(counts: readonly SiteCount[]): void;
  /** Starts a write when one is due; resolves when it ended, for the tests. */
  write(): Promise<void>;
  /** How many websites are kept now. */
  sites(): number;
}

export interface MeasuresDeps {
  now?: () => number;
  send?: (rows: readonly SiteMeasure[], limitMs: number) => Promise<unknown>;
  /** Told how many were lost. */
  lost?: (count: number) => void;
}

const sumOf = (rows: Iterable<SiteMeasure>): number => {
  let sum = 0;
  for (const { count } of rows) sum += count;
  return sum;
};

/** The counts of one process. */
export function siteMeasures(deps: MeasuresDeps = {}): SiteMeasures {
  const now = deps.now ?? Date.now;
  const send = deps.send ?? ((rows, limitMs) => platformApi().site_measures_add(rows, limitMs));
  const lost = deps.lost ?? ((count: number) => console.warn('sites.measures.lost', { count }));
  /** By website, then by hour and kind. */
  const kept = new Map<string, Map<string, SiteMeasure>>();
  /** The rows whose write failed once. */
  let again: SiteMeasure[] = [];
  /** Counts of websites there was no room for, told with the next write. */
  let noRoom = 0;
  let writing: Promise<void> | null = null;
  let last = Number.NEGATIVE_INFINITY;

  /** At most `most` rows, the longest kept first; what is too old is dropped. */
  function take(most: number): SiteMeasure[] {
    const oldest = new Date(now() - HOURS_MOST * HOUR_MS).toISOString();
    const taken: SiteMeasure[] = [];
    for (const [site, rows] of kept) {
      for (const [key, row] of rows) {
        if (taken.length >= most) return taken;
        rows.delete(key);
        if (row.hour < oldest) noRoom += row.count;
        else taken.push(row);
      }
      kept.delete(site);
    }
    return taken;
  }

  async function write(): Promise<void> {
    const second = again;
    const first = take(ROWS_MOST - second.length);
    again = [];
    let gone = noRoom;
    noRoom = 0;
    if (second.length + first.length > 0) {
      try {
        await send([...second, ...first], MEASURES_WRITE_MS);
      } catch {
        gone += sumOf(second);
        again = first;
      }
    }
    if (gone > 0) lost(gone);
  }

  const due = (): boolean =>
    writing === null &&
    (kept.size > 0 || again.length > 0 || noRoom > 0) &&
    now() - last >= MEASURES_EVERY_MS;

  const self: SiteMeasures = {
    add(counts) {
      const hour = new Date(Math.floor(now() / HOUR_MS) * HOUR_MS).toISOString();
      for (const { tenantId, siteId, kind, count } of counts) {
        if (!Number.isSafeInteger(count) || count < 1 || !KINDS.has(kind)) continue;
        const site = `${tenantId}/${siteId}`;
        let rows = kept.get(site);
        if (rows === undefined) {
          // Looked at once for a website, not for every request.
          if (!ID.test(String(tenantId)) || !ID.test(String(siteId))) continue;
          if (kept.size >= MEASURES_SITES) {
            noRoom += count;
            continue;
          }
          rows = new Map();
          kept.set(site, rows);
        }
        const key = `${hour}/${kind}`;
        const row = rows.get(key);
        if (row === undefined) {
          rows.set(key, { tenantId, siteId, hour, kind, count: Math.min(count, COUNT_MOST) });
        } else row.count = Math.min(row.count + count, COUNT_MOST);
      }
      if (due()) void self.write();
    },
    write() {
      if (!due()) return writing ?? Promise.resolve();
      last = now();
      writing = write()
        // `lost` is the caller's: an error of it is no error of a website.
        .catch(() => {})
        .finally(() => {
          writing = null;
        });
      return writing;
    },
    sites: () => kept.size,
  };
  return self;
}

let ofProcess: SiteMeasures | undefined;
/** The counts of this process, written with those of its site app. */
const processSiteMeasures = (): SiteMeasures => {
  ofProcess ??= siteMeasures();
  return ofProcess;
};

/** Adds to the numbers of websites from elsewhere than `measured`: an entry that failed, say. */
export const addSiteMeasures = (counts: readonly SiteCount[]): void =>
  processSiteMeasures().add(counts);

/** What one answer counts as. */
function kindsOf(
  request: Request,
  path: string,
  answer: Response | null,
  ms: number,
): SiteMeasureKind[] {
  const kinds: SiteMeasureKind[] = ['requests'];
  if (answer === null || answer.status >= 500) kinds.push('errors');
  // A page alone: how long a sending takes is up to its sender, who may send the body slowly.
  if (ms > SLOW_MS && (request.method === 'GET' || request.method === 'HEAD')) kinds.push('slow');
  const code = answer?.headers.get('x-door') ?? '';
  if (ROBOT.has(code) && !(code === 'proof_needed' && path === ASKS_PEOPLE)) kinds.push('refused');
  return kinds;
}

interface App {
  fetch(request: Request): Response | Promise<Response>;
}

/** The app with its requests counted. Every answer, and every error, is the app's own. */
export function measured(
  app: App,
  deps: {
    measures?: SiteMeasures;
    siteOf?: (hostname: string) => SiteRef | null;
    clock?: () => number;
  } = {},
): App {
  const measures = deps.measures ?? processSiteMeasures();
  const siteOf = deps.siteOf ?? ((hostname) => keptSiteHost(hostname)?.site ?? null);
  const clock = deps.clock ?? (() => performance.now());

  function count(request: Request, answer: Response | null, ms: number): void {
    try {
      const path = getPath(request);
      if (BESIDE_A_PAGE.has(path)) return;
      const site = siteOf(hostnameOf(request));
      if (site === null) return;
      const { tenantId, siteId } = site;
      measures.add(
        kindsOf(request, path, answer, ms).map((kind) => ({ tenantId, siteId, kind, count: 1 })),
      );
    } catch {
      // Counting is nobody's reason to lose an answer.
    }
  }

  return {
    async fetch(request) {
      const started = clock();
      let answer: Response | null = null;
      try {
        answer = await app.fetch(request);
        return answer;
      } finally {
        count(request, answer, clock() - started);
      }
    },
  };
}
