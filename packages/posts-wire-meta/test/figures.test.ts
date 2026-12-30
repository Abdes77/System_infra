// @vitest-environment node
// `src/{facebook,instagram}/figures.ts`: the figures of one post. What Meta does not give is null, never 0.
import type { FigureRow, PostWire, WireAccount, WireResponse } from '@erp/posts';
import { describe, expect, it } from 'vitest';
import { json, planOf } from '../../posts/test/walk/run.ts';
import { failed } from '../src/errors.ts';
import { facebook } from '../src/facebook/wire.ts';
import { instagram } from '../src/instagram/wire.ts';
import { spoken } from './lost.ts';

const G = 'https://graph.facebook.com/v27.0';
const PAGE = '3001';
const IG = '17841400000000001';
const POST = '3001_9001';
const VIDEO = '8001';
const MEDIUM = '17920238422000001';
const UNCLEAR = failed('unclear', 'unknown');

const fb: WireAccount = planOf(PAGE).account;
const ig: WireAccount = { ...planOf(IG).account, parentExternalId: PAGE };
const onFacebook = facebook.figures as NonNullable<PostWire['figures']>;
const onInstagram = instagram.figures as NonNullable<PostWire['figures']>;

const KINDS = {
  post: {
    figures: onFacebook,
    id: POST,
    edge: 'insights',
    metrics: ['post_media_view', 'post_total_media_view_unique', 'post_clicks'],
    names: ['shown', 'reached', 'clicks'],
  },
  reel: {
    figures: onFacebook,
    id: VIDEO,
    edge: 'video_insights',
    metrics: ['fb_reels_total_plays'],
    names: ['shown', 'reached', 'clicks'],
  },
  media: {
    figures: onInstagram,
    id: MEDIUM,
    edge: 'insights',
    metrics: ['views', 'viewers', 'total_interactions'],
    names: ['shown', 'reached', 'interactions'],
  },
} as const;
type Kind = keyof typeof KINDS;
const ALL = Object.keys(KINDS) as Kind[];

const entry = (kind: Kind, n: number, value: unknown, more: object = {}) => {
  const { id, edge, metrics } = KINDS[kind];
  const name = metrics[n] as string;
  return {
    name,
    period: 'lifetime',
    values: [{ value }],
    id: `${id}/${edge}/${name}/lifetime`,
    ...more,
  };
};
const answer = (data: unknown): WireResponse => json(200, { data, paging: {} });
const read = (kind: Kind, r: WireResponse) => KINDS[kind].figures.read(r, [KINDS[kind].id]);
const rows = (kind: Kind, values: readonly (number | null)[]): FigureRow[] =>
  KINDS[kind].names.map((figure, n) => ({
    externalId: KINDS[kind].id,
    figure,
    value: values[n] ?? null,
  }));
const given = (kind: Kind, values: readonly (number | null)[]) => ({
  ok: true,
  value: rows(kind, values),
});
/** Every metric of the kind with its own number. */
const full = (kind: Kind) => KINDS[kind].metrics.map((_, n) => entry(kind, n, n + 5));
const numbers = (kind: Kind) => KINDS[kind].metrics.map((_, n) => n + 5);
/** The first metric changed, the others as ever. */
const withFirst = (kind: Kind, ...first: unknown[]) =>
  read(kind, answer([...first, ...full(kind).slice(1)]));
const firstGone = (kind: Kind) => given(kind, [null, ...numbers(kind).slice(1)]);

