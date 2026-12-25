// The local half of Q41.1504: is a speaker no kinder than Meta, and does the wire speak to it as its
// fixtures say? TADF2S05b replaces it by TADR's shared check where that does as much. A rule may be added
// here, none taken away.
//
// What it cannot see: a `findByMarker` or `findAccounts` that no longer compares the marker, because the
// speaker says only what a fixture's answer holds (TADF2S12 has a world with other objects); and whose a
// changed object is, because `lookOf` names the same owner for every id (TADF2S13).
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { isDeepStrictEqual } from 'node:util';
import type {
  WireAnswer,
  WireContext,
  WireError,
  WireRequest,
  WireResponse,
} from '@erp/ads-wire-meta';
import { type AnyOperation, type WireFixture, wireFixtures } from './fixtures.ts';
import type { Heard, Json, Look, Money, Said, Speaker } from './speaker.ts';

type Members = Readonly<Record<string, Json>>;

/** One thing that a request cannot tell, and what is heard of the input instead. */
export interface HeardAs {
  reason: string;
  heard(input: Members, ctx: WireContext): Members;
}
export type AllHeardAs = Readonly<Record<string, readonly HeardAs[]>>;

interface Bid {
  strategy: string;
  targetMinor: number | null;
  maxClickMinor: number | null;
}
interface Named {
  id: string;
  label: string;
}
const listIn = (input: Members, member: string) => input[member] as readonly Members[];
const targetingIn = (input: Members) => input.targeting as Members;
/** Meta's own unit, in our minor units; written a second time, so that the speaker is not its own judge. */
const unitOf = ({ currency, currencyDigits }: WireContext) =>
  ['CRC', 'JPY', 'TWD'].includes(currency) ? 10 ** currencyDigits : 10 ** (currencyDigits - 2);
const roundedDown = (minor: number, ctx: WireContext) => minor - (minor % unitOf(ctx));

const SALES: HeardAs = {
  reason: 'sales need a dataset of Meta, so they are asked for as visits are',
  heard: (input) => (input.goal === 'sales' ? { ...input, goal: 'visits' } : input),
};
const RATIO: HeardAs = {
  reason: 'Meta does not take the ratio of a picture or a video',
  heard(input) {
    const bare = (member: string) => listIn(input, member).map(({ ratio: _ratio, ...one }) => one);
    return { ...input, images: bare('images'), videos: bare('videos') };
  },
};
const FORM_LINK: HeardAs = {
  reason: 'an ad with a form has a link that Meta fixes; ours is lost',
  heard: (input) => (input.leadFormId === null ? input : { ...input, finalUrl: 'https://fb.me/' }),
};
/** Only the one amount that belongs to the strategy: a wire that sends the other one must show. */
const amountOf = ({ strategy, targetMinor, maxClickMinor }: Bid) =>
  strategy === 'target_cost' ? targetMinor : maxClickMinor;

// Results (Q41.1513): what of them leaves, and in which form, written a second time.

type Result = Readonly<Record<string, Json>>;
const sha256 = (text: string) => createHash('sha256').update(text).digest('hex');
const isoSecond = (time: string) => new Date(Math.floor(Date.parse(time) / 1000) * 1000);
/** Trimmed and lower case. */
function emailHash(email: Json | undefined): string | null {
  const address = typeof email === 'string' ? email.trim().toLowerCase() : '';
  return /^[^\s@]+@[^\s@]+$/.test(address) ? sha256(address) : null;
}
/** The digits with the country code; without `+` nobody knows the country. */
function phoneHash(phone: Json | undefined): string | null {
  const text = typeof phone === 'string' ? phone.trim() : '';
  const digits = text.replace(/\D/g, '');
  return text.startsWith('+') && digits.length >= 7 && digits.length <= 15 ? sha256(digits) : null;
}
/** Meta's click id, completed to `fbc` with the time of the result. */
function clickIdsSent({ clickIds, at }: Result): Json {
  const { fbclid } = (clickIds ?? {}) as { fbclid?: string };
  if (fbclid === undefined) return {};
  return { fbclid: fbclid.startsWith('fb.') ? fbclid : `fb.1.${Date.parse(String(at))}.${fbclid}` };
}
/** Meta takes 7 days; the wire keeps an hour from that. */
const MOST_AGE = (7 * 24 - 1) * 3_600_000;
const CURRENCIES = ['EUR', 'JPY', 'USD'];
/** A result the wire refuses by itself: it is not in the request. */
function isSentResult(result: Result, now: string): boolean {
  const { at, kind, consent, platformLeadId, valueMinor, currency } = result;
  const age = Date.parse(now) - Date.parse(String(at));
  if (!(age >= 0 && age < MOST_AGE)) return false;
  if (consent !== 'granted' && consent !== 'unknown') return false;
  if (platformLeadId === null && kind === 'lost') return false;
  if (platformLeadId !== null && !/^[1-9]\d{14,16}$/.test(String(platformLeadId))) return false;
  if (valueMinor !== null && !(Number.isInteger(valueMinor) && Number(valueMinor) >= 0))
    return false;
  if (!CURRENCIES.includes(String(currency)) && (currency !== null || valueMinor)) return false;
  return (
    platformLeadId !== null ||
    Object.keys(clickIdsSent(result) as object).length > 0 ||
    emailHash(result.email) !== null ||
    phoneHash(result.phone) !== null
  );
}
const eachResult = (input: Members, change: (result: Result) => Result): Members => ({
  ...input,
  results: listIn(input, 'results').map(change),
});
/** The first second of a day in a zone. The offset is taken a day before and a day after, and the earlier
 *  of the two instants that lies in the day counts: the clock can change between midnight here and in UTC. */
