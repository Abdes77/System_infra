// @vitest-environment node
// The figures of posts, and where a missing one is 0 and where it is not known: `src/figures.ts`.
import { NO_ACCOUNT_FACTS, rulesOf, type WireResponse } from '@erp/posts';
import { describe, expect, it } from 'vitest';
import { bare, json } from '../../posts/test/walk/run.ts';
import { accountOf } from '../src/account-of.ts';
import { figures } from '../src/figures.ts';

const ACCOUNT = { externalId: '7', parentExternalId: null, facts: NO_ACCOUNT_FACTS };
const share = (n: number) => `urn:li:share:${n}`;
const ugc = (n: number) => `urn:li:ugcPost:${n}`;
const COUNTS = {
  clickCount: 3,
  commentCount: 1,
  engagement: 0.05,
  impressionCount: 100,
  uniqueImpressionsCount: 80,
  likeCount: 2,
  shareCount: 4,
};
const VALUES = [100, 80, 3, 2, 1, 4];
const ZEROS = [0, 0, 0, 0, 0, 0];
const UNKNOWN = [null, null, null, null, null, null];
const row = (id: string, more: object = {}) => ({
  organizationalEntity: 'urn:li:organization:7',
  [id.includes('share') ? 'share' : 'ugcPost']: id,
  totalShareStatistics: { ...COUNTS, ...more },
});
const told = (elements: unknown, paging: object = {}) =>
  json(200, { elements, paging: { start: 0, count: 10, links: [], ...paging } });

/** The figures of each post, in the order of the rule file. */
function values(r: WireResponse, ids: readonly string[]) {
  const said = figures.read(r, ids);
  if (!said.ok) return said.error.class;
  const keys = rulesOf('linkedin').figures;
  expect(said.value.map(({ externalId, figure }) => [externalId, figure])).toEqual(
    ids.flatMap((id) => keys.map((key) => [id, key])),
  );
  return ids.map((id) => said.value.filter((x) => x.externalId === id).map((x) => x.value));
}

describe('the request', () => {
  const base =
    'https://api.linkedin.com/rest/organizationalEntityShareStatistics?q=organizationalEntity' +
    '&organizationalEntity=urn%3Ali%3Aorganization%3A7';
  const one = '&shares=List(urn%3Ali%3Ashare%3A1)';
  const other = '&ugcPosts=List(urn%3Ali%3AugcPost%3A2,urn%3Ali%3AugcPost%3A3)';

  it.each([
    ['shares', [share(1)], one],
    ['ugcPosts', [ugc(2), ugc(3)], other],
    ['both kinds, one of them named twice', [ugc(2), share(1), ugc(3), ugc(2)], one + other],
  ])('%s, and it names the account', (_name, ids, query) => {
    const r = figures.request(ACCOUNT, ids);
    expect(r.url).toBe(base + query);
    expect(r).not.toHaveProperty('account');
    expect(accountOf(r)).toBe('7');
    expect(accountOf({ ...r, account: '7' })).toBe('7');
    expect(() => accountOf({ ...r, account: '8' })).toThrow(TypeError);
  });

  it('takes ten, no more than it says', () => {
    const ids = Array.from({ length: 11 }, (_, i) => share(i + 1));
    expect(figures.most).toBe(10);
    expect(accountOf(figures.request(ACCOUNT, ids.slice(0, 10)))).toBe('7');
    expect(() => figures.request(ACCOUNT, ids)).toThrow(TypeError);
    expect(values(told([]), ids)).toBe('unclear');
  });

  it.each([
    ['none', []],
    ['a comment', [share(1), 'urn:li:comment:(urn:li:activity:1,2)']],
    ['an activity', ['urn:li:activity:1']],
    ['a bare number', ['1']],
  ])('%s is a TypeError, and its answer says nothing', (_name, ids) => {
    expect(() => figures.request(ACCOUNT, ids)).toThrow(TypeError);
    expect(figures.read(told([]), ids)).toMatchObject({ ok: false, error: { class: 'unclear' } });
  });
});

