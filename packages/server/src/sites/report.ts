// What answers "Report this site" (autobuild/SPEC.md Q45.1205, step TWS12S07a): `GET /_s/report`
// shows the form, `POST /_s/report` takes it through the door, asks once more without script, and
// stores it for the staff of the platform (`platform.site_reports`, migration 4565). The pages are in
// report-page.tsx.
//
// Which site answers is asked of the tenant's database each time, past the gate's memory: a live site
// always; any other that is not stopped only for a version with a private link that has not run out,
// which the address names (`version=`), never by the token. Everything else is the plain 404,
// whatever was sent. A sending is asked twice: before the door, so that a site that does not answer
// neither waits for a slow body nor counts anything, and after it, since the door may have waited.
// The limit on requests is counted here and not by the route, after the first asking: counted before
// it, the 61st request of a minute would be a 429 at a new or paused site and the 404 where none is.
// Who has used it up is refused without asking, for each asking reads the whole document; so is who
// got the plain 404 as often, with that same 404. Nothing is counted before the database answered, so
// an address asks one time after the other: what it sends at once waits here, and not in the line for
// the few connections that all websites of the process share.
//
// Nothing of the sender is kept: the address is asked of the door's counters alone. An error that
// goes to the reports names neither the text nor the e-mail.
import {
  getTenantDb,
  isDbUnavailable,
  PlatformApiError,
  platformApi,
  TenantBusyError,
} from '@erp/db';
import { newId } from '@erp/db/id';
import { isCleanText, type SiteDoc } from '@erp/site';
import { clientIp } from '../middleware/client-ip.ts';
import { hostingRefusal } from '../middleware/hosting.ts';
import { addressKey, createMemoryRateLimiter } from '../middleware/route-limiter.ts';
import { findPage, pagePath } from './addresses.ts';
import {
  countDoor,
  type DoorDeps,
  type DoorResult,
  type DoorRule,
  DoorUnavailable,
  doorRefusal,
  type FormValues,
  openDoor,
  type Ticket,
  type TicketPlace,
  ticketPlace,
} from './door/index.ts';
import { isFormPost, isFromHost, readForm, type SentForm } from './door/request.ts';
import { lineOf } from './door/rules.ts';
import { senderOf } from './door/sender.ts';
import { notFound, plainAnswer } from './headers.ts';
import { YES_HOLDS } from './holds.ts';
import { HTML_TYPE, mayBeShown, readDoc } from './pages.ts';
import {
  NOTHING,
  REPORT_EMAIL_MAX,
  REPORT_PATH,
  REPORT_REASONS,
  REPORT_SECTION,
  REPORT_TEXT_MAX,
  type ReportErrors,
  type ReportState,
  renderReportPage,
  type Typed,
} from './report-page.tsx';
import type { OpenSite, SiteRoute } from './serve.ts';

/** The most reports stored for one site in an hour: above it nobody is told that one was sent. */
export const REPORTS_PER_HOUR = { window: 3_600, max: 200 } as const;
/** An address counts as a new sender at a site once a day. */
const SENDER_DAY = { window: 86_400, max: 1 } as const;
/**
 * Against floods, of one address to one host as the limit of a route counts (`aroundSite`), but only
 * where the site answers; a person meets the door's ten an hour first.
 */
const REQUESTS = { windowSeconds: 60, max: 60 } as const;
const KEEP_NOT = { 'Cache-Control': 'no-store' };

const UUID = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/;
/** Somebody, an `@`, and a host with a dot; what more is right only a mail would tell. */
const EMAIL = /^[^\s@]+@[^\s@.]+(?:\.[^\s@.]+)+$/u;

/** The version that is reported. */
interface Subject {
  versionId: string;
  doc: SiteDoc;
}

