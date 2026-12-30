// @vitest-environment node
// Every reader against answers nobody meant to send: the recorded ones cut, bent, nested, retyped, with
// `__proto__` and huge numbers, 2,000 for each key from a fixed seed. What a success has to have is judged
// here by `needs` and by the rules below, not by `src`.
import type { WireAnswer, WireResponse } from '@erp/posts';
import { describe, expect, it } from 'vitest';
import { CODES } from '../src/errors.ts';
import { linkedin } from '../src/index.ts';
import { CALLS } from './calls.ts';
import { filesOf } from './recorded/files.ts';
import { KEYS, type RequestKey } from './recorded/keys.ts';
import { REQUESTS, type Recorded } from './recorded/requests.ts';

const TOKEN = 'AQXsecret-token_0123456789';
const ADDRESS = 'https://www.linkedin.com/dms-uploads/PLANTED/0?sau=signature-of-it';
const PIECES = ['secret-token', 'PLANTED', 'signature-of-it', 'dms-uploads'];

// ---------- chance from a seed ----------

/** mulberry32: numbers from 0 up to 1, the same ones for the same seed. */
function chance(seed: number): () => number {
  let state = seed;
  return () => {
    state = (state + 0x6d2b79f5) | 0;
    let mixed = Math.imul(state ^ (state >>> 15), 1 | state);
    mixed = (mixed + Math.imul(mixed ^ (mixed >>> 7), 61 | mixed)) ^ mixed;
    return ((mixed ^ (mixed >>> 14)) >>> 0) / 4_294_967_296;
  };
}
type Next = () => number;
const below = (next: Next, most: number) => Math.floor(next() * most);
const oneOf = <T>(next: Next, all: readonly T[]): T => all[below(next, all.length)] as T;

// ---------- answers ----------

interface Sent {
  status: number;
  headers: Record<string, string>;
  text: string;
}
const encoder = new TextEncoder();
const response = ({ status, headers, text }: Sent): WireResponse => ({
  status,
  headers,
  body: encoder.encode(text),
});

/** The recorded answers of a key, the good ones first, as they are sent. */
const recordedOf = (key: RequestKey, form = /^(?:answer|error)/): Sent[] =>
  Object.entries(filesOf(key))
    .filter(([name]) => form.test(name))
    .map(([, file]) => {
      // Bare numbers of 19 digits lose their end here; that is one bend more.
      const { status = 200, headers = {}, body, text = '' } = JSON.parse(file).answer;
      return { status, headers, text: body === undefined ? text : JSON.stringify(body) };
    });

type Holder = Record<string, unknown>;
interface Place {
  holder: Holder;
  name: string;
}
/** Every member and entry below `root`, the root itself among them. */
function placesIn(root: Holder): Place[] {
  const places: Place[] = [{ holder: root, name: 'x' }];
  for (const { holder, name } of places) {
    const inner = holder[name];
    if (typeof inner !== 'object' || inner === null) continue;
    for (const own of Object.keys(inner)) places.push({ holder: inner as Holder, name: own });
  }
  return places;
}

const STRANGE: readonly unknown[] = [
  null,
  '',
  0,
  -1,
  1.5,
  true,
  false,
  [],
  {},
  [[]],
  ' ',
  '\0',
  '\ud83d',
  '7',
  '9'.repeat(400),
  1e308,
  Number.MAX_SAFE_INTEGER + 1,
  'AVAILABLE',
  'PUBLISHED',
  'PROCESSING_FAILED',
  'urn:li:organization:1000001',
  'urn:li:organization:2000002',
  'urn:li:person:zZ9yXw',
  'urn:li:share:',
  '__proto__',
  'constructor',
  TOKEN,
  ADDRESS,
];