export function dayBegins(day: string, timeZone: string): number {
  const asUtc = Date.parse(`${day}T00:00:00Z`);
  const text = new Intl.DateTimeFormat('sv-SE', {
    timeZone,
    dateStyle: 'short',
    timeStyle: 'medium',
  });
  const local = (instant: number) => text.format(instant).replace(' ', 'T');
  const begins = [-DAY, DAY]
    .map((far) => asUtc - (Date.parse(`${local(asUtc + far)}Z`) - (asUtc + far)))
    .filter((instant) => local(instant).startsWith(day));
  if (begins.length === 0) throw new Error(`${day} does not begin in ${timeZone}`);
  return Math.min(...begins);
}
const DAY = 24 * 3_600_000;

/** A write to the apps of a Page: `seen` itself stands in unheard.json, because the request holds only
 *  the fields of the reading, not whose it is or when it was made. Written a second time here. */
const fieldsSent = (reason: string, sent: (seen: readonly string[]) => string[]): HeardAs => ({
  reason,
  heard(input) {
    const { fields } = input.seen as unknown as { fields: readonly string[] };
    return { ...input, fields: sent(fields) };
  },
});

/** Applied one after the other. Each must be needed by a fixture; a whole member that a line leaves out
 *  must not stand in the request. */
export const HEARD_AS: AllHeardAs = {
  createCampaign: [
    SALES,
    {
      reason: 'calls run under the objective for leads; the ad set asks for calls',
      heard: (input) => (input.goal === 'calls' ? { ...input, goal: 'leads' } : input),
    },
    {
      reason: 'most clicks and most conversions are one strategy, without a cap',
      heard(input) {
        const bid = input.bid as unknown as Bid;
        if (bid.strategy !== 'max_conversions') return input;
        return { ...input, bid: { ...bid, strategy: 'max_clicks' } };
      },
    },
    {
      // That there is an amount is heard: the strategy with a cap has no member for it, not null.
      reason: 'the amount of a bid stands on the ad set',
      heard(input) {
        const bid = Object.entries(input.bid as Members);
        const told = bid.filter(([, value]) => typeof value !== 'number');
        return { ...input, bid: Object.fromEntries(told) };
      },
    },
    {
      reason: 'whom it is shown to stands on the ad set; a category names its countries alone',
      heard({ targeting, ...input }, { timeZone }) {
        if ((input.categories as readonly Json[]).length === 0) return input;
        const { places } = targeting as { places: readonly Members[] };
        const countries = places.map((one) =>
          // A point on the map names no country, so that of the zone is sent.
          one.kind === 'radius' ? COUNTRY_OF_ZONE[timeZone] : String(one.id).split(':')[1],
        );
        const named = [...new Set(countries)].map((one) => ({
          kind: 'platform',
          id: `country:${one}`,
        }));
        return { ...input, targeting: { places: named } };
      },
    },
  ],
  createAdGroup: [
    SALES,
    {
      reason: 'the strategy stands on the campaign, and one field holds either amount',
      heard: (input) => ({
        ...input,
        bid: { maxClickMinor: amountOf(input.bid as unknown as Bid) },
      }),
    },
    {
      reason: 'places and interests are sent without their labels',
      heard(input) {
        const bare = (list: Json | undefined) =>
          (list as readonly Members[]).map(({ label: _label, ...one }) => one);
        const { places, excludedPlaces, targets, ...rest } = targetingIn(input);
        const targeting = {
          ...rest,
          places: bare(places),
          excludedPlaces: bare(excludedPlaces),
          targets: bare(targets),
        };
        return { ...input, targeting };
      },
    },
    {
      reason: 'the key of a region or a city does not name its country',
      heard(input) {
        const targeting = targetingIn(input);
        const places = (targeting.places as unknown as readonly Named[]).map((one) =>
          one.id ? { ...one, id: one.id.replace(/^(region|city):[A-Z]{2}:/, '$1:') } : one,
        );
        return { ...input, targeting: { ...targeting, places: places as unknown as Json } };
      },
    },
    {
      reason: 'no limit by language is sent when one has no number, as when there is none',
      heard(input) {
        const { languages, ...targeting } = targetingIn(input);
        const list = languages as readonly string[];
        const sent = list.length > 0 && list.every((one) => NUMBERED.includes(one));
        return sent ? input : { ...input, targeting };
      },
    },
  ],
  createAd: [
    RATIO,
    FORM_LINK,
    {
      reason: 'Meta takes few buttons with a form; for any other the wire sends LEARN_MORE',
      heard(input) {
        const taken = ['get_quote', 'learn_more', 'sign_up'].includes(String(input.callToAction));
        return input.leadFormId === null || taken
          ? input
          : { ...input, callToAction: 'learn_more' };
      },
    },
  ],
  createAdOnInstagram: [RATIO, FORM_LINK],
  'manager.createAccount': [
    {
      reason:
        'the credit line of our business has no name in the request, an invoice group has one',
      heard({ billingId, ...input }) {
        const named = billingId === null || String(billingId).startsWith('group:');
        return named ? { ...input, billingId: billingId as Json } : input;
      },
    },
  ],
  setBudget: [
    {
      reason: 'an amount is rounded down to the unit of Meta',
      heard: (input, ctx) => ({
        ...input,
        dailyMinor: roundedDown(input.dailyMinor as number, ctx),
      }),
    },
  ],
  setBid: [
    {
      // On a campaign the same member stands for `max_conversions` too; no fixture has that, so no line.
      reason: 'an ad set takes the amount alone; its strategy stands on the campaign',
      heard(input) {
        const maxClickMinor = amountOf(input.bid as unknown as Bid);
        if (maxClickMinor === null) return input;
        return { ...input, bid: { strategy: 'max_clicks', targetMinor: null, maxClickMinor } };
      },
    },
    {
      reason: 'an amount is rounded down to the unit of Meta',
      heard(input, ctx) {
        const { maxClickMinor, ...bid } = input.bid as unknown as Bid;
        const most = maxClickMinor === null ? null : roundedDown(maxClickMinor, ctx);
        return { ...input, bid: { ...bid, maxClickMinor: most } };
      },
    },
  ],
  subscribeLeads: [
    fieldsSent('every field that was read is sent, and leads once', (seen) =>
      seen.includes('leadgen') ? [...seen] : [...seen, 'leadgen'],
    ),
  ],
  removeLeadField: [
    fieldsSent('every field that was read is sent but leads', (seen) =>
      seen.filter((field) => field !== 'leadgen'),
    ),
  ],
  setAccountCap: [
    {
      reason: 'only the sum is sent: what is spent and what may be spent from now on',
      heard: ({ moreMinor, spentMinor }) => ({
        moreMinor: (moreMinor as number) + (spentMinor as number),
        spentMinor: 0,
      }),
    },
    {
      reason: 'an amount is rounded down to the unit of Meta',
      heard: (input, ctx) => ({
        ...input,
        moreMinor: roundedDown(input.moreMinor as number, ctx),
      }),
    },
    {
      reason: '0 would mean no limit at all, so the smallest unit is sent',
      heard: (input, ctx) => (input.moreMinor === 0 ? { ...input, moreMinor: unitOf(ctx) } : input),
    },
  ],
  listLeads: [
    {
      reason: 'the filter takes whole seconds, and a day begins when it does in the zone',
      heard(input, { timeZone }) {
        const from = String(input.from);
        const at = /^\d{4}-\d\d-\d\d$/.test(from)
          ? new Date(dayBegins(from, timeZone))
          : isoSecond(from);
        return { ...input, from: at.toISOString() };
      },
    },
  ],
  sendResults: [
    {
      reason: 'a result that Meta would refuse is not sent, so it spoils no other',
      heard: (input, { now }) => ({
        ...input,
        results: listIn(input, 'results').filter((one) => isSentResult(one as Result, now)),
      }),
    },
    {
      reason: 'consent is judged before and never sent',
      heard: (input) => eachResult(input, ({ consent: _consent, ...result }) => result),
    },
    {
      reason: 'e-mail and phone leave as hashes; what cannot be one does not leave',
      heard: (input) =>
        eachResult(input, (result) => ({
          ...result,
          email: emailHash(result.email),
          phone: phoneHash(result.phone),
        })),
    },
    {
      reason: 'a value leaves only with a customer won, and 0 is none',
      heard: (input) =>
        eachResult(input, (result) =>
          result.kind === 'won' && result.valueMinor
            ? result
            : { ...result, valueMinor: null, currency: null },
        ),
    },
    {
      reason: 'of the click ids only that of Meta is sent, as `fbc`',
      heard: (input) =>
        eachResult(input, (result) => ({ ...result, clickIds: clickIdsSent(result) })),
    },
  ],
  uploadImage: [
    {
      reason: 'the name of a file needs an ending, so the wire adds the one of its kind',
      heard({ name, ...input }) {
        const endings = input.mime === 'image/png' ? /\.png$/i : /\.jpe?g$/i;
        const added = input.mime === 'image/png' ? '.png' : '.jpg';
        return { ...input, name: endings.test(String(name)) ? String(name) : `${name}${added}` };
      },
    },
  ],
};
const COUNTRY_OF_ZONE: Readonly<Record<string, string>> = { 'America/Toronto': 'CA' };
/** The languages of the fixtures that have a number on a page of Meta. */
const NUMBERED: readonly string[] = ['de', 'en-US'];