/** The live version, or the version `linked` when a private link to it has not run out; else null. */
async function subjectOf(site: OpenSite, linked: string | null): Promise<Subject | null> {
  if (linked !== null && !UUID.test(linked)) return null;
  const [row] = await getTenantDb(site.tenantId).read((tx) =>
    linked === null
      ? tx.query<{ id: string; doc: SiteDoc }>(
          `select v.id::text as id, v.doc
             from tenant.sites s
             join tenant.site_approvals a
               on a.tenant_id = s.tenant_id and a.site_id = s.id and a.id = s.live_approval_id
             join tenant.site_versions v
               on v.tenant_id = a.tenant_id and v.site_id = a.site_id and v.id = a.version_id
            where s.tenant_id = $1::uuid and s.id = $2::uuid and s.status = 'live'
              and ${YES_HOLDS}`,
          [tx.tenantId, site.siteId],
        )
      : tx.query<{ id: string; doc: SiteDoc }>(
          `select v.id::text as id, v.doc
             from tenant.site_versions v
             join tenant.sites s on s.tenant_id = v.tenant_id and s.id = v.site_id
            where v.tenant_id = $1::uuid and v.site_id = $2::uuid and v.id = $3::uuid
              and s.status <> 'stopped'
              and exists (
                select from tenant.site_previews p
                 where p.tenant_id = v.tenant_id and p.version_id = v.id and p.expires_at > now())`,
          [tx.tenantId, site.siteId, linked],
        ),
  );
  return row ? { versionId: row.id, doc: row.doc } : null;
}

/**
 * Whether the place of a sending is one of this site: the version behind the private link itself, or
 * one that visitors see or saw with a yes that still holds (the site may have a new one since the
 * page was opened); and a page of that version.
 */
async function isOfSite(
  site: OpenSite,
  subject: Subject,
  linked: string | null,
  place: TicketPlace,
): Promise<boolean> {
  if (place.sectionId !== REPORT_SECTION) return false;
  let { doc } = subject;
  if (place.versionId !== subject.versionId) {
    if (linked !== null || !(await mayBeShown(site, place.versionId))) return false;
    const older = await readDoc(site, place.versionId);
    if (older === null) return false;
    doc = older;
  }
  return doc.pages.some(({ key }) => key === place.pageKey);
}

/** What the address says: the private link's version, and the language that was asked for. */
function askedOf(request: Request) {
  const { searchParams } = new URL(request.url);
  return { linked: searchParams.get('version'), lang: searchParams.get('lang') ?? '' };
}

/** The page of the site a request came from, by a `Referer` of the same host; else the front page. */
function cameFrom(request: Request, site: OpenSite, doc: SiteDoc): string {
  const front = (doc.pages.find(({ path }) => path === '/') ?? doc.pages[0])?.key ?? '';
  const referer = request.headers.get('referer');
  if (referer === null) return front;
  try {
    const { hostname, pathname } = new URL(referer);
    if (hostname !== site.host.replace(/:\d+$/, '')) return front;
    return findPage(doc, pathname)?.page.key ?? front;
  } catch {
    return front;
  }
}

/** One page of the report, in the state given. */
function pageOf(
  request: Request,
  site: OpenSite,
  subject: Subject | null,
  state: ReportState,
  opts: { status?: number; place?: TicketPlace | null; headers?: Record<string, string> } = {},
): Response {
  const { linked, lang } = askedOf(request);
  const doc = subject?.doc ?? null;
  const language = doc === null || doc.languages.includes(lang) ? lang : (doc.languages[0] ?? '');
  const own = subject && {
    versionId: subject.versionId,
    pageKey: cameFrom(request, site, subject.doc),
    sectionId: REPORT_SECTION,
  };
  const place = opts.place ?? own;
  const page = doc?.pages.find(({ key }) => key === place?.pageKey);
  const { html, policy } = renderReportPage({
    language,
    host: site.host,
    doc,
    linked,
    place,
    back: doc && page && linked === null ? pagePath(doc.languages, page, language) : null,
    state,
  });
  return new Response(html, {
    status: opts.status ?? 200,
    headers: {
      ...opts.headers,
      'Content-Type': HTML_TYPE,
      'Content-Security-Policy': policy,
      'Cache-Control': 'no-store',
      'X-Robots-Tag': 'noindex, nofollow',
    },
  });
}

/** How often one address may ask; each answer is null while it may. */
interface Limit {
  /** Before the database is asked: what the address gets that had its number of this minute. */
  before(request: Request, site: OpenSite): Response | null;
  /** Counts a request where the site answers. */
  answers(request: Request, site: OpenSite): Response | null;
  /** Counts a request where it does not, which gets the plain 404. */
  missed(request: Request, site: OpenSite): Response;
  /** Runs `work` when all the address asked for before is done, however that ended. */
  inTurn<T>(request: Request, site: OpenSite, work: () => Promise<T>): Promise<T>;
}

