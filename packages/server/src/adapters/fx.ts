// Rate adapter (design part 14, 4.1): the only place that knows where reference rates come from.
// FX_SOURCE chooses the source: `ecb` reads the European Central Bank's public files, `fixture`
// answers from a fixed table without the network (local work, tests, browser suites), `off` turns
// the adapter off (`null`). Unset or empty is fail-safe: `fixture` only when APP_ENV is a local
// environment (development, test), `ecb` everywhere else, so a hosted deployment never stores
// made-up rates by mistake.
//
// An ECB file holds `<Cube time="YYYY-MM-DD">` elements whose `<Cube currency="USD" rate="1.0876"/>`
// children mean 1 EUR = `rate` units of the currency. `parseEcbXml` reads them with two regular
// expressions: no XML package and no entity expansion.

export interface FxDay {
  /** The day the rates were published for, `YYYY-MM-DD`. */
  day: string;
  /** 1 EUR = `rate` units of `currency`; `rate` is the text as published. */
  rates: { currency: string; rate: string }[];
}

export interface FxAdapter {
  provider: 'ecb';
  /** The newest published day. */
  latest(): Promise<FxDay[]>;
  /** About the last 90 days. */
  recent(): Promise<FxDay[]>;
  /** Every published day. */
  history(): Promise<FxDay[]>;
}

export interface FxAdapterOptions {
  now?: () => Date;
  fetch?: typeof fetch;
  timeoutMs?: number;
  maxBytes?: number;
}

/** How long one download may take, redirects and reading the body included. */
export const FX_DEFAULT_TIMEOUT_MS = 10_000;
/** The largest response body accepted (the full history is a few megabytes). */
export const FX_DEFAULT_MAX_BYTES = 20 * 1024 * 1024;
export const FX_DEFAULT_ECB_URL = 'https://www.ecb.europa.eu/stats/eurofxref/';
/** A day with fewer currencies is not a reference-rate day. */
export const FX_MIN_CURRENCIES = 20;

const SOURCES = ['ecb', 'fixture', 'off'] as const;
type FxSource = (typeof SOURCES)[number];
/** The environments that run only on a developer's machine or in CI (as `billing/stripe.ts`). */
const LOCAL_ENVS = new Set(['development', 'test']);
const MAX_REDIRECTS = 5;
const REDIRECT_STATUSES = new Set([301, 302, 303, 307, 308]);

function sourceOf(env: Record<string, string | undefined>): FxSource {
  const raw = (env.FX_SOURCE ?? '').trim();
  if (raw === '') {
    return LOCAL_ENVS.has((env.APP_ENV ?? '').trim().toLowerCase()) ? 'fixture' : 'ecb';
  }
  if ((SOURCES as readonly string[]).includes(raw)) return raw as FxSource;
  throw new Error(`fx: FX_SOURCE must be one of ${SOURCES.join(', ')}`);
}

/** The adapter FX_SOURCE chooses, or `null` when it is `off`. */
export function fxAdapter(
  env: Record<string, string | undefined> = process.env,
  opts: FxAdapterOptions = {},
): FxAdapter | null {
  const source = sourceOf(env);
  if (source === 'off') return null;
  if (source === 'fixture') return fixtureAdapter(opts.now ?? (() => new Date()));
  const base = (env.FX_ECB_URL ?? '').trim() || FX_DEFAULT_ECB_URL;
  const root = base.endsWith('/') ? base : `${base}/`;
  const fetchFn: typeof fetch = opts.fetch ?? ((input, init) => fetch(input, init));
  const limits = {
    timeoutMs: opts.timeoutMs ?? FX_DEFAULT_TIMEOUT_MS,
    maxBytes: opts.maxBytes ?? FX_DEFAULT_MAX_BYTES,
  };
  const read = async (file: string) =>
    parseEcbXml(await download(new URL(file, root), fetchFn, limits));
  return {
    provider: 'ecb',
    latest: () => read('eurofxref-daily.xml'),
    recent: () => read('eurofxref-hist-90d.xml'),
    history: () => read('eurofxref-hist.xml'),
  };
}

// ---------- download ----------

/** The URL without user info, query or fragment, for error messages. */
const shown = (url: URL): string => `${url.origin}${url.pathname}`;

const sameOrigin = (a: URL, b: URL): boolean =>
  a.protocol === b.protocol && a.hostname === b.hostname && a.port === b.port;

/**
 * Downloads `url` as text: at most `timeoutMs` for the whole download, at most `maxBytes` of body,
 * redirects followed only to the same origin (scheme, host and port) without user info, at most
 * five hops; any other answer than 200 throws. Errors never carry the response body.
 */
