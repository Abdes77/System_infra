// @vitest-environment node
// The wire as one piece: every builder names its own place and no other, whatever ids come in, and the
// wire refuses exactly the plans that `checkPost` refuses. The ids here are not those of the recorded files.
import { readdirSync, readFileSync } from 'node:fs';
import {
  NO_ACCOUNT_FACTS,
  NOTHING_PREPARED,
  type SendPlan,
  type WireAccount,
  type WireRequest,
} from '@erp/posts';
import { describe, expect, it } from 'vitest';
import { tokens } from '../../ads-signals/test/source-tokens.ts';
import { json, mediaOf, planOf } from '../../posts/test/walk/run.ts';
import { google } from '../src/index.ts';
import { judged } from './judged.ts';
import { KEYS, type RequestKey } from './recorded/keys.ts';

const OURS = 'locations/71';
const FOREIGN = 'locations/8888';
const PLACE: WireAccount = {
  externalId: OURS,
  parentExternalId: 'accounts/72',
  facts: NO_ACCOUNT_FACTS,
};
const NAME = `accounts/72/${OURS}/localPosts/73`;
const FOREIGN_NAME = `accounts/8899/${FOREIGN}/localPosts/9`;
const STEP = '{"open":["accounts/72","accounts/74"],"places":null,"accounts":null}';

const plan = (more: Partial<SendPlan> = {}): SendPlan =>
  planOf(OURS, { account: PLACE, linkCode: 'c0de77', ...more });
const DAYS = { heading: 'Sale', from: '2027-01-05', to: '2027-01-09' };
const LINK = 'https://shop.example.com/a?utm_campaign=c0de77';

/** The members of the wire that write a request (`prepare` writes none), read one, or are neither. */
const BUILDERS = ['accounts', 'facts', 'prepare', 'publish', 'look', 'edit', 'remove'];
const READERS = ['readAccounts', 'readFacts', 'readPrepare', 'readPublish', 'readLook'];
const OTHERS = ['network', 'hosts', 'uploadHosts', 'accountOf', 'errorOf'];

interface Built {
  key: RequestKey;
  /** `id`: the post asked for, changed or removed; a request without one ignores it. */
  build(account: WireAccount, id: string): WireRequest;
  takesPost: boolean;
  takesAccount: boolean;
}

const must = <T>(x: T | undefined): T => {
  if (x === undefined) throw new Error('not there');
  return x;
};
const published = (key: RequestKey, more: Partial<SendPlan>): Built => ({
  key,
  build: (account) => google.publish(plan({ ...more, account }), NOTHING_PREPARED, 'k'),
  takesPost: false,
  takesAccount: true,
});
const listed = (key: RequestKey, page: string | null): Built => ({
  key,
  build: () => google.accounts(page),
  takesPost: false,
  takesAccount: false,
});

const CASES: readonly Built[] = [
  listed('accounts', null),
  listed('places', STEP),
  { key: 'place', build: (a) => must(google.facts)(a), takesPost: false, takesAccount: true },
  published('post.standard', {
    link: { url: LINK, title: null },
    options: { button: 'learn_more' },
    media: [mediaOf()],
  }),
  published('post.call', { options: { button: 'call' } }),
  published('post.offer', { options: { topic: 'offer', ...DAYS, redeem_at: LINK } }),
  published('post.event', { options: { topic: 'event', ...DAYS } }),
  {
    key: 'look.one',
    build: (account, id) => google.look(plan({ account, externalId: id }), NOTHING_PREPARED, null),
    takesPost: true,
    takesAccount: true,
  },
  {
    key: 'look.list',
    build: (account) => google.look(plan({ account }), NOTHING_PREPARED, 'tok'),
    takesPost: false,
    takesAccount: true,
  },
  {
    key: 'edit',
    build: (a, id) => must(google.edit)(a, id, 'New words'),
    takesPost: true,
    takesAccount: true,
  },
  {
    key: 'remove',
    build: (a, id) => must(google.remove)(a, id),
    takesPost: true,
    takesAccount: true,
  },
];

/** The place a request acts on: what `accountOf` must say of it. */
const placeOf = (c: Built) => (c.takesAccount ? OURS : null);

describe('every builder', () => {
  it('is a member of the wire that is listed here, and none is unlisted', () => {
    expect(Object.keys(google).sort()).toEqual([...BUILDERS, ...READERS, ...OTHERS].sort());
  });

  it('covers every key of the package with a case', () => {
    expect(CASES.map((c) => c.key).sort()).toEqual([...KEYS].sort());
  });

  it('prepares nothing for any of the posts', () => {
    for (const options of [{}, { topic: 'offer', ...DAYS }, { topic: 'event', ...DAYS }]) {
      expect(google.prepare(plan({ options }), NOTHING_PREPARED)).toBeNull();
    }
  });

  it.each(CASES)('$key asks Google with our token alone, the same bytes twice', (c) => {
    const request = c.build(PLACE, NAME);
    const { protocol, host } = new URL(request.url);
    expect(protocol).toBe('https:');
    expect(google.hosts).toContain(host);
    expect(request.secrets).toEqual(['oauthAccessToken']);
    expect(Object.hasOwn(request, 'account')).toBe(false);
    expect(c.build(PLACE, NAME)).toStrictEqual(request);
    expect(google.accountOf(request)).toBe(placeOf(c));
  });
});