function limitOf(now: () => number): Limit {
  const [answered, missed] = [
    createMemoryRateLimiter({ ...REQUESTS, now }),
    createMemoryRateLimiter({ ...REQUESTS, now }),
  ];
  const keyOf = (request: Request, site: OpenSite): string =>
    `${addressKey(clientIp(request) ?? 'none')}|${site.host}`;
  const unless = (hit: { allowed: boolean; retryAfterSeconds: number }): Response | null =>
    hit.allowed ? null : plainAnswer(429, { 'Retry-After': String(hit.retryAfterSeconds) });
  /** The last that asks for each address and host; its entry goes with it. */
  const asking = new Map<string, Promise<unknown>>();
  return {
    before(request, site) {
      const key = keyOf(request, site);
      return unless(answered.peek(key)) ?? (missed.peek(key).allowed ? null : notFound());
    },
    answers: (request, site) => unless(answered.hit(keyOf(request, site))),
    missed(request, site) {
      missed.hit(keyOf(request, site));
      return notFound();
    },
    async inTurn(request, site, work) {
      const key = keyOf(request, site);
      const before = asking.get(key);
      const mine = before === undefined ? work() : before.then(work, work);
      asking.set(key, mine);
      try {
        return await mine;
      } finally {
        if (asking.get(key) === mine) asking.delete(key);
      }
    },
  };
}

/**
 * What `read` finds at the site, or what the address gets instead: its number of this minute is used
 * up, or the site does not answer (`read` gave null).
 */
async function admitted<T>(
  request: Request,
  site: OpenSite,
  limit: Limit | undefined,
  read: () => Promise<T | null>,
): Promise<{ found: T } | { refused: Response }> {
  const ask = async () => {
    const known = limit?.before(request, site);
    if (known) return { refused: known };
    const found = await read();
    if (found === null) return { refused: limit?.missed(request, site) ?? notFound() };
    const over = limit?.answers(request, site);
    return over ? { refused: over } : { found };
  };
  return limit ? limit.inTurn(request, site, ask) : ask();
}

/** The form, for whoever pressed the link. */
async function showReport(request: Request, site: OpenSite, limit?: Limit): Promise<Response> {
  const { linked } = askedOf(request);
  const asked = await admitted(request, site, limit, () => subjectOf(site, linked));
  if ('refused' in asked) return asked.refused;
  return pageOf(request, site, asked.found, { kind: 'form', typed: NOTHING });
}

/**
 * Without what no text may hold (`isCleanText`): control characters and the direction overrides, with
 * which a text can show something else than it says. A mark that only orders Arabic and Latin stays.
 */
const clean = (value: string): string =>
  isCleanText(value)
    ? value
    : value.replace(/[\p{Cc}\p{Cs}\uFFFE\uFFFF\u202A-\u202E\u2066-\u2069]/gu, (sign) =>
        sign === '\n' || sign === '\t' ? sign : '',
      );

function typedOf(body: FormValues): Typed {
  const one = (name: string) => clean((body[name]?.[0] ?? '').replace(/\r\n?/g, '\n'));
  return { reason: one('reason'), text: one('text').trim(), email: one('email').trim() };
}

const isReason = (value: string): value is (typeof REPORT_REASONS)[number] =>
  (REPORT_REASONS as readonly string[]).includes(value);

function errorsOf({ reason, text, email }: Typed): ReportErrors {
  // Characters as the database counts them, not UTF-16 units.
  const length = [...text].length;
  return {
    ...(isReason(reason) ? {} : { reason: 'missing' }),
    ...(length === 0 ? { text: 'missing' } : {}),
    ...(length > REPORT_TEXT_MAX ? { text: 'too_long' } : {}),
    ...(email === '' || (EMAIL.test(email) && [...email].length <= REPORT_EMAIL_MAX)
      ? {}
      : { email: 'bad' }),
  };
}

const codeOf = (error: unknown): string => {
  const code = (error as { code?: unknown } | null)?.code;
  return typeof code === 'string' && /^\w{1,40}$/.test(code) ? code : 'error';
};
/**
 * A statement that ran out of time, a server that ends or has no room, a line that broke (SQLSTATE
 * classes 08, 53, 55 and 57; the driver's own codes). Whether it took effect may be unknown:
 * here that does no harm, for a report is stored once for its command.
 */