/** The ids a new object must name, in order: what it is made below, then the Page. An id that merely
 *  stands somewhere in the input is not enough: an ad for the Page "1001" would run for nobody's Page. */
const NAMED_IDS: Readonly<
  Record<string, (input: Members, ctx: WireContext) => readonly (Json | undefined)[]>
> = {
  createAdGroup: ({ campaignId, goal }, { identityId }) =>
    goal === 'leads' || goal === 'calls' ? [campaignId, identityId] : [campaignId],
  createAd: ({ adGroupId }, { identityId }) => [adGroupId, identityId],
  createAdOnInstagram: ({ adGroupId }, { identityId }) => [adGroupId, identityId],
  'manager.requestIdentity': ({ identityId }) => [identityId],
  readPageInstagram: ({ pageId }) => [pageId],
  createPageInstagram: ({ pageId }) => [pageId],
  listLeadForms: (_input, { identityId }) => [identityId],
  createLeadForm: (_input, { identityId }) => [identityId],
  subscribeLeads: (_input, { identityId }) => [identityId],
  removeLeadField: ({ identityId }) => [identityId],
  readPageFields: ({ identityId }) => [identityId],
  listLeads: ({ formId }) => [formId],
  getLead: ({ id }) => [id],
  sendResults: ({ conversionId }) => [conversionId],
};