describe('the request', () => {
  it('of a post of the Page names it in the address alone', () => {
    const r = onFacebook.request(fb, [POST]);
    expect(spoken(r)).toBe(
      `GET /3001_9001/insights?metric=post_media_view,post_total_media_view_unique,post_clicks&period=lifetime`,
    );
    expect(r.account).toBeUndefined();
    expect(facebook.accountOf(r)).toBe(PAGE);
  });

  it('of a post with another number carries the account', () => {
    const r = onFacebook.request(fb, ['4002_9001']);
    expect(r.url.startsWith(`${G}/4002_9001/insights?metric=`)).toBe(true);
    expect(r.account).toBe(PAGE);
    expect(facebook.accountOf(r)).toBe(PAGE);
  });

  it('of a Reel asks its one metric and never the people reached', () => {
    const r = onFacebook.request(fb, [VIDEO]);
    expect(spoken(r)).toBe(
      `GET /8001/video_insights?metric=fb_reels_total_plays&period=lifetime, account 3001`,
    );
    expect(r.url).not.toContain('post_impressions_unique');
    expect(r.account).toBe(PAGE);
    expect(facebook.accountOf(r)).toBe(PAGE);
  });

  it('of an Instagram media', () => {
    const r = onInstagram.request(ig, [MEDIUM]);
    expect(spoken(r)).toBe(
      `GET /${MEDIUM}/insights?metric=views,viewers,total_interactions, account ${IG}`,
    );
    expect(r.account).toBe(IG);
    expect(instagram.accountOf(r)).toBe(IG);
  });

  it('is for one id, no more and no less', () => {
    expect([onFacebook.most, onInstagram.most]).toEqual([1, 1]);
    for (const ids of [[], [POST, '3001_9002']]) {
      expect(() => onFacebook.request(fb, ids)).toThrow(TypeError);
      expect(() => onFacebook.read(answer([]), ids)).toThrow(TypeError);
    }
    for (const ids of [[], [MEDIUM, '17920238422000002']]) {
      expect(() => onInstagram.request(ig, ids)).toThrow(TypeError);
      expect(() => onInstagram.read(answer([]), ids)).toThrow(TypeError);
    }
    for (const id of ['', 'me', '3001/feed', '3001_', `${VIDEO}?a=1`]) {
      expect(() => onFacebook.request(fb, [id])).toThrow(TypeError);
      expect(() => onInstagram.request(ig, [id])).toThrow(TypeError);
    }
    expect(() => onInstagram.request(ig, [POST])).toThrow(TypeError);
  });
});

