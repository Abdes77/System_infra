// @vitest-environment node
// Every reader of both wires against answers of somebody who may choose each byte: the recorded answers of
// `recorded/`, cut, bent, nested and retyped, with a fixed seed. No reader throws or hangs, no error holds a
// piece of the answer, every code is one of the list written here, and a success stands only on the member
// its value is made of.
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  type CommentNotice,
  NO_ACCOUNT_FACTS,
  NOTHING_PREPARED,
  type PostWire,
  type SendPlan,
  type WireAccount,
  type WireAnswer,
  type WireResponse,
} from '@erp/posts';
import { describe, expect, it } from 'vitest';
import { type Random, seeded } from '../../ads-signals/test/random.ts';
import { json, mediaOf, planOf } from '../../posts/test/walk/run.ts';
import { facebook } from '../src/facebook/wire.ts';
import { instagram } from '../src/instagram/wire.ts';
import type { RequestKey } from './recorded/keys.ts';
import { REQUESTS } from './recorded/requests.ts';

const ANSWERS = 2_000;

// ---------- what is ours ----------

const CODES = [
  ...['account_restricted', 'already_public', 'blocked', 'by_hand', 'draft_gone', 'duplicate'],
  ...['gone_or_no_right', 'invalid', 'link', 'media', 'no_figures', 'no_right', 'not_ready'],
  ...['not_supported', 'quota', 'rate', 'role_missing', 'signed_out', 'text', 'unknown', 'upload'],
  ...['wrong_proof', 'wrong_token'],
];
/** The four codes by which Meta says that there are no figures, which is an answer. */
const NO_FIGURES = [2874008, 2932001, 2932004, 2932010];
const REEL_STATES = [
  ...['error', 'expired', 'processing', 'ready', 'uploading', 'upload_failed', 'upload_complete'],
];
const CONTAINER_STATES = ['PUBLISHED', 'FINISHED', 'IN_PROGRESS', 'EXPIRED', 'ERROR'];

// ---------- the readers ----------

const PAGE: WireAccount = planOf('3001').account;
const INSTAGRAM: WireAccount = {
  externalId: '17841400000000001',
  parentExternalId: '3001',
  facts: NO_ACCOUNT_FACTS,
};

/** Judged on the JSON as the engine reads it, not by the package's own helpers. */
const at = (x: unknown, ...path: (string | number)[]): unknown =>
  path.reduce<unknown>(
    (value, name) =>
      typeof value === 'object' && value !== null && Object.hasOwn(value, name)
        ? (value as Record<string | number, unknown>)[name]
        : undefined,
    x,
  );
const isId = (x: unknown) =>
  (typeof x === 'string' || typeof x === 'number') && /^[1-9]\d*(?:_[1-9]\d*)?$/.test(String(x));
const isText = (x: unknown) => typeof x === 'string' && x !== '';
const isTime = (x: unknown) => (isText(x) || typeof x === 'number') && x !== '';
const isTrue = (x: unknown) => x === true || x === 'true';
const isWhole = (x: unknown) => /^\d+(?:\.0*)?(?:e\+?\d+)?$/i.test(String(x));
/** A list, also an empty one, in which every entry has what counts. */
const listOf = (body: unknown, whole: (entry: unknown) => boolean) => {
  const data = at(body, 'data');
  return Array.isArray(data) && data.every(whole);
};
const hasId = (entry: unknown) => isId(at(entry, 'id'));
const hasLimit = (body: unknown) =>
  isWhole(at(body, 'data', 0, 'quota_usage')) &&
  isWhole(at(body, 'data', 0, 'config', 'quota_total'));
const hasReelState = (body: unknown) =>
  at(body, 'status', 'publishing_phase', 'publish_status') === 'published' ||
  REEL_STATES.includes(at(body, 'status', 'video_status') as string);
const hasContainerState = (body: unknown) =>
  CONTAINER_STATES.includes(at(body, 'status_code') as string);
const isDone = (body: unknown) => isTrue(at(body, 'success'));