async function download(
  url: URL,
  fetchFn: typeof fetch,
  limits: { timeoutMs: number; maxBytes: number },
): Promise<string> {
  const signal = AbortSignal.timeout(limits.timeoutMs);
  try {
    let current = url;
    for (let hop = 0; ; hop++) {
      const res = await fetchFn(current, { redirect: 'manual', signal });
      if (REDIRECT_STATUSES.has(res.status)) {
        await res.body?.cancel().catch(() => undefined);
        if (hop >= MAX_REDIRECTS) {
          throw new Error(`fx: more than ${MAX_REDIRECTS} redirects from ${shown(url)}`);
        }
        const location = res.headers.get('location');
        let next: URL;
        try {
          next = new URL(location ?? '', current);
        } catch {
          throw new Error(`fx: a redirect from ${shown(current)} has no valid location`);
        }
        if (!location || !sameOrigin(next, current) || next.username || next.password) {
          throw new Error(`fx: a redirect from ${shown(current)} leaves its origin; refused`);
        }
        current = next;
        continue;
      }
      if (res.status !== 200) {
        await res.body?.cancel().catch(() => undefined);
        throw new Error(`fx: ${shown(current)} answered ${res.status}`);
      }
      return await readLimited(res, current, limits.maxBytes);
    }
  } catch (error) {
    if (signal.aborted) {
      throw new Error(`fx: ${shown(url)} gave no answer within ${limits.timeoutMs} ms`);
    }
    throw error;
  }
}

async function readLimited(res: Response, url: URL, maxBytes: number): Promise<string> {
  const tooLarge = () => new Error(`fx: ${shown(url)} is larger than ${maxBytes} bytes`);
  const declared = res.headers.get('content-length');
  if (declared !== null && Number(declared) > maxBytes) {
    await res.body?.cancel().catch(() => undefined);
    throw tooLarge();
  }
  if (!res.body) return '';
  const reader = res.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    total += value.byteLength;
    if (total > maxBytes) {
      await reader.cancel().catch(() => undefined);
      throw tooLarge();
    }
    chunks.push(value);
  }
  const bytes = new Uint8Array(total);
  let at = 0;
  for (const chunk of chunks) {
    bytes.set(chunk, at);
    at += chunk.byteLength;
  }
  return new TextDecoder('utf-8').decode(bytes);
}

// ---------- parser ----------