/** Members the wire takes and never sends, by `<operation>` or `<operation>/<fixture file>`. */
export type Unheard = Readonly<Record<string, readonly string[]>>;
export const UNHEARD = JSON.parse(
  readFileSync(new URL('./unheard.json', import.meta.url), 'utf8'),
) as Unheard;

export interface CheckedAgainst {
  unheard?: Unheard;
  heardAs?: AllHeardAs;
}

/** What a fixture's context says about its account, for a speaker that must look it up. */
export function lookOf(ctx: WireContext): Look {
  const { accountId, currency, currencyDigits: digits, timeZone } = ctx;
  const money: Money = { accountId, currency, digits, timeZone };
  return {
    account: (id) => (id === accountId ? money : null),
    owner: () => money,
    pageOf: () => ctx.identityId,
    clientPages: () => ({ granted: [], asked: [] }),
  };
}

/** `count` ids that no fixture has. */
const others = (count: number) => Array.from({ length: count }, (_, n) => String(880_000 + n));

/** The look of one fixture: `identityState` names no Page, so what is true of it must stand here. */
function lookFor({ operation, ctx, input, value }: WireFixture): Look {
  const look = lookOf(ctx);
  if (operation !== 'manager.identityState') return look;
  const { state } = (value ?? {}) as { state?: string };
  const page = String(input.identityId);
  const pages = {
    granted: state === 'granted' ? [...others(1), page] : [],
    asked: state === 'pending' ? [...others(1), page] : [],
  };
  return { ...look, clientPages: () => pages };
}

/** What no answer fixture of an operation shows, though a fault could hide there. */
interface Probe {
  reason: string;
  /** The fixture whose context and input are used. */
  file: string;
  look?: Partial<Look>;
  value: Json;
  /** What the wire must read: the same value, or an error of its own. */
  error?: string;
  /** Recorded elsewhere: bodies that also show the form of this answer. */
  forms?: () => unknown[];
}
const recordedBy = (operation: string) =>
  wireFixtures.filter((one) => one.operation === operation && one.kind === 'answer').map(bodyOf);
const page = (...items: Json[]): Json => ({ items, nextCursor: null });

const LISTED = {
  ...{ accountId: '1001', managerId: '2001', name: 'Example Roofing [a1b2c3d4e5f6]' },
  ...{ currency: 'USD', timeZone: 'America/New_York', usable: true, payable: true },
  cap: { amountMinor: 50_000, spentMinor: 12_345 },
};
const usDollars = (accountId: string): Money => ({
  ...{ accountId, currency: 'USD', digits: 2, timeZone: 'America/New_York' },
});
const OBJECT = {
  ...{ kind: 'ad_group', id: '5001', parentId: '4001', name: 'Spring [k3x9m2p7q4wd]' },
  ...{ status: 'active', review: 'approved', reviewReasons: [], sharedBudgetId: null },
  ...{ dailyMinor: null, lifetimeMinor: null, endDay: null, finalUrl: null },
};
const CAMPAIGN = { ...OBJECT, kind: 'campaign', id: '4001', parentId: null };
const AD = { ...OBJECT, kind: 'ad', id: '6001', parentId: '5001' };
const SEEN = {
  ...{ identityId: '3001', appId: '7001', at: '2026-12-22T12:00:00.000Z', known: true },
};
const oneByOne = () =>
  recordedBy('listObjects').flatMap((body) => (body as { data: unknown[] }).data);