/** A TypeError, or else the place the request names. */
function named(build: () => WireRequest): string | null | TypeError {
  try {
    return google.accountOf(build());
  } catch (error) {
    if (error instanceof TypeError) return error;
    throw error;
  }
}

describe('ids of a foreign place', () => {
  const withPost = CASES.filter((c) => c.takesPost);
  const withAccount = CASES.filter((c) => c.takesAccount);

  it.each(withPost)('$key refuses a post of a foreign place', (c) => {
    expect(named(() => c.build(PLACE, FOREIGN_NAME))).toBeInstanceOf(TypeError);
  });

  // The builder knows the place from the channel alone. A foreign one is another channel: the request
  // names it, so the gate, which holds `accountOf` against the channel's own id, refuses it.
  it.each(withAccount)('$key with a foreign externalId never names our place', (c) => {
    const said = named(() => c.build({ ...PLACE, externalId: FOREIGN }, NAME));
    if (c.takesPost) expect(said).toBeInstanceOf(TypeError);
    else expect(said).toBe(FOREIGN);
  });

  it.each(withAccount)('$key with a foreign parent names our place', (c) => {
    expect(named(() => c.build({ ...PLACE, parentExternalId: 'accounts/8899' }, NAME))).toBe(OURS);
  });

  it('asks for the facts of a place without its account in the address', () => {
    const facts = must(google.facts);
    expect(facts({ ...PLACE, parentExternalId: 'accounts/8899' })).toStrictEqual(facts(PLACE));
  });

  it('passes a wrong parentExternalId beside the right place: the interface cannot tell', () => {
    const wrong = must(google.edit)({ ...PLACE, parentExternalId: 'accounts/8899' }, NAME, 'x');
    expect(wrong.url).toContain('/accounts/8899/');
    expect(google.accountOf(wrong)).toBe(OURS);
  });
});

/** Changes by hand; each leaves a request whose target is not only our place. */
const BY_HAND: readonly (readonly [string, (url: string) => string])[] = [
  ['two segments behind', (url) => url.replace(/(\?|$)/, '/more/more$1')],
  ['another segment before', (url) => url.replace('.com/', '.com/x/')],
  ['a second place behind', (url) => url.replace(/(\?|$)/, `/${FOREIGN}$1`)],
  ['a second place in a row', (url) => url.replace(OURS, `${OURS}/${FOREIGN}`)],
  ['an encoded slash', (url) => url.replace(OURS, `${OURS}%2F..%2F..%2F${FOREIGN}`)],
  ['a dot segment', (url) => url.replace(OURS, `${OURS}/../${FOREIGN}`)],
  ['an encoded dot segment', (url) => url.replace(OURS, `${OURS}/%2e%2e/${FOREIGN}`)],
  ['a query with our place', (url) => `${url.replace(OURS, FOREIGN)}&x=${OURS}`],
  ['a fragment', (url) => `${url.replace(OURS, FOREIGN)}#/${OURS}`],
  ['a port', (url) => url.replace('.com/', '.com:443/')],
  ['user info', (url) => url.replace('https://', 'https://google.com@')],
  ['another host', (url) => url.replace('.com/', '.com.example.org/')],
  ['a host in the path', (url) => url.replace('https://', 'https://example.org/')],
  ['no TLS', (url) => url.replace('https:', 'http:')],
  ['a line break', (url) => `${url}\n`],
];

describe('a request changed by hand', () => {
  const ours = CASES.filter((c) => c.takesAccount);

  it.each(ours)('$key never names our place for a foreign one', (c) => {
    const request = c.build(PLACE, NAME);
    for (const [name, change] of BY_HAND) {
      const url = change(request.url);
      expect(url, name).not.toBe(request.url);
      expect(
        named(() => ({ ...request, url })),
        name,
      ).toBeNull();
    }
    // Another place in the right form is named as what it is.
    const url = request.url.replace(OURS, FOREIGN);
    expect(google.accountOf({ ...request, url })).toBe(FOREIGN);
  });

  it.each(ours)('$key does not believe the member account or uploadOf', (c) => {
    const request = c.build(PLACE, NAME);
    expect(() => google.accountOf({ ...request, account: FOREIGN })).toThrow(TypeError);
    expect(google.accountOf({ ...request, uploadOf: 'x' })).toBeNull();
    const url = 'https://example.org/x';
    expect(google.accountOf({ ...request, url, account: OURS })).toBeNull();
  });
});

