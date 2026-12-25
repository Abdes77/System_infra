// A small Google Business Profile for tests, in front of a pretended network of `@erp/posts/stand-in` that
// loses, repeats and delays answers. A request in Google's form is read strictly, handed on as the same act
// by one `handle`, and answered in Google's form. Written from docs/research/posting-google.md and the
// recorded answers alone: it imports nothing of `src/`, else both sides would share one mistake.
//
// What a post is (its topic, answers, button and link) is read by its id from what will stand at the network
// years ahead, never from the answer to the create: a lost answer has no id. What the pretended form has no
// place for, the language and the hours of an event, is kept here at the create.
import {
  NO_ACCOUNT_FACTS,
  NOTHING_PREPARED,
  rulesOf,
  type SendMedia,
  type SendPlan,
  type WireAccount,
  type WireRequest,
  type WireResponse,
} from '@erp/posts';
import {
  createPretendedNetwork,
  type PretendedNetwork,
  pretendedWire,
  type StandingPost,
} from '@erp/posts/stand-in';

export interface GooglePlace {
  /** `locations/<id>`. */
  name: string;
  title: string;
  address?: { addressLines: readonly string[]; postalCode: string; locality: string };
  /** Voice of Merchant. */
  isVerified: boolean;
}
export interface GoogleAccount {
  /** `accounts/<id>`. */
  name: string;
  accountName: string;
  type: 'PERSONAL' | 'LOCATION_GROUP';
  places: readonly GooglePlace[];
}
export interface SmallGoogleOptions {
  /** Who signs in, and what each reaches; no place stands under two accounts. */
  people: readonly { token: string; accounts: readonly GoogleAccount[] }[];
  /** The pictures Google can fetch, by address: a request carries neither their numbers nor our `mediaId`. */
  pictures?: Readonly<Record<string, Omit<SendMedia, 'url'>>>;
  /** How long a post is `PROCESSING`. */
  worksForMs?: number;
  /** A post stands in the list only so long after it was made. */
  listedAfterMs?: number;
  /** The text of a post that Google refuses: it is `REJECTED` and never public. */
  refuses?: string;
  /** No page names the order of the list. Default: the newest first. */
  isOldestFirst?: boolean;
}
export type SmallGoogle = Pick<PretendedNetwork, 'handle' | 'fault' | 'standing'>;

type Json = Readonly<Record<string, unknown>>;

/** What the engine reads `text` as, or null; `URL.canParse` goes wrong in Node 22 (`url-can-parse`). */
function readUrl(text: string): URL | null {
  try {
    return new URL(text);
  } catch {
    return null;
  }
}
interface Post {
  languageCode: string | undefined;
  text: string;
  link: SendPlan['link'];
  options: Readonly<Record<string, string>>;
  media: readonly SendMedia[];
  hours: { startTime: Json; endTime: Json } | null;
}
type Asked =
  | { do: 'accounts'; from: number }
  | { do: 'places'; account: string; mask: readonly string[]; size: number; from: number }
  | { do: 'place'; place: string; mask: readonly string[] }
  | { do: 'create'; place: string; post: Post }
  | { do: 'list'; place: string; size: number; from: number | null }
  | { do: 'one'; place: string; id: string }
  | { do: 'edit'; place: string; id: string; text: string }
  | { do: 'remove'; place: string; id: string };

const ACCOUNTS = 'mybusinessaccountmanagement.googleapis.com';
const PLACES = 'mybusinessbusinessinformation.googleapis.com';
const POSTS = 'mybusiness.googleapis.com';
const ALL_POSTS = /^\/v4\/(accounts\/[^/]+)\/(locations\/[^/]+)\/localPosts$/;
const ONE_POST = /^\/v4\/(accounts\/[^/]+)\/(locations\/[^/]+)\/localPosts\/([^/]+)$/;
/** Every call there is, with the names its query may have. */
const CALLS = [
  ['accounts', 'GET', ACCOUNTS, /^\/v1\/accounts$/, ['pageSize', 'pageToken']],
  [
    'places',
    'GET',
    PLACES,
    /^\/v1\/(accounts\/[^/]+)\/locations$/,
    ['readMask', 'pageSize', 'pageToken'],
  ],
  ['place', 'GET', PLACES, /^\/v1\/(locations\/[^/]+)$/, ['readMask']],
  ['create', 'POST', POSTS, ALL_POSTS, []],
  ['list', 'GET', POSTS, ALL_POSTS, ['pageSize', 'pageToken']],
  ['one', 'GET', POSTS, ONE_POST, []],
  ['edit', 'PATCH', POSTS, ONE_POST, ['updateMask']],
  ['remove', 'DELETE', POSTS, ONE_POST, []],
] as const;

