// @vitest-environment node
// Both wires as one thing. Every request they can write, in every form and step: its address, headers,
// secrets and size, whose account it names, and what becomes of that when an id is another account's, by
// the caller or by hand. Then the seams between the files: a state means the same before the publishing and
// in a look, and what the shared contract of @erp/posts does not watch.
import {
  type AccountFacts,
  type FoundComment,
  type LookAnswer,
  NO_ACCOUNT_FACTS,
  NOTHING_PREPARED,
  type PostWire,
  type Prepared,
  type SendPlan,
  type WireAccount,
  type WireAnswer,
  type WirePage,
  type WireRequest,
  type WireWait,
} from '@erp/posts';
import { describe, expect, it } from 'vitest';
import { json, mediaOf, planOf } from '../../posts/test/walk/run.ts';
import { facebook } from '../src/facebook/wire.ts';
import { instagram } from '../src/instagram/wire.ts';
import { KEYS, type RequestKey } from './recorded/keys.ts';
import { REQUESTS } from './recorded/requests.ts';

type Wire = 'facebook' | 'instagram';
const WIRES: Record<Wire, PostWire> = { facebook, instagram };
const NOW = '2027-01-04T08:00:00.000Z';
const HOUR_LATER = '2027-01-04T09:00:00.000Z';

// ---------- the ids ----------

/** Each id a caller hands in. `odd`: a post of ours whose id begins with another number than the Page's. */
interface Ids {
  account: string;
  parent: string | null;
  post: string;
  odd: string;
  comment: string;
  /** The video of a Reel; the container at Instagram. */
  draft: string;
  /** What was uploaded for a row: photos, or the containers of the pictures. */
  part: string;
}
type Id = keyof Ids;

const OWN: Record<Wire, Ids> = {
  facebook: {
    account: '3001',
    parent: null,
    post: '3001_9001',
    odd: '7777_9001',
    comment: '9001_9101',
    draft: '8001',
    part: '7001',
  },
  instagram: {
    account: '17841400000000001',
    parent: '3001',
    post: '17920238422000001',
    odd: '17920238422000009',
    comment: '17870000000000001',
    draft: '17889455560000002',
    part: '17889455560000003',
  },
};
/** The same of another customer. The first of each is the ordinary one, the others are nearly as good. */
const FOREIGN: Record<Wire, Record<Id, readonly [string, ...string[]]>> = {
  facebook: {
    account: ['4002'],
    parent: ['4009'],
    post: ['4002_9005', '4002', '8005', '9005_9105'],
    odd: ['4002_9005', '4002', '8005'],
    comment: ['9005_9105', '4002_9105', '4002', '8005'],
    draft: ['8005', '4002'],
    part: ['7005', '4002'],
  },
  instagram: {
    account: ['17841499999999999'],
    parent: ['4002'],
    post: ['17920238499999999', '17841499999999999', '4002'],
    odd: ['17920238499999999'],
    comment: ['17870000099999999', '17841499999999999', '4002'],
    draft: ['17889455599999999', '17841499999999999'],
    part: ['17889455599999998', '17841499999999999'],
  },
};

// ---------- the requests ----------

const accountOf = (ids: Ids): WireAccount => ({
  externalId: ids.account,
  parentExternalId: ids.parent,
  facts: NO_ACCOUNT_FACTS,
});
const plan = (ids: Ids, more: Partial<SendPlan> = {}): SendPlan => ({
  ...planOf('0', { text: 'Open on Saturday.', ...more }),
  account: accountOf(ids),
});
const one = [mediaOf()];
const two = [mediaOf(), mediaOf({ mediaId: 'm2', url: 'https://files.example/two?signature=s' })];
const reel = [mediaOf({ kind: 'video', format: 'mp4', height: 1920, seconds: 30, ai: true })];
const done = (values: Record<string, string>, draftId: string | null = null): Prepared => ({
  ...NOTHING_PREPARED,
  values,
  draftId,
});
const FILE = { files: '["m1"]' };
const FILES = { files: '["m1","m2"]' };
const UPLOAD = 'https://rupload.facebook.com/video-upload/v27.0/8001';

/** Comments and the like, which `PostWire` has as may-be. */
const beside = (wire: Wire) => {
  const { edit, facts, figures, granted, remove, comments } = WIRES[wire] as Required<PostWire>;
  const { answer, fields, hide, list, one: single } = comments as Required<typeof comments>;
  return { edit, facts, figures, granted, remove, answer, fields, hide, list, one: single };
};
const F = beside('facebook');
const I = beside('instagram');

interface Form {
  wire: Wire;
  /** The path of the member in the wire, a colon, the form or step. */
  name: string;
  build(ids: Ids): WireRequest;
}
type Builds = Record<string, (ids: Ids) => WireRequest | null>;
const formsOf = (wire: Wire, builds: Builds): Form[] =>
  Object.entries(builds).map(([name, build]) => ({
    wire,
    name,
    build: (ids) => {
      const r = build(ids);
      if (r === null) throw new Error(`${name}: nothing is asked`);
      return r;
    },
  }));