/** One thing done to the JSON of an answer. */
const BENDS: readonly ((next: Next, place: Place, all: readonly Place[]) => void)[] = [
  // Taken away.
  (_next, { holder, name }) => {
    if (Array.isArray(holder)) holder.splice(Number(name), 1);
    else delete holder[name];
  },
  // Another type or value.
  (next, { holder, name }) => {
    holder[name] = structuredClone(oneOf(next, STRANGE));
  },
  // The same as text, a number out of a text.
  (_next, { holder, name }) => {
    const inner = holder[name];
    holder[name] = typeof inner === 'string' ? Number(inner) : JSON.stringify(inner);
  },
  // Cut.
  (next, { holder, name }) => {
    const inner = holder[name];
    if (typeof inner === 'string') holder[name] = inner.slice(0, below(next, inner.length + 1));
    else if (Array.isArray(inner)) inner.length = below(next, inner.length + 1);
  },
  // Nested.
  (next, { holder, name }) => {
    const depth = oneOf(next, [1, 1, 2, 50]);
    for (let i = 0; i < depth; i += 1) {
      holder[name] = next() < 0.5 ? [holder[name]] : { [name]: holder[name] };
    }
  },
  // Something from elsewhere in the same answer.
  (next, { holder, name }, all) => {
    const other = oneOf(next, all);
    holder[name] = structuredClone(other.holder[other.name]);
  },
  // Twice, also under another name.
  (next, { holder, name }) => {
    const copy = structuredClone(holder[name]);
    if (Array.isArray(holder)) holder.push(copy);
    else holder[oneOf(next, ['id', 'status', 'elements', `${name}s`])] = copy;
  },
];

/** What stands in a text for `"__proto__"` until it is written: JavaScript would take the name at once. */
const PROTO = '"a_proto_member"';
const HUGE = ['1e999', '-1e999', '1e-999', `1${'0'.repeat(400)}`, '-0', '18446744073709551616'];

const STATUSES = [200, 200, 200, 200, 201, 202, 204, 206, 302, 400, 401, 403, 404, 408].concat([
  409, 413, 422, 426, 429, 500, 502, 503, 504, 599, 0, 100, 999,
]);

/** The answer number `n` of a key; about a third keep the status and lose nothing but their shape. */
function bent(next: Next, good: readonly Sent[]): Sent {
  const from = oneOf(next, good);
  const sent: Sent = { ...from, headers: { ...from.headers } };
  let text = from.text;
  if (text !== '') {
    const root = { x: JSON.parse(text) };
    for (let left = 1 + below(next, 3); left > 0; left -= 1) {
      const places = placesIn(root);
      // One member of `__proto__` with the whole answer in it.
      const place = oneOf(next, places);
      const inner = place.holder[place.name];
      if (next() < 0.08 && typeof inner === 'object' && inner !== null && !Array.isArray(inner)) {
        (inner as Holder).a_proto_member = structuredClone(root.x);
      } else oneOf(next, BENDS)(next, place, places);
    }
    text = (JSON.stringify(root.x) ?? '').replaceAll(PROTO, '"__proto__"');
  }
  const how = next();
  if (how < 0.12) text = text.slice(0, below(next, text.length + 1));
  else if (how < 0.2) {
    const at = below(next, text.length + 1);
    text =
      text.slice(0, at) + oneOf(next, ['"', '{', ']', ',', '\\', '\0', TOKEN]) + text.slice(at);
  } else if (how < 0.3) {
    const numbers = [...text.matchAll(/(?<=[:[,])-?\d+(?=[,}\]])/g)];
    const found = numbers.length === 0 ? undefined : oneOf(next, numbers);
    if (found !== undefined) {
      const end = found.index + found[0].length;
      text = text.slice(0, found.index) + oneOf(next, HUGE) + text.slice(end);
    }
  }
  sent.text = text;
  const change = next();
  if (change < 0.25) sent.status = oneOf(next, STATUSES);
  if (change < 0.15) {
    // An error that can be read, with something planted.
    const body = { status: sent.status, message: `${TOKEN} ${ADDRESS}`, code: ADDRESS };
    if (next() < 0.7) sent.text = JSON.stringify(body);
  }
  for (const name of Object.keys(sent.headers)) {
    const what = next();
    if (what < 0.1) delete sent.headers[name];
    else if (what < 0.2) {
      sent.headers[name] = oneOf(next, ['', ' ', '""', TOKEN, 'x'.repeat(9_000), '\0', '7']);
    }
  }
  return sent;
}

// ---------- what an answer must be ----------

const isText = (x: unknown): x is string => typeof x === 'string' && x !== '';
const isObject = (x: unknown): x is Holder => typeof x === 'object' && x !== null;
function parsed(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    return undefined;
  }
}
const memberOf = (x: unknown, name: string): unknown =>
  isObject(x) && Object.hasOwn(x, name) ? x[name] : undefined;