interface Reader {
  name: string;
  /** The members of the wires that this reads with. */
  members: readonly string[];
  /** Whose recorded answers are bent. */
  key: RequestKey;
  read(r: WireResponse): WireAnswer<unknown>;
  /** Whether the body holds the member a good answer is made of. */
  proves(body: unknown): boolean;
}
const reader = (
  key: RequestKey,
  members: readonly string[],
  proves: Reader['proves'],
  read: Reader['read'] | null = null,
  name: string = key,
): Reader => {
  const recorded = REQUESTS[key];
  if (recorded === undefined) throw new Error(`${key} is not recorded`);
  return { name, members, key, read: read ?? recorded.read, proves };
};

const onPage = facebook.comments as Required<NonNullable<PostWire['comments']>>;
const onMedium = instagram.comments as Required<NonNullable<PostWire['comments']>>;
const figuresOf = (wire: PostWire) => wire.figures as NonNullable<PostWire['figures']>;
const two = [mediaOf(), mediaOf({ mediaId: 'm2' })];
const WORDS: SendPlan = planOf('3001', { sentAt: '2027-01-04T07:59:00.000Z' });
const ROW: SendPlan = { ...planOf('0', { media: two }), account: INSTAGRAM };
const CHILDREN = {
  ...NOTHING_PREPARED,
  values: { files: '["m1","m2"]', 'child.0': '5001', 'child.1': '5002' },
};

const entryWithTime = (time: string) => (entry: unknown) => hasId(entry) && isTime(at(entry, time));
const isComment = (time: string) => (body: unknown) =>
  entryWithTime(time)(body) && (isId(at(body, 'from', 'id')) || at(body, 'user') !== undefined);
const isEntryOfApp = (body: unknown) => Array.isArray(at(body, 'data'));

const READERS: readonly Reader[] = [
  reader('accounts', ['facebook.readAccounts', 'instagram.readAccounts'], (body) =>
    listOf(body, (entry) => hasId(entry) && isText(at(entry, 'name'))),
  ),
  reader('granted', ['facebook.readGranted', 'instagram.readGranted'], (body) =>
    listOf(body, (entry) => isText(at(entry, 'permission')) && isText(at(entry, 'status'))),
  ),
  reader('facts', ['instagram.readFacts'], hasLimit),
  reader(
    'facts',
    ['facebook.readFacts'],
    (body) => String(at(body, 'id')) === '3001',
    (r) => (facebook.readFacts as NonNullable<PostWire['readFacts']>)(r, PAGE),
    'facts of a Page',
  ),
  reader('fb.photo', ['facebook.readPrepare'], hasId),
  reader('fb.post', ['facebook.readPublish'], hasId),
  reader('fb.post', [], hasId, (r) => facebook.readPublish(r, WORDS, NOTHING_PREPARED), 'words'),
  reader(
    'fb.reel.start',
    [],
    (body) => isId(at(body, 'video_id')) && isText(at(body, 'upload_url')),
  ),
  reader('fb.reel.upload', [], isDone),
  reader('fb.reel.status', [], hasReelState),
  reader('fb.reel.finish', [], isDone),
  reader('ig.child', ['instagram.readPrepare'], hasId),
  reader('ig.container', [], hasId),
  reader('ig.container', [], hasId, (r) => instagram.readPrepare(r, ROW, CHILDREN), 'a whole row'),
  reader('ig.reel', [], hasId),
  reader('ig.status', [], hasContainerState),
  reader('ig.limit', [], hasLimit),
  reader('ig.publish', ['instagram.readPublish'], hasId),
  reader('fb.look.feed', ['facebook.readLook'], (body) => listOf(body, hasId)),
  reader('fb.look.reel', [], hasReelState),
  reader('ig.look.container', ['instagram.readLook'], hasContainerState),
  reader('ig.look.media', [], (body) => listOf(body, hasId)),
  reader('fb.edit', ['facebook.errorOf'], isDone),
  reader('fb.remove', [], isDone),
  reader('ig.remove', ['instagram.errorOf'], isDone),
  reader('fb.comments.list', ['facebook.comments.list.read'], (body) =>
    listOf(body, entryWithTime('created_time')),
  ),
  reader(
    'fb.comments.list',
    [],
    (body) => listOf(body, entryWithTime('created_time')),
    (r) => onPage.list.read(r, PAGE, '3001_9001', '9001_9101', 'Qx'),
    'fb.comments.list below a comment',
  ),
  reader('fb.comments.one', ['facebook.comments.one.read'], isComment('created_time')),
  reader('fb.comments.answer', ['facebook.comments.answer.read'], hasId),
  reader('fb.comments.hide', [], isDone),
  reader('ig.comments.list', ['instagram.comments.list.read'], (body) =>
    listOf(body, entryWithTime('timestamp')),
  ),
  reader('ig.comments.replies', [], (body) => listOf(body, entryWithTime('timestamp'))),
  reader(
    'ig.comments.one',
    ['instagram.comments.one.read'],
    (body) => isComment('timestamp')(body) && isId(at(body, 'media', 'id')),
  ),
  reader('ig.comments.answer', ['instagram.comments.answer.read'], hasId),
  reader('ig.comments.hide', [], isDone),
  reader('fb.fields.read', ['facebook.comments.fields.read'], isEntryOfApp),
  reader('fb.fields.write', [], isDone),
  reader('fb.figures.post', ['facebook.figures.read'], isEntryOfApp),
  reader('fb.figures.reel', [], isEntryOfApp),
  reader('ig.figures', ['instagram.figures.read'], isEntryOfApp),
];
/** Read a notice and a signature: they answer with a list or null, and with true or false. */
const HOOKS = ['hook.read', 'hook.verify'].flatMap((name) => [
  `facebook.comments.${name}`,
  `instagram.comments.${name}`,
]);