/** Every form and step of every member that writes a request. */
const FORMS: readonly Form[] = [
  ...formsOf('facebook', {
    'accounts: the first page': () => facebook.accounts(null),
    'accounts: a later page': () => facebook.accounts('Q&=+/ ü;{'),
    'granted: all': () => F.granted(),
    'facts: the Page': (ids) => F.facts(accountOf(ids)),
    'prepare: the first photo': (ids) =>
      facebook.prepare(plan(ids, { media: two }), NOTHING_PREPARED),
    'prepare: the second photo': (ids) =>
      facebook.prepare(plan(ids, { media: two }), done({ ...FILES, 'photo.0': ids.part })),
    'prepare: a Reel begun': (ids) =>
      facebook.prepare(plan(ids, { media: reel }), NOTHING_PREPARED),
    'prepare: a Reel uploaded': (ids) =>
      facebook.prepare(plan(ids, { media: reel, now: NOW }), {
        ...done({ ...FILE, begun: NOW }, ids.draft),
        addresses: { reel: UPLOAD },
      }),
    'prepare: the state of a Reel': (ids) =>
      facebook.prepare(plan(ids, { media: reel }), done({ ...FILE, sent: '1' }, ids.draft)),
    'publish: words': (ids) => facebook.publish(plan(ids), NOTHING_PREPARED, 'k'),
    'publish: a link': (ids) =>
      facebook.publish(
        plan(ids, { link: { url: 'https://example.com/?ref=abc', title: null } }),
        NOTHING_PREPARED,
        'k',
      ),
    'publish: photos': (ids) =>
      facebook.publish(
        plan(ids, { media: two }),
        done({ ...FILES, 'photo.0': ids.part, 'photo.1': '7002' }),
        'k',
      ),
    'publish: a Reel': (ids) =>
      facebook.publish(
        plan(ids, { media: reel }),
        done({ ...FILE, sent: '1', ready: NOW }, ids.draft),
        'k',
      ),
    'look: the first page': (ids) => facebook.look(plan(ids), NOTHING_PREPARED, null),
    'look: a later page': (ids) => facebook.look(plan(ids), NOTHING_PREPARED, 'Q&=+/ ü;{'),
    'look: a Reel': (ids) => facebook.look(plan(ids, { media: reel }), done(FILE, ids.draft), null),
    'look: a Reel by its id': (ids) =>
      facebook.look(plan(ids, { media: reel, externalId: ids.draft }), NOTHING_PREPARED, null),
    'edit: a post': (ids) => F.edit(accountOf(ids), ids.post, 'Open on Sunday.'),
    'edit: a post of another number': (ids) => F.edit(accountOf(ids), ids.odd, 'Open on Sunday.'),
    'edit: a Reel': (ids) => F.edit(accountOf(ids), ids.draft, 'Open on Sunday.'),
    'remove: a post': (ids) => F.remove(accountOf(ids), ids.post),
    'remove: a post of another number': (ids) => F.remove(accountOf(ids), ids.odd),
    'remove: a Reel': (ids) => F.remove(accountOf(ids), ids.draft),
    'comments.list.request: of a post': (ids) =>
      F.list.request(accountOf(ids), ids.post, null, null),
    'comments.list.request: of a post of another number': (ids) =>
      F.list.request(accountOf(ids), ids.odd, null, null),
    'comments.list.request: of a Reel': (ids) =>
      F.list.request(accountOf(ids), ids.draft, null, null),
    'comments.list.request: a later page': (ids) =>
      F.list.request(accountOf(ids), ids.post, null, 'Qg'),
    'comments.list.request: below a comment': (ids) =>
      F.list.request(accountOf(ids), ids.post, ids.comment, null),
    'comments.one.request: a comment': (ids) => F.one.request(accountOf(ids), ids.comment),
    'comments.answer.request: to a comment': (ids) =>
      F.answer.request(accountOf(ids), { post: ids.post, comment: ids.comment }, 'Yes.'),
    'comments.hide: hidden': (ids) => F.hide(accountOf(ids), ids.comment, true),
    'comments.hide: shown': (ids) => F.hide(accountOf(ids), ids.comment, false),
    'comments.fields.request: of the Page': (ids) => F.fields.request(accountOf(ids)),
    'comments.fields.write: of the Page': (ids) =>
      F.fields.write(accountOf(ids), ['feed', 'leadgen']),
    'figures.request: a post': (ids) => F.figures.request(accountOf(ids), [ids.post]),
    'figures.request: a post of another number': (ids) =>
      F.figures.request(accountOf(ids), [ids.odd]),
    'figures.request: a Reel': (ids) => F.figures.request(accountOf(ids), [ids.draft]),
  }),
  ...formsOf('instagram', {
    'accounts: the first page': () => instagram.accounts(null),
    'accounts: a later page': () => instagram.accounts('Q&=+/ ü;{'),
    'granted: all': () => I.granted(),
    "facts: the day's limit": (ids) => I.facts(accountOf(ids)),
    'prepare: a picture': (ids) => instagram.prepare(plan(ids, { media: one }), NOTHING_PREPARED),
    'prepare: the first of a row': (ids) =>
      instagram.prepare(plan(ids, { media: two }), NOTHING_PREPARED),
    'prepare: the second of a row': (ids) =>
      instagram.prepare(plan(ids, { media: two }), done({ ...FILES, 'child.0': ids.part })),
    'prepare: the row': (ids) =>
      instagram.prepare(
        plan(ids, { media: two }),
        done({ ...FILES, 'child.0': ids.part, 'child.1': '5003' }),
      ),
    'prepare: a Reel': (ids) => instagram.prepare(plan(ids, { media: reel }), NOTHING_PREPARED),
    'prepare: the state': (ids) =>
      instagram.prepare(plan(ids, { media: one }), done(FILE, ids.draft)),
    'prepare: the limit': (ids) =>
      instagram.prepare(plan(ids, { media: one }), done({ ...FILE, ready: NOW }, ids.draft)),
    'publish: a picture': (ids) =>
      instagram.publish(plan(ids, { media: one }), done(FILE, ids.draft), 'k'),
    'publish: a row': (ids) =>
      instagram.publish(
        plan(ids, { media: two }),
        done({ ...FILES, 'child.0': '5002', 'child.1': '5003' }, ids.draft),
        'k',
      ),
    'look: the state': (ids) =>
      instagram.look(plan(ids, { media: one, sentAt: NOW }), done(FILE, ids.draft), null),
    'look: the list without a container': (ids) =>
      instagram.look(plan(ids, { media: one, sentAt: NOW }), NOTHING_PREPARED, null),
    'look: the list': (ids) =>
      instagram.look(plan(ids, { media: one, sentAt: NOW }), done(FILE, '5001'), 'media'),
    'look: a later page': (ids) =>
      instagram.look(plan(ids, { media: one, sentAt: NOW }), done(FILE, '5001'), 'media:Q&=+/ ü;{'),
    'remove: a medium': (ids) => I.remove(accountOf(ids), ids.post),
    'comments.list.request: of a medium': (ids) =>
      I.list.request(accountOf(ids), ids.post, null, null),
    'comments.list.request: a later page': (ids) =>
      I.list.request(accountOf(ids), ids.post, null, 'Qg'),
    'comments.list.request: below a comment': (ids) =>
      I.list.request(accountOf(ids), ids.post, ids.comment, null),
    'comments.one.request: a comment': (ids) => I.one.request(accountOf(ids), ids.comment),
    'comments.answer.request: to a comment': (ids) =>
      I.answer.request(accountOf(ids), { post: ids.post, comment: ids.comment }, 'Yes.'),
    'comments.hide: hidden': (ids) => I.hide(accountOf(ids), ids.comment, true),
    'comments.hide: shown': (ids) => I.hide(accountOf(ids), ids.comment, false),
    'figures.request: a medium': (ids) => I.figures.request(accountOf(ids), [ids.post]),
  }),
];
const rows = FORMS.map((form) => ({ ...form, title: `${form.wire} ${form.name}` }));