const inside = (x: unknown, names: readonly string[]): unknown => names.reduce(memberOf, x);
/** Neither null nor empty: as the run over recorded answers has it. */
const stands = (x: unknown) => x !== undefined && x !== null && x !== '';

const SINCE = Date.parse('2027-01-15T07:57:30.000Z');
const ACTIONS = ['COMMENT', 'ADMIN_COMMENT', 'COMMENT_EDIT', 'COMMENT_DELETE'];
/** A row that a reader may pass over although something is missing in it. */
const PASSED_OVER: Partial<Record<RequestKey, (row: unknown) => boolean>> = {
  // Another state than approved, or a brand.
  'accounts.list': (row) => {
    const state = memberOf(row, 'state');
    const urn = memberOf(row, 'organizationTarget') ?? memberOf(row, 'organization');
    if (isText(state) && state !== 'APPROVED') return true;
    return isText(urn) && /^urn:li:(?!organization:)\w+:/.test(urn);
  },
  // No post of the page itself, or one older than the sending.
  'look.list': (row) => {
    const time = Number(memberOf(row, 'publishedAt') ?? memberOf(row, 'createdAt'));
    const created = Number(memberOf(row, 'createdAt'));
    return (
      memberOf(row, 'lifecycleState') === 'DRAFT' ||
      inside(row, ['distribution', 'feedDistribution']) === 'NONE' ||
      inside(row, ['adContext', 'isDsc']) === true ||
      isText(inside(row, ['reshareContext', 'parent'])) ||
      isText(inside(row, ['reshareContext', 'root'])) ||
      (time > 0 && time < SINCE) ||
      (created > 0 && created < SINCE)
    );
  },
  'notices.list': (row) => {
    const action = memberOf(row, 'action');
    return isText(action) && !ACTIONS.includes(action);
  },
};
/** Of two names for the same thing one is enough. */
const EITHER: Readonly<Record<string, string>> = {
  organizationTarget: 'organization',
  share: 'ugcPost',
  ugcPost: 'share',
};

/** What of `needs` is missing in an answer that a reader took for good. */
function missingIn(key: RequestKey, needs: readonly string[], sent: Sent): string[] {
  const json = parsed(sent.text);
  return needs.filter((path) => {
    const [part, ...names] = path.split('.');
    if (part === 'headers') return !stands(sent.headers[names.join('.')]);
    // Of a list every row has to have it, however many there are.
    const place = names.findIndex((name) => /^\d$/.test(name));
    if (place >= 0) {
      const list = inside(json, names.slice(0, place));
      const [last = '', ...more] = names.slice(place + 1).reverse();
      return (
        !Array.isArray(list) ||
        list.some((row) => {
          const holder = inside(row, more.reverse());
          const has = [last, EITHER[last] ?? last].some((name) => stands(memberOf(holder, name)));
          return !has && !PASSED_OVER[key]?.(row);
        })
      );
    }
    // An organisation about which LinkedIn's own 404 stands there is told as not available.
    if (key === 'accounts.names') {
      const id = names[1] as string;
      if (inside(json, ['errors', id, 'status']) === 404) return false;
    }
    return !stands(inside(json, names));
  });
}

/** Whether a 4xx says something: LinkedIn's error of this very status. */
function isReadable({ status, text }: Sent): boolean {
  const json = parsed(text);
  return memberOf(json, 'status') === status && typeof memberOf(json, 'message') === 'string';
}

const GOOD: Partial<Record<RequestKey, readonly number[]>> = {
  'image.upload': [201],
  'comments.answer': [200, 201],
  edit: [204],
  remove: [204],
};
const statusesOf = (key: RequestKey) => GOOD[key] ?? (key.startsWith('post.') ? [201] : [200]);

/** Every text of a value, its names too. */
function textsIn(x: unknown): string[] {
  if (typeof x === 'string') return [x];
  if (!isObject(x)) return [];
  return Object.entries(x).flatMap(([name, inner]) => [name, ...textsIn(inner)]);
}