// ---------- the answers ----------

const TOKEN = 'EAAplantedtoken';
const SIGNED = 'https://files.example/planted.jpg?signature=planted';
const isPlanted = (text: string) => text.includes('planted');

interface Good {
  status: number;
  headers: Record<string, string>;
  body: unknown;
}
const root = join(dirname(fileURLToPath(import.meta.url)), 'recorded');
/** The recorded answers of a key, the good ones first. */
function recordedOf(key: string): Good[] {
  const dir = join(root, key);
  const names = existsSync(dir) ? readdirSync(dir).filter((n) => n !== 'request.json') : [];
  return names.sort().map((name) => {
    const { answer } = JSON.parse(readFileSync(join(dir, name), 'utf8'));
    return { status: answer.status ?? 200, headers: answer.headers ?? {}, body: answer.body ?? {} };
  });
}

/** Written as it stands between the two marks, and not as a text: numbers no `JSON.stringify` writes. */
const RAW = /"@@([^"@]+)@@"/g;
const deep = (depth: number) => `@@${'['.repeat(depth)}${']'.repeat(depth)}@@`;
const STRANGE: readonly unknown[] = [
  ...[null, true, false, 0, -1, 1.5, '', ' ', 'x', '0', '-1', '1.5', 'true', 'false', [], {}, [[]]],
  ...['3001', 3001, '4002_9001', '3001_9001_1', '9'.repeat(20), '9'.repeat(21), '9'.repeat(4_000)],
  ...[
    '@@1e400@@',
    '@@-1e400@@',
    '@@1e-400@@',
    '@@17841400000000001@@',
    '@@3001.00000000000000001@@',
  ],
  ...[`@@${'9'.repeat(5_000)}@@`, '@@1.7e19@@', deep(3_000), '\0', '\uD83D', '\u202E3001', '٣٠٠١'],
  ...[TOKEN, SIGNED, `{{secret:oauthAccessToken}}`, { id: TOKEN }, [TOKEN, SIGNED], ['x', null]],
  ...['2026-02-30T00:00:00+0000', '2026-12-24T09:00:00+0000', '99999999999999', { length: 1e9 }],
  ...['published', 'ready', 'error', 'FINISHED', 'EXPIRED', 'granted', 'constructor', '__proto__'],
];
/** A fresh one each time: a later change goes into it too. */
const strange = (random: Random): unknown => structuredClone(random.pick(STRANGE));
const NAMES = ['__proto__', 'constructor', 'toString', 'error', 'data', 'id', 'success', 'paging'];
const errorBody = (random: Random) => ({
  error: {
    message: `Text ${TOKEN}`,
    type: 'OAuthException',
    code: random.pick<unknown>([
      1,
      4,
      10,
      100,
      190,
      200,
      368,
      803,
      9007,
      36003,
      ...NO_FIGURES,
      'x',
    ]),
    error_subcode: random.pick<unknown>([undefined, 33, 492, 2207027, 2207020, null, TOKEN]),
    is_transient: random.pick<unknown>([undefined, false, true]),
    error_user_title: TOKEN,
    error_user_msg: SIGNED,
    fbtrace_id: TOKEN,
  },
});
const PAGING = {
  cursors: { after: 'Qg' },
  next: `https://graph.facebook.com/x?access_token=${TOKEN}`,
};