/** The only ones that name no account: the two lists of the person, and what goes to a given address. */
const isOfNobody = ({ name }: Form) => /^(?:accounts|granted):|: a Reel uploaded$/.test(name);
const isUpload = ({ name }: Form) => name === 'prepare: a Reel uploaded';

/** Every function of a wire by its path: `comments.list.request`. */
const membersOf = (x: object, before = ''): string[] =>
  Object.keys(x).flatMap((name) => {
    const value: unknown = Reflect.get(x, name);
    if (typeof value === 'function') return [`${before}${name}`];
    const goesOn = typeof value === 'object' && value !== null && !Array.isArray(value);
    return goesOn ? membersOf(value, `${before}${name}.`) : [];
  });
/** What reads an answer or judges a request, by name; every other member writes a request. */
const WRITES_NOTHING = [
  ...['readAccounts', 'readGranted', 'readFacts', 'readPrepare', 'readPublish', 'readLook'],
  ...['comments.hook.verify', 'comments.hook.read', 'comments.list.read', 'comments.one.read'],
  ...['comments.answer.read', 'comments.fields.read', 'figures.read', 'accountOf', 'errorOf'],
];

/** What tells the requests of the research page apart; ids and what a person wrote are left out. */
function kindOf(r: WireRequest): string {
  const { host, pathname, searchParams } = new URL(r.url);
  const body = JSON.parse(String(r.body ?? '{}')) as Record<string, unknown>;
  const has = (name: string) => Object.hasOwn(body, name) && name;
  return [
    ...[r.method, host, pathname.replace(/(?<=\/)\d+(?:_\d+)?/g, '#')],
    ...[searchParams.get('fields'), searchParams.get('metric'), searchParams.has('hide')],
    ...[r.uploadOf, body.upload_phase, body.media_type === 'REELS', has('is_carousel_item')],
    ...[has('is_hidden'), has('creation_id'), has('subscribed_fields'), has('published')],
  ].join(' ');
}
const keysOf = ({ wire }: Form, r: WireRequest): RequestKey[] =>
  KEYS.filter((key) => {
    const recorded = REQUESTS[key];
    const built = recorded?.build() ?? null;
    const isOfBoth = key === 'accounts' || key === 'granted';
    return built !== null && (isOfBoth || recorded?.wire === wire) && kindOf(built) === kindOf(r);
  });
/** `facts` is recorded in Instagram's form; Facebook's is held word for word in `fields.test.ts`. */
const PAGE_BY_ID = 'GET graph.facebook.com /v27.0/#';

describe('one list of every request', () => {
  it.each(['facebook', 'instagram'] as const)('%s: names every member of the wire', (wire) => {
    const members = membersOf(WIRES[wire]);
    const listed = new Set(FORMS.filter((f) => f.wire === wire).map((f) => f.name.split(':')[0]));
    expect([...listed].sort()).toEqual(members.filter((m) => !WRITES_NOTHING.includes(m)).sort());
    expect(WRITES_NOTHING.filter((m) => !members.includes(m))).toEqual(
      wire === 'facebook' ? [] : ['comments.fields.read'],
    );
  });

  it('every form has its recorded request, and every recorded request its form', () => {
    const covered = new Set<string>();
    for (const form of rows) {
      const r = form.build(OWN[form.wire]);
      if (form.title === 'facebook facts: the Page') {
        expect(kindOf(r).startsWith(`${PAGE_BY_ID} id `)).toBe(true);
        continue;
      }
      const keys = keysOf(form, r);
      expect(keys, form.title).not.toEqual([]);
      for (const key of keys) covered.add(key);
    }
    expect([...covered, 'fb.notice', 'ig.notice'].sort()).toEqual([...KEYS].sort());
  });

  it('a request with another metric has no recorded one', () => {
    const form = rows.find((f) => f.name === 'figures.request: a Reel') as Form;
    const r = form.build(OWN.facebook);
    expect(keysOf(form, r)).toEqual(['fb.figures.reel']);
    expect(keysOf(form, { ...r, url: r.url.replace('plays', 'likes') })).toEqual([]);
  });
});