/** Throws when `said` is no answer that may be given to `sent`. */
function judge(key: RequestKey, entry: Recorded, sent: Sent, said: WireAnswer<unknown>): void {
  const isNotice = key === 'comments.notice';
  const { status } = sent;
  if (!said.ok) {
    const { error } = said;
    expect(Object.keys(error).sort()).toEqual(['class', 'code', 'retryAfterMs']);
    expect(CODES).toContain(error.code);
    expect(PIECES.filter((piece) => JSON.stringify(error).includes(piece))).toEqual([]);
    const isLost = status < 400 || status > 499 || status === 408 || !isReadable(sent);
    // A good status, where a file has failed at LinkedIn, is the one way to another class.
    const isTold = statusesOf(key).includes(status);
    if (isLost && !isTold && !isNotice) expect(error.class).toBe('unclear');
    return;
  }
  // LinkedIn says so of a post without comments.
  if (key === 'comments.list' && status === 404 && isReadable(sent)) {
    expect(said.value).toEqual({ items: [], next: null });
    return;
  }
  if (!isNotice) expect(statusesOf(key)).toContain(status);
  if (isNotice) {
    const entries = memberOf(parsed(sent.text), 'notifications') as unknown[];
    const whole = entries.filter(
      (x) =>
        ACTIONS.includes(memberOf(x, 'action') as string) &&
        isText(memberOf(x, 'organizationalEntity')) &&
        isText(memberOf(x, 'generatedActivity')),
    );
    expect((said.value as unknown[]).length).toBeLessThanOrEqual(whole.length);
  } else expect(missingIn(key, entry.needs, sent)).toEqual([]);
  if (key === 'look.list') {
    // A post that another account wrote is never a candidate.
    const own = (memberOf(parsed(sent.text), 'elements') as unknown[])
      .filter((x) => String(memberOf(x, 'author') ?? ':1000001').endsWith(':1000001'))
      .map((x) => memberOf(x, 'id'));
    const { posts } = said.value as { posts: { externalId: string }[] };
    for (const { externalId } of posts) expect(own).toContain(externalId);
  }
  // Every text can be stored, and every id was told.
  const told = `${sent.text}${Object.values(sent.headers).join(' ')}`;
  const asked = `${JSON.stringify(entry.build())} 7000000000000000001 EXAMPLE1 EXAMPLE2 EXAMPLE3 EXAMPLE7`;
  for (const text of textsIn(said.value)) {
    expect(/\0|\p{Cs}/u.test(text)).toBe(false);
    for (const [, ids = ''] of text.matchAll(/urn:li:\w+:(\(.*?\)|[\w-]+)/g)) {
      for (const id of ids.match(/[\w-]{5,}/g) ?? []) {
        expect(told.includes(id) || asked.includes(id), `${id} is made up`).toBe(true);
      }
    }
  }
}

// ---------- the tests ----------

const RUNS = 2_000;
const SEED = 20261225;
const entries = KEYS.map((key) => [key, REQUESTS[key] as Recorded] as const);

describe('2,000 broken answers', () => {
  it.each(entries)('to %s', (key, entry) => {
    const good = recordedOf(key);
    const next = chance(SEED + KEYS.indexOf(key));
    let [believed, refused] = [0, 0];
    for (let n = 0; n < RUNS; n += 1) {
      const sent = bent(next, good);
      let said: WireAnswer<unknown> | null = null;
      try {
        said = entry.read(response(sent));
        judge(key, entry, sent, said);
      } catch (error) {
        const shown = JSON.stringify({ n, ...sent, said }).slice(0, 4_000);
        throw new Error(`${(error as Error).message}\n${shown}`);
      }
      if (said.ok) believed += 1;
      else refused += 1;
    }
    // Else the run would prove nothing about one of the two.
    expect(believed).toBeGreaterThan(20);
    expect(refused).toBeGreaterThan(200);
  });
});

