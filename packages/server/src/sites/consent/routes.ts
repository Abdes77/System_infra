// The addresses of the question on visits (track TWS3; autobuild/SPEC.md "Contracts of this track",
// Q45.304, Q45.314, Q45.318): `GET /_s/where` tells the script whether to ask, `GET /_s/c` shows the
// present answer, `POST /_s/c` takes one. None has a feature key: a refusal works wherever the site
// can be seen, also after the feature was switched off; what is new is refused here instead.
//
// The server trusts the visitor's cookie and its row alone. A cookie whose row is gone was taken
// back: whatever comes with it, the answer is the refusal. Where the database could not do what was
// asked, no cookie changes and the page says that it was not done: nothing is called refused that is
// not.
import { getTenantDb, isDbUnavailable, TenantBusyError } from '@erp/db';
import {
  ANSWER_COOKIE,
  ANSWER_SECTION,
  type Answer,
  type DoorAsks,
  readAnswer,
  standing,
  VISITOR_COOKIE,
  writeAnswer,
  YES_DAYS,
} from '@erp/site';
import { serialize } from 'hono/utils/cookie';
import { clientIp } from '../../middleware/client-ip.ts';
import type { SiteAssets } from '../assets.ts';
import {
  askAgain,
  type Confirm,
  DOOR_RULES,
  type DoorDeps,
  type DoorRule,
  DoorUnavailable,
  doorRefusal,
  type FormValues,
  openDoor,
  type Ticket,
  type TicketPlace,
} from '../door/index.ts';
import { kindOf } from '../door/table.ts';
import { notFound, plainAnswer } from '../headers.ts';
import { mayBeShown, visitsOf } from '../pages.ts';
import { TICKET_LIMIT } from '../routes.ts';
import type { LiveSite, SiteRoute } from '../serve.ts';
import { only } from '../visits/message.ts';
import {
  dayOf,
  type GivenAnswer,
  type GivenState,
  giveAnswer,
  refusalOf,
  roomForChange,
  roomForRefusal,
  roomForVisitor,
} from './answers.ts';
import { asksHere, countryHere, refusesBySignal } from './here.ts';
import { type ConsentView, consentPages, languageIn } from './page.ts';
import { holderOf, tokenOf } from './visitors.ts';

const PATH = '/_s/c';
const DAY_SECONDS = 86_400;
const YES_SECONDS = YES_DAYS * DAY_SECONDS;
/** The longest a browser keeps a cookie. */
const REFUSAL_SECONDS = 400 * DAY_SECONDS;

function ruleOf(name: string): DoorRule {
  const rule = DOOR_RULES.find((line) => line.name === name);
  if (rule === undefined) throw new TypeError(`the door has no rule ${name}`);
  return rule;
}
const FIRST = ruleOf('consent');
const BACK = ruleOf('consent-back');
const UNASKED = ruleOf('unasked');

/** What is wished; `unasked` is sent by the script alone, where nobody is asked. */
type Wish = Answer['what'] | 'unasked';

/** The wish of a body, or null when it is none, or not one for this rule. */
function wishOf(body: FormValues, rule: DoorRule): Wish | null {
  const what = only(body, 'what');
  if (rule === UNASKED) return what === 'unasked' ? what : null;
  if (what === 'all' || what === 'none') return what;
  if (what !== 'chosen') return null;
  // Advertising without statistics counts as neither.
  if (only(body, 'stats') !== '1') return 'none';
  return only(body, 'ads') === '1' ? 'all' : 'stats';
}

/**
 * What the answer rests on; a yes by hand wins over the signal of the browser, nothing else does.
 * `told`: the page's script saw the signal, which a browser may set without the header. It counts for
 * such a yes alone: a refusal, and "not asked", are what they are without it.
 */
function basisOf(wish: Wish, signal: boolean, told: boolean): GivenAnswer['basis'] {
  if (wish === 'none') return signal ? 'signal' : 'no';
  if (wish === 'unasked') return signal ? 'signal' : 'not_asked';
  return signal || told ? 'yes_over_signal' : 'yes';
}

/**
 * The database ended the change, for another one or for the time it took: nothing of it was done. Of
 * one that fell silent in the middle (`NO_ANSWER`) nobody knows, and sending it again does no harm.
 */
const ENDED: readonly unknown[] = [
  '40P01',
  '40001',
  '55P03',
  '57014',
  'TRANSACTION_TIMEOUT',
  'NO_ANSWER',
];
export const notDone = (error: unknown): boolean =>
  error instanceof TenantBusyError ||
  isDbUnavailable(error) ||
  ENDED.includes((error as { code?: unknown } | null)?.code);

const json = (value: object, status = 200): Response =>
  Response.json(value, { status, headers: { 'Cache-Control': 'no-store' } });

/** The page's script asks for JSON; a browser that sends a form does not. */
const isScript = (request: Request): boolean =>
  /(?:^|,)\s*application\/json\s*(?:[;,]|$)/i.test(request.headers.get('accept') ?? '');