/** What `getObject` answers in the place of the fixture's ad set. */
const budgetRead = (reason: string, amounts: Members): Probe => ({
  ...{ reason, file: 'getObject/answer.json', value: { ...OBJECT, ...amounts } },
  forms: oneByOne,
});

const PROBES: Readonly<Record<string, readonly Probe[]>> = {
  listAccounts: [
    {
      reason: 'an account with a limit, and one we may only look at',
      file: 'listAccounts/answer-last.json',
      value: page(LISTED, { ...LISTED, usable: false }),
    },
  ],
  listObjects: [
    {
      reason: 'an ad with a video has its link in another place',
      file: 'listObjects/answer-ad.json',
      look: { isVideo: () => true },
      value: page({ ...AD, finalUrl: 'https://example.com/l/summer' }),
    },
  ],
  getObject: [
    budgetRead('a daily budget', { dailyMinor: 2500 }),
    budgetRead('a budget for the whole time', { lifetimeMinor: 90_000 }),
  ],
  findByMarker: [
    {
      reason: 'campaigns with a budget',
      file: 'findByMarker/answer.json',
      value: page(
        { ...CAMPAIGN, dailyMinor: 2500 },
        { ...CAMPAIGN, id: '4004', lifetimeMinor: 90_000 },
      ),
      forms: () => recordedBy('listObjects'),
    },
  ],
  uploadVideo: [
    {
      reason: 'the other name of the id',
      file: 'uploadVideo/answer-video-id.json',
      value: { id: '8002' },
    },
  ],
  readPageFields: [
    ...(['page', 'app'] as const).map((as) => ({
      reason: `leads and other fields under the id of the ${as}`,
      file: 'readPageFields/answer.json',
      look: { subscribedAs: () => as },
      value: { ...SEEN, fields: ['messages', 'leadgen'] },
    })),
    ...(['app', 'other_apps', 'no_app'] as const).map((as) => ({
      reason: `no fields, said as ${as}`,
      file: 'readPageFields/answer-none.json',
      look: { subscribedAs: () => as },
      value: { ...SEEN, fields: [] },
    })),
  ],
  'manager.findAccounts': [
    {
      reason: 'an account of our business with a limit',
      file: 'findAccounts/answer-all.json',
      look: { account: usDollars },
      value: page(LISTED),
    },
  ],
  'manager.identityState': [
    {
      reason: 'the Page stands behind the first 100, so that the list goes on without it',
      file: 'identityState/error-truncated.json',
      look: { clientPages: () => ({ granted: [...others(100), '3001'], asked: [] }) },
      value: { state: 'granted' },
      error: 'list_truncated',
    },
  ],
};

const short = (value: unknown) => (JSON.stringify(value) ?? 'nothing').slice(0, 200);
const wordsOf = (error: unknown) => (error instanceof Error ? error.message : String(error));

/** As JSON, with bytes in the form the fixtures write them. */
const asJson = (value: unknown): Json =>
  JSON.parse(
    JSON.stringify(value, (_key, part) =>
      part instanceof Uint8Array ? { $bytes: Buffer.from(part).toString('base64') } : part,
    ),
  );

/** Every text and number in a value, as text. */
function leavesOf(value: unknown): string[] {
  if (value === null || value === undefined) return [];
  if (typeof value === 'object') return Object.values(value).flatMap(leavesOf);
  return [String(value)];
}

function parsed(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    return undefined;
  }
}
const textOf = (body: string | Uint8Array | undefined) =>
  typeof body === 'string' ? body : new TextDecoder().decode(body);

/** Every whole value a request holds: parts of the path, of the query, of the headers, of the body. */
function valuesIn({ url, headers, body }: WireRequest): Set<string> {
  const { pathname, searchParams } = new URL(url);
  const query = [...searchParams.values()];
  return new Set([
    ...pathname.split('/'),
    ...query,
    ...query.flatMap((text) => leavesOf(parsed(text))),
    ...Object.values(headers),
    ...leavesOf(parsed(textOf(body))),
  ]);
}

