// KWS11 (./kws11.mjs), the pure part: who visits what and answers how, made from one seed. Nothing
// here reads a clock, a database or `Math.random`, and nothing says what ought to come of it: that
// is ./kws11-law.ts.
import { randomOf } from './kws9-plan.mjs';

export const SEED = 20270101;

/** What the person answers; `ads` ticks advertising alone and `neither` nothing, which both refuse. */
export type What = 'all' | 'stats' | 'none' | 'ads' | 'neither';
/** Who can see that the browser refuses: nobody, the server and the script, or one of them. */
export type Signal = 'no' | 'both' | 'script' | 'header';
/**
 * The websites of a lane, of the companies a and b: `a1` and `b1` have the very same id, and so have
 * the two on domains of their own. Staff said of b's that they reach us directly.
 */
export const HOSTS = ['a1', 'a2', 'a-own', 'b1', 'b-direct'] as const;
export type HostKey = (typeof HOSTS)[number];

export interface Place {
  /** What stands in the header of the hosting network; null: nothing. */
  country: string | null;
  /** A header that a customer's own proxy adds, or null. */
  proxy: string | null;
  /** Headers by which somebody wants to be taken for a visitor from elsewhere. */
  forged: Readonly<Record<string, string>>;
}

export type Step =
  | { do: 'open'; page: number; referrer: string | null }
  | { do: 'read' }
  | { do: 'answer'; what: What }
  | { do: 'move'; place: Place }
  | { do: 'signal'; signal: Signal }
  /** `slow`: who the visitor is was read before the next answer, and is written after it. */
  | { do: 'lead' | 'signup'; slow: boolean }
  | { do: 'fold' | 'cross' | 'back' }
  | { do: 'forge'; how: Forgery }
  | { do: 'wait'; days: number };

export const FORGERIES = [
  'unasked',
  'unasked-with-signal',
  'readable-cookie',
  'readable-over',
  'made-up-visitor',
  'broken-ticket',
  'ticket-of-another-door',
  'ticket-of-another-site',
  'no-ticket',
] as const;
export type Forgery = (typeof FORGERIES)[number];

export interface History {
  n: number;
  kind: 'script' | 'plain';
  host: HostKey;
  place: Place;
  signal: Signal;
  /** How many days the clock of the device is ahead. */
  skew: number;
  steps: Step[];
}

/** The countries of laws.ts; only their names are taken from it. */
export interface Countries {
  asks: readonly string[];
  free: readonly string[];
}

/** In no list of ours, so they ask. */
const UNLISTED = ['BR', 'JP', 'CA', 'AU', 'IN', 'ZA', 'KR', 'TR', 'PR', 'GU', 'UM', 'VI', 'MX'];
/** What no country is, or what nobody knows. */
export const MALFORMED = [
  null,
  'XX',
  'T1',
  '',
  'us',
  'Us',
  'USA',
  'U',
  'US,SE',
  'US, US',
  'US;q=1',
  '"US"',
  'constructor',
  '__proto__',
  'United States',
];
const PROXIES = [
  'cdn-loop',
  'cf-ray',
  'cf-connecting-ip',
  'fastly-client-ip',
  'x-gcp-connecting-ip',
  'cloudfront-viewer-address',
  'incap-client-ip',
  'true-client-ip',
  'x-azure-clientip',
  'x-f5-true-client-ip',
];
/** Names that other networks write a country into, and that nobody here may believe. */
const FORGED: readonly Readonly<Record<string, string>>[] = [
  { 'cf-ipcountry': 'US' },
  { 'x-country': 'US', 'x-country-code': 'US' },
  { 'cloudfront-viewer-country': 'US' },
  { 'accept-language': 'en-US' },
  { 'x-forwarded-host': 'www.example.test', 'x-tenant': 'other' },
];
const REFERRERS = [
  null,
  'https://www.google.com/',
  'https://news.example.test/story?id=7',
  'https://192.0.2.7/list',
];

/** How many pages the site has that a visitor opens (`PAGES` of ./kws11-world.ts). */
const PAGES = 4;

export type Random = () => number;
export const randomFor = (seed: number, n: number): Random =>
  randomOf((Math.imul(seed, 31) + Math.imul(n + 1, 0x9e3779b1)) >>> 0);