const BROKEN = /^(?:08|53|55|57)\w{3}$|^(?:CONNECT|ECONN|ETIMEDOUT|EPIPE)/;

/** The database or the counters do not answer now: nothing is wrong with what was sent. */
const isAway = (error: unknown): boolean =>
  error instanceof DoorUnavailable ||
  error instanceof TenantBusyError ||
  isDbUnavailable(error) ||
  BROKEN.test(codeOf(error)) ||
  hostingRefusal(error) !== null;

/** The script of a page asks for JSON and knows the door's answers; a person without one gets pages. */
const wantsJson = (request: Request): boolean =>
  /\bapplication\/json\b/i.test(request.headers.get('accept') ?? '');

/** Stores the report; false when the site has had its number for this hour. */
async function store(
  request: Request,
  site: OpenSite,
  linked: string | null,
  typed: Typed,
  { ticket, suspect }: { ticket: Ticket; suspect: boolean },
  deps: DoorDeps,
): Promise<boolean> {
  const { tenantId, siteId } = site;
  const of = `${tenantId}:${siteId}`;
  if (!(await countDoor(`report-stored:${of}`, REPORTS_PER_HOUR, deps)).allowed) return false;
  const { address, networks } = senderOf(clientIp(request));
  const sender = networks?.line ?? address;
  // Without any address all senders are one, and nobody is new.
  const newSender =
    address !== 'none' &&
    (await countDoor(`report-sender:${of}:${sender}`, SENDER_DAY, deps)).allowed;
  try {
    await platformApi().site_report_put(tenantId, siteId, {
      id: newId(),
      commandId: ticket.command,
      versionId: ticket.versionId,
      private: linked !== null,
      page: ticket.pageKey,
      reason: typed.reason as (typeof REPORT_REASONS)[number],
      text: typed.text,
      email: typed.email === '' ? null : typed.email,
      suspect,
      newSender,
    });
  } catch (error) {
    if (isAway(error) || error instanceof PlatformApiError) throw error;
    // An error of the database may hold the row in its details.
    throw new Error(`sites: a report was not stored (${codeOf(error)})`);
  }
  return true;
}

/** What the door said, null when it cannot count now; and the form as it was sent, if it may be shown. */
interface Opened {
  result: DoorResult | null;
  sent: SentForm | null;
}

/**
 * Asks the door. Its refusals carry no words and it reads the body, so a second copy gives the
 * person's words back to the page; only those of a form of this site, so that no other page puts
 * words on ours.
 */
async function open(
  request: Request,
  site: OpenSite,
  rule: DoorRule,
  deps: DoorDeps,
): Promise<Opened> {
  const copy = request.clone();
  const drop = (): void => {
    copy.body?.cancel().catch(() => {});
  };
  const { tenantId, siteId, host } = site;
  let result: DoorResult | null = null;
  try {
    result = await openDoor(request, { tenantId, siteId, host }, rule, deps);
  } catch (error) {
    if (!(error instanceof DoorUnavailable)) {
      drop();
      throw error;
    }
  }
  const unread = result?.ok === false && ['bad_request', 'too_large'].includes(result.code);
  if (unread || !isFormPost(copy) || !isFromHost(copy, host)) {
    drop();
    return { result, sent: null };
  }
  const form = await readForm(copy, deps.bodyMs);
  return { result, sent: typeof form === 'string' ? null : form };
}

/** The place a sending belongs to: that of its ticket, else the one its page names. */
function placeOf({ result, sent }: Opened): TicketPlace | null {
  if (result?.ok) return ticketPlace(result.ticket);
  if (result !== null && 'place' in result) return result.place;
  const { version, page, section } = sent?.door ?? { version: [], page: [], section: [] };
  return ticketPlace({ versionId: version[0], pageKey: page[0], sectionId: section[0] });
}