function recordedRequest({ request }: WireFixture): WireRequest | null {
  if (!request) return null;
  const { body, ...rest } = request;
  const bytes = body instanceof Uint8Array || typeof body === 'string' || body === undefined;
  // `{"$int": "<digits>"}` is how a fixture writes a bare number too long for JavaScript.
  const written = bytes
    ? (body as string | Uint8Array | undefined)
    : JSON.stringify(body).replace(/\{"\$int":"(\d+)"\}/g, '$1');
  return { ...rest, ...(written === undefined ? {} : { body: written }) } as WireRequest;
}

// The form of an answer

interface Form {
  types: Set<string>;
  /** The member names of each object that stands at this place. */
  objects: Set<string>[];
}
function typeOf(value: unknown): string {
  if (value === null) return 'null';
  if (Array.isArray(value)) return 'list';
  // Only an id is a number that JavaScript cannot hold. Meta's pages have ids as numeric text; one
  // fixture sends them bare, to show that no digit is lost.
  if (typeof value === 'number' && Math.abs(value) > Number.MAX_SAFE_INTEGER) return 'bare id';
  return typeof value;
}

/** The form of every place in some bodies. All entries of a list share one place. */
function formsOf(bodies: readonly unknown[]): Map<string, Form> {
  const forms = new Map<string, Form>();
  const visit = (value: unknown, at: string): void => {
    const form = forms.get(at) ?? { types: new Set(), objects: [] };
    forms.set(at, form);
    form.types.add(typeOf(value));
    if (Array.isArray(value)) for (const one of value) visit(one, `${at}[]`);
    else if (typeof value === 'object' && value !== null) {
      form.objects.push(new Set(Object.keys(value)));
      for (const [name, one] of Object.entries(value)) visit(one, `${at}.${name}`);
    }
  };
  for (const body of bodies) visit(body, '');
  return forms;
}

/** The same recorded bodies are asked for again and again. */
const formsKnown = new WeakMap<readonly unknown[], Map<string, Form>>();
function formsRecorded(bodies: readonly unknown[]): Map<string, Form> {
  const known = formsKnown.get(bodies) ?? formsOf(bodies);
  formsKnown.set(bodies, known);
  return known;
}

/** What a body has that no recorded one has, and what it lacks that each of `alike` has. */
function strangeIn(body: unknown, recorded: readonly unknown[], alike: readonly unknown[]) {
  const known = formsRecorded(recorded);
  const usual = formsRecorded(alike);
  const found: string[] = [];
  for (const [at, { types, objects }] of formsOf([body])) {
    const form = known.get(at);
    if (!form) {
      // Below a member that is already named, everything is strange.
      const above = at.replace(/(?:\.[^.[\]]*|\[\])$/, '');
      if (known.has(above)) found.push(`says ${at}, which no recorded answer has`);
      continue;
    }
    for (const type of types) {
      const bare = type === 'string' && form.types.has('bare id');
      if (!form.types.has(type) && !bare) {
        found.push(`says ${at} as ${type}, recorded as ${[...form.types].join(' or ')}`);
      }
    }
    // One recorded object alone does not show what is always there.
    const [first, ...others] = usual.get(at)?.objects ?? [];
    if (others.length === 0) continue;
    for (const name of first ?? []) {
      if (!others.every((one) => one.has(name))) continue;
      if (!objects.every((one) => one.has(name))) {
        found.push(`leaves out ${at}.${name}, which every such recorded answer has`);
      }
    }
  }
  return found;
}

const bodyOf = ({ response }: WireFixture): unknown =>
  response?.body ?? parsed(response?.bodyText ?? '');
interface MetaError {
  code: number;
  error_subcode?: number;
  message?: string;
}
const errorIn = (body: unknown): MetaError | undefined =>
  (body as { error?: MetaError } | null | undefined)?.error;
/** The header with the wait. Its members are ids, so its form is that of the list of its values. */
const usageIn = (response: { headers: Readonly<Record<string, string>> } | undefined): unknown =>
  parsed(response?.headers['x-business-use-case-usage'] ?? '');
const listOfUsage = (usage: unknown): unknown[] => Object.values(usage ?? {});
/** The recorded forms of an error and of the header with the wait. */
const errors = wireFixtures
  .filter((one) => one.kind === 'error')
  .map(bodyOf)
  .filter(errorIn);
const usages = wireFixtures
  .map((one) => listOfUsage(usageIn(one.response)))
  .filter((one) => one[0]);
/** Answers about different kinds of object have different members. */
const partOf = ({ input }: WireFixture) => input.kind ?? input.level;

// The check

/**
 * Every finding, each with the fixture it was found at; none when the speaker is no kinder than Meta.
 * `operations` are the wire's own, by the names of `fixtures.ts`: a copy with a fault shows the fault.
 */