// ---------- the frame ----------

const GRAPH_HEADERS = { authorization: 'Bearer {{secret:oauthAccessToken}}' };
const frozen = <T>(x: T): T => {
  if (typeof x === 'object' && x !== null) {
    for (const inner of Object.values(x)) frozen(inner);
    Object.freeze(x);
  }
  return x;
};
const placeholders = (r: WireRequest) =>
  [r.url, ...Object.values(r.headers)]
    .flatMap((text) => [...text.matchAll(/\{\{secret:(\w+)\}\}/g)])
    .map(([, name]) => name);
const bytesOf = (r: WireRequest) => new TextEncoder().encode(String(r.body ?? '')).length;

describe('the frame of every request', () => {
  it.each(rows)('$title', (form) => {
    const wire = WIRES[form.wire];
    const r = form.build(OWN[form.wire]);
    const { protocol, host, username, port, hash } = new URL(r.url);
    expect([protocol, username, port, hash]).toEqual(['https:', '', '', '']);
    expect(isUpload(form) ? wire.uploadHosts : wire.hosts).toContain(host);
    expect(r.uploadOf).toBe(isUpload(form) ? 'reel' : undefined);

    // No header but these: one that changes the method or the form of the body is another request.
    if (isUpload(form)) {
      expect(r.headers).toStrictEqual({
        authorization: 'OAuth {{secret:oauthAccessToken}}',
        file_url: 'https://files.example/one?signature=s',
      });
    } else {
      const type = r.body === undefined ? {} : { 'content-type': 'application/json' };
      expect(r.headers).toStrictEqual({ ...GRAPH_HEADERS, ...type });
    }
    expect(['GET', 'POST', 'DELETE']).toContain(r.method);
    if (r.body !== undefined) expect(r.method).toBe('POST');

    // The secrets are exactly the placeholders, each written once and none in the body.
    expect(placeholders(r).sort()).toEqual([...r.secrets].sort());
    expect(`${r.url} ${Object.values(r.headers).join(' ')}`.split('{{')).toHaveLength(
      r.secrets.length + 1,
    );
    expect(String(r.body ?? '')).not.toContain('{{');
    // No credential is asked for or carried.
    const asked = decodeURIComponent(r.url.replace(/[?&]appsecret_proof=[^&]*$/, ''));
    expect(`${asked} ${r.body ?? ''}`).not.toMatch(/token|appsecret_proof|client_secret/i);

    // 8 MiB of an answer hold the reader up for two seconds, so nobody asks for more than the default.
    expect(r).not.toHaveProperty('maxResponseBytes');
    expect(r).not.toHaveProperty('bodyOf');
    expect(r).not.toHaveProperty('maxRequestBytes');
    expect(bytesOf(r)).toBeLessThanOrEqual(262_144);

    // The same bytes twice, and nothing of what was handed in is changed.
    const again = form.build(frozen(structuredClone(OWN[form.wire])));
    expect(JSON.stringify(again)).toBe(JSON.stringify(r));
  });

  it('the longest texts fit, whatever signs they are made of', () => {
    for (const sign of ['"', '\n', '\u20AC', '\u2028']) {
      const text = sign.repeat(63_206);
      const words = facebook.publish(plan(OWN.facebook, { text }), NOTHING_PREPARED, 'k');
      expect(JSON.parse(String(words.body)).message).toBe(text);
      expect(bytesOf(words)).toBeLessThanOrEqual(262_144);
      const caption = sign.repeat(2_200);
      const alt = sign.repeat(1_000);
      const t = plan(OWN.instagram, { text: caption, media: [mediaOf({ alt })] });
      const picture = instagram.prepare(t, NOTHING_PREPARED) as WireRequest;
      expect(JSON.parse(String(picture.body))).toMatchObject({ caption, alt_text: alt });
      expect(bytesOf(picture)).toBeLessThanOrEqual(262_144);
    }
  });
});

// ---------- whose account ----------

/**
 * "The token alone is the guard". Each request here names a thing of somebody else when it is handed one, and
 * `accountOf` answers our own account all the same: the id says nothing of its account.
 *
 *   carried   the address holds the id, and the request carries `account`
 *   body      the id stands in the body, and the address names our account; `accountOf` reads the names of a
 *             body and never its values
 *
 * So whoever calls these uses an id only when it is stored for this channel.
 */