describe.each(ALL)('the reader: %s', (kind) => {
  it('all given, in the order of the rule file', () => {
    expect(read(kind, answer(full(kind)))).toStrictEqual(given(kind, numbers(kind)));
    expect(read(kind, answer([...full(kind)].reverse()))).toStrictEqual(given(kind, numbers(kind)));
  });

  it('none: every figure is null', () => {
    expect(read(kind, answer([]))).toStrictEqual(given(kind, []));
    expect(read(kind, answer([{ name: 'another', values: [{ value: 4 }] }]))).toStrictEqual(
      given(kind, []),
    );
  });

  it('0 stays 0', () => {
    const data = KINDS[kind].metrics.map((_, n) => entry(kind, n, 0));
    expect(read(kind, answer(data))).toStrictEqual(
      given(
        kind,
        KINDS[kind].metrics.map(() => 0),
      ),
    );
  });

  it('a number in digits is read', () => {
    expect(withFirst(kind, entry(kind, 0, '13'))).toStrictEqual(
      given(kind, [13, ...numbers(kind).slice(1)]),
    );
  });

  it.each<[string, unknown]>([
    ['a negative one', -1],
    ['1.5', 1.5],
    ['an object by country', { DE: 3, FR: 4 }],
    ['a list', [3]],
    ['an empty text', ''],
    ['a text that is no number', 'none'],
    ['null', null],
    ['true', true],
    ['false', false],
    ['a number too long to hold', 1e30],
  ])('%s is null', (_name, value) => {
    expect(withFirst(kind, entry(kind, 0, value))).toStrictEqual(firstGone(kind));
  });

  it('no values, or an empty list of them, is null', () => {
    for (const values of [undefined, [], [{}], 7, { value: 7 }]) {
      expect(withFirst(kind, entry(kind, 0, 1, { values }))).toStrictEqual(firstGone(kind));
    }
  });

  it('total_value is read too, and must not contradict values', () => {
    const total = (value: unknown, values?: unknown) =>
      withFirst(kind, entry(kind, 0, 1, { values, total_value: { value } }));
    const seven = given(kind, [7, ...numbers(kind).slice(1)]);
    expect(total(7)).toStrictEqual(seven);
    expect(total(7, [{ value: 7 }])).toStrictEqual(seven);
    expect(total(7, [{ value: 8 }])).toStrictEqual(firstGone(kind));
  });

  it('one metric twice: the same value counts once, two values are null', () => {
    expect(withFirst(kind, entry(kind, 0, 5), entry(kind, 0, 5))).toStrictEqual(
      given(kind, numbers(kind)),
    );
    for (const second of [6, 0, undefined]) {
      expect(withFirst(kind, entry(kind, 0, 5), entry(kind, 0, second))).toStrictEqual(
        firstGone(kind),
      );
      expect(withFirst(kind, entry(kind, 0, second), entry(kind, 0, 5))).toStrictEqual(
        firstGone(kind),
      );
    }
  });

  it('another period is null, none says nothing', () => {
    for (const period of ['day', 'week', '', null]) {
      expect(withFirst(kind, entry(kind, 0, 5, { period }))).toStrictEqual(firstGone(kind));
    }
    expect(withFirst(kind, entry(kind, 0, 5, { period: undefined }))).toStrictEqual(
      given(kind, numbers(kind)),
    );
  });

  it('an id of another post is null, an id of an unknown form says nothing', () => {
    const { metrics, edge, id: own } = KINDS[kind];
    for (const other of ['4002', `${own}1`, '3001_9002']) {
      for (const way of ['insights', 'video_insights', edge]) {
        const id = `${other}/${way}/${metrics[0]}/lifetime`;
        expect(withFirst(kind, entry(kind, 0, 5, { id }))).toStrictEqual(firstGone(kind));
      }
    }
    for (const id of [undefined, 7, 'abc', '4002', `x/4002/${edge}/a`, '4002/other/a/lifetime']) {
      expect(withFirst(kind, entry(kind, 0, 5, { id }))).toStrictEqual(given(kind, numbers(kind)));
    }
  });

  it.each([2874008, 2932001, 2932004, 2932010])('code %i: no figures, and no error', (code) => {
    const r = json(400, { error: { code, message: 'Text' } });
    expect(read(kind, r)).toStrictEqual(given(kind, []));
  });

  it('every other error is an error', () => {
    const answers: [number, object, string, string][] = [
      [401, { code: 190 }, 'sign_in', 'signed_out'],
      [400, { code: 100 }, 'refused', 'invalid'],
      [403, { code: 10 }, 'refused', 'no_right'],
      [500, { code: 2874008 }, 'unclear', 'unknown'],
      [400, { code: 2874008, is_transient: true }, 'unclear', 'unknown'],
      [200, { code: 2874008 }, 'unclear', 'unknown'],
      [400, { code: 2932003 }, 'unclear', 'unknown'],
    ];
    for (const [status, error, kindOf, code] of answers) {
      expect(read(kind, json(status, { error }))).toStrictEqual(failed(kindOf as 'unclear', code));
    }
    expect(read(kind, json(500, { data: [] }))).toStrictEqual(UNCLEAR);
  });

  it('data that is no list is unclear', () => {
    for (const data of [undefined, null, {}, 'x', 0]) {
      expect(read(kind, json(200, { data }))).toStrictEqual(UNCLEAR);
    }
  });
});

it('a Reel has no people reached and no clicks, whatever the answer holds', () => {
  const more = ['post_impressions_unique', 'post_clicks', 'post_total_media_view_unique'].map(
    (name) => ({ name, period: 'lifetime', values: [{ value: 9 }] }),
  );
  expect(read('reel', answer([entry('reel', 0, 13), ...more]))).toStrictEqual(
    given('reel', [13, null, null]),
  );
});