type Members = Record<string, unknown> | unknown[];
/** Every object and list in a body, itself among them. */
const partsOf = (x: unknown): Members[] =>
  typeof x === 'object' && x !== null ? [x as Members, ...Object.values(x).flatMap(partsOf)] : [];
/** An own member, also `__proto__`, which an assignment would lose. */
const set = (part: Members, name: string, value: unknown) =>
  Object.defineProperty(part, name, {
    value,
    enumerable: true,
    configurable: true,
    writable: true,
  });

/** One change of the body in place; the body that comes out. */
function bend(random: Random, body: unknown): unknown {
  const parts = partsOf(body);
  if (parts.length === 0) return body;
  const part = random.pick(parts);
  const names = Object.keys(part);
  const name = names.length === 0 ? null : random.pick(names);
  switch (random.below(9)) {
    case 0:
      if (Array.isArray(part)) part.splice(random.below(part.length + 1), 1);
      else if (name !== null) Reflect.deleteProperty(part, name);
      return body;
    case 1:
    case 2:
    case 3:
      if (name !== null) set(part, name, strange(random));
      return body;
    case 4:
      if (name !== null) {
        const inner = structuredClone(at(part, name));
        set(
          part,
          name,
          random.pick([[inner], { data: inner }, { id: inner }, [inner, structuredClone(inner)]]),
        );
      }
      return body;
    case 5:
      set(part, Array.isArray(part) ? String(part.length) : random.pick(NAMES), strange(random));
      return body;
    case 6:
      if (typeof body === 'object' && body !== null)
        set(body as Members, 'paging', structuredClone(PAGING));
      return body;
    case 7:
      return random.pick<unknown>([
        [body],
        { data: body },
        body,
        { ...errorBody(random), ...(body as object) },
      ]);
    default:
      if (Array.isArray(part) && part.length > 0) part.push(structuredClone(random.pick(part)));
      return body;
  }
}

const STATUSES = [100, 201, 204, 302, 400, 400, 400, 401, 403, 404, 408, 429, 500, 502, 503, 599];
const HEADERS: Record<string, string>[] = [
  { 'retry-after': '7' },
  { 'retry-after': TOKEN },
  { 'retry-after': '9'.repeat(400) },
  { 'x-business-use-case-usage': `{"1":[{"estimated_time_to_regain_access":5,"x":"${TOKEN}"}]}` },
  { 'x-business-use-case-usage': '['.repeat(3_000) },
];

/** One answer: status, headers, and the bytes with what the engine reads in them. */
function answerOf(random: Random, all: readonly Good[]): { r: WireResponse; body: unknown } {
  const good = random.pick(all);
  let json: unknown = structuredClone(good.body);
  for (let left = random.below(4); left > 0; left -= 1) json = bend(random, json);
  let { status } = good;
  if (random.chance(20)) status = random.pick(STATUSES);
  if (random.chance(10)) json = errorBody(random);
  let text = (JSON.stringify(json) ?? '').replace(RAW, '$1');
  if (random.chance(8)) text = text.slice(0, random.below(text.length + 1));
  if (random.chance(3))
    text = random.pick(['', '<html>planted</html>', 'null', '[]', `"${TOKEN}"`]);
  const bytes = new TextEncoder().encode(text);
  if (random.chance(2) && bytes.length > 0) bytes[random.below(bytes.length)] = 0xff;
  const headers = random.chance(15) ? random.pick(HEADERS) : good.headers;
  let body: unknown;
  try {
    body = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(bytes));
  } catch {
    // Neither JSON nor UTF-8: no success can stand on it.
  }
  return { r: { status, headers, body: bytes }, body };
}