export function checkSpeaker(
  speaker: (look: Look) => Speaker,
  operations: ReadonlyMap<string, AnyOperation>,
  { unheard = UNHEARD, heardAs = HEARD_AS }: CheckedAgainst = {},
): string[] {
  const found = new Set<string>();
  for (const [name, operation] of operations) {
    const fixtures = wireFixtures.filter((one) => one.operation === name);
    const answers = fixtures.filter((one) => one.kind === 'answer');
    const needed = new Set<string>();
    const lines = heardAs[name] ?? [];
    const used = new Set<HeardAs>();

    const say = (file: string, what: string) => found.add(`${file}: ${what}`);
    const hear = (fixture: WireFixture, request: WireRequest): Heard | null => {
      try {
        const { identityId: asPage } = fixture.ctx;
        return speaker(lookFor(fixture)).hear(request, { asPage });
      } catch (error) {
        say(fixture.file, `is not heard: ${wordsOf(error)}`);
        return null;
      }
    };
    const built = (fixture: WireFixture): WireRequest | null => {
      try {
        return operation.build(fixture.ctx, fixture.input);
      } catch (error) {
        say(fixture.file, `is not built: ${wordsOf(error)}`);
        return null;
      }
    };

    const checkHeard = (fixture: WireFixture, request: WireRequest): void => {
      const { file, ctx } = fixture;
      const heard = hear(fixture, request);
      if (!heard) return;
      if (heard.operation !== name) return void say(file, `is heard as ${heard.operation}`);

      const input = asJson(fixture.input) as Members;
      const there = valuesIn(request);
      const isSent = (member: string): boolean => {
        // A list is sent when each of its entries is. `true` alone could be any member's.
        const parts = typeof input[member] === 'boolean' ? [] : leavesOf(input[member]);
        return parts.length > 0 && parts.every((one) => one !== '' && there.has(one));
      };
      let wanted: Record<string, Json> = { ...input };
      for (const line of lines) {
        const next = { ...line.heard(wanted, ctx) };
        if (!isDeepStrictEqual(next, wanted)) used.add(line);
        for (const member of Object.keys(wanted)) {
          if (!Object.hasOwn(next, member) && isSent(member)) {
            say(file, `"${member}", which HEARD_AS leaves out, does stand in the request`);
          }
        }
        wanted = next;
      }
      for (const key of [name, `${name}/${file.split('/').at(-1)}`]) {
        for (const member of unheard[key] ?? []) {
          if (!Object.hasOwn(input, member)) continue;
          needed.add(`${key} ${member}`);
          delete wanted[member];
          if (Object.hasOwn(heard.input as Members, member) || isSent(member)) {
            say(file, `"${member}" of ${key} in unheard.json does stand in the request`);
          }
        }
      }
      const got = heard.input as Members;
      for (const member of new Set([...Object.keys(wanted), ...Object.keys(got)])) {
        if (isDeepStrictEqual(got[member], wanted[member])) continue;
        const [is, was] = [short(got[member]), short(wanted[member])];
        say(file, `"${member}" is heard as ${is}, not as ${was}`);
      }

      // The ids beside the input: a swapped account shows nowhere else.
      const inAddress = /\/act_\d+(?:[/?]|$)/.test(request.url);
      if (heard.accountId === null ? inAddress : heard.accountId !== ctx.accountId) {
        say(file, `the account is heard as ${heard.accountId}, not as ${ctx.accountId}`);
      }
      // For the operations of our business, `accountId` of the context is the business.
      const business = name.startsWith('manager.') ? ctx.accountId : null;
      if (heard.managerId !== business) {
        say(file, `the business is heard as ${heard.managerId}, not as ${business}`);
      }
      const ours = new Set(leavesOf([fixture.input, ctx]));
      for (const id of heard.objectIds) {
        if (!ours.has(id)) say(file, `the id ${id} is heard, which is not in the input`);
      }
      const named = NAMED_IDS[name]?.(input, ctx);
      if (named && !isDeepStrictEqual(heard.objectIds, named)) {
        say(file, `the ids are heard as ${short(heard.objectIds)}, not as ${short(named)}`);
      }
    };

    /** What the speaker says after it heard the wire's own request, and what the wire reads in it. */
    const checkSaid = (
      fixture: WireFixture,
      result: Said,
      judge: (body: unknown, answer: WireAnswer<unknown>, response: WireResponse) => void,
      look: Look = lookFor(fixture),
    ): void => {
      const request = built(fixture);
      const heard = request && hear(fixture, request);
      if (!heard) return;
      try {
        const response = speaker(look).say(heard, result);
        const body = parsed(textOf(response.body));
        judge(body, operation.parse(fixture.ctx, fixture.input, response), response);
      } catch (error) {
        say(fixture.file, `is not said: ${wordsOf(error)}`);
      }
    };
    const checkValue = (fixture: WireFixture, answer: WireAnswer<unknown>): void => {
      if (!answer.ok) say(fixture.file, `the wire reads the error ${answer.error.code}`);
      else if (!isDeepStrictEqual(answer.value, fixture.value)) {
        say(fixture.file, `the wire reads ${short(answer.value)}, not ${short(fixture.value)}`);
      }
    };

    const checkError = (fixture: WireFixture): void => {
      const error = fixture.error as WireError | undefined;
      const recorded = errorIn(bodyOf(fixture));
      // A success that does not say what it should holds no code of Meta; the wire's word tells it.
      const lost = !recorded && error?.code === 'unreadable';
      if (!recorded && !lost) return;
      const { code, error_subcode: sub } = recorded ?? {};
      const asked = error?.code ?? (sub === undefined ? `${code}` : `${code}/${sub}`);
      const usage = usageIn(fixture.response);
      const retryAfterMs = usage === undefined ? null : (error?.retryAfterMs ?? null);
      const failed: Said = { ok: false, code: asked, retryAfterMs, field: error?.field ?? null };
      checkSaid(fixture, failed, (body, answer, response) => {
        const { status } = fixture.response ?? {};
        if (response.status !== status) {
          say(fixture.file, `is said with status ${response.status}, recorded with ${status}`);
        }
        if (recorded) {
          for (const what of strangeIn(body, errors, errors)) say(fixture.file, what);
        }
        for (const what of strangeIn(listOfUsage(usageIn(response)), usages, usages)) {
          say(fixture.file, `in the header of the wait ${what}`);
        }
        const said = errorIn(body);
        if (said?.code !== code || said?.error_subcode !== sub) {
          say(fixture.file, `${asked} is said as ${said?.code}/${said?.error_subcode}`);
        }
        if (!error) return checkValue(fixture, answer);
        const read = answer.ok ? undefined : answer.error;
        for (const member of ['class', 'code', 'outcome', 'retryAfterMs', 'field'] as const) {
          if (read?.[member] === error[member]) continue;
          say(fixture.file, `the wire reads the ${member} ${read?.[member]}, not ${error[member]}`);
        }
        // Meta changes its texts, so it is compared with what was said, not with what is recorded.
        if (said && read?.message !== said.message) {
          say(fixture.file, `the wire reads the message ${short(read?.message)}`);
        }
      });
    };

    for (const kind of ['build', 'answer'] as const) {
      if (!fixtures.some((one) => one.kind === kind)) say(name, `has no fixture "${kind}"`);
    }
    for (const fixture of fixtures) {
      if (fixture.kind === 'build') {
        for (const request of [recordedRequest(fixture), built(fixture)]) {
          if (request) checkHeard(fixture, request);
        }
      }
      if (fixture.kind === 'answer' || (fixture.kind === 'error' && fixture.value !== undefined)) {
        checkSaid(fixture, { ok: true, value: asJson(fixture.value) }, (body, answer) => {
          checkValue(fixture, answer);
          if (fixture.kind === 'error') return;
          const alike = answers.filter((one) => partOf(one) === partOf(fixture));
          for (const what of strangeIn(body, answers.map(bodyOf), alike.map(bodyOf))) {
            say(fixture.file, what);
          }
        });
      }
      if (fixture.kind === 'error') checkError(fixture);
    }
    for (const { reason, file, look, value, error, forms } of PROBES[name] ?? []) {
      const fixture = fixtures.find((one) => one.file === file);
      if (!fixture) {
        say(name, `has no fixture ${file}: ${reason}`);
        continue;
      }
      const judge = (body: unknown, answer: WireAnswer<unknown>) => {
        const read = answer.ok ? answer.value : answer.error.code;
        const wanted = error ?? value;
        if (!isDeepStrictEqual(read, wanted)) {
          say(file, `the wire reads ${short(read)}, not ${short(wanted)}: ${reason}`);
        }
        const recorded = answers.map(bodyOf);
        for (const what of strangeIn(body, [...recorded, ...(forms?.() ?? [])], recorded)) {
          say(file, `${what}: ${reason}`);
        }
      };
      checkSaid(fixture, { ok: true, value }, judge, { ...lookOf(fixture.ctx), ...look });
    }

    for (const [key, list] of Object.entries(unheard)) {
      if (key !== name && !key.startsWith(`${name}/`)) continue;
      for (const member of list) {
        if (!needed.has(`${key} ${member}`)) say(key, `unheard.json names "${member}" for nothing`);
      }
    }
    for (const line of lines) {
      if (!used.has(line)) say(name, `HEARD_AS changes no fixture of it: ${line.reason}`);
    }
  }

  const all = new Set(wireFixtures.flatMap((one) => [one.operation, fileKey(one)]));
  for (const key of [...Object.keys(unheard), ...Object.keys(heardAs)]) {
    if (!all.has(key)) found.add(`${key}: is no operation and no fixture`);
  }
  return [...found];
}

const fileKey = ({ operation, file }: WireFixture) => `${operation}/${file.split('/').at(-1)}`;