/** Puts the cookies of an answer on `to`: the visitor's only when it is new, or has to end. */
export function withCookies(to: Response, answer: Answer, token: string | null): Response {
  const no = answer.what === 'none';
  const set = (name: string, value: string, maxAge: number, httpOnly: boolean): void =>
    to.headers.append(
      'Set-Cookie',
      serialize(name, value, { maxAge, path: '/', httpOnly, secure: true, sameSite: 'Lax' }),
    );
  set(ANSWER_COOKIE, writeAnswer(answer), no ? REFUSAL_SECONDS : YES_SECONDS, false);
  if (no) set(VISITOR_COOKIE, '', 0, true);
  else if (token !== null) set(VISITOR_COOKIE, token, YES_SECONDS, true);
  return to;
}

const asksOf = (why: DoorAsks['why'], { ticket, place, body }: Confirm): DoorAsks => ({
  why,
  ticket,
  place,
  body,
});

/**
 * The routes with other files, another door and its clock, other laws than ours, or another number of
 * tries for a change the database ended, for the tests.
 */
export function consentRoutes(
  deps: { assets?: () => SiteAssets; door?: DoorDeps; asks?: typeof asksHere; tries?: number } = {},
): readonly SiteRoute[] {
  const asks = deps.asks ?? asksHere;
  const now = deps.door?.now ?? Date.now;
  const pages = consentPages(now, deps.assets);

  /** Whether a yes may belong there: to a page of a version visitors may see. */
  async function stands(site: LiveSite, place: TicketPlace): Promise<boolean> {
    const { versionId, pageKey, sectionId } = place;
    if (sectionId !== ANSWER_SECTION) return false;
    if (versionId !== site.versionId && !(await mayBeShown(site, versionId))) return false;
    const doc = await pages.docOf(site, versionId);
    return doc?.pages.some(({ key }) => key === pageKey) ?? false;
  }

  /** Stores what was let through, or finds out that there is nothing to store. */
  async function store(
    request: Request,
    site: LiveSite,
    sent: { ticket: Ticket; body: FormValues; suspect: boolean },
    wish: Wish,
    at: Date,
    placed: boolean,
  ): Promise<GivenState | { state: 'stands' } | { state: 'misplaced' }> {
    const { ticket, body, suspect } = sent;
    const basis = basisOf(wish, refusesBySignal(request), only(body, 'signal') === '1');
    const refusal = basis === 'no' || basis === 'signal';
    const visitor = await holderOf(request, site);
    if (visitor !== null && wish === 'unasked' && refusal && visitor.basis === 'yes_over_signal') {
      // Sent by the script alone; who said yes by hand did so over this very signal.
      return { state: 'stands' };
    }
    if (visitor === null && !refusal && tokenOf(request) !== null) {
      // Taken back, perhaps while this yes was on its way.
      return { state: 'given', answer: refusalOf(at), token: null };
    }
    const mayChange = (id: string) => roomForChange(site, id, clientIp(request), deps.door);
    /** Only ends advertising, as the row was a moment ago: that is never counted. */
    const endsAdvertising = visitor?.marketing === true && wish === 'stats';
    // To take something back no page is asked for; a yes belongs to one.
    if (!refusal && !placed && !endsAdvertising) return { state: 'misplaced' };
    let mayAdd = false;
    if (visitor !== null) mayAdd = !refusal && !endsAdvertising && (await mayChange(visitor.id));
    else if (refusal) mayAdd = await roomForRefusal(site, deps.door);
    else if (!suspect) {
      const kind = wish === 'unasked' ? 'unasked' : 'yes';
      mayAdd = await roomForVisitor(site, kind, clientIp(request), deps.door);
    }
    const doc = await pages.docOf(site, site.versionId);
    const input: GivenAnswer = {
      site,
      ticket,
      visitor,
      what: refusal ? 'none' : wish === 'unasked' ? 'all' : wish,
      basis,
      scripted: isScript(request),
      mayAdd,
      ...(refusal || placed ? {} : { unplaced: true as const }),
      language: doc === null ? 'en' : languageIn(doc, only(body, 'language')),
      fresh: only(body, 'fresh') === '1',
      from: only(body, 'from'),
      ref: only(body, 'ref'),
      country: await countryHere(request, site),
      now: at,
    };
    const db = getTenantDb(site.tenantId);
    const given = await giveAnswer(db, input, deps.tries);
    if (given.state === 'reused' && refusal && visitor === null && tokenOf(request) !== null) {
      // Taken back before, perhaps by this very refusal, whose reply was lost: there is nothing to ask.
      return { state: 'given', answer: refusalOf(at), token: null };
    }
    if (given.state !== 'full' || visitor === null || !endsAdvertising) return given;
    // Another tab ended it first, so this one is a change like any other.
    return giveAnswer(db, { ...input, mayAdd: await mayChange(visitor.id) }, deps.tries);
  }

  /** Sends a person back to the page, in the language the answer was given in. */
  async function sentBack(site: LiveSite, language: string | null, said: string) {
    const doc = await pages.docOf(site, site.versionId);
    const next = new URLSearchParams();
    const spoken = doc && languageIn(doc, language);
    if (spoken && spoken !== doc.languages[0]) next.set('language', spoken);
    next.set('said', said);
    const headers = { Location: `${PATH}?${next}`, 'Cache-Control': 'no-store' };
    return new Response(null, { status: 303, headers });
  }

  async function take(request: Request, site: LiveSite): Promise<Response> {
    const script = isScript(request);
    const asked = new URL(request.url).searchParams.getAll('for');
    const automatic = asked.length === 1 && asked[0] === 'unasked';
    // Before the body is read: each rule counts for itself.
    const rule = automatic ? UNASKED : tokenOf(request) === null ? FIRST : BACK;
    let language: string | null = null;

    const show = async (view: ConsentView): Promise<Response> =>
      (await pages.show(request, site, { language, ...view })) ?? notFound(false);
    /** Nothing was stored: a code for the script, for a person the page that says so. */
    const refused = async (status: number, code: string): Promise<Response> =>
      script ? json({ code }, status) : show({ said: 'later', status });
    /** Nothing was stored, and it is not the visitor's fault: the script keeps its ticket. */
    const later = async (silent = false): Promise<Response> =>
      script ? plainAnswer(503) : show({ said: 'later', status: 503, silent });

    try {
      const sent = await openDoor(request, site, rule, deps.door);
      if (!('body' in sent)) {
        if (script) return doorRefusal(sent);
        const page = await show({ said: 'later', status: sent.status });
        // No script reads the header of a page: it is how `measured` knows what was turned away.
        page.headers.set('x-door', sent.code);
        return page;
      }
      language = only(sent.body, 'language');
      const wish = wishOf(sent.body, rule);
      if (wish === null) return await refused(400, 'bad_request');
      if (!sent.ok) {
        if (script) return doorRefusal(sent);
        return await show(automatic ? {} : { asks: asksOf('confirm', sent) });
      }

      const signal = refusesBySignal(request);
      const refusal = wish === 'none' || (wish === 'unasked' && signal);
      let placed = false;
      if (!refusal) {
        if (visitsOf(site) !== 'on') return await refused(403, 'site_presentation_only');
        placed = await stands(site, sent.ticket);
        if (!placed && wish !== 'stats') return await refused(400, 'bad_request');
        if (wish === 'unasked') {
          // Nobody was asked, so nobody takes back the refusal this browser tells of.
          const said = readAnswer(request.headers.get('cookie'));
          if (said?.what === 'none') return json({ do: 'quiet' });
          if (await asks(request, site)) return json({ do: 'ask' }, 409);
        }
      }

      const at = new Date(now());
      const given = await store(request, site, sent, wish, at, placed);
      if (given.state === 'stands') {
        return json({ do: visitsOf(site) === 'on' ? 'track' : 'quiet' });
      }
      if (given.state === 'misplaced') return await refused(400, 'bad_request');
      if (given.state === 'full') return script ? json({ do: 'quiet' }) : await later();
      if (given.state === 'reused') {
        const question = askAgain(site, sent, deps.door);
        return script ? doorRefusal(question) : await show({ asks: asksOf('again', question) });
      }
      const { answer, token } = given;
      if (script) {
        const holds = standing(answer, dayOf(at), signal) === 'track';
        return withCookies(json({ do: holds ? 'track' : 'quiet' }), answer, token);
      }
      // A yes that ended as the refusal was not saved, and the page does not say it was.
      const said = refusal || answer.what !== 'none' ? 'saved' : 'later';
      return withCookies(await sentBack(site, language, said), answer, token);
    } catch (error) {
      const { siteId } = site;
      // Its message names the kind of failure and nothing else.
      if (error instanceof DoorUnavailable) {
        console.error('sites.consent_uncounted', { siteId, error: error.message });
      } else if (notDone(error))
        console.error('sites.consent_undone', { siteId, error: kindOf(error) });
      else throw error;
      return later(true);
    }
  }

  return [
    {
      method: 'GET',
      path: PATH,
      needs: 'live',
      feature: null,
      limit: TICKET_LIMIT,
      async handle(request, site) {
        const asked = new URL(request.url).searchParams;
        const said = (['saved', 'later'] as const).find((word) => word === asked.get('said'));
        const view: ConsentView = { language: asked.get('language'), said };
        return (await pages.show(request, site as LiveSite, view)) ?? notFound(false);
      },
    },
    {
      method: 'POST',
      path: PATH,
      needs: 'live',
      feature: null,
      goesOn: true,
      handle: (request, site) => take(request, site as LiveSite),
    },
    {
      method: 'GET',
      path: '/_s/where',
      needs: 'live',
      feature: null,
      limit: TICKET_LIMIT,
      async handle(request, site) {
        if (visitsOf(site) !== 'on' || refusesBySignal(request)) return json({ do: 'nothing' });
        return json({ do: (await asks(request, site)) ? 'ask' : 'track' });
      },
    },
  ];
}