/** So many stand on one page, however many are asked for: Google may give fewer. */
const ACCOUNTS_A_PAGE = 1;
const PLACES_A_PAGE = 2;
const POSTS_A_PAGE = 3;
/** Whatever is worked on, or acts late, is there by then. */
const YEARS = 10 * 366 * 86_400_000;
const LONG_AGO = '2000-01-01T00:02:00.000Z';

/** A request that Google does not take, before anything is handed on. */
class NotTaken {
  readonly status: number;
  constructor(status: number) {
    this.status = status;
  }
}
function need(isRight: boolean, status = 400): asserts isRight {
  if (!isRight) throw new NotTaken(status);
}

const isBag = (x: unknown): x is Json => typeof x === 'object' && x !== null && !Array.isArray(x);
/** An object that has only members of `names`. */
function bag(x: unknown, names: readonly string[]): Json {
  need(isBag(x) && Object.keys(x).every((name) => names.includes(name)));
  return x;
}
function words(x: unknown): string {
  need(typeof x === 'string');
  return x;
}
const wordsOrNone = (x: unknown) => (x === undefined ? undefined : words(x));
function whole(x: unknown, least: number, most: number): number {
  need(typeof x === 'number' && Number.isInteger(x) && x >= least && x <= most);
  return x;
}

/** Our own rule, and no answer of Google's: so it stops the test. */
function mustHaveOurHeaders(r: WireRequest): void {
  const header = (name: string) =>
    Object.entries(r.headers).find(([key]) => key.toLowerCase() === name)?.[1];
  if (header('x-goog-api-format-version') !== '2')
    throw new Error('a request to Google without the header x-goog-api-format-version: 2');
  if (r.body !== undefined && header('content-type') !== 'application/json')
    throw new Error('a request to Google with a body and without content-type: application/json');
}

/** Opaque, bound to its list, and with signs that do not survive an address unless they are written for one. */
const pageToken = (list: string, from: number) => `+/${btoa(`${from} ${list}`)}&=`;
function fromOf(token: string | null, list: string): number | null {
  if (token === null) return null;
  let said: string[] = [];
  try {
    said = atob(token.slice(2, -2)).split(' ');
  } catch {}
  const from = Number(said[0]);
  need(Number.isInteger(from) && pageToken(list, from) === token);
  return from;
}

function readDay(x: unknown): string {
  const { year, month, day } = bag(x, ['year', 'month', 'day']);
  const digits = (n: unknown, many: number, most: number) =>
    `${whole(n, 1, most)}`.padStart(many, '0');
  return `${digits(year, 4, 9999)}-${digits(month, 2, 12)}-${digits(day, 2, 31)}`;
}
const HOURS = { hours: 23, minutes: 59, seconds: 59, nanos: 999_999_999 };
/** As Google gives it back: without the parts that are 0. */
function readTime(x: unknown): Json {
  const time = bag(x, Object.keys(HOURS));
  for (const [part, most] of Object.entries(HOURS))
    need(time[part] === undefined || whole(time[part], 0, most) >= 0);
  return Object.fromEntries(Object.entries(time).filter(([, n]) => n !== 0));
}

const BUTTONS: Readonly<Record<string, string>> = {
  LEARN_MORE: 'learn_more',
  BOOK: 'book',
  CALL: 'call',
};
const OF_A_POST = [
  'languageCode',
  'summary',
  'topicType',
  'callToAction',
  'event',
  'offer',
  'media',
];

