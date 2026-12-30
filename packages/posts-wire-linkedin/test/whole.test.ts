// @vitest-environment node
// The wire as one thing: every request it can write (`calls.ts`), whose account each of them names, the
// closed lists of codes, and that nothing of LinkedIn's words, of a person or of a comment gets out by an
// error.
import {
  type FoundAccount,
  NO_ACCOUNT_FACTS,
  type WireAnswer,
  type WireRequest,
  type WireResponse,
} from '@erp/posts';
import { describe, expect, it } from 'vitest';
import { bare, json } from '../../posts/test/walk/run.ts';
import { CODES } from '../src/errors.ts';
import { linkedin } from '../src/index.ts';
import { readJson } from '../src/json.ts';
import { at } from '../src/read.ts';
import { type Args, CALLS, type Call, OURS } from './calls.ts';
import { filesOf } from './recorded/files.ts';
import { KEYS, type RequestKey } from './recorded/keys.ts';
import { REQUESTS } from './recorded/requests.ts';

const OWN = OURS.account;
const FOREIGN = '2000002';
/** What another account has, by the argument that takes it. */
const THEIRS: Readonly<Record<string, Partial<Args>>> = {
  post: {
    share: 'urn:li:share:7100000000000000001',
    ugcPost: 'urn:li:ugcPost:7100000000000000004',
  },
  comment: {
    comment: 'urn:li:comment:(urn:li:activity:7100000000000000002,7100000000000000003)',
  },
  image: { image: 'urn:li:image:FOREIGN' },
  video: { video: 'urn:li:video:FOREIGN' },
};
const rows = CALLS.map((call) => [call.name, call] as const);
const same = (a: WireRequest, b: WireRequest) => JSON.stringify(a) === JSON.stringify(b);

// ---------- the list is whole ----------

/** Members that build no request. */
const NO_BUILDERS = [
  'network',
  'hosts',
  'uploadHosts',
  'readAccounts',
  'readFacts',
  'readPrepare',
  'readPublish',
  'readLook',
  'accountOf',
  'errorOf',
  'figures.most',
  'figures.read',
  'comments.hook.verify',
  'comments.hook.read',
  'comments.list.read',
  'comments.notices.read',
  'comments.one.read',
  'comments.answer.read',
  'comments.names.read',
];

/** The path of every member, those of plain objects one by one. */
const membersOf = (x: object, before = ''): string[] =>
  Object.entries(x).flatMap(([name, member]) =>
    typeof member === 'object' && member !== null && !Array.isArray(member)
      ? membersOf(member, `${before}${name}.`)
      : [`${before}${name}`],
  );

/** Method, path and members of a request without its ids. */
function shapeOf(r: WireRequest): string {
  const { host, pathname, searchParams } = new URL(r.url);
  if (r.uploadOf !== undefined) return `${r.method} ${host} ${r.uploadOf.replace(/\d+/, 'n')}`;
  const path = decodeURIComponent(pathname)
    .replace(/urn:li:(?:share|ugcPost|activity):\d+/g, 'thread')
    .replace(/\d{5,}|(?<=urn:li:video:)\w+/g, 'n');
  const action = searchParams.get('action') ?? '';
  const content = typeof r.body === 'string' ? at(JSON.parse(r.body), 'content') : undefined;
  const files = Object.keys(content ?? {});
  const video = String(at(content, 'media', 'id')).startsWith('urn:li:video:') ? 'video' : '';
  const names = [...searchParams.keys()].sort().join('&');
  return `${r.method} ${path}?${names} ${action} ${files} ${video}`;
}