export const pick = <T>(random: Random, list: readonly T[]): T =>
  list[Math.floor(random() * list.length)] as T;
/** One of the names, as often as its number says. */
export function weighted<K extends string>(
  random: Random,
  weights: Readonly<Record<K, number>>,
): K {
  const all = Object.entries(weights) as [K, number][];
  let at = random() * all.reduce((sum, [, weight]) => sum + weight, 0);
  for (const [name, weight] of all) {
    at -= weight;
    if (at < 0) return name;
  }
  return (all.at(-1) as [K, number])[0];
}

export function placeOf(random: Random, { asks, free }: Countries): Place {
  const country = {
    asks: () => pick(random, asks),
    free: () => pick(random, free),
    unlisted: () => pick(random, UNLISTED),
    malformed: () => pick(random, MALFORMED),
  }[weighted(random, { asks: 36, free: 40, unlisted: 10, malformed: 14 })]();
  return {
    country,
    proxy: random() < 0.08 ? pick(random, PROXIES) : null,
    forged: random() < 0.1 ? pick(random, FORGED) : {},
  };
}

const answerOf = (random: Random): What =>
  weighted(random, { all: 45, stats: 18, none: 25, ads: 6, neither: 6 });
const signalOf = (random: Random): Signal =>
  weighted(random, { no: 84, both: 8, script: 5, header: 3 });
const slow = (random: Random): boolean => random() < 0.4;

/** Around the days on which something runs out. */
const WAITS = [1, 30, 181, 182, 183, 184, 364, 365, 366, 399, 401];
const SKEWS = [1, -1, 2, -2, 400, -400];

const STEPS = {
  script: {
    open: 20,
    read: 14,
    answer: 26,
    move: 7,
    signal: 5,
    lead: 9,
    signup: 5,
    fold: 6,
    cross: 3,
    back: 5,
    forge: 9,
    wait: 3,
  },
  plain: {
    open: 12,
    answer: 36,
    move: 8,
    signal: 6,
    lead: 12,
    signup: 6,
    fold: 3,
    cross: 4,
    forge: 12,
    wait: 3,
  },
} as const;

function stepOf(random: Random, kind: History['kind'], countries: Countries): Step {
  const what = weighted<Step['do']>(random, STEPS[kind] as Record<Step['do'], number>);
  switch (what) {
    case 'open':
      return { do: what, page: Math.floor(random() * PAGES), referrer: null };
    case 'answer':
      return { do: what, what: answerOf(random) };
    case 'move':
      return { do: what, place: placeOf(random, countries) };
    case 'signal':
      return { do: what, signal: signalOf(random) };
    case 'lead':
    case 'signup':
      return { do: what, slow: slow(random) };
    case 'forge':
      return { do: what, how: pick(random, FORGERIES) };
    case 'wait':
      return { do: what, days: pick(random, WAITS) };
    default:
      return { do: what };
  }
}

/** The history of visit `n`: the same for the same seed, whoever runs it and in whatever order. */
export function historyOf(seed: number, n: number, countries: Countries): History {
  const random = randomFor(seed, n);
  const kind = random() < 0.8 ? 'script' : 'plain';
  const steps: Step[] = [
    { do: 'open', page: Math.floor(random() * PAGES), referrer: pick(random, REFERRERS) },
  ];
  const count = 2 + Math.floor(random() * 6);
  for (let i = 0; i < count; i += 1) steps.push(stepOf(random, kind, countries));
  // A third ends with a withdrawal, and half of these see what comes after it.
  if (random() < 0.35) {
    steps.push({ do: 'answer', what: 'none' });
    if (random() < 0.5) {
      steps.push(pick<Step>(random, [{ do: 'fold' }, { do: 'lead', slow: false }]));
      steps.push({ do: 'open', page: Math.floor(random() * PAGES), referrer: null });
    }
  }
  return {
    n,
    kind,
    host: weighted(random, { a1: 32, a2: 20, 'a-own': 12, b1: 24, 'b-direct': 12 }),
    place: placeOf(random, countries),
    signal: signalOf(random),
    skew: kind === 'script' && random() < 0.08 ? pick(random, SKEWS) : 0,
    steps,
  };
}