describe('an answer without a readable body', () => {
  const texts = ['', ' ', 'OK', '<html></html>', '{"status":', 'null', '[]', '{}', `"${TOKEN}"`];
  const LOST = [500, 501, 502, 503, 504, 507, 520, 599];

  it.each(entries)('to %s is unclear at 401, 403, 404, 409, 422 and 429', (key, entry) => {
    if (key === 'comments.notice') return expect(entry.build()).toBeNull();
    for (const status of [401, 403, 404, 409, 422, 429]) {
      // The body of another status, one that lacks its words, and one whose status is a text.
      const near = [
        { status: 400, message: 'x' },
        { status },
        { status: `${status}`, message: 'x' },
      ];
      for (const text of [...texts, ...near.map((body) => JSON.stringify(body))]) {
        const said = entry.read(response({ status, headers: { 'retry-after': '60' }, text }));
        expect(said, `${status} ${text}`).toMatchObject({ ok: false, error: { class: 'unclear' } });
      }
    }
  });

  it.each(entries)('to %s is unclear at every 5xx, also with one', (key, entry) => {
    if (key === 'comments.notice') return expect(entry.build()).toBeNull();
    for (const status of LOST) {
      const errors = ['EXPIRED_UPLOAD_URL', 'NOT_FOUND', 'x'].map((code) => ({
        status,
        code,
        message: code,
      }));
      const good = recordedOf(key).map(({ text }) => text);
      for (const text of [...texts, ...errors.map((body) => JSON.stringify(body)), ...good]) {
        for (const headers of [{}, ...recordedOf(key).map((sent) => sent.headers)]) {
          const said = entry.read(response({ status, headers, text }));
          expect(said, `${status} ${text}`).toMatchObject({
            ok: false,
            error: { class: 'unclear', code: 'unclear', retryAfterMs: null },
          });
        }
      }
    }
  });
});

describe('what follows from a success', () => {
  // A reader must not hand on what no builder takes: the caller would stand before a throw.
  const going = CALLS.filter(({ after }) => after !== undefined);

  it.each(going.map((call) => [call.name, call] as const))(
    '%s: can be asked for',
    (_name, call) => {
      const good = recordedOf(call.key, /^answer/);
      const next = chance(SEED);
      let count = 0;
      for (let n = 0; n < 1_000; n += 1) {
        const sent = n < good.length ? (good[n] as Sent) : bent(next, good);
        const said = call.read(response(sent));
        if (!said.ok) continue;
        count += 1;
        try {
          const r = call.after?.(said.value) ?? null;
          if (r === null) continue;
          const account = linkedin.accountOf(r);
          const isForNobody = r.uploadOf !== undefined || call.member === 'accounts';
          expect(account).toBe(isForNobody ? null : '1000001');
        } catch (error) {
          throw new Error(`${(error as Error).message}\n${JSON.stringify({ n, ...sent })}`);
        }
      }
      // Those whose recorded answers are for other ids or a file of another size are few.
      if (call.key !== 'look.one' && call.key !== 'names.people') expect(count).toBeGreaterThan(5);
    },
  );
});

describe('an answer as large as the gate lets in', () => {
  const MOST = 1_000_000;
  const RUNS_OF = [
    '{',
    '[',
    '\\',
    '#a',
    '{hashtag|\\#|',
    '@[',
    'https://a.example/',
    '(urn:li:',
    '"',
    ' ',
    'é',
  ];

  it.each(entries)('to %s is read at once', (key, entry) => {
    const [good] = recordedOf(key, /^answer\.json$/) as [Sent];
    // Their page promises a status and nothing of the body; that of `video.finish` is read all the same.
    const isByStatus = ['image.upload', 'edit', 'remove'].includes(key);
    for (const run of RUNS_OF) {
      const long = run.repeat(Math.floor(MOST / run.length / (JSON.stringify(run).length - 1)));
      // As the whole body, and as the longest text of a good one.
      expect(entry.read(response({ ...good, headers: {}, text: long })).ok).toBe(isByStatus);
      if (good.text === '') continue;
      const root = { x: JSON.parse(good.text) };
      const words = placesIn(root).filter(({ name }) =>
        ['commentary', 'text', 'message'].includes(name),
      );
      for (const { holder, name } of words.slice(0, 1)) {
        if (typeof holder[name] !== 'string') continue;
        holder[name] = long;
        expect(entry.read(response({ ...good, text: JSON.stringify(root.x) })).ok).toBe(true);
      }
    }
    for (const deep of ['[', '{"elements":']) {
      const text = deep.repeat(MOST / 20);
      expect(entry.read(response({ ...good, headers: {}, text })).ok).toBe(isByStatus);
    }
  });
});