describe('the list of requests', () => {
  it('holds every builder of the wire: a member nobody listed fails here', () => {
    const builders = new Set(CALLS.map(({ member }) => member));
    expect([...builders, ...NO_BUILDERS].sort()).toEqual(membersOf(linkedin).sort());
    const more = { ...linkedin, comments: { ...linkedin.comments, hide: () => null } };
    expect([...builders, ...NO_BUILDERS]).not.toContain('comments.hide');
    expect(membersOf(more)).toContain('comments.hide');
  });

  it('has a key for every builder, and every key but that of the notice has one', () => {
    const keys = new Set<string>(CALLS.map(({ key }) => key));
    expect([...keys, 'comments.notice'].sort()).toEqual([...KEYS].sort());
    expect(REQUESTS['comments.notice']?.build()).toBeNull();
  });

  it.each(rows)('%s has the form of the request recorded under its key', (_name, call) => {
    const recorded = REQUESTS[call.key]?.build() as WireRequest;
    expect(shapeOf(call.build(OURS))).toBe(shapeOf(recorded));
  });

  it('names each once', () => {
    expect(new Set(CALLS.map(({ name }) => name)).size).toBe(CALLS.length);
  });
});

// ---------- the frame of every request ----------

const bytesOf = (text: string) => new TextEncoder().encode(text).length;

describe.each(rows)('%s', (_name, call) => {
  const r = call.build(OURS);

  it('goes by https to a host of the wire', () => {
    const { protocol, host, username, password, hash } = new URL(r.url);
    expect({ protocol, username, password, hash }).toEqual({
      protocol: 'https:',
      username: '',
      password: '',
      hash: '',
    });
    expect(r.uploadOf === undefined ? linkedin.hosts : linkedin.uploadHosts).toContain(host);
  });

  it('names exactly the credentials it uses, and a part of a video none', () => {
    const marked = [r.url, ...Object.values(r.headers)].join('\n');
    const used = [...marked.matchAll(/\{\{secret:(\w+)\}\}/g)].map(([, name]) => name);
    expect(r.secrets).toStrictEqual([...new Set(used)]);
    expect(marked.split('{{')).toHaveLength(used.length + 1);
    expect(r.secrets).toStrictEqual(call.key === 'video.part' ? [] : ['oauthAccessToken']);
  });

  it('keeps to the limits of `WireRequest`', () => {
    expect(r.body === undefined || r.bodyOf === undefined).toBe(true);
    if (typeof r.body === 'string') {
      expect(bytesOf(r.body)).toBeLessThanOrEqual(r.maxRequestBytes ?? 262_144);
    } else expect(r.body).toBeUndefined();
    expect(r.maxRequestBytes ?? 0).toBeLessThanOrEqual(6_291_456);
    expect(r.maxResponseBytes ?? 0).toBeLessThanOrEqual(8_388_608);
    if (r.bodyOf !== undefined) {
      const { from, to, before = '', after = '' } = r.bodyOf;
      expect(to).toBeGreaterThan(from);
      expect(to - from + bytesOf(before) + bytesOf(after)).toBeLessThanOrEqual(
        r.maxRequestBytes ?? 0,
      );
    }
  });

  it('has the same bytes a second time', () => {
    expect(JSON.stringify(call.build({ ...OURS }))).toBe(JSON.stringify(r));
  });
});

// ---------- whose account ----------

/** They name no account: the list of accounts is for the sign-in, an upload for its address. */
const isForNobody = ({ key }: Call) =>
  ['accounts.list', 'accounts.names', 'image.upload', 'video.part'].includes(key);

/**
 * **The token alone is the guard.** `accountOf` names our account for each of these also when the argument
 * behind the colon belongs to a foreign one, for LinkedIn's ids name no account. Only LinkedIn, by the rights
 * of the token, can refuse them. And **the token of a person who administers several pages guards nothing
 * between them**. So the caller takes a post's id only from a target of this very account. An id that a
 * person typed is looked at first (`look.one` compares the author), and nothing is edited or removed before
 * that look said `published`.
 */
const TOKEN_ALONE = [
  'image.status: image',
  'video.finish: video',
  'video.status: video',
  'post.article: image',
  'post.picture: image',
  'post.pictures: image',
  'post.video: video',
  'look.one: post',
  'edit: post',
  'remove: post',
  'figures.shares: post',
  'figures.ugc: post',
  'figures.both: post',
  'comments.list: post',
  'comments.under: comment',
  'comments.one: post',
  'comments.one: comment',
  'comments.answer: post',
  'comments.answer: comment',
];