const shown = ({ r }: { r: WireResponse }) =>
  `${r.status} ${JSON.stringify(r.headers).slice(0, 200)} ${new TextDecoder().decode(r.body).slice(0, 600)}`;
const check = (holds: boolean, problem: string, answer: { r: WireResponse }) => {
  if (!holds) throw new Error(`${problem}: ${shown(answer)}`);
};

// ---------- what is asked of each ----------

describe('2,000 broken answers', () => {
  it('every reader of both wires is among them', () => {
    const readersOf = (x: object, before: string): string[] =>
      Object.keys(x).flatMap((name) => {
        const value: unknown = Reflect.get(x, name);
        if (typeof value === 'function') {
          return /^(?:read.*|verify|errorOf)$/.test(name) ? [`${before}${name}`] : [];
        }
        const goesOn = typeof value === 'object' && value !== null && !Array.isArray(value);
        return goesOn ? readersOf(value, `${before}${name}.`) : [];
      });
    const all = [...readersOf(facebook, 'facebook.'), ...readersOf(instagram, 'instagram.')];
    expect([...READERS.flatMap((x) => x.members), ...HOOKS].sort()).toEqual(all.sort());
    const keys = new Set(READERS.map(({ key }) => key));
    const missing = Object.keys(REQUESTS).filter((key) => !keys.has(key as RequestKey));
    expect(missing).toEqual(['fb.notice', 'ig.notice']);
  });

  it.each(READERS.map((x, i) => ({ ...x, seed: 20_270_104 + i })))('$name', (x) => {
    const random = seeded(x.seed);
    const page = { status: 200, headers: {}, body: { id: '3001' } };
    const all = x.name === 'facts of a Page' ? [page] : recordedOf(x.key);
    expect(all.length).toBeGreaterThan(0);
    const count = { good: 0, bad: 0 };
    for (let i = 0; i < ANSWERS; i += 1) {
      const answer = answerOf(random, all);
      const { status } = answer.r;
      let read: WireAnswer<unknown>;
      try {
        read = x.read(answer.r);
      } catch (error) {
        throw new Error(`${x.name} throws ${String(error).slice(0, 200)}: ${shown(answer)}`);
      }
      if (read.ok) {
        count.good += 1;
        const hasNone =
          x.name.includes('figures') &&
          status >= 400 &&
          status < 500 &&
          NO_FIGURES.includes(at(answer.body, 'error', 'code') as number);
        if (hasNone) {
          const values = read.value as { value: unknown }[];
          check(values.length > 0 && values.every((v) => v.value === null), 'not null', answer);
          continue;
        }
        check(status >= 200 && status < 300, `${x.name} succeeds with ${status}`, answer);
        check(at(answer.body, 'error') === undefined, 'a success beside an error', answer);
        check(x.proves(answer.body), `${x.name} succeeds without what it is made of`, answer);
        // The id kept is the one that was said, sign for sign.
        const said = at(answer.body, 'id');
        if (x.proves === hasId && typeof said === 'string') {
          check(JSON.stringify(read.value).includes(`"${said}"`), 'another id', answer);
        }
        const code = at(read.value, 'code');
        check(code === undefined || CODES.includes(code as string), 'a foreign code', answer);
        continue;
      }
      count.bad += 1;
      const { class: kind, code, retryAfterMs } = read.error;
      check(!isPlanted(JSON.stringify(read)), 'the error holds a piece of the answer', answer);
      check(Object.keys(read.error).length === 3, 'more than class, code and wait', answer);
      check(CODES.includes(code), `${code} is none of our codes`, answer);
      check(status < 500 || kind === 'unclear', `${status} is ${kind}`, answer);
      const isWait = Number.isSafeInteger(retryAfterMs) && (retryAfterMs as number) >= 0;
      check(retryAfterMs === null || isWait, 'a wait that is none', answer);
    }
    // Without it all this could hold because nothing is ever read, or everything is.
    expect(count.good, 'good answers').toBeGreaterThan(100);
    expect(count.bad, 'bad answers').toBeGreaterThan(100);
  });

  it.each([
    ['facebook', 'fb.notice', onPage.hook],
    ['instagram', 'ig.notice', onMedium.hook],
  ] as const)('%s: a notice', (_name, key, hook) => {
    const random = seeded(20_270_199);
    const all = recordedOf(key);
    let found = 0;
    for (let i = 0; i < ANSWERS; i += 1) {
      const answer = answerOf(random, all);
      const { headers, body } = answer.r;
      expect(hook.verify({ ...headers, 'x-hub-signature-256': TOKEN }, body, 'secret')).toBe(false);
      expect(hook.verify(headers, body, '')).toBe(false);
      const read: readonly CommentNotice[] | null = hook.read(body);
      if (read === null) continue;
      const entries: unknown = at(answer.body, 'entry');
      check(Array.isArray(entries), 'a notice without an entry', answer);
      const accounts = (entries as unknown[]).map((entry) => at(entry, 'id'));
      for (const notice of read) {
        found += 1;
        check(isId(notice.externalId), 'a notice without the id of its comment', answer);
        // A bare number of 17 digits is rounded by the engine that judges here, so ours is rounded too.
        const isNamed = accounts.some((id) =>
          typeof id === 'number'
            ? id === Number(notice.accountExternalId)
            : id === notice.accountExternalId,
        );
        check(isNamed, 'an account no entry names', answer);
        check(notice.comment === null || isText(notice.comment.at), 'without a time', answer);
      }
    }
    expect(found).toBeGreaterThan(100);
  });
});

