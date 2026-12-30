// @vitest-environment node
// The comments under a post: reading them page by page, one of them, and answering as the organisation.
import { NO_ACCOUNT_FACTS, rulesOf, type WireRequest, type WireResponse } from '@erp/posts';
import { describe, expect, it } from 'vitest';
import { bare, json } from '../../posts/test/walk/run.ts';
import { accountOf } from '../src/account-of.ts';
import { comments } from '../src/comments.ts';
import { linkedin } from '../src/index.ts';

const list = comments.list as NonNullable<typeof comments.list>;
const one = comments.one as NonNullable<typeof comments.one>;
const answer = comments.answer;
const ACCOUNT = { externalId: '1000001', parentExternalId: null, facts: NO_ACCOUNT_FACTS };
const ORG = 'urn:li:organization:1000001';
const ACTIVITY = 'urn:li:activity:7000000000000000002';
const SHARE = 'urn:li:share:7000000000000000001';
const UGC = 'urn:li:ugcPost:7000000000000000004';
const PERSON = 'urn:li:person:zZ9yXw';
const urn = (thread: string, id: string | number) => `urn:li:comment:(${thread},${id})`;
const COMMENT = urn(ACTIVITY, 3);
const enc = encodeURIComponent;
const BASE = 'https://api.linkedin.com/rest/socialActions/';
const whole = (text: string) => enc(text).replace(/\(/g, '%28').replace(/\)/g, '%29');

const comment = (id: number, more: Record<string, unknown> = {}) => ({
  actor: PERSON,
  commentUrn: urn(ACTIVITY, id),
  id: `${id}`,
  object: ACTIVITY,
  created: { actor: PERSON, time: 1800000000000 },
  message: { text: `Text ${id}` },
  ...more,
});
const paged = (elements: unknown[], links: unknown[] = [], count?: number): WireResponse =>
  json(200, { elements, paging: { ...(count ? { count } : {}), links } });
const NEXT = [{ rel: 'next' }];
const many = (n: number, from = 1) => Array.from({ length: n }, (_, i) => comment(from + i));
const lost = { ok: false, error: { class: 'unclear' } };
const readable404 = json(404, { status: 404, message: 'Not Found' });
const read = (r: WireResponse, under: string | null = null, page: string | null = null) =>
  list.read(r, ACCOUNT, SHARE, under, page);
const itemsOf = (r: ReturnType<typeof read>) => (r.ok ? r.value.items : []);