// The opening tag of a day; its children run to the next `</Cube>` (they close themselves).
const DAY_TAG = /<Cube\s+time\s*=\s*(["'])([^"'<>]*)\1\s*>/g;
// One rate of a day: `<Cube currency='USD' rate='1.0865'/>`, single or double quotes.
const RATE_TAG = /<Cube\s+currency\s*=\s*(["'])([^"'<>]*)\1\s+rate\s*=\s*(["'])([^"'<>]*)\3\s*\/>/g;
// Any `<Cube` opening tag, to count the elements of a day.
const CUBE_OPEN = /<Cube\b/g;
const DAY_TEXT = /^\d{4}-\d{2}-\d{2}$/;
const RATE_TEXT = /^[0-9]{1,12}(\.[0-9]{1,12})?$/;
const CURRENCY_TEXT = /^[A-Z]{3}$/;

function isRealDay(day: string): boolean {
  if (!DAY_TEXT.test(day)) return false;
  const date = new Date(`${day}T00:00:00Z`);
  return !Number.isNaN(date.getTime()) && date.toISOString().slice(0, 10) === day;
}

/** The days of an ECB reference-rate file, newest first. Throws on anything it cannot trust. */
export function parseEcbXml(text: string): FxDay[] {
  const days: FxDay[] = [];
  const seen = new Set<string>();
  DAY_TAG.lastIndex = 0;
  for (let open = DAY_TAG.exec(text); open; open = DAY_TAG.exec(text)) {
    const day = open[2] ?? '';
    if (!isRealDay(day)) throw new Error('fx: the file holds a day that is not a date');
    if (seen.has(day)) throw new Error(`fx: the day ${day} appears twice`);
    seen.add(day);
    const start = DAY_TAG.lastIndex;
    const end = text.indexOf('</Cube>', start);
    if (end < 0) throw new Error(`fx: the day ${day} is not closed`);
    const body = text.slice(start, end);
    DAY_TAG.lastIndex = end + '</Cube>'.length;

    const rates: FxDay['rates'] = [];
    const currencies = new Set<string>();
    RATE_TAG.lastIndex = 0;
    for (let m = RATE_TAG.exec(body); m; m = RATE_TAG.exec(body)) {
      const currency = m[2] ?? '';
      const rate = m[4] ?? '';
      if (!CURRENCY_TEXT.test(currency)) {
        throw new Error(`fx: the day ${day} holds a currency that is not a code`);
      }
      if (!RATE_TEXT.test(rate) || !/[1-9]/.test(rate)) {
        throw new Error(`fx: the rate of ${currency} on ${day} is not a positive decimal`);
      }
      if (currencies.has(currency)) {
        throw new Error(`fx: ${currency} appears twice on ${day}`);
      }
      currencies.add(currency);
      rates.push({ currency, rate });
    }
    // Every element inside a day must be a rate the regular expression read: an element it does
    // not recognise (another attribute order, an explicit `</Cube>`, a day left open) would
    // otherwise drop currencies or swallow the next day without a word.
    if ((body.match(CUBE_OPEN) ?? []).length !== rates.length) {
      throw new Error(`fx: the day ${day} holds an element that is not a rate`);
    }
    if (rates.length < FX_MIN_CURRENCIES) {
      throw new Error(
        `fx: the day ${day} has ${rates.length} currencies, fewer than ${FX_MIN_CURRENCIES}`,
      );
    }
    days.push({ day, rates });
  }
  if (days.length === 0) throw new Error('fx: the file holds no day of rates');
  return days.sort((a, b) => (a.day < b.day ? 1 : a.day > b.day ? -1 : 0));
}

// ---------- fixture ----------

// A fixed test set of 30 codes with plausible rates (1 EUR = rate). It is a test set, not a claim
// about the ECB's current list: BGN left that list when Bulgaria adopted the euro in 2026 (the
// ECB's daily file of 7 December 2026 lists 29 currencies), and it stays here at its old fixed
// rate so that the set keeps a code the feed may not carry.
const FIXTURE_RATES: readonly { currency: string; rate: string }[] = [
  { currency: 'AUD', rate: '1.6482' },
  { currency: 'BGN', rate: '1.95583' },
  { currency: 'BRL', rate: '6.1798' },
  { currency: 'CAD', rate: '1.5447' },
  { currency: 'CHF', rate: '0.9259' },
  { currency: 'CNY', rate: '7.2423' },
  { currency: 'CZK', rate: '24.387' },
  { currency: 'DKK', rate: '7.4734' },
  { currency: 'GBP', rate: '0.8367' },
  { currency: 'HKD', rate: '8.5116' },
  { currency: 'HUF', rate: '369.35' },
  { currency: 'IDR', rate: '19963.79' },
  { currency: 'ILS', rate: '3.582' },
  { currency: 'INR', rate: '100.751' },
  { currency: 'ISK', rate: '137' },
  { currency: 'JPY', rate: '174.31' },
  { currency: 'KRW', rate: '1425.84' },
  { currency: 'MXN', rate: '21.5174' },
  { currency: 'MYR', rate: '4.5231' },
  { currency: 'NOK', rate: '10.744' },
  { currency: 'NZD', rate: '2.0119' },
  { currency: 'PHP', rate: '69.724' },
  { currency: 'PLN', rate: '4.43' },
  { currency: 'RON', rate: '5.3491' },
  { currency: 'SEK', rate: '11.214' },
  { currency: 'SGD', rate: '1.4051' },
  { currency: 'THB', rate: '36.783' },
  { currency: 'TRY', rate: '55.4345' },
  { currency: 'USD', rate: '1.0865' },
  { currency: 'ZAR', rate: '18.9007' },
];

const DAY_MS = 24 * 60 * 60 * 1000;
const FIXTURE_DAYS = 5;

/** The five weekdays strictly before the UTC day of `now`, newest first. */
function fixtureDays(now: Date): string[] {
  const days: string[] = [];
  let t = Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate());
  while (days.length < FIXTURE_DAYS) {
    t -= DAY_MS;
    const weekday = new Date(t).getUTCDay();
    if (weekday !== 0 && weekday !== 6) days.push(new Date(t).toISOString().slice(0, 10));
  }
  return days;
}

function fixtureAdapter(now: () => Date): FxAdapter {
  const all = async (): Promise<FxDay[]> =>
    fixtureDays(now()).map((day) => ({ day, rates: FIXTURE_RATES.map((r) => ({ ...r })) }));
  return {
    provider: 'ecb',
    latest: async () => (await all()).slice(0, 1),
    recent: all,
    history: all,
  };
}
