// @vitest-environment node
// `src/instagram/look.ts`: the state of the container, then the id of the post in the list.
import {
  NOTHING_PREPARED,
  type Prepared,
  type SendPlan,
  type WireAccount,
  type WireResponse,
} from '@erp/posts';
import { describe, expect, it } from 'vitest';
import { bare, json, mediaOf, planOf } from '../../../posts/test/walk/run.ts';
import { failed } from '../../src/errors.ts';
import { instagram } from '../../src/instagram/wire.ts';
import { lost } from '../lost.ts';

const G = 'https://graph.facebook.com/v27.0';
const PROOF = 'appsecret_proof={{secret:appSecretProof}}';
const SECRETS = ['oauthAccessToken', 'appSecretProof'];
const HEADERS = { authorization: 'Bearer {{secret:oauthAccessToken}}' };
const FIELDS = 'id,caption,permalink,timestamp';
const IG = '17841400000000001';
const PAGE = '3001';
const DRAFT = '5001';
const NOW = '2027-01-04T08:00:00.000Z';
const UNCLEAR = failed('unclear', 'unknown');
const later = (seconds: number) => new Date(Date.parse(NOW) + seconds * 1000).toISOString();
const written = (seconds: number) => later(seconds).replace('.000Z', '+0000');
const account: WireAccount = { ...planOf(IG).account, parentExternalId: PAGE };
const plan = (more: Partial<SendPlan> = {}) =>
  planOf(IG, {
    account,
    media: [mediaOf()],
    now: later(60),
    sentAt: NOW,
    linkCode: 'k7Qz',
    ...more,
  });
const MADE: Prepared = {
  ...NOTHING_PREPARED,
  values: { files: '["m1"]', ready: NOW, room: NOW },
  draftId: DRAFT,
};
const is = (value: object) => ({ ok: true, value });
const PUBLIC = is({ state: 'more', step: 'media', isPublic: true });

const state = (status_code: unknown, more: object = { id: DRAFT }) =>
  json(200, { status_code, ...more });
const item = (id: unknown, seconds: number, more: object = {}) => ({
  id,
  permalink: `https://www.instagram.com/p/${id}/`,
  timestamp: written(seconds),
  ...more,
});
const list = (data: unknown, after: string | null = null) =>
  json(200, {
    data,
    paging: {
      cursors: { after: after ?? 'end' },
      ...(after === null ? {} : { next: `${G}/${IG}/media?access_token=x&after=${after}` }),
    },
  });
const errorAnswer = (code: number, error_subcode?: number) =>
  json(400, { error: { message: 'Text', code, error_subcode } });
const read = (
  answer: WireResponse,
  step: string | null = null,
  done: Prepared = MADE,
  t: SendPlan = plan(),
) => instagram.readLook(answer, t, done, step);
const found = (answer: WireResponse, t: SendPlan = plan()) => {
  const said = read(answer, 'media', MADE, t);
  if (!said.ok || said.value.state !== 'candidates') throw new Error(JSON.stringify(said));
  return said.value;
};
const ask = (path: string, query: string, more: object = {}) => ({
  method: 'GET',
  url: `${G}/${path}?${query}&${PROOF}`,
  headers: HEADERS,
  secrets: SECRETS,
  ...more,
});
const ASK_STATE = ask(DRAFT, 'fields=status_code%2Cstatus', { account: IG });
const askList = (after = '') =>
  ask(`${IG}/media`, `fields=${encodeURIComponent(FIELDS)}&limit=50${after}`);