const TOPICS = [undefined, 'standard', 'offer', 'event'];
const BUTTONS = [undefined, 'learn_more', 'book', 'call'];
const BOTH = [false, true];
const COMBINATIONS = TOPICS.flatMap((topic) =>
  BUTTONS.flatMap((button) =>
    BOTH.flatMap((hasLink) =>
      BOTH.flatMap((redeem) => BOTH.map((terms) => ({ topic, button, hasLink, redeem, terms }))),
    ),
  ),
);

const prepares = (t: SendPlan): boolean => {
  try {
    google.prepare(t, NOTHING_PREPARED);
    return true;
  } catch (error) {
    expect(error).toBeInstanceOf(TypeError);
    return false;
  }
};

describe('the wire and checkPost', () => {
  it('say the same of all 128 combinations, and some pass, some do not', () => {
    const wrong: unknown[] = [];
    let passed = 0;
    for (const { topic, button, hasLink, redeem, terms } of COMBINATIONS) {
      const options = {
        ...(topic !== undefined && { topic }),
        ...((topic === 'offer' || topic === 'event') && DAYS),
        ...(button !== undefined && { button }),
        ...(redeem && { redeem_at: LINK }),
        ...(terms && { terms: 'While it lasts.' }),
      };
      const t = plan({ options, link: hasLink ? { url: LINK, title: null } : null });
      const isTaken = prepares(t);
      if (isTaken) passed += 1;
      if (isTaken !== (judged(t).length === 0)) wrong.push({ options, hasLink });
    }
    expect(wrong).toEqual([]);
    expect(COMBINATIONS).toHaveLength(128);
    expect(passed).toBeGreaterThan(10);
    expect(passed).toBeLessThan(60);
  });

  it.each(['offer', 'event'])('differ on an %s that is over: only the wire refuses', (topic) => {
    const t = plan({ options: { topic, ...DAYS }, now: '2027-02-01T00:00:00.000Z' });
    expect(judged(t)).toEqual([]);
    expect(prepares(t)).toBe(false);
  });
});

describe('a state is read the same in publish and in both looks', () => {
  it.each([
    ['LIVE', 'published', 'published', 'public'],
    ['RECURRING', 'published', 'published', 'public'],
    ['PROCESSING', 'accepted', 'not_yet', 'working'],
    ['SCHEDULED', 'accepted', 'not_yet', 'working'],
    ['REJECTED', 'accepted', 'refused', 'refused'],
    ['LOCAL_POST_STATE_UNSPECIFIED', 'accepted', 'unclear', 'working'],
    ['NEW_WORD', 'accepted', 'unclear', 'working'],
  ])('%s', (state, sent, byId, inList) => {
    const post = { name: NAME, state, summary: 'Hello' };
    const at = google.readPublish(json(200, post), plan(), NOTHING_PREPARED);
    expect(at.ok && at.value.state).toBe(sent);
    const one = google.readLook(
      json(200, post),
      plan({ externalId: NAME }),
      NOTHING_PREPARED,
      null,
    );
    expect(one.ok ? one.value.state : one.error.class).toBe(byId);
    const list = google.readLook(json(200, { localPosts: [post] }), plan(), NOTHING_PREPARED, null);
    expect(list.ok && list.value.state === 'candidates' && list.value.posts[0]?.state).toBe(inList);
  });
});

const SRC = new URL('../src/', import.meta.url);
const TESTS = new URL('./', import.meta.url);
const filesIn = (dir: URL) =>
  readdirSync(dir, { recursive: true, encoding: 'utf8' })
    .filter((name) => name.endsWith('.ts'))
    .map((name) => ({ name, text: readFileSync(new URL(name, dir), 'utf8') }));

describe('the seams', () => {
  it('has members that are plain values or plain functions without this', () => {
    for (const [name, member] of Object.entries(google)) {
      if (typeof member !== 'function') {
        expect(typeof member === 'string' || Array.isArray(member), name).toBe(true);
        continue;
      }
      expect(Object.getPrototypeOf(member), name).toBe(Function.prototype);
      expect(
        tokens(String(member)).filter((t) => t.kind === 'word' && t.value === 'this'),
        name,
      ).toEqual([]);
    }
  });

  it('exports nothing that no other file takes', () => {
    const sources = filesIn(SRC);
    const users = [...sources, ...filesIn(TESTS)];
    const unused: string[] = [];
    for (const { name, text } of sources) {
      const exports = /^export (?:async )?(?:function|const|interface|type) (\w+)/gm;
      for (const [, word = ''] of text.matchAll(exports)) {
        // Taken: named between the braces of an import of another file.
        const taken = users.some(
          (other) =>
            other.name !== name &&
            [...other.text.matchAll(/^import[^{};]*\{([^}]*)\}/gm)].some(([, list = '']) =>
              new RegExp(`(?:^|[\\s,])${word}(?:$|[\\s,])`).test(list),
            ),
        );
        if (!taken) unused.push(`${name}: ${word}`);
      }
    }
    expect(unused).toEqual([]);
  });
});