const TOKEN_ALONE: Record<string, 'carried' | 'body'> = {
  'facebook prepare: the state of a Reel, draft': 'carried',
  'facebook publish: photos, part': 'body',
  'facebook publish: a Reel, draft': 'body',
  'facebook look: a Reel, draft': 'carried',
  'facebook look: a Reel by its id, draft': 'carried',
  'facebook edit: a post, post': 'carried',
  'facebook edit: a post of another number, odd': 'carried',
  'facebook edit: a Reel, draft': 'carried',
  'facebook remove: a post, post': 'carried',
  'facebook remove: a post of another number, odd': 'carried',
  'facebook remove: a Reel, draft': 'carried',
  'facebook comments.list.request: of a post, post': 'carried',
  'facebook comments.list.request: of a post of another number, odd': 'carried',
  'facebook comments.list.request: of a Reel, draft': 'carried',
  'facebook comments.list.request: a later page, post': 'carried',
  'facebook comments.list.request: below a comment, comment': 'carried',
  'facebook comments.one.request: a comment, comment': 'carried',
  'facebook comments.answer.request: to a comment, comment': 'carried',
  'facebook comments.hide: hidden, comment': 'carried',
  'facebook comments.hide: shown, comment': 'carried',
  'facebook figures.request: a post, post': 'carried',
  'facebook figures.request: a post of another number, odd': 'carried',
  'facebook figures.request: a Reel, draft': 'carried',
  'instagram prepare: the row, part': 'body',
  'instagram prepare: the state, draft': 'carried',
  'instagram publish: a picture, draft': 'body',
  'instagram publish: a row, draft': 'body',
  'instagram look: the state, draft': 'carried',
  'instagram remove: a medium, post': 'carried',
  'instagram comments.list.request: of a medium, post': 'carried',
  'instagram comments.list.request: a later page, post': 'carried',
  'instagram comments.list.request: below a comment, comment': 'carried',
  'instagram comments.one.request: a comment, comment': 'carried',
  'instagram comments.answer.request: to a comment, comment': 'carried',
  'instagram comments.hide: hidden, comment': 'carried',
  'instagram comments.hide: shown, comment': 'carried',
  'instagram figures.request: a medium, post': 'carried',
};
/**
 * The id is not in the request, which is the same as with our own. An uploaded photo or a container that is
 * already in `done` says only which picture comes next; that of the state goes no further than the limit.
 */
const ABSENT: readonly string[] = [
  'facebook comments.list.request: below a comment, post',
  'facebook comments.answer.request: to a comment, post',
  'facebook prepare: the second photo, part',
  'instagram comments.list.request: below a comment, post',
  'instagram comments.answer.request: to a comment, post',
  'instagram prepare: the second of a row, part',
  'instagram prepare: the limit, draft',
];

type Outcome = 'refused' | 'foreign' | 'carried' | 'body' | 'absent';

/** What becomes of the request when `id` is `value`; throws for anything but the five. */
function outcomeOf(form: Form, id: Id, value: string): Outcome {
  const ids = OWN[form.wire];
  const own = form.build(ids);
  let r: WireRequest;
  let found: string | null;
  try {
    r = form.build({ ...ids, [id]: value });
    found = WIRES[form.wire].accountOf(r);
  } catch (error) {
    expect(error).toBeInstanceOf(TypeError);
    expect(String(error)).not.toContain(value);
    return 'refused';
  }
  if (found !== ids.account) {
    // Its own account, or the number the foreign post begins with.
    expect([FOREIGN[form.wire].account[0], value.split('_')[0]]).toContain(found);
    return 'foreign';
  }
  if (JSON.stringify(r) === JSON.stringify(own)) return 'absent';
  if (r.url !== own.url) {
    expect(r.account).toBe(ids.account);
    return 'carried';
  }
  expect(new URL(r.url).pathname.split('/')[2]).toBe(ids.account);
  return 'body';
}

/** The ids a form reads, by looking at it while it writes. */
function idsReadBy(form: Form): Id[] {
  const read = new Set<Id>();
  const watched = new Proxy(OWN[form.wire], {
    get(ids, name) {
      read.add(name as Id);
      return Reflect.get(ids, name);
    },
  });
  form.build(watched);
  return [...read];
}