describe('what is asked', () => {
  it('the container, the list, the list by its cursor', () => {
    expect(instagram.look(plan(), MADE, null)).toStrictEqual(ASK_STATE);
    expect(instagram.look(plan(), MADE, 'media')).toStrictEqual(askList());
    expect(instagram.look(plan(), MADE, 'media:Q:=')).toStrictEqual(askList('&after=Q%3A%3D'));
  });

  it('without a container the list at once, over two pages', () => {
    expect(instagram.look(plan(), NOTHING_PREPARED, null)).toStrictEqual(askList());
    const first = read(list([item('9002', 20)], 'c1'), null, NOTHING_PREPARED);
    expect(first).toMatchObject(is({ state: 'candidates', next: 'media:c1' }));
    expect(instagram.look(plan(), NOTHING_PREPARED, 'media:c1')).toStrictEqual(
      askList('&after=c1'),
    );
    const second = read(list([item('9001', 10)]), 'media:c1', NOTHING_PREPARED);
    expect(second).toMatchObject(is({ state: 'candidates', next: null }));
  });

  it('without a container and without a sending nothing can be looked for', () => {
    const unsent = plan({ sentAt: null });
    expect(() => instagram.look(unsent, NOTHING_PREPARED, null)).toThrow(TypeError);
    expect(read(list([]), null, NOTHING_PREPARED, unsent)).toStrictEqual(UNCLEAR);
  });

  it.each(['', 'media:', 'medium', 'Media', 'media,c1', 'c1'])('a step %j throws', (step) => {
    expect(() => instagram.look(plan(), MADE, step)).toThrow(TypeError);
    expect(read(list([]), step)).toStrictEqual(UNCLEAR);
  });

  it('an id of a container that is none, and a time that is none, throw', () => {
    for (const draftId of ['x', '5001_1', '']) {
      expect(() => instagram.look(plan(), { ...MADE, draftId }, null)).toThrow(TypeError);
      expect(read(state('PUBLISHED'), null, { ...MADE, draftId })).toStrictEqual(UNCLEAR);
    }
    const wrong = plan({ sentAt: '2027-01-04T08:00:00.123456Z' });
    expect(() => instagram.look(wrong, MADE, 'media')).toThrow(TypeError);
    expect(read(list([item('9001', 0)]), 'media', MADE, wrong)).toStrictEqual(UNCLEAR);
  });
});

describe('the state of the container', () => {
  it.each<[string, object]>([
    ['PUBLISHED', PUBLIC],
    ['FINISHED', is({ state: 'not_public' })],
    ['IN_PROGRESS', is({ state: 'not_yet' })],
    ['EXPIRED', is({ state: 'draft_gone' })],
    ['ERROR', is({ state: 'refused', code: 'media' })],
    ['published', UNCLEAR],
    ['SCHEDULED', UNCLEAR],
    ['', UNCLEAR],
  ])('%s', (said, expected) => {
    expect(read(state(said))).toStrictEqual(expected);
    expect(read(state(said, { id: Number(DRAFT) }))).toStrictEqual(expected);
    expect(read(state(said, {}))).toStrictEqual(expected);
    // Another container says nothing of ours.
    for (const id of ['5002', IG, 'x', null]) {
      expect(read(state(said, { id }))).toStrictEqual(UNCLEAR);
    }
  });

  it.each([
    ['2207050', 'account_restricted'],
    ['2207051', 'blocked'],
    ['2207010', 'text'],
    ['2207040', 'text'],
    ['2207042', 'quota'],
    [2207042, 'quota'],
    ['2207026', 'media'],
    ['Error: 2207051', 'media'],
  ])('ERROR with the status %j is refused, %s', (status, code) => {
    expect(read(state('ERROR', { id: DRAFT, status }))).toStrictEqual(
      is({ state: 'refused', code }),
    );
  });
});