// ---------- the next page ----------

describe('the cursor of a next page', () => {
  const AT = '2027-01-04T07:59:30+0000';
  const NEXT = `https://graph.facebook.com/x?access_token=${TOKEN}`;
  const listed = (entry: object, after: unknown, next: unknown = NEXT) =>
    json(200, { data: [entry], paging: { cursors: { after }, next } });
  const LISTS: [string, object, (r: WireResponse) => WireAnswer<unknown>][] = [
    ['accounts', { id: '3001', name: 'A' }, (r) => facebook.readAccounts(r, null)],
    [
      'the feed',
      { id: '3001_9001', created_time: AT },
      (r) => facebook.readLook(r, WORDS, NOTHING_PREPARED, null),
    ],
    [
      'the media',
      { id: '9001', timestamp: AT },
      (r) => instagram.readLook(r, { ...WORDS, account: INSTAGRAM }, NOTHING_PREPARED, null),
    ],
    [
      'the comments of a post',
      { id: '9001_9101', created_time: AT },
      (r) => onPage.list.read(r, PAGE, '3001_9001', null, null),
    ],
    [
      'the comments of a medium',
      { id: '9101', timestamp: AT },
      (r) => onMedium.list.read(r, INSTAGRAM, '9001', null, null),
    ],
    [
      'the answers below a comment',
      { id: '9102', timestamp: AT },
      (r) => onMedium.list.read(r, INSTAGRAM, '9001', '9101', null),
    ],
  ];
  const UNCLEAR = { ok: false, error: { class: 'unclear', code: 'unknown', retryAfterMs: null } };
  const next = (read: WireAnswer<unknown>) => (read.ok ? at(read.value, 'next') : read);

  it.each(LISTS)('%s: one that is too long or cannot be kept is unclear', (_name, entry, read) => {
    expect(String(next(read(listed(entry, 'Qg'))))).toMatch(/^(?:media:)?Qg$/);
    expect(next(read(json(200, { data: [entry] })))).toBeNull();
    const bad = [
      'Q'.repeat(1_000_000),
      'Q\0g',
      '\0',
      '',
      null,
      7,
      ['Qg'],
      '\uD83D',
      '{{x}}',
      'Q\n',
    ];
    for (const after of [...bad, undefined]) {
      expect(read(listed(entry, after)), String(after).slice(0, 9)).toStrictEqual(UNCLEAR);
    }
  });

  it('the permissions hand none on: a list that goes on is unclear', () => {
    const entry = { permission: 'pages_show_list', status: 'granted' };
    for (const after of ['Qg', 'Q'.repeat(1_000_000), 'Q\0g']) {
      expect(facebook.readGranted?.(listed(entry, after))).toStrictEqual(UNCLEAR);
    }
  });

  it('nor do the webhook fields: beside our own entry a next page of any form changes nothing', () => {
    const ours = { id: '5001', subscribed_fields: ['feed'] };
    const pages: unknown[] = [
      { cursors: { after: 'Q'.repeat(1_000_000) }, next: NEXT },
      { cursors: { after: 'Q\0g' }, next: NEXT },
      ...[{ next: NEXT }, { next: '' }, { next: 7 }, { next: { a: 1 } }, 'x', 7, true],
    ];
    for (const paging of pages) {
      const read = (entry: object) =>
        onPage.fields.read(json(200, { data: [entry], paging }), '5001', PAGE);
      expect(read(ours)).toStrictEqual({ ok: true, value: ['feed'] });
      for (const other of [
        { ...ours, id: '5009' },
        { ...ours, id: '3001' },
      ]) {
        expect(read(other)).toStrictEqual(UNCLEAR);
      }
    }
  });
});