describe('whose account', () => {
  it.each(rows)('$title names its own', (form) => {
    const r = form.build(OWN[form.wire]);
    const own = OWN[form.wire].account;
    expect(WIRES[form.wire].accountOf(r)).toBe(isOfNobody(form) ? null : own);
    if (isOfNobody(form)) return;
    // It is carried only where the address does not name it, but for the Page asked for by its id.
    const [first] = (new URL(r.url).pathname.split('/')[2] ?? '').split('_');
    const isNamed = first === own && form.name !== 'facts: the Page';
    expect(r.account).toBe(isNamed ? undefined : own);
  });

  const naming = rows.filter((form) => !isOfNobody(form));
  it.each(naming)('$title with an id of somebody else', (form) => {
    for (const id of idsReadBy(form)) {
      const [first, ...others] = FOREIGN[form.wire][id];
      const told = outcomeOf(form, id, first);
      const name = `${form.title}, ${id}`;
      if (id === 'account') expect(told, name).toBe('foreign');
      // The Page behind the account is only compared.
      else if (id === 'parent') expect(told, name).toBe('absent');
      else expect(told, name).toBe(ABSENT.includes(name) ? 'absent' : TOKEN_ALONE[name]);
      // Ids of another shape do no better: a foreign Page or video for a post, a post for a comment.
      for (const value of others) {
        expect([told, 'refused', 'foreign'], `${name} ${value}`).toContain(
          outcomeOf(form, id, value),
        );
      }
    }
  });

  it('both lists name forms that exist, and ids these take', () => {
    const all = naming.flatMap((form) => idsReadBy(form).map((id) => `${form.title}, ${id}`));
    const named = [...Object.keys(TOKEN_ALONE), ...ABSENT];
    expect(named.filter((name) => !all.includes(name))).toEqual([]);
    const objects = all.filter((name) => !/, (?:account|parent)$/.test(name));
    expect([...objects].sort()).toEqual([...named].sort());
  });

  it('an upload goes to the address Meta handed out for this target, whatever ids stand beside it', () => {
    const form = rows.find(isUpload) as Form;
    const own = form.build(OWN.facebook);
    for (const id of ['account', 'draft'] as const) {
      const r = form.build({ ...OWN.facebook, [id]: FOREIGN.facebook[id][0] });
      expect(r).toStrictEqual(own);
      expect(facebook.accountOf(r)).toBeNull();
    }
    expect(own).toMatchObject({ url: UPLOAD, uploadOf: 'reel' });
  });

  const carries = (title: string) =>
    Object.entries(TOKEN_ALONE).some(
      ([name, how]) => how === 'carried' && name.startsWith(`${title}, `),
    );

  it.each(rows.filter((form) => !isUpload(form)))('$title changed by hand', (form) => {
    const { accountOf: of } = WIRES[form.wire];
    const own = OWN[form.wire].account;
    const [foreign] = FOREIGN[form.wire].account;
    const r = form.build(OWN[form.wire]);
    const { pathname, search } = new URL(r.url);
    const [, version, first = '', ...edge] = pathname.split('/');
    const at = (id: string, more: Partial<WireRequest> = {}): WireRequest => ({
      ...r,
      url: `https://graph.facebook.com/${[version, id, ...edge].join('/')}${r.url.slice(r.url.indexOf('?'))}`,
      ...more,
    });
    expect(at(first).url).toBe(r.url);
    expect(search).not.toBe('');
    const found = (changed: WireRequest): string | null => {
      try {
        return of(changed);
      } catch (error) {
        expect(error).toBeInstanceOf(TypeError);
        return null;
      }
    };

    // Another first segment: our account only where the request carries it and the id names none.
    const isCarried = r.account !== undefined && carries(form.title);
    for (const id of [foreign, `${foreign}_9005`, `${first}_${foreign}`, `${foreign}_${first}`]) {
      const said = found(at(id));
      if (!isCarried) expect(said, id).not.toBe(own);
      if (said === own) expect(r.account).toBe(own);
    }
    // Another account, or one where none stood.
    expect(found({ ...r, account: foreign })).not.toBe(own);
    // A second id: in the path, in the query, in the body, in a header.
    const { url, body } = r;
    const cut = url.lastIndexOf('appsecret_proof=');
    for (const member of [`ids=${foreign}`, `id=${foreign}`, `ids%5B%5D=${foreign}`]) {
      const second = { ...r, url: `${url.slice(0, cut)}${member}&${url.slice(cut)}` };
      expect(found(second), member).toBeNull();
      expect(found({ ...r, url: `${url}&${member}` }), member).toBeNull();
    }
    expect(found({ ...r, url: url.replace('?', `/${foreign}?`) })).toBeNull();
    expect(found({ ...r, url: url.replace('?', `,${foreign}?`) })).toBeNull();
    for (const name of ['id', 'ids', 'account', 'batch']) {
      const members = { ...JSON.parse(String(body ?? '{}')), [name]: foreign };
      const said = found({
        ...r,
        method: 'POST',
        headers: { ...r.headers, 'content-type': 'application/json' },
        body: JSON.stringify(members),
      });
      // `account` is a name of Meta's for nothing here; the address still says whose it is.
      if (name !== 'account') expect(said, name).toBeNull();
      else expect([null, own]).toContain(said);
    }
    expect(found({ ...r, headers: { ...r.headers, 'x-page-id': foreign } })).toBeNull();
    expect(
      found({ ...r, headers: { ...r.headers, 'x-http-method-override': 'DELETE' } }),
    ).toBeNull();
    // It is asked about the request as it was written: with the placeholders filled it is none of ours.
    const filled = (text: string) => text.replaceAll(/\{\{secret:\w+\}\}/g, 'EAAx');
    expect(found({ ...r, url: filled(url) })).toBeNull();
    const headers = Object.entries(r.headers).map(([name, value]) => [name, filled(value)]);
    expect(found({ ...r, headers: Object.fromEntries(headers) })).toBeNull();
  });

  it('a Page asked for by its id is never the account it only carries', () => {
    const r = F.facts(accountOf(OWN.facebook));
    const other = { ...r, url: r.url.replace('/3001?', '/4002?') };
    expect(() => facebook.accountOf(other)).toThrow(TypeError);
    expect(facebook.accountOf({ ...other, account: '4002' })).toBe('4002');
    // Nor is a post: no request of ours asks one for its id alone.
    expect(facebook.accountOf({ ...r, url: r.url.replace('/3001?', '/4002_9005?') })).toBeNull();
    const { account: _none, ...bare } = r;
    expect(facebook.accountOf(bare)).toBeNull();
  });
});

// ---------- one state, two readers ----------

/** The two readers of a state in words that can be compared; `ready` and `not_public` allow a publishing. */
const prepared = (read: WireAnswer<Prepared | WireWait>): string => {
  if (!read.ok) {
    const { class: kind, code } = read.error;
    if (code === 'already_public') return 'public';
    return kind === 'unclear' ? 'no word' : `${kind} ${code}`;
  }
  return read.value.kind === 'wait' ? 'wait' : 'ready';
};
const looked = (read: WireAnswer<LookAnswer>): string => {
  if (!read.ok) return read.error.class === 'unclear' ? 'no word' : 'error';
  const { value } = read;
  switch (value.state) {
    case 'published':
      return 'public';
    case 'more':
      return value.isPublic ? 'public' : 'more';
    case 'not_public':
      return 'ready';
    case 'draft_gone':
      return 'not_found draft_gone';
    case 'refused':
      return `refused ${value.code}`;
    default:
      return 'wait';
  }
};