/** Takes one sending: through the door, then the question, then `platform.site_reports`. */
export async function sendReport(
  request: Request,
  site: OpenSite,
  deps: DoorDeps = {},
  limit?: Limit,
): Promise<Response> {
  const rule = lineOf('report', deps);
  if (rule === undefined) throw new TypeError('sendReport: the rule "report" has no line');
  const json = wantsJson(request);
  const { linked } = askedOf(request);
  // Before the door reads or counts anything. A database that is away now is asked again below,
  // where the answer keeps the words.
  const asked = await admitted(request, site, limit, () =>
    subjectOf(site, linked).catch((error: unknown) => {
      if (isAway(error)) return undefined;
      throw error;
    }),
  );
  if ('refused' in asked) return asked.refused;
  const opened = await open(request, site, rule, deps);
  const { result, sent } = opened;
  const place = placeOf(opened);
  const typed = typedOf(sent?.body ?? {});
  const errors = errorsOf(typed);
  const whole = Object.keys(errors).length === 0;
  let subject: Subject | null = null;

  const page = (state: ReportState, status = 200, headers: Record<string, string> = {}): Response =>
    pageOf(request, site, subject, state, { status, place, headers });
  /**
   * Nothing was stored, or nobody knows whether it was: the words stay, and with them the ticket, so
   * that pressing again is the same sending.
   */
  const later = (notice: 'too_many' | 'unavailable'): Response => {
    const many = notice === 'too_many';
    const headers = { 'Retry-After': many ? '3600' : '300' };
    if (json && many) return doorRefusal({ ok: false, status: 429, code: notice });
    // Without `x-door`: the script keeps its ticket and the words.
    if (json)
      return Response.json({ code: notice }, { status: 503, headers: { ...KEEP_NOT, ...headers } });
    const ticket = sent?.door.ticket[0] ?? '';
    return page(
      whole && ticket !== ''
        ? { kind: 'confirm', typed, ticket, notice }
        : { kind: 'form', typed, notice },
      many ? 429 : 503,
      many ? { ...headers, 'x-door': notice } : headers,
    );
  };

  try {
    subject = await subjectOf(site, linked);
    if (subject === null) return notFound();
    // A refusal names no place.
    const named = result !== null && (result.ok || 'place' in result);
    if (named && !(place && (await isOfSite(site, subject, linked, place)))) return notFound();

    if (result === null) return later('unavailable');
    if (!result.ok && !('ticket' in result)) {
      const { code, status } = result;
      if (json) return doorRefusal(result);
      if (code === 'too_many') return later(code);
      if (code === 'door_closed') return later('unavailable');
      const notice = code === 'too_large' ? code : 'refused';
      // No script reads the header of a page: it is how `measured` knows what was turned away.
      const headers = { 'x-door': code };
      const state: ReportState = { kind: 'form', typed: NOTHING, notice };
      return pageOf(request, site, subject, state, { status, headers });
    }
    const step = sent?.body.step?.[0];
    if (!result.ok && step === 'change') return page({ kind: 'form', typed });
    if (!whole) {
      if (!json) return page({ kind: 'form', typed, errors }, 422);
      const fields = Object.keys(errors);
      return Response.json({ code: 'invalid', fields }, { status: 422, headers: KEEP_NOT });
    }
    if (!result.ok) {
      if (json) return doorRefusal(result);
      const notice = result.repeat ? 'repeat' : step === 'send' ? 'again' : null;
      const { ticket } = result;
      return page({ kind: 'confirm', typed, ticket, ...(notice && { notice }) });
    }
    if (!(await store(request, site, linked, typed, result, deps))) return later('too_many');
    return json ? Response.json({ sent: true }, { headers: KEEP_NOT }) : page({ kind: 'thanks' });
  } catch (error) {
    if (error instanceof PlatformApiError && error.code === 'SITE_NOT_FOUND') return notFound();
    if (!isAway(error)) throw error;
    return later('unavailable');
  }
}

/**
 * The two routes of a report, with another door and another clock for the tests. Neither names a
 * `limit`: each counts its own, once the site answered (the head of this file).
 */
export function reportRoutes(
  door: DoorDeps = {},
  now: () => number = Date.now,
): readonly SiteRoute[] {
  const [shown, sent] = [limitOf(now), limitOf(now)];
  return [
    {
      method: 'GET',
      path: REPORT_PATH,
      needs: 'open',
      feature: null,
      handle: (request, site) => showReport(request, site, shown),
    },
    {
      method: 'POST',
      path: REPORT_PATH,
      needs: 'open',
      feature: null,
      // A site that is only looked at can be reported too.
      goesOn: true,
      handle: (request, site) => sendReport(request, site, door, sent),
    },
  ];
}

/** The routes of every website's "Report this site". */
export const REPORT_ROUTES: readonly SiteRoute[] = reportRoutes();