describe('the list of comments', () => {
  it('asks under the post, and under a comment, with the account and ids encoded whole', () => {
    const first = list.request(ACCOUNT, SHARE, null, null);
    expect(first.url).toBe(`${BASE}${whole(SHARE)}/comments?count=50&start=0`);
    const second = list.request(ACCOUNT, SHARE, COMMENT, '50');
    expect(second.url).toBe(`${BASE}${whole(COMMENT)}/comments?count=50&start=50`);
    for (const r of [first, second]) expect(accountOf(r)).toBe('1000001');
    for (const post of [UGC, SHARE]) {
      expect(list.request(ACCOUNT, post, null, null).url).toContain(whole(post));
    }
  });

  it('takes a comment in its short form and writes it long', () => {
    const short = 'urn:li:comment:(activity:7000000000000000002, 3)';
    expect(list.request(ACCOUNT, SHARE, short, null).url).toContain(whole(COMMENT));
  });

  it('refuses what is no post, no comment or no page', () => {
    const bad: [string, string | null, string | null][] = [
      [ACTIVITY, null, null],
      ['x', null, null],
      [SHARE, 'x', null],
      [SHARE, null, 'x'],
      [`${SHARE}/comments`, COMMENT, null],
    ];
    for (const [post, under, page] of bad) {
      expect(() => list.request(ACCOUNT, post, under, page)).toThrow(TypeError);
    }
  });

  it('reads two pages and the end', () => {
    const first = read(paged(many(50), NEXT));
    expect(first).toMatchObject({ ok: true, value: { next: '50' } });
    const second = read(paged(many(2, 51)), null, '50');
    expect(second).toMatchObject({ ok: true, value: { next: null } });
    expect(itemsOf(second).map((c) => c.externalId)).toEqual([
      urn(ACTIVITY, 51),
      urn(ACTIVITY, 52),
    ]);
  });

  it('goes on by the count that LinkedIn names, not by the one asked', () => {
    expect(read(paged(many(10), NEXT, 10))).toMatchObject({ value: { next: '10' } });
  });

  it('a readable 404 for the post on the first page is an empty list', () => {
    expect(read(readable404)).toStrictEqual({ ok: true, value: { items: [], next: null } });
  });

  it.each<[string, string | null, string | null]>([
    ['under a comment', COMMENT, null],
    ['on a later page', null, '50'],
    ['under a comment on a later page', COMMENT, '50'],
  ])('a readable 404 %s is unclear', (_name, under, page) => {
    expect(read(readable404, under, page)).toMatchObject(lost);
  });

  it('a 404 that cannot be read is unclear', () => {
    expect(read(bare(404))).toMatchObject(lost);
    expect(read(bare(404, {}, '<html>'))).toMatchObject(lost);
  });

  it('answers under a comment keep the comment on the second page and name it as parent', () => {
    const asked = list.request(ACCOUNT, SHARE, COMMENT, '50');
    expect(asked.url).toContain(whole(COMMENT));
    for (const page of [null, '50']) {
      const found = read(
        paged([comment(4), comment(5, { parentComment: COMMENT })]),
        COMMENT,
        page,
      );
      expect(itemsOf(found).map((c) => c.parentExternalId)).toEqual([COMMENT, COMMENT]);
      expect(itemsOf(found).map((c) => c.postExternalId)).toEqual([SHARE, SHARE]);
    }
  });

  it('a top comment has no parent, and a nested one its own', () => {
    const found = read(paged([comment(1), comment(2, { parentComment: COMMENT })]));
    expect(itemsOf(found).map((c) => c.parentExternalId)).toEqual([null, COMMENT]);
  });

  it('tells own ones from others by the actor alone', () => {
    const found = read(
      paged([
        comment(1),
        comment(2, { actor: ORG, agent: PERSON }),
        comment(3, { actor: PERSON, created: { time: 1800000000000, impersonator: PERSON } }),
        comment(4, { agent: ORG, created: { actor: ORG, time: 1800000000000 } }),
        comment(5, { actor: 'urn:li:organization:2' }),
        comment(6, { actor: 'urn:li:organizationBrand:1000001' }),
        comment(7, { actor: 'urn:li:person:1000001' }),
        comment(8, { actor: 'urn:li:other:1000001' }),
        // A person's older names: the number is a member's, not an organisation's.
        comment(9, { actor: 'urn:li:member:1000001' }),
        comment(10, { actor: 'urn:li:user:1000001' }),
      ]),
    );
    expect(itemsOf(found).map((c) => c.own)).toEqual([
      false,
      true,
      false,
      false,
      false,
      false,
      false,
      true,
      false,
      false,
    ]);
  });

  it('builds the id from object and id where there is no commentUrn', () => {
    for (const thread of [ACTIVITY, SHARE, UGC]) {
      const found = read(paged([comment(3, { commentUrn: undefined, object: thread })]));
      expect(itemsOf(found)[0]?.externalId).toBe(urn(thread, 3));
    }
  });

  it('gives no name, no hidden flag, and an empty text for a comment without words', () => {
    const found = read(paged([comment(1, { message: undefined, content: [{}] })]));
    expect(itemsOf(found)[0]).toStrictEqual({
      externalId: urn(ACTIVITY, 1),
      postExternalId: SHARE,
      parentExternalId: null,
      authorRef: PERSON,
      authorName: null,
      text: '',
      at: '2027-01-15T08:00:00.000Z',
      own: false,
      hidden: null,
    });
  });

  it.each<[string, Record<string, unknown>]>([
    ['id', { id: undefined }],
    ['actor', { actor: undefined }],
    ['time', { created: {} }],
    ['any URN', { commentUrn: undefined, object: undefined }],
    ['one id alone', { commentUrn: urn(ACTIVITY, 9) }],
    ['words that are a text', { message: { text: ['Words'] } }],
    ['a message that is an object', { message: 'Words' }],
    ['a message that is no list', { message: [{ text: 'Words' }] }],
  ])('an entry without %s makes the page unclear', (_name, more) => {
    expect(read(paged([comment(1), comment(2, more)]))).toMatchObject(lost);
  });
});

describe('one comment', () => {
  it.each([ACTIVITY, SHARE, UGC])('is asked under %s, encoded whole', (thread) => {
    const r = one.request(ACCOUNT, urn(thread, 3));
    expect(r.url).toBe(`${BASE}${whole(thread)}/comments/3`);
    expect(accountOf(r)).toBe('1000001');
  });

  it('names the object of the comment as its post, also an activity', () => {
    for (const object of [ACTIVITY, SHARE, UGC]) {
      const r = one.read(json(200, comment(3, { object })), ACCOUNT, COMMENT);
      expect(r).toMatchObject({ ok: true, value: { postExternalId: object } });
    }
  });

  it('is unclear without object, or for another comment than asked', () => {
    for (const body of [comment(3, { object: undefined }), comment(4)]) {
      expect(one.read(json(200, body), ACCOUNT, COMMENT)).toMatchObject(lost);
    }
  });

  it('is gone only after a readable 404', () => {
    expect(one.read(readable404, ACCOUNT, COMMENT)).toStrictEqual({
      ok: false,
      error: { class: 'not_found', code: 'gone', retryAfterMs: null },
    });
    expect(one.read(bare(404), ACCOUNT, COMMENT)).toMatchObject(lost);
  });

  it('the same number under another activity is another comment', () => {
    const other = 'urn:li:activity:7100000000000000002';
    const told = (more: Record<string, unknown>) =>
      one.read(json(200, comment(3, more)), ACCOUNT, COMMENT);
    expect(told({ commentUrn: urn(other, 3) })).toMatchObject(lost);
    expect(told({ commentUrn: undefined, object: other })).toMatchObject(lost);
    // A post has other names beside its activity.
    expect(told({ commentUrn: urn(UGC, 3), object: UGC })).toMatchObject({ ok: true });
  });

  it('refuses a comment that is none', () => {
    expect(() => one.request(ACCOUNT, SHARE)).toThrow(TypeError);
  });
});