function readPost(x: unknown, pictures: SmallGoogleOptions['pictures'] = {}): Post {
  const said = bag(x, OF_A_POST);
  const { topicType, callToAction, event, offer, media = [] } = said;
  need(topicType === 'STANDARD' || topicType === 'OFFER' || topicType === 'EVENT');
  need((event !== undefined) === (topicType !== 'STANDARD'));
  need(offer === undefined || topicType === 'OFFER');
  need(callToAction === undefined || topicType !== 'OFFER');
  const options: Record<string, string> = { topic: topicType.toLowerCase() };
  let link: Post['link'] = null;
  let hours: Post['hours'] = null;
  if (callToAction !== undefined) {
    const { actionType, url } = bag(callToAction, ['actionType', 'url']);
    const button = Object.entries(BUTTONS).find(([name]) => name === actionType)?.[1];
    need(button !== undefined && (button === 'call') === (url === undefined));
    options.button = button;
    if (url !== undefined) link = { url: words(url), title: null };
  }
  if (event !== undefined) {
    const { title, schedule } = bag(event, ['title', 'schedule']);
    const all = bag(schedule, ['startDate', 'startTime', 'endDate', 'endTime']);
    options.heading = words(title);
    options.from = readDay(all.startDate);
    options.to = readDay(all.endDate);
    hours = { startTime: readTime(all.startTime), endTime: readTime(all.endTime) };
  }
  if (offer !== undefined) {
    const all = bag(offer, ['couponCode', 'redeemOnlineUrl', 'termsConditions']);
    const [code, redeem, terms] = [all.couponCode, all.redeemOnlineUrl, all.termsConditions];
    if (code !== undefined) options.code = words(code);
    if (terms !== undefined) options.terms = words(terms);
    if (redeem !== undefined) options.redeem_at = words(redeem);
  }
  need(Array.isArray(media));
  const files = media.map((one) => {
    const { mediaFormat, sourceUrl } = bag(one, ['mediaFormat', 'sourceUrl']);
    const url = words(sourceUrl);
    const file = Object.hasOwn(pictures, url) ? pictures[url] : undefined;
    need(mediaFormat === 'PHOTO' && file !== undefined);
    return { ...file, url };
  });
  const languageCode = wordsOrNone(said.languageCode);
  const text = wordsOrNone(said.summary) ?? '';
  return { languageCode, text, link, options, media: files, hours };
}

function readJson(body: WireRequest['body'] | undefined): unknown {
  try {
    const text = typeof body === 'string' ? body : new TextDecoder().decode(body);
    return JSON.parse(text);
  } catch {
    return undefined;
  }
}

const STATUS: Readonly<Record<number, string>> = {
  400: 'INVALID_ARGUMENT',
  401: 'UNAUTHENTICATED',
  403: 'PERMISSION_DENIED',
  404: 'NOT_FOUND',
  429: 'RESOURCE_EXHAUSTED',
  500: 'INTERNAL',
};
const answer = (status: number, body: unknown, headers: Json = {}): WireResponse => ({
  status,
  headers: { 'content-type': 'application/json', ...headers } as WireResponse['headers'],
  body: new TextEncoder().encode(JSON.stringify(body)),
});
function failure(status: number, retryAfter?: string): WireResponse {
  const word = STATUS[status];
  if (word === undefined) throw new Error(`the small Google has no words for a ${status}`);
  const error = { code: status, message: 'Invented words.', status: word, details: [] };
  return answer(status, { error }, retryAfter === undefined ? {} : { 'retry-after': retryAfter });
}