/** What `accountOf` says; `refused` for its TypeError. */
function accountIn(r: WireRequest): string | null {
  try {
    return linkedin.accountOf(r);
  } catch (error) {
    expect(error).toBeInstanceOf(TypeError);
    expect((error as Error).message).toMatch(/^[a-z ]+$/);
    return 'refused';
  }
}

const URN = (id: string) => `urn:li:organization:${id}`;
const NAMES = ['author', 'owner', 'actor', 'organizationalEntity', 'organization'];
const NAMED_CALLS = CALLS.filter((call) => !isForNobody(call));
const named = NAMED_CALLS.map((call) => [call.name, call] as const);

/** The request with a member more in its address, in front or behind. */
const asking = (r: WireRequest, member: string): WireRequest[] => {
  const [path, query] = r.url.split('?');
  return query === undefined
    ? [{ ...r, url: `${path}?${member}` }]
    : [
        { ...r, url: `${path}?${member}&${query}` },
        { ...r, url: `${path}?${query}&${member}` },
      ];
};

describe('whose account a request names', () => {
  it('ours, but for the list of accounts and an upload, which name none', () => {
    for (const call of CALLS) {
      const r = call.build(OURS);
      expect(linkedin.accountOf(r), call.name).toBe(isForNobody(call) ? null : OWN);
      expect(r.uploadOf !== undefined, call.name).toBe(
        ['image.upload', 'video.part'].includes(call.key),
      );
    }
  });

  it('theirs, when it is built for a foreign account', () => {
    for (const call of NAMED_CALLS) {
      const r = call.build({ ...OURS, account: FOREIGN });
      expect(linkedin.accountOf(r), call.name).toBe(FOREIGN);
    }
  });

  it('ours also where another organisation is only asked about: names and facts are no act', () => {
    for (const name of ['the facts', 'the names of organisations']) {
      const r = (CALLS.find((call) => call.name === name) as Call).build(OURS);
      const url = r.url.replace(OWN, FOREIGN);
      expect(url, name).not.toBe(r.url);
      expect(linkedin.accountOf({ ...r, url }), name).toBe(OWN);
      expect(r.method, name).toBe('GET');
    }
  });

  it('ours also with an id of a foreign account: the list "the token alone is the guard"', () => {
    const found = new Set<string>();
    for (const call of CALLS) {
      const r = call.build(OURS);
      for (const [argument, ids] of Object.entries(THEIRS)) {
        const foreign = call.build({ ...OURS, ...ids });
        if (same(foreign, r)) continue;
        expect(linkedin.accountOf(foreign), `${call.name}: ${argument}`).toBe(OWN);
        found.add(`${call.key}: ${argument}`);
      }
    }
    expect([...found].sort()).toEqual([...TOKEN_ALONE].sort());
  });

  it.each(named)('%s for another organisation is never ours', (_name, call) => {
    const r = call.build(OURS);
    const address = r.url.replaceAll(
      encodeURIComponent(URN(OWN)),
      encodeURIComponent(URN(FOREIGN)),
    );
    const body = typeof r.body === 'string' ? r.body.replaceAll(URN(OWN), URN(FOREIGN)) : undefined;
    const isInAddress = address !== r.url;
    const isInBody = body !== r.body;
    // Exactly one of the three places holds it.
    expect([isInAddress, isInBody, r.account !== undefined].filter(Boolean)).toHaveLength(1);
    if (isInAddress) expect(accountIn({ ...r, url: address })).toBe(FOREIGN);
    if (isInBody && body !== undefined) expect(accountIn({ ...r, body })).toBe(FOREIGN);
    const swapped = accountIn({ ...r, account: FOREIGN });
    expect(swapped).toBe(r.account === undefined ? 'refused' : FOREIGN);
    // Whichever of the two is believed, the other one stands there too.
    if (isInAddress) expect(accountIn({ ...r, url: address, account: OWN })).toBe('refused');
    if (isInBody && body !== undefined) {
      expect(accountIn({ ...r, body, account: OWN })).toBe('refused');
    }
  });

  it.each(named)('%s with a foreign name beside ours is not ours', (_name, call) => {
    const r = call.build(OURS);
    for (const foreign of [URN(FOREIGN), `urn:li:company:${FOREIGN}`, 'urn:li:person:zZ9yXw']) {
      for (const name of NAMES) {
        for (const changed of asking(r, `${name}=${encodeURIComponent(foreign)}`)) {
          expect(accountIn(changed), `${name}=${foreign}`).not.toBe(OWN);
        }
        if (typeof r.body !== 'string') continue;
        const body = JSON.parse(r.body);
        for (const holder of [body, ...Object.values(body)]) {
          if (typeof holder !== 'object' || holder === null) continue;
          if (Object.hasOwn(holder, name)) continue;
          holder[name] = foreign;
          const said = accountIn({ ...r, body: JSON.stringify(body) });
          expect(said, `${name}: ${foreign}`).not.toBe(OWN);
          delete holder[name];
        }
        expect(accountIn({ ...r, body: JSON.stringify(body) })).toBe(OWN);
      }
    }
  });

  it.each(named)('%s with a member twice is not ours', (_name, call) => {
    const r = call.build(OURS);
    for (const member of r.url.split('?')[1]?.split('&') ?? []) {
      const [name] = member.split('=');
      for (const twice of [member, `${name}=${encodeURIComponent(URN(FOREIGN))}`]) {
        for (const changed of asking(r, twice)) expect(accountIn(changed), twice).not.toBe(OWN);
      }
    }
    if (typeof r.body !== 'string') return;
    // At every `{`: one that stands in a text makes no JSON of it, or another text.
    for (const { index } of r.body.matchAll(/\{(?=")/g)) {
      const [name] = /^"\w+"/.exec(r.body.slice(index + 1)) ?? [];
      if (name === undefined) continue;
      const body = `${r.body.slice(0, index)}{${name}:"${URN(FOREIGN)}",${r.body.slice(index + 1)}`;
      expect(accountIn({ ...r, body }), body.slice(0, 80)).toBeNull();
    }
  });
});

// ---------- the closed lists ----------

const PERSON = 'Marguerite Oyelaran';
const COMMENT = 'We would rather buy the blue one';
const TOKEN = 'AQXsecret-token_0123456789';
const ADDRESS = 'https://www.linkedin.com/dms-uploads/PLANTED?sau=signature';
const WORDS = 'Content is a duplicate of urn:li:share:7000000000000000009';
const PLANTED = [PERSON, COMMENT, TOKEN, ADDRESS, WORDS];
/** Pieces by which each of them is known again, also cut or put into small letters. */
const PIECES = [
  'marguerite',
  'oyelaran',
  'blue one',
  'aqxsecret',
  'signature',
  'dms-',
  'duplicate',
];

const nothingOf = (text: string, where: string) => {
  const small = text.toLowerCase();
  for (const piece of PIECES) expect(small.includes(piece), `${where}: ${piece}`).toBe(false);
};

/** The codes that `said` holds: that of an error, or that of a post which LinkedIn refused. */
function codesIn(said: WireAnswer<unknown>, where: string): string[] {
  if (said.ok) {
    const isRefused = at(said.value, 'state') === 'refused';
    return isRefused ? [String(at(said.value, 'code'))] : [];
  }
  nothingOf(JSON.stringify(said), where);
  expect(Object.keys(said.error).sort(), where).toEqual(['class', 'code', 'retryAfterMs']);
  return [said.error.code];
}

/** LinkedIn's names of errors, and words nobody knows. */
const ERROR_NAMES = [
  'FIELD_LENGTH_TOO_LONG',
  'INVALID_VALUE_BLANK_FIELD',
  'MEDIA_ASSET_PROCESSING_FAILED',
  'MEDIA_ASSET_WAITING_UPLOAD',
  'UPDATING_ASSET_FAILED',
  'EXPIRED_UPLOAD_URL',
  'NOT_FOUND',
  "doesn't have author access",
  'is unauthorized to create',
  ...PLANTED,
];
const STATUSES = [100, 199, 202, 302, 402, 413, 415, 426, 429, 431, 500, 503, 599].concat(
  Array.from({ length: 25 }, (_, i) => 400 + i),
);
const ERRORS: readonly WireResponse[] = STATUSES.flatMap((status) =>
  ERROR_NAMES.flatMap((name) => {
    const headers = { 'x-planted': TOKEN, 'x-restli-id': ADDRESS, etag: WORDS, location: ADDRESS };
    const about = { errorDetails: PLANTED, elements: PLANTED, results: PLANTED };
    return [
      json(status, { status, message: `${name}: ${PERSON}, ${COMMENT}`, ...about }, headers),
      json(status, { status, code: name, message: PLANTED.join(' '), ...about }, headers),
      bare(status, headers, name),
    ];
  }),
);

/** Every recorded answer of a key. */
const recordedOf = (key: RequestKey) =>
  Object.entries(filesOf(key))
    .filter(([name]) => name !== 'request.json')
    .map(([name, text]) => {
      const { status = 200, headers = {}, body, text: sent } = JSON.parse(text).answer;
      return { name, status, headers, body, text: sent as string | undefined };
    });

/** Every place in `json` that holds a text, one after the other with `word` in it. */
function* plantedIn(x: unknown, word: string): Generator<unknown> {
  const root = { x: structuredClone(x) };
  const holders: [Record<string, unknown>, string][] = [[root, 'x']];
  for (const [holder, name] of holders) {
    const inner = holder[name];
    if (typeof inner === 'object' && inner !== null) {
      for (const own of Object.keys(inner)) holders.push([inner as Record<string, unknown>, own]);
    } else if (typeof inner === 'string') {
      holder[name] = word;
      yield root.x;
      holder[name] = inner;
    }
  }
}

describe('the codes', () => {
  /** Every code that a reader gave, the errors of all calls and the recorded answers with words planted. */
  const given = new Set<string>();

  it.each(rows)(
    '%s: every error has one of ours, and nothing of what was planted',
    (_name, call) => {
      for (const r of ERRORS) {
        for (const code of codesIn(call.read(r), `${r.status}`)) given.add(code);
      }
      for (const { name, status, headers, body, text } of recordedOf(call.key)) {
        const said = call.read(
          body === undefined ? bare(status, headers, text) : json(status, body, headers),
        );
        for (const code of codesIn(said, name)) given.add(code);
        for (const word of PLANTED) {
          for (const planted of plantedIn(body, word)) {
            for (const code of codesIn(call.read(json(status, planted, headers)), name)) {
              given.add(code);
            }
          }
          const strange = Object.fromEntries(Object.keys(headers).map((own) => [own, word]));
          codesIn(call.read(bare(status, strange, text)), name);
        }
      }
    },
  );

  it('are a closed list, and every one of it is given', () => {
    const ofAccounts = ['role_missing', 'not_available'];
    expect([...given].sort()).toEqual(CODES.filter((code) => !ofAccounts.includes(code)).sort());
  });

  it('of an account are three: null, role_missing, not_available', () => {
    const blocked = new Set<unknown>();
    const reading = (r: WireResponse) => {
      const said = linkedin.readAccounts(r, 'names:1000001=1,1000002=0');
      if (!said.ok) return codesIn(said, 'accounts');
      for (const found of said.value.items as FoundAccount[]) blocked.add(found.blocked);
      return [];
    };
    for (const r of ERRORS) reading(r);
    for (const { status, body } of recordedOf('accounts.names')) {
      reading(json(status, body));
      for (const word of [...PLANTED, 'not_verified', 'no_right']) {
        for (const planted of plantedIn(body, word)) reading(json(status, planted));
      }
      // LinkedIn's own 404 about one of the two.
      const results = { ...(at(body, 'results') as object), 1000001: undefined };
      const errors = { 1000001: { status: 404, message: COMMENT, code: PERSON } };
      reading(json(200, { results, errors }));
    }
    expect([...blocked].map(String).sort()).toEqual(['not_available', 'null', 'role_missing']);
  });

  it('of `errorOf` are those of the reader, but for a 404 where a page gives it another meaning', () => {
    const others = new Set<string>();
    for (const call of CALLS) {
      const sent = call.build(OURS);
      for (const r of ERRORS) {
        // A success says nothing here: `errorOf` knows no more than the status of it.
        if (r.status < 400) continue;
        const said = call.read(r);
        const error = linkedin.errorOf(r, sent);
        if (JSON.stringify(said.ok ? null : said.error) === JSON.stringify(error)) continue;
        others.add(`${call.name}: ${r.status}`);
      }
    }
    expect([...others].sort()).toEqual([
      // LinkedIn's 404 there is also that of a restricted API and must end no list of accounts.
      'the comments of a share: 404',
      'the names of accounts: 404',
      'the roles, a later page: 404',
      'the roles: 404',
    ]);
  });
});

describe('a person and a comment', () => {
  it('are in nothing that a notice says', () => {
    let count = 0;
    for (const { name, body } of recordedOf('comments.notice')) {
      for (const word of [PERSON, COMMENT]) {
        for (const planted of plantedIn(body, word)) {
          const told = linkedin.comments?.hook?.read(json(200, planted).body);
          nothingOf(JSON.stringify(told), name);
          count += 1;
        }
      }
    }
    expect(count).toBeGreaterThan(200);
  });

  it('are in no text that is thrown, whatever a caller hands in', () => {
    const thrown = new Set<string>();
    const trying = (build: () => unknown) => {
      try {
        build();
      } catch (error) {
        expect(error).toBeInstanceOf(TypeError);
        thrown.add((error as Error).message);
      }
    };
    const half = '\ud83d';
    for (const word of [...PLANTED, ...PLANTED.map((x) => `${x}${half}`)]) {
      for (const call of CALLS) {
        for (const argument of Object.keys(OURS)) {
          trying(() => call.build({ ...OURS, [argument]: word }));
          trying(() =>
            call.build({ ...OURS, [argument]: `${OURS[argument as keyof Args]}${word}` }),
          );
        }
        const r = call.build(OURS);
        const said = { ...r, body: JSON.stringify({ author: word, owner: URN(OWN) }) };
        trying(() => linkedin.accountOf(said));
        trying(() => linkedin.accountOf({ ...r, account: word }));
        trying(() => linkedin.accountOf({ ...r, url: `${r.url}?author=${word}&author=${word}` }));
      }
      const { list, notices, names } = linkedin.comments as Required<
        NonNullable<typeof linkedin.comments>
      >;
      const us = { externalId: OWN, parentExternalId: null, facts: NO_ACCOUNT_FACTS };
      trying(() => linkedin.accounts(word));
      trying(() => list.request(us, OURS.share, null, word));
      trying(() => notices.request(us, word, null));
      trying(() => notices.request(us, '2027-01-15T08:00:00.000Z', word));
      trying(() => names.request(us, [word], null));
      trying(() => names.request(us, ['urn:li:person:zZ9yXw'], word));
    }
    expect(thrown.size).toBeGreaterThan(10);
    for (const text of thrown) nothingOf(text, text);
  });
});

it('the readable errors planted here can be read, so that they prove something', () => {
  const readable = ERRORS.filter((r) => at(readJson(r.body), 'status') === r.status);
  expect(readable).toHaveLength((ERRORS.length * 2) / 3);
});