describe('a state means the same before the publishing and in a look', () => {
  it('facebook: every state of a Reel, once a sending has begun', () => {
    const t = plan(OWN.facebook, { media: reel, now: HOUR_LATER, sentAt: NOW });
    const kept = done({ ...FILE, begun: NOW, sent: '1', ready: NOW }, '8001');
    const PHASE = [undefined, 'complete', 'completed', 'error', 'not_started', 'in_progress', 'x'];
    const seen = new Map<string, number>();
    for (const video_status of [
      ...['error', 'expired', 'processing', 'ready', 'uploading'],
      ...['upload_failed', 'upload_complete', 'x', undefined],
    ]) {
      for (const uploading of PHASE) {
        for (const processing of PHASE) {
          for (const publishing of PHASE) {
            for (const publish_status of [undefined, 'draft', 'error', 'published', 'x']) {
              const r = json(200, {
                status: {
                  video_status,
                  uploading_phase: { status: uploading },
                  processing_phase: { status: processing },
                  publishing_phase: { status: publishing, publish_status },
                },
                id: '8001',
              });
              const before = prepared(facebook.readPrepare(r, t, kept));
              const after = looked(facebook.readLook(r, t, kept, null));
              // On its way to the Page: the one word is "ask again", the other "not yet".
              const isOnItsWay = publishing === 'in_progress' && after === 'wait';
              const expected = isOnItsWay ? 'no word' : after;
              if (before !== expected) {
                throw new Error(`${before} and ${after}: ${new TextDecoder().decode(r.body)}`);
              }
              seen.set(after, (seen.get(after) ?? 0) + 1);
            }
          }
        }
      }
    }
    expect([...seen.keys()].sort()).toEqual([
      'no word',
      'not_found draft_gone',
      'public',
      'ready',
      'refused media',
      'refused upload',
      'wait',
    ]);
  });

  it('facebook: a Reel that Meta works on is finished at once the first time, and never blindly again', () => {
    const kept = done({ ...FILE, begun: NOW, sent: '1' }, '8001');
    const phases = {
      uploading_phase: { status: 'complete' },
      processing_phase: { status: 'in_progress' },
    };
    for (const more of [{}, { publishing_phase: { status: 'not_started' } }]) {
      const r = json(200, { status: { video_status: 'processing', ...phases, ...more } });
      const read = (sentAt: string | null) =>
        prepared(facebook.readPrepare(r, plan(OWN.facebook, { media: reel, sentAt }), kept));
      expect(read(null)).toBe('ready');
      expect(read(NOW)).toBe('wait');
    }
  });

  it('instagram: every state of a container, and every reason beside ERROR', () => {
    const t = plan(OWN.instagram, { media: one, now: HOUR_LATER, sentAt: NOW });
    const { draft } = OWN.instagram;
    const kept = done({ ...FILE, ready: NOW }, draft);
    const states = ['PUBLISHED', 'FINISHED', 'IN_PROGRESS', 'EXPIRED', 'finished', '', null, 1];
    const reasons = [2207001, 2207010, 2207040, 2207042, 2207050, 2207051, 2207053, 'Error', null];
    const answers = [
      ...states.map((status_code) => ({ status_code, id: draft })),
      ...states.map((status_code) => ({ status_code, id: '5009' })),
      ...reasons.map((status) => ({ status_code: 'ERROR', status, id: draft })),
    ];
    const said = answers.map((body) => {
      const r = json(200, body);
      const after = looked(instagram.readLook(r, t, kept, null));
      expect(prepared(instagram.readPrepare(r, t, kept)), JSON.stringify(body)).toBe(after);
      return after;
    });
    expect([...new Set(said)].sort()).toEqual([
      'no word',
      'not_found draft_gone',
      'public',
      'ready',
      'refused account_restricted',
      'refused blocked',
      'refused media',
      'refused quota',
      'refused text',
      'wait',
    ]);
  });

  it('nothing found has one name, by whichever code Meta says it', () => {
    const answer = (code: number, error_subcode?: number) =>
      json(400, { error: { message: 'Text', code, error_subcode } });
    for (const wire of [facebook, instagram]) {
      expect(wire.errorOf(answer(803))).toEqual(wire.errorOf(answer(100, 33)));
    }
  });
});

// ---------- what the shared contract does not watch ----------