export function createSmallGoogle(options: SmallGoogleOptions): SmallGoogle {
  const { people, pictures, worksForMs = 0, listedAfterMs = 0, refuses, isOldestFirst } = options;
  const parents = new Map<string, string>();
  const accounts = people.flatMap(({ token, accounts: own }) =>
    own.flatMap(({ name: parentExternalId, places }) =>
      places.map(({ name, title }) => {
        if (parents.has(name)) throw new Error(`${name} stands under two accounts`);
        parents.set(name, parentExternalId);
        return { externalId: name, parentExternalId, name: title, token, facts: NO_ACCOUNT_FACTS };
      }),
    ),
  );
  const network = createPretendedNetwork(rulesOf('google_business'), {
    accounts,
    worksForMs,
    listedAfterMs,
  });
  const theirs = pretendedWire('google_business');
  /**
   * By place and instant of a post, not by its number: one made before a late act takes place gets the
   * number that the late one was foreseen with.
   */
  const kept = new Map<string, Pick<Post, 'languageCode' | 'hours'>>();

  const at = (now: string, ms: number) => new Date(Date.parse(now) + ms).toISOString();
  const keyOf = (post: StandingPost) => `${post.account} ${post.at}`;
  const numberOf = (post: StandingPost) => Number(post.id.slice('post-'.length));
  const madeAt = (post: StandingPost) => at(post.at, -worksForMs);
  const nameOf = (post: StandingPost) =>
    `${parents.get(post.account)}/${post.account}/localPosts/${numberOf(post)}`;
  /** Every post there is or will be, the oldest first; as it is now, where it stands already. */
  const known = (now: string, place: string): StandingPost[] => {
    const all = new Map<string, StandingPost>();
    for (const instant of [at(now, YEARS), now])
      for (const post of network.standing(instant, place)) all.set(post.id, post);
    return [...all.values()].sort((a, b) => numberOf(a) - numberOf(b));
  };

  function readAsked(r: WireRequest): Asked {
    const url = readUrl(r.url);
    need(url?.protocol === 'https:' && url.hash === '' && r.bodyOf === undefined);
    const call = CALLS.find(
      ([, method, host, path]) =>
        method === r.method && host === url.host && path.test(url.pathname),
    );
    need(call !== undefined);
    const [what, method, , path, names] = call;
    const asked = [...url.searchParams.keys()];
    need(asked.every((name) => (names as readonly string[]).includes(name)));
    need(new Set(asked).size === asked.length);
    need((method === 'POST' || method === 'PATCH') === (r.body !== undefined));
    const [, first = '', second = '', id = ''] = path.exec(url.pathname) ?? [];
    const query = (name: string) => url.searchParams.get(name);
    const size = (usual: number, most: number) => {
      const text = query('pageSize');
      need(text === null || /^[0-9]{1,4}$/.test(text));
      return whole(Number(text ?? usual), 1, most);
    };
    const mask = () => {
      const all = (query('readMask') ?? '').split(',');
      need(all.every((x) => ['name', 'title', 'storefrontAddress', 'metadata'].includes(x)));
      return all;
    };
    const from = (list: string) => fromOf(query('pageToken'), list);
    if (what === 'accounts') {
      size(20, 20);
      return { do: what, from: from('accounts') ?? 0 };
    }
    if (what === 'places')
      return {
        do: what,
        account: first,
        mask: mask(),
        size: size(10, 100),
        from: from(first) ?? 0,
      };
    if (what === 'place') return { do: what, place: first, mask: mask() };
    need(parents.get(second) === first, 404);
    const place = second;
    switch (what) {
      case 'list':
        return { do: what, place, size: size(20, 100), from: from(place) };
      case 'create':
        return { do: what, place, post: readPost(readJson(r.body), pictures) };
      case 'edit': {
        need(query('updateMask') === 'summary');
        return { do: what, place, id, text: words(bag(readJson(r.body), ['summary']).summary) };
      }
      default:
        return { do: what, place, id };
    }
  }

  /** The same act in the form of the pretended network, signed as the request was. */
  function handedOn(asked: Asked, { headers }: WireRequest): WireRequest {
    const signed = Object.entries(headers).filter(([name]) => /^authorization$/i.test(name));
    const place = 'place' in asked ? asked.place : '';
    const account: WireAccount = {
      externalId: place,
      parentExternalId: null,
      facts: NO_ACCOUNT_FACTS,
    };
    const plan: SendPlan = {
      account,
      now: LONG_AGO,
      sentAt: LONG_AGO,
      language: '',
      text: '',
      title: null,
      link: null,
      externalId: null,
      linkCode: null,
      appId: null,
      media: [],
      options: {},
    };
    const written = (): WireRequest => {
      switch (asked.do) {
        case 'accounts':
        case 'places':
          return theirs.accounts(null);
        case 'place': {
          const url = `https://${theirs.hosts[0]}/facts?account=${encodeURIComponent(place)}`;
          return { method: 'GET', url, headers: {}, secrets: ['oauthAccessToken'] };
        }
        case 'create': {
          const { text, link, options: own, media } = asked.post;
          return theirs.publish({ ...plan, text, link, options: own, media }, NOTHING_PREPARED, '');
        }
        case 'list': {
          const before = asked.from === null || isOldestFirst ? null : `${asked.from}`;
          return theirs.look(plan, NOTHING_PREPARED, before);
        }
        case 'one':
          return theirs.look({ ...plan, externalId: `post-${asked.id}` }, NOTHING_PREPARED, null);
        case 'edit':
          return must(theirs.edit)(account, `post-${asked.id}`, asked.text);
        case 'remove':
          return must(theirs.remove)(account, `post-${asked.id}`);
      }
    };
    const r = written();
    const { authorization: _, ...own } = r.headers;
    return { ...r, headers: { ...own, ...Object.fromEntries(signed) } };
  }

  function localPost(post: StandingPost, now: string, text = post.text): Json {
    const { languageCode, hours } = kept.get(keyOf(post)) ?? {};
    const { topic, button, heading, from, to, code, terms, redeem_at } = post.options;
    const isShown = post.at <= now;
    const state = text === refuses ? 'REJECTED' : isShown ? 'LIVE' : 'PROCESSING';
    const day = (said = '') => {
      const [year, month, date] = said.split('-').map(Number);
      return { year, month, day: date };
    };
    const schedule = {
      startDate: day(from),
      startTime: hours?.startTime,
      endDate: day(to),
      endTime: hours?.endTime,
    };
    // `JSON.stringify` leaves out what is undefined, as Google leaves out what is not set.
    return {
      name: nameOf(post),
      languageCode,
      summary: text === '' ? undefined : text,
      topicType: topic?.toUpperCase(),
      state,
      createTime: madeAt(post),
      searchUrl: state === 'REJECTED' ? undefined : `https://local.google.com/place?id=${post.id}`,
      callToAction: button && {
        actionType: Object.keys(BUTTONS).find((name) => BUTTONS[name] === button),
        url: post.link?.url,
      },
      event: heading && { title: heading, schedule },
      offer:
        topic === 'offer'
          ? { couponCode: code, redeemOnlineUrl: redeem_at, termsConditions: terms }
          : undefined,
    };
  }

  /**
   * Google's answer to what was taken. `told`: what the pretended network says; undefined: half a body.
   * null: what was asked for is not there, so nothing was taken.
   */
  function rightAnswer(asked: Asked, told: unknown, now: string, token: string | null) {
    const own = people.find((one) => one.token === token)?.accounts ?? [];
    const location = (place: GooglePlace, mask: readonly string[]) => {
      const all: Json = {
        name: place.name,
        title: place.title,
        storefrontAddress: place.address,
        metadata: { hasVoiceOfMerchant: place.isVerified },
      };
      return Object.fromEntries(mask.map((field) => [field, all[field]]));
    };
    /** One page of a table, and the token of the next. */
    const paged = <T>(all: readonly T[], from: number, size: number, list: string) => ({
      page: all.slice(from, from + size),
      nextPageToken: from + size < all.length ? pageToken(list, from + size) : undefined,
    });
    switch (asked.do) {
      case 'accounts': {
        const { page, nextPageToken } = paged(own, asked.from, ACCOUNTS_A_PAGE, 'accounts');
        const found = page.map(({ name, accountName, type }) => ({ name, accountName, type }));
        return answer(200, { accounts: found, nextPageToken });
      }
      case 'places': {
        const account = own.find(({ name }) => name === asked.account);
        if (account === undefined) return failure(403);
        const size = Math.min(asked.size, PLACES_A_PAGE);
        const { page, nextPageToken } = paged(account.places, asked.from, size, account.name);
        const locations = page.map((place) => location(place, asked.mask));
        return answer(200, locations.length === 0 ? {} : { locations, nextPageToken });
      }
      case 'place': {
        const place = own.flatMap(({ places }) => places).find(({ name }) => name === asked.place);
        return place === undefined ? null : answer(200, location(place, asked.mask));
      }
      case 'remove':
        return answer(200, {});
      case 'create': {
        // The answer comes at the instant of the act: of a late one there is none.
        const post = known(now, asked.place).findLast((one) => madeAt(one) === now);
        return post === undefined ? null : answer(200, localPost(post, now));
      }
      case 'one':
      case 'edit': {
        const post = known(now, asked.place).find(({ id }) => id === `post-${asked.id}`);
        return post === undefined ? null : answer(200, localPost(post, now, textIn(told)));
      }
      case 'list': {
        const { place, from } = asked;
        const size = Math.min(asked.size, POSTS_A_PAGE);
        const all = known(now, place);
        const listed = all
          .filter((post) => at(madeAt(post), listedAfterMs) <= now)
          .filter((post) => from === null || !isOldestFirst || numberOf(post) > from)
          .map((post) => localPost(post, now));
        let posts = listed.slice(0, size);
        let isMore = listed.length > size;
        if (!isOldestFirst && isBag(told) && Array.isArray(told.posts)) {
          const page = told.posts as Json[];
          posts = page
            .slice(0, size)
            .map((one) =>
              localPost(must(all.find(({ id }) => id === one.id)), now, words(one.text)),
            );
          isMore = page.length > size || told.next !== null;
        }
        const last = Number(`${posts.at(-1)?.name}`.split('/').at(-1));
        const nextPageToken = isMore ? pageToken(place, last) : undefined;
        return answer(200, { localPosts: posts, nextPageToken });
      }
    }
  }
  const textIn = (told: unknown) =>
    isBag(told) && typeof told.text === 'string' ? told.text : undefined;

  function handle(r: WireRequest, { now: said, token }: { now: string; token: string | null }) {
    mustHaveOurHeaders(r);
    const now = at(said, 0);
    let asked: Asked;
    try {
      asked = readAsked(r);
    } catch (error) {
      if (error instanceof NotTaken) return [{ afterMs: 0, response: failure(error.status) }];
      throw error;
    }
    const before = asked.do === 'create' ? known(now, asked.place) : [];
    const answers = network.handle(handedOn(asked, r), { now, token });
    if (asked.do === 'create') {
      const after = known(now, asked.place);
      const had = new Set(before.map(keyOf));
      const made = after.filter((post) => !had.has(keyOf(post)));
      if (made.length !== after.length - before.length)
        throw new Error('two posts at one place at one instant: the small Google mixes them up');
      const { languageCode, hours } = asked.post;
      for (const post of made) kept.set(keyOf(post), { languageCode, hours });
    }
    return answers.map(({ afterMs, response }) => {
      if (response.status >= 400) {
        return { afterMs, response: failure(response.status, response.headers['retry-after']) };
      }
      const told = readJson(response.body);
      const right = rightAnswer(asked, told, now, token);
      if (told !== undefined) return { afterMs, response: must(right ?? undefined) };
      // Also of a request that was refused: the pretended network cuts off its refusal the same way.
      const { headers, body } = right ?? failure(404);
      const half = body.slice(0, Math.floor(body.length / 2));
      return { afterMs, response: { status: 200, headers, body: half } };
    });
  }

  return {
    handle,
    fault: (fault) => network.fault(fault),
    standing: (now, place) =>
      network
        .standing(now, place)
        .filter(({ text }) => text !== refuses)
        .map((post) => ({ ...post, id: nameOf(post) })),
  };
}

/** What has to be there by the way the small Google is made. */
function must<T>(x: T | undefined): T {
  if (x === undefined) throw new Error('the small Google has lost something of its own');
  return x;
}