describe('the list of posts', () => {
  it('gives each with its address and the link that holds the code', () => {
    const caption = 'Open on Saturday: https://a.example/x https://example.com/l/k7Qz!';
    expect(found(list([item('9002', 20, { caption }), item(9001, 10)]))).toStrictEqual({
      state: 'candidates',
      posts: [
        {
          externalId: '9002',
          state: 'public',
          url: 'https://www.instagram.com/p/9002/',
          text: caption,
          link: 'https://example.com/l/k7Qz',
          at: later(20),
          ours: null,
        },
        {
          externalId: '9001',
          state: 'public',
          url: 'https://www.instagram.com/p/9001/',
          text: null,
          link: null,
          at: later(10),
          ours: null,
        },
      ],
      next: null,
    });
    const [other] = found(list([item('9002', 0, { caption })]), plan({ linkCode: null })).posts;
    expect(other?.link).toBeNull();
  });

  it.each([
    ['our text without its signs', 'Hello anna and ben_1', 'Hello @anna and @ben_1'],
    ['the same with other white space', 'Hello anna  and\nben_1 ', 'Hello @anna and @ben_1'],
    ['our text as it is', 'Hello @anna and @ben_1', 'Hello @anna and @ben_1'],
    ['one sign left', 'Hello @anna and ben_1', 'Hello @anna and ben_1'],
    ['another text', 'Hello anna', 'Hello anna'],
  ])('the @ of a caption: %s', (_name, caption, text) => {
    const t = plan({ text: 'Hello @anna and @ben_1' });
    expect(found(list([item('9001', 0, { caption })]), t).posts[0]?.text).toBe(text);
  });

  it.each([
    ['composed here, in two parts there', 'Caf\u00e9 @anna', 'Cafe\u0301 anna'],
    ['in two parts here, composed there', 'Cafe\u0301 @anna', 'Caf\u00e9 anna'],
  ])('a caption without its @, a letter %s, is our text', (_name, text, caption) => {
    expect(found(list([item('9001', 0, { caption })]), plan({ text })).posts[0]?.text).toBe(text);
  });

  describe('a run of marks holds nothing up', () => {
    // Two marks that change places in the plain form: its time grows with the square of such a run.
    const marks = (many: number) => '\u0301\u0316'.repeat(many / 2);
    const within = (ms: number, run: () => void) => {
      const from = performance.now();
      run();
      expect(performance.now() - from).toBeLessThan(ms);
    };

    it.each([
      ['in one run', `a${marks(2 ** 19)}`],
      ['in runs of 254', `a${marks(254)}`.repeat(2061)],
    ])('a caption of 1 MiB of marks, %s', (_name, caption) => {
      expect(new TextEncoder().encode(caption).length).toBeGreaterThan(2 ** 20 - 1);
      const answer = list([item('9001', 0, { caption })]);
      within(1000, () => {
        const [post] = found(answer, plan({ text: 'Hello @anna' })).posts;
        expect(post?.text === caption).toBe(true);
      });
      // The same text of ours, without its sign.
      const text = `@${caption}`;
      within(1000, () => expect(found(answer, plan({ text })).posts[0]?.text === text).toBe(true));
    });

    it('5,000 entries beside a text of 2,200 marks', () => {
      const text = `Hello @anna${marks(2200)}`;
      const others = Array.from({ length: 4999 }, (_, i) =>
        item(String(10_000 + i), 0, { caption: 'Hello' }),
      );
      const ours = item('9001', 0, { caption: text.replace('@', '') });
      const answer = list([...others, ours]);
      within(1000, () => {
        const { posts } = found(answer, plan({ text }));
        expect(posts).toHaveLength(5000);
        expect(posts.filter((post) => post.text === text).map((post) => post.externalId)).toEqual([
          '9001',
        ]);
      });
    });
  });

  it('an address that is no https is none', () => {
    for (const permalink of [undefined, 'javascript:x', 7]) {
      expect(found(list([item('9001', 0, { permalink })])).posts[0]?.url).toBeNull();
    }
  });

  it.each([undefined, null, 'x', '9001_1', IG, PAGE])(
    'one entry with the id %j makes the page unclear',
    (id) => {
      const all = (between: unknown) =>
        list([item('9003', 2), { ...item('9002', 1), id: between }, item('9001', 0)], 'c1');
      expect(read(all('9002'), 'media').ok).toBe(true);
      expect(read(all(id), 'media')).toStrictEqual(UNCLEAR);
    },
  );

  it.each([
    [-120, 'media:c1'],
    [-121, null],
  ])('a last entry %i seconds after the sending', (seconds, next) => {
    expect(found(list([item('9002', 5), item('9001', seconds)], 'c1')).next).toBe(next);
  });

  it('an entry without a time ends nothing, and a page of nothing goes on', () => {
    const timeless = item('9001', 0, { timestamp: undefined });
    expect(found(list([item('9002', -9_000), timeless], 'c1')).next).toBe('media:c1');
    expect(found(list([], 'c1'))).toStrictEqual({
      state: 'candidates',
      posts: [],
      next: 'media:c1',
    });
    expect(read(list([], 'c1'), 'media:c1')).toStrictEqual(UNCLEAR);
  });
});