const answerTo = (post: string, comment_ = COMMENT, text = 'Answer'): WireRequest =>
  answer.request(ACCOUNT, { post, comment: comment_ }, text);
const sentBody = (r: WireRequest) => JSON.parse(r.body as string);

describe('an answer', () => {
  it('goes under the comment as the organisation, with no account beside it', () => {
    const r = answerTo(SHARE);
    expect(r.url).toBe(`${BASE}${whole(COMMENT)}/comments`);
    expect(r).not.toHaveProperty('account');
    expect(accountOf(r)).toBe('1000001');
    expect(sentBody(r)).toStrictEqual({
      actor: ORG,
      object: SHARE,
      parentComment: COMMENT,
      message: { text: 'Answer' },
    });
  });

  it.each([
    [SHARE, SHARE],
    [UGC, UGC],
    [ACTIVITY, ACTIVITY],
  ])('for a post %s names the object %s', (post, object) => {
    expect(sentBody(answerTo(post, urn(ACTIVITY, 3))).object).toBe(object);
  });

  it('takes the thread of the comment for a post known as an activity', () => {
    const r = answerTo('urn:li:activity:9', urn(UGC, 3));
    expect(sentBody(r).object).toBe(UGC);
  });

  it('sends a text of reserved signs unchanged', () => {
    const text = 'a (b) [c] {d} <e> @f #g *h _i ~j \\ | "k" \n {{secret:x}} 😀';
    expect(sentBody(answerTo(SHARE, COMMENT, text)).message.text).toBe(text);
  });

  it('refuses an empty text, a half character and ids that are none', () => {
    expect(() => answerTo(SHARE, COMMENT, '')).toThrow(TypeError);
    expect(() => answerTo(SHARE, COMMENT, '\ud800')).toThrow(TypeError);
    expect(() => answerTo('x')).toThrow(TypeError);
    expect(() => answerTo(SHARE, 'x')).toThrow(TypeError);
  });

  const done = { actor: ORG, commentUrn: urn(ACTIVITY, 6), id: '6', object: ACTIVITY };

  it.each([200, 201])('counts with status %s and the comment’s URN', (status) => {
    expect(answer.read(json(status, done, { 'x-restli-id': '6' }))).toStrictEqual({
      ok: true,
      value: { externalId: urn(ACTIVITY, 6), url: null },
    });
  });

  it.each<[string, Record<string, unknown>]>([
    ['no commentUrn', { commentUrn: undefined }],
    ['a commentUrn that is none', { commentUrn: '6' }],
    ['no actor', { actor: undefined }],
    ['a person as actor', { actor: PERSON }],
    ['a brand as actor', { actor: 'urn:li:organizationBrand:1000001' }],
  ])('with %s is unclear, though the header names it', (_name, more) => {
    const r = json(201, { ...done, ...more }, { 'x-restli-id': '6' });
    expect(answer.read(r)).toStrictEqual({
      ok: false,
      error: { class: 'unclear', code: 'unclear', retryAfterMs: null },
    });
  });

  it('an answer that was lost is found again, last on the second page', () => {
    const text = 'Our answer';
    const mine = comment(99, { actor: ORG, parentComment: COMMENT, message: { text } });
    const first = read(paged(many(50), NEXT), COMMENT, null);
    expect(first).toMatchObject({ ok: true, value: { next: '50' } });
    const second = read(paged([...many(2, 51), mine]), COMMENT, '50');
    expect(itemsOf(second).at(-1)).toMatchObject({ own: true, text, parentExternalId: COMMENT });
    expect(second).toMatchObject({ value: { next: null } });
  });
});

describe('the wire', () => {
  it('has the comments, and neither hide nor fields', () => {
    expect(linkedin.comments).toBe(comments);
    expect(Object.keys(comments).sort()).toEqual([
      'answer',
      'hook',
      'list',
      'names',
      'notices',
      'one',
    ]);
  });

  it('the rules say how long names and texts may be kept, on which Q58.1106 rests', () => {
    expect(rulesOf('linkedin')).toMatchObject({ commentNameHours: 24, commentTextHours: 48 });
  });
});