describe('beside the shared contract', () => {
  it('both wires are plain objects, and no member needs its object', () => {
    const plain = (x: object): void => {
      expect(Object.getPrototypeOf(x)).toBe(Object.prototype);
      for (const name of Reflect.ownKeys(x)) {
        const { value, get, set } = Object.getOwnPropertyDescriptor(x, name) ?? {};
        expect([typeof name, get, set]).toEqual(['string', undefined, undefined]);
        if (typeof value === 'function') {
          expect(Function.prototype.toString.call(value)).not.toMatch(/^class\b|\bthis\b|\.#/);
        } else if (typeof value === 'object' && value !== null && !Array.isArray(value)) {
          plain(value);
        }
      }
    };
    plain(facebook);
    plain(instagram);
    // The caller may lay another member over a wire, as `lost.ts` does.
    const { accountOf: of, look } = { ...facebook };
    expect(of(look(plan(OWN.facebook), NOTHING_PREPARED, null))).toBe('3001');
  });

  it('blocked is a word of ours, whatever the tasks say', () => {
    const said = [
      ...['no_right', 'BLOCKED', 'CREATE_CONTENT ', 'create_content', '__proto__', ''],
      ...[null, 7, ['CREATE_CONTENT'], { task: 'CREATE_CONTENT' }],
    ];
    for (const tasks of [...said.map((task) => [task]), said, 'CREATE_CONTENT', null, {}]) {
      const entry = {
        id: '3001',
        name: 'A',
        tasks,
        instagram_business_account: { id: OWN.instagram.account, username: 'a' },
      };
      for (const wire of [facebook, instagram]) {
        const read = wire.readAccounts(json(200, { data: [entry] }), null);
        const all = read.ok ? read.value.items : [];
        expect(all.map(({ blocked }) => blocked)).toEqual(['role_missing', 'role_missing']);
      }
    }
  });

  it('a found post has the very link that was sent', () => {
    const at = '2027-01-04T08:00:30+0000';
    for (const link of [
      'https://example.com/?ref=abc',
      'https://example.com/a_(b)?ref=abc',
      'https://example.com/%C3%BC/ü?x=1&ref=abc&y=%26#part',
      'https://xn--bcher-kva.example/~a/-/abc',
      'https://example.com:8443/abc/',
    ]) {
      const t = (ids: Ids, more: Partial<SendPlan>) =>
        plan(ids, { sentAt: NOW, linkCode: 'abc', appId: '5001', ...more });
      const linkIn = (read: WireAnswer<LookAnswer>) =>
        read.ok && read.value.state === 'candidates' ? read.value.posts.map((p) => p.link) : read;

      const own = t(OWN.facebook, { link: { url: link, title: null } });
      expect(JSON.parse(String(facebook.publish(own, NOTHING_PREPARED, 'k').body)).link).toBe(link);
      const shim = `https://l.facebook.com/l.php?u=${encodeURIComponent(link)}`;
      const feed = (more: object) =>
        json(200, { data: [{ id: '3001_9001', created_time: at, ...more }] });
      const attached = { attachments: { data: [{ url: shim, unshimmed_url: link }] } };
      expect(linkIn(facebook.readLook(feed(attached), own, NOTHING_PREPARED, null))).toEqual([
        link,
      ]);
      // In a post with pictures it stands in the text.
      for (const text of [
        `Look: ${link}`,
        `${link}\nOpen on Saturday.`,
        `Look (at ${link} now)!`,
      ]) {
        const read = facebook.readLook(feed({ message: text }), own, NOTHING_PREPARED, null);
        expect(linkIn(read)).toEqual([link]);
        const caption = t(OWN.instagram, { text, media: one });
        const list = json(200, { data: [{ id: '9001', caption: text, timestamp: at }] });
        expect(linkIn(instagram.readLook(list, caption, NOTHING_PREPARED, null))).toEqual([link]);
      }
    }
  });

  it.each<[Wire, string, string, string]>([
    ['facebook', 'created_time', '9001_9111', '9001_9112'],
    ['instagram', 'timestamp', '17870000000000011', '17870000000000012'],
  ])('%s: the answers below one comment, page after page', (name, time, first, second) => {
    const ids = OWN[name];
    const { list } = beside(name);
    const entry = (id: string) => ({ id, [time]: '2027-01-04T08:00:30+0000' });
    const page = (data: object[], after?: string) =>
      json(200, {
        data,
        paging: {
          cursors: { after: after ?? 'end' },
          ...(after === undefined ? {} : { next: 'https://graph.facebook.com/x?access_token=x' }),
        },
      });
    const read = (r: ReturnType<typeof json>, cursor: string | null) =>
      list.read(r, accountOf(ids), ids.post, ids.comment, cursor);
    const value = (x: WireAnswer<WirePage<FoundComment>>) => {
      if (!x.ok) throw new Error(JSON.stringify(x.error));
      return x.value;
    };
    const one = value(read(page([entry(first)], 'B'), null));
    expect(one.next).toBe('B');
    const { url } = list.request(accountOf(ids), ids.post, ids.comment, one.next);
    expect(url).toContain(`/${ids.comment}/`);
    expect(new URL(url).searchParams.get('after')).toBe('B');
    const two = value(read(page([entry(second)]), 'B'));
    expect(two.next).toBeNull();
    expect([...one.items, ...two.items].map((c) => [c.externalId, c.parentExternalId])).toEqual([
      [first, ids.comment],
      [second, ids.comment],
    ]);
    // The same page again would be read for ever; a circle of two is the caller's to end.
    expect(read(page([entry(second)], 'B'), 'B').ok).toBe(false);
    expect(value(read(page([entry(second)], 'A'), 'B')).next).toBe('A');
  });

  it('facts of a Page say nothing of a limit, and those of Instagram never more than ours', () => {
    const page = facebook.readFacts?.(json(200, { id: '3001' }), accountOf(OWN.facebook));
    expect(page).toEqual({ ok: true, value: NO_ACCOUNT_FACTS satisfies AccountFacts });
    const limit = json(200, { data: [{ quota_usage: 3, config: { quota_total: 100 } }] });
    const said = instagram.readFacts?.(limit, accountOf(OWN.instagram));
    expect(said).toMatchObject({ ok: true, value: { perDay: 50, postedToday: 3 } });
  });
});