// ---------- answers made by hand ----------

describe('an answer that wants something', () => {
  const answered = figuresOf(facebook);

  it('a member that every object has is no member of the answer', () => {
    // Read as own members only: `{}` has a `constructor`, and an own `__proto__` is no parent.
    const inherited =
      '{"__proto__":{"id":"9001","data":[],"success":true,"status_code":"FINISHED"}}';
    const r: WireResponse = { status: 200, headers: {}, body: new TextEncoder().encode(inherited) };
    for (const { name, read } of READERS) expect(read(r).ok, name).toBe(false);
    expect({}).not.toHaveProperty('success');
  });

  it('a success that says no is none, whatever stands beside it', () => {
    let count = 0;
    for (const { key, read, name } of READERS) {
      for (const { status, body } of recordedOf(key)) {
        if (!read(json(status, body)).ok || status >= 300) continue;
        count += 1;
        for (const success of [false, 'false']) {
          const said = read(json(status, { ...(body as object), success }));
          expect(said.ok ? name : said.error.class).toBe('unclear');
        }
      }
    }
    expect(count).toBeGreaterThan(READERS.length);
  });

  // Each by itself: one reader whose time grows with the square of a list would hide in the sum of all, and
  // the sum alone comes near any limit on a busy machine.
  const wide = Object.fromEntries(Array.from({ length: 100_000 }, (_, i) => [`m${i}`, i]));
  // Whole for every reader of a list, so that none stops at the first entry.
  const many = Array.from({ length: 50_000 }, (_, i) => ({
    id: String(9_000_001 + i),
    name: 'A',
    permission: `p${i}`,
    status: 'granted',
    created_time: 1_798_102_800,
    timestamp: 1_798_102_800,
  }));
  const large = [[wide], many].map((data) => json(200, { data, id: '3001_9001' }));
  const LISTS = [
    ...['accounts', 'granted', 'fb.look.feed', 'ig.look.media'],
    ...['fb.comments.list', 'ig.comments.list', 'ig.comments.replies'],
  ];
  it.each(READERS)('$name: an entry of 100,000 members and a list of 50,000 take no time', (x) => {
    for (const r of large) {
      const from = performance.now();
      x.read(r);
      expect(performance.now() - from).toBeLessThan(1_000);
    }
    if (LISTS.includes(x.key)) expect(x.read(json(200, { data: many })).ok).toBe(true);
  });

  it('figures of another post beside ours are none of ours', () => {
    const metric = (id: string, value: unknown) => ({
      name: 'post_media_view',
      period: 'lifetime',
      values: [{ value }],
      id: `${id}/insights/post_media_view/lifetime`,
    });
    const shownIn = (data: object[]) => {
      const read = answered.read(json(200, { data }), ['3001_9001']);
      return read.ok ? read.value[0]?.value : read;
    };
    expect(shownIn([metric('3001_9001', 13)])).toBe(13);
    expect(shownIn([metric('4002_9001', 13)])).toBeNull();
    expect(shownIn([metric('3001_9001', 13), metric('4002_9001', 99)])).toBeNull();
    expect(shownIn([metric('3001_9001', '@@'), metric('3001_9001', 13)])).toBeNull();
  });
});