describe('what says nothing, and errors', () => {
  it.each<[string, WireResponse]>([
    ['a 500', json(500, { status_code: 'EXPIRED', data: [] })],
    ['a 302', bare(302)],
    ['a page of HTML', bare(200, {}, '<html></html>')],
    ['{}', json(200, {})],
    ['null', json(200, null)],
    ['success false', json(200, { success: 'false', status_code: 'EXPIRED', data: [] })],
  ])('%s is unclear', (_name, answer) => {
    for (const step of [null, 'media', 'media:c1']) {
      expect(read(answer, step)).toStrictEqual(UNCLEAR);
      expect(read(answer, step, MADE, plan({ externalId: 'p' }))).toStrictEqual(UNCLEAR);
    }
  });

  it.each<[string, WireResponse, string, string]>([
    ['100 without a subcode', errorAnswer(100), 'refused', 'invalid'],
    ['200', errorAnswer(200), 'refused', 'no_right'],
    ['100/33', errorAnswer(100, 33), 'not_found', 'gone_or_no_right'],
    ['803', errorAnswer(803), 'not_found', 'gone_or_no_right'],
    ['-2/2207020', errorAnswer(-2, 2207020), 'not_found', 'draft_gone'],
  ])(
    'an error %s stays an error, at the container and at the list',
    (_name, answer, kind, code) => {
      for (const step of [null, 'media']) {
        expect(read(answer, step)).toStrictEqual(failed(kind as 'refused', code));
      }
    },
  );
});

describe('a publishing whose answer was lost', () => {
  const STATE = `GET /${DRAFT}?fields=status_code,status, account ${IG}`;
  const LIST = `GET /${IG}/media?fields=${FIELDS}&limit=50`;
  const LIMIT = `GET /${IG}/content_publishing_limit?fields=config,quota_usage`;
  const MAKE = `POST /${IG}/media`;
  const PUBLISH = `POST /${IG}/media_publish`;
  const id = (one: string) => json(200, { id: one });
  const ready = [
    id(DRAFT),
    state('FINISHED'),
    json(200, { data: [{ quota_usage: 1, config: { quota_total: 50 } }] }),
  ];
  const unsent = { sentAt: null, now: NOW };
  const one = plan(unsent);
  const row = plan({ ...unsent, media: [mediaOf(), mediaOf({ mediaId: 'm2' })] });
  const old = item('8000', -9_000);
  const made = item('9001', 5, { caption: 'Hello' });
  const post = { externalId: '9001', text: 'Hello', at: later(5) };

  it.each<[string, SendPlan, WireResponse[], string[]]>([
    ['a picture', one, ready, [MAKE, STATE, LIMIT, PUBLISH]],
    ['a row', row, [id('6001'), id('6002'), ...ready], [MAKE, MAKE, MAKE, STATE, LIMIT, PUBLISH]],
  ])('%s, done and not done', (_name, t, told, sent) => {
    const done = lost(instagram, t, told, [state('PUBLISHED'), list([made, old], 'c1')]);
    expect(done.calls).toStrictEqual([...sent, STATE, LIST]);
    expect(done.isPublic).toBe(true);
    expect(done.said).toMatchObject([
      PUBLIC,
      is({ posts: [post, { externalId: '8000' }], next: null }),
    ]);
    const not = lost(instagram, t, told, [state('IN_PROGRESS'), state('FINISHED')]);
    expect(not.calls).toStrictEqual([...sent, STATE, STATE]);
    expect(not.isPublic).toBe(false);
    expect(not.said).toStrictEqual([is({ state: 'not_yet' }), is({ state: 'not_public' })]);
  });

  it('public, and in the list only at the next look: never published again', () => {
    const { calls, said, isPublic } = lost(instagram, one, ready, [
      state('PUBLISHED'),
      list([old]),
      state('PUBLISHED'),
      list([made, old]),
    ]);
    expect(isPublic).toBe(true);
    expect(calls).toStrictEqual([MAKE, STATE, LIMIT, PUBLISH, STATE, LIST, STATE, LIST]);
    expect(said).toMatchObject([
      PUBLIC,
      is({ posts: [{ externalId: '8000' }] }),
      PUBLIC,
      is({ posts: [post, { externalId: '8000' }] }),
    ]);
  });
});