describe('a post that is there', () => {
  it('has all its figures, in the order that was asked for', () => {
    const answer = told([row(share(2), { impressionCount: 9 }), row(share(1))]);
    expect(values(answer, [share(1), share(2)])).toEqual([VALUES, [9, ...VALUES.slice(1)]]);
  });

  it.each([
    ['missing', undefined, null],
    ['null', null, null],
    ['0', 0, 0],
    ['in digits', '12', 12],
    ['a word', 'many', null],
    ['1.5', 1.5, null],
    ['below 0', -1, null],
    ['too large to hold', 2 ** 60, null],
  ])('a figure that is %s', (_name, impressionCount, value) => {
    const answer = told([row(share(1), { impressionCount })]);
    expect(values(answer, [share(1)])).toEqual([[value, ...VALUES.slice(1)]]);
  });

  it.each([
    ['below 0, as the page allows', -3, 0],
    ['missing', undefined, null],
    ['-1.5', -1.5, null],
  ])('likes that are %s', (_name, likeCount, value) => {
    const said = values(told([row(ugc(1), { likeCount })]), [ugc(1)]);
    expect(said).toEqual([[100, 80, 3, value, 1, 4]]);
  });

  it('without any figure knows none, which is not 0', () => {
    const bareRow = { ugcPost: ugc(1) };
    expect(values(told([bareRow]), [ugc(1)])).toEqual([UNKNOWN]);
    expect(values(told([{ ...bareRow, totalShareStatistics: {} }]), [ugc(1)])).toEqual([UNKNOWN]);
  });

  it('is reached by either way of writing', () => {
    const more = { uniqueImpressionsCount: undefined, uniqueImpressionsCounts: 5 };
    expect(values(told([row(share(1), more)]), [share(1)])).toEqual([[100, 5, 3, 2, 1, 4]]);
  });
});

describe('a post that is missing', () => {
  it.each([
    ['alone', [], [share(1)], [ZEROS]],
    ['among others', [row(ugc(2))], [ugc(1), ugc(2)], [ZEROS, VALUES]],
    ['in a request of both kinds', [row(share(1))], [share(1), ugc(2)], [VALUES, UNKNOWN]],
    ['beside a post nobody asked for', [row(ugc(9))], [share(1)], [UNKNOWN]],
  ])('%s', (_name, elements, ids, expected) => {
    expect(values(told(elements), ids)).toEqual(expected);
  });

  it.each([
    ['a next page', { links: [{ rel: 'next', href: '/x' }] }, UNKNOWN],
    ['a full list', { count: 1 }, UNKNOWN],
    ['more than a full list', { count: 0 }, UNKNOWN],
    ['a full list whose links name no next page', { count: 1, links: [{ rel: 'prev' }] }, UNKNOWN],
    ['a count that is no number', { count: 'x' }, UNKNOWN],
    ['no count', { count: undefined }, ZEROS],
    ['a longer count', { count: 100 }, ZEROS],
    ['a total of more rows than are given', { total: 2 }, UNKNOWN],
    ['a total that is no number', { total: 'x' }, UNKNOWN],
    ['a total of the rows that are given', { total: 1 }, ZEROS],
  ])('with %s', (_name, paging, expected) => {
    expect(values(told([row(share(2))], paging), [share(1), share(2)])).toEqual([expected, VALUES]);
  });

  it('from a full list of ten is not known', () => {
    const ids = Array.from({ length: 10 }, (_, i) => share(i + 1));
    const rows = [...ids.slice(1), share(99)].map((id) => row(id));
    expect(values(told(rows), ids)).toEqual([UNKNOWN, ...ids.slice(1).map(() => VALUES)]);
  });
});

it('a row of a post nobody asked for is left out', () => {
  expect(values(told([row(share(9)), row(share(1))]), [share(1)])).toEqual([VALUES]);
});

it.each([
  ['the same post twice', told([row(share(1)), row(share(1))])],
  ['a row without a post', told([row(share(1)), { totalShareStatistics: COUNTS }])],
  ['a row that names two posts', told([{ ...row(share(1)), ugcPost: ugc(1) }])],
  ['a row of an activity', told([{ share: 'urn:li:activity:1' }])],
  ['a row that is null', told([null])],
  ['no list', told(undefined)],
  ['elements that are no list', told({})],
  ['a 500', json(500, { message: 'Internal', status: 500 })],
  ['a 401 that nobody can read', bare(401)],
  ['a 202', { ...told([]), status: 202 }],
])('%s is unclear', (_name, answer) => {
  expect(values(answer, [share(1)])).toBe('unclear');
});

it.each([
  [401, 'sign_in'],
  [403, 'refused'],
])('a readable %d is no zero', (status, kind) => {
  expect(values(json(status, { message: 'No', status }), [share(1)])).toBe(kind);
});
