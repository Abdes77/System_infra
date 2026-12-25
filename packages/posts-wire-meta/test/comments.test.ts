// @vitest-environment node
// `src/{facebook,instagram}/comments.ts`: the list, one, the answer and the hiding.
import type { CommentWire, PostWire, WireAccount, WireRequest, WireResponse } from '@erp/posts';
import { describe, expect, it } from 'vitest';
import { bare, json, planOf } from '../../posts/test/walk/run.ts';
import { failed } from '../src/errors.ts';
import { facebook } from '../src/facebook/wire.ts';
import { instagram } from '../src/instagram/wire.ts';
import { readFacebookNotice, readInstagramNotice, verifyNotice } from '../src/notice.ts';
import { spoken } from './lost.ts';

const G = 'https://graph.facebook.com/v27.0';
const PROOF = 'appsecret_proof={{secret:appSecretProof}}';
const PAGE = '3001';
const IG = '17841400000000001';
const POST = '3001_9001';
const OTHER_POST = '7777_9001';
const MEDIUM = '17920238422000001';
const C = '9001_9101';
const I = '17870000000000001';
const FB_FIELDS = 'id,message,created_time,from{id,name},parent{id}';
const IG_FIELDS = 'id,text,timestamp,username,from{id,username},user,hidden,parent_id';
const UNCLEAR = failed('unclear', 'unknown');
const W = '2026-12-24T09:05:00+0000';

const fb: WireAccount = planOf(PAGE).account;
const ig: WireAccount = { ...planOf(IG).account, parentExternalId: PAGE };
const PARENT = '4001';
const fbWithParent: WireAccount = { ...fb, parentExternalId: PARENT };
const facebookComments = facebook.comments as Required<
  Pick<CommentWire, 'hook' | 'list' | 'one' | 'answer' | 'hide'>
>;
const instagramComments = instagram.comments as typeof facebookComments;

/** The address decoded and without the proof, and the account where the request carries one. */
const asked = (wire: PostWire, account: WireAccount, r: WireRequest): string => {
  expect(wire.accountOf(r)).toBe(account.externalId);
  expect(r.url.startsWith(`${G}/`) && r.url.endsWith(PROOF)).toBe(true);
  return spoken(r);
};
const page = (data: unknown[], after: string | null = null) =>
  json(200, {
    data,
    paging: {
      cursors: { after: after ?? 'end' },
      ...(after === null ? {} : { next: `${G}/x?access_token=x&after=${after}` }),
    },
  });
const value = <T>(read: { ok: true; value: T } | { ok: false; error: unknown }): T => {
  if (!read.ok) throw new Error(JSON.stringify(read.error));
  return read.value;
};
const fbItem = (more: object = {}) => ({ id: C, created_time: W, message: 'Hi', ...more });
const igItem = (more: object = {}) => ({ id: I, timestamp: W, text: 'Hi', ...more });
const fbList = (r: WireResponse, under: string | null = null, cursor: string | null = null) =>
  facebookComments.list.read(r, fb, POST, under, cursor);
const igList = (r: WireResponse, under: string | null = null, cursor: string | null = null) =>
  instagramComments.list.read(r, ig, MEDIUM, under, cursor);
const fbFirst = (more: object, under: string | null = null) =>
  value(fbList(page([fbItem(more)]), under)).items[0];
const igFirst = (more: object, under: string | null = null) =>
  value(igList(page([igItem(more)]), under)).items[0];

describe('the requests', () => {
  const FB_QUERY = `fields=${FB_FIELDS}&filter=toplevel&order=reverse_chronological&limit=50`;

  it('facebook: a list of a post of the Page carries no account', () => {
    const r = facebookComments.list.request(fb, POST, null, null);
    expect(r.account).toBeUndefined();
    expect(asked(facebook, fb, r)).toBe(`GET /${POST}/comments?${FB_QUERY}`);
  });

  it('facebook: a post that begins with another number, or is one number, carries it', () => {
    for (const post of [OTHER_POST, '9001']) {
      const r = facebookComments.list.request(fb, post, null, 'Q g=');
      expect(asked(facebook, fb, r)).toBe(
        `GET /${post}/comments?${FB_QUERY}&after=Q g=, account ${PAGE}`,
      );
    }
  });

  it('facebook: the answers below a comment, also one that begins with the own id', () => {
    for (const under of [C, '3001_9101']) {
      const r = facebookComments.list.request(fb, POST, under, null);
      expect(asked(facebook, fb, r)).toBe(`GET /${under}/comments?${FB_QUERY}, account ${PAGE}`);
    }
  });

  it('facebook: one of an id that begins with the own id still carries the account', () => {
    const r = facebookComments.one.request(fb, '3001_9101');
    expect(r.account).toBe(PAGE);
    expect(asked(facebook, fb, r)).toBe(`GET /3001_9101?fields=${FB_FIELDS}, account ${PAGE}`);
  });

  it('facebook: one, answer and hide', () => {
    expect(asked(facebook, fb, facebookComments.one.request(fb, C))).toBe(
      `GET /${C}?fields=${FB_FIELDS}, account ${PAGE}`,
    );
    const answer = facebookComments.answer.request(
      fb,
      { post: POST, comment: C },
      '@[6001] {{secret:x}}',
    );
    expect(asked(facebook, fb, answer)).toBe(`POST /${C}/comments, account ${PAGE}`);
    expect(answer.body).toBe('{"message":"@[6001] {{secret:x}}"}');
    for (const hidden of [true, false]) {
      const hide = facebookComments.hide(fb, C, hidden);
      expect(asked(facebook, fb, hide)).toBe(`POST /${C}, account ${PAGE}`);
      expect(hide.body).toBe(`{"is_hidden":${hidden}}`);
    }
  });

  it('instagram: lists, one, answer and hide carry the account', () => {
    const of = (r: WireRequest) => asked(instagram, ig, r);
    const tail = `, account ${IG}`;
    expect(of(instagramComments.list.request(ig, MEDIUM, null, 'Qg'))).toBe(
      `GET /${MEDIUM}/comments?fields=${IG_FIELDS}&limit=50&after=Qg${tail}`,
    );
    expect(of(instagramComments.list.request(ig, MEDIUM, I, null))).toBe(
      `GET /${I}/replies?fields=${IG_FIELDS}&limit=50${tail}`,
    );
    expect(of(instagramComments.one.request(ig, I))).toBe(
      `GET /${I}?fields=${IG_FIELDS},media{id}${tail}`,
    );
    const answer = instagramComments.answer.request(ig, { post: MEDIUM, comment: I }, 'Yes');
    expect(of(answer)).toBe(`POST /${I}/replies${tail}`);
    expect(answer.body).toBe('{"message":"Yes"}');
    for (const hidden of [true, false]) {
      const hide = instagramComments.hide(ig, I, hidden);
      expect(of(hide)).toBe(`POST /${I}?hide=${hidden}${tail}`);
      expect(hide.body).toBeUndefined();
    }
  });

  it.each<[string, () => unknown]>([
    ['answer to a post of the Page', () => fbAnswer(POST, '3001_9002')],
    ['answer to the post itself', () => fbAnswer(OTHER_POST, OTHER_POST)],
    ['answer to the second number of the post', () => fbAnswer(OTHER_POST, '9001')],
    ['answer to the post written otherwise', () => fbAnswer('9001', OTHER_POST)],
    ['answer to the Page', () => fbAnswer(POST, PAGE)],
    ['answer to the parent of the account', () => fbAnswer(POST, PARENT, fbWithParent)],
    ['hide the parent of the account', () => facebookComments.hide(fbWithParent, PARENT, true)],
    ['answer with no text', () => facebookComments.answer.request(fb, to(POST, C), '')],
    ['answer with spaces', () => facebookComments.answer.request(fb, to(POST, C), '  ')],
    ['answer with a bad post', () => fbAnswer('x', C)],
    ['answer with a bad comment', () => fbAnswer(POST, `${C}/x`)],
    ['hide a post of the Page', () => facebookComments.hide(fb, POST, true)],
    ['hide an id of one number', () => facebookComments.hide(fb, '9101', true)],
    ['hide the account', () => facebookComments.hide(fb, PAGE, true)],
    ['hide with a text for a yes', () => facebookComments.hide(fb, C, 'true' as never)],
    ['one of a bad id', () => facebookComments.one.request(fb, 'me')],
    ['list of a bad post', () => facebookComments.list.request(fb, 'x', null, null)],
    ['list of a bad post under a comment', () => facebookComments.list.request(fb, 'x', C, null)],
    ['list under a bad id', () => facebookComments.list.request(fb, POST, 'x', null)],
    ['instagram: answer to the medium', () => igAnswer(MEDIUM, MEDIUM, 'x')],
    ['instagram: answer with no text', () => igAnswer(MEDIUM, I, '')],
    ['instagram: answer to the account', () => igAnswer(MEDIUM, IG, 'x')],
    ['instagram: hide the account', () => instagramComments.hide(ig, IG, true)],
    ['instagram: hide the Page', () => instagramComments.hide(ig, PAGE, false)],
    ['instagram: hide without a yes or no', () => instagramComments.hide(ig, I, 1 as never)],
    ['instagram: hide of two numbers', () => instagramComments.hide(ig, C, true)],
    ['instagram: one of the account', () => instagramComments.one.request(ig, IG)],
    [
      'instagram: list of a bad medium under a comment',
      () => instagramComments.list.request(ig, 'x', I, null),
    ],
    [
      'instagram: list under the account',
      () => instagramComments.list.request(ig, MEDIUM, IG, null),
    ],
    ['instagram: list of the account', () => instagramComments.list.request(ig, IG, null, null)],
  ])('%s is a TypeError', (_name, build) => {
    expect(build).toThrow(TypeError);
  });
});

function to(post: string, comment: string) {
  return { post, comment };
}
function fbAnswer(post: string, comment: string, account = fb) {
  return facebookComments.answer.request(account, to(post, comment), 'x');
}
function igAnswer(post: string, comment: string, text: string) {
  return instagramComments.answer.request(ig, to(post, comment), text);
}

describe('a list', () => {
  it('has two pages and an end, at both networks', () => {
    for (const [list, item] of [
      [fbList, fbItem()],
      [igList, igItem()],
    ] as const) {
      const first = value(list(page([item], 'B')));
      expect([first.items.length, first.next]).toEqual([1, 'B']);
      const second = value(list(page([item]), null, 'B'));
      expect([second.items.length, second.next]).toEqual([1, null]);
      expect(list(page([item], 'B'), null, 'B')).toEqual(UNCLEAR);
    }
  });

  it('without any comment is empty', () => {
    for (const list of [fbList, igList]) {
      expect(list(json(200, { data: [] }))).toEqual({ ok: true, value: { items: [], next: null } });
    }
  });

  it('with an entry without id or time is unclear', () => {
    for (const [list, item, time] of [
      [fbList, fbItem(), 'created_time'],
      [igList, igItem(), 'timestamp'],
    ] as const) {
      for (const broken of [{ ...item, id: undefined }, { ...item, [time]: 'soon' }, null]) {
        expect(list(page([item, broken]))).toEqual(UNCLEAR);
      }
    }
  });

  it('keeps one without a text and one that names nobody', () => {
    for (const first of [fbFirst, igFirst]) {
      expect(first({ text: undefined, message: undefined })).toMatchObject({
        text: '',
        own: false,
        authorRef: null,
        authorName: null,
      });
    }
  });

  it('facebook: own and others, the post, the parent and nothing about hiding', () => {
    expect(fbFirst({ from: { id: PAGE, name: 'Shop' } })).toMatchObject({
      own: true,
      authorRef: PAGE,
      authorName: 'Shop',
      postExternalId: POST,
      parentExternalId: null,
      hidden: null,
    });
    expect(fbFirst({ from: { id: 3001 } })?.own).toBe(true);
    expect(fbFirst({ from: { id: '6001' }, is_hidden: true })).toMatchObject({
      own: false,
      hidden: null,
    });
    expect(fbFirst({}, C)?.parentExternalId).toBe(C);
    expect(fbFirst({ parent: { id: '9001_9100' } }, C)?.parentExternalId).toBe('9001_9100');
  });

  it('instagram: from.id of the account as a text is own', () => {
    expect(igFirst({ from: { id: IG } })?.own).toBe(true);
    expect(igFirst({ from: { id: '6002' } })?.own).toBe(false);
  });

  it('instagram: from.id of the account as a long number is own', () => {
    const body = `{"data":[{"id":"${I}","timestamp":"${W}","from":{"id":${IG}}}]}`;
    expect(value(igList(bare(200, {}, body))).items[0]).toMatchObject({ own: true, authorRef: IG });
  });

  it.each([
    ['a text', IG, true],
    ['another id', '5', true],
    ['an object with an id', { id: IG }, true],
    ['null', null, false],
    ['empty text', '', false],
    ['an empty object', {}, false],
  ])('instagram: user %s', (_name, user, there) => {
    // Without `from`, and with that of a stranger.
    expect(igFirst({ user })?.own).toBe(there);
    expect(igFirst({ user, from: { id: '6002' } })?.own).toBe(there);
    const one = (more: object) =>
      instagramComments.one.read(
        json(200, igItem({ user, media: { id: MEDIUM }, ...more })),
        ig,
        I,
      );
    if (there) expect(value(one({})).own).toBe(true);
    else expect(one({})).toEqual(UNCLEAR);
    expect(value(one({ from: { id: '6002' } })).own).toBe(there);
  });

  it.each([
    [true, true],
    [false, false],
    [undefined, null],
    ['true', null],
    [1, null],
  ])('instagram: hidden %s is %s', (hidden, expected) => {
    expect(igFirst({ hidden })?.hidden).toBe(expected);
  });

  it('instagram: the parent is parent_id, else what was asked under', () => {
    expect(igFirst({})?.parentExternalId).toBeNull();
    expect(igFirst({}, '555')?.parentExternalId).toBe('555');
    expect(igFirst({ parent_id: '444' }, '555')?.parentExternalId).toBe('444');
    expect(igFirst({ parent_id: '444' })?.parentExternalId).toBe('444');
  });

  it('instagram: the name is from.username, else username', () => {
    expect(igFirst({ username: 'b', from: { id: '6', username: 'a' } })?.authorName).toBe('a');
    expect(igFirst({ username: 'b' })?.authorName).toBe('b');
  });
});

describe('one', () => {
  const fbOne = (more: object, comment = C) =>
    facebookComments.one.read(json(200, fbItem({ from: { id: '6001' }, ...more })), fb, comment);
  const igOne = (more: object) =>
    instagramComments.one.read(
      json(200, igItem({ from: { id: '6002' }, media: { id: MEDIUM }, ...more })),
      ig,
      I,
    );

  it('facebook: the post is put together from the account and the first number', () => {
    expect(value(fbOne({}))).toMatchObject({ postExternalId: POST, parentExternalId: null });
    expect(value(fbOne({ from: { id: PAGE } })).own).toBe(true);
  });

  it('facebook: without from.id it is unclear', () => {
    for (const from of [undefined, {}, { name: 'x' }]) {
      expect(fbOne({ from })).toEqual(UNCLEAR);
    }
  });

  it('facebook: another comment, or an id of one number, is unclear', () => {
    expect(fbOne({ id: '9001_9102' })).toEqual(UNCLEAR);
    expect(fbOne({ id: '9101' }, '9101')).toEqual(UNCLEAR);
  });

  it('instagram: another comment, or no media, is unclear', () => {
    expect(value(igOne({})).postExternalId).toBe(MEDIUM);
    expect(igOne({ id: '17870000000000009' })).toEqual(UNCLEAR);
    expect(igOne({ media: {} })).toEqual(UNCLEAR);
    expect(igOne({ from: undefined })).toEqual(UNCLEAR);
    expect(igOne({ from: { username: 'x' } })).toEqual(UNCLEAR);
  });
});

describe('answer and hide', () => {
  it('an answer whose id cannot be read is unclear', () => {
    for (const wire of [facebookComments, instagramComments]) {
      for (const body of [{}, { id: 'x' }, { success: true }]) {
        expect(wire.answer.read(json(200, body))).toEqual(UNCLEAR);
      }
    }
  });

  it('hiding counts only with success', () => {
    for (const [wire, request] of [
      [facebook, facebookComments.hide(fb, C, true)],
      [instagram, instagramComments.hide(ig, I, false)],
    ] as const) {
      expect(wire.errorOf(json(200, { success: true }), request)).toBeNull();
      expect(wire.errorOf(json(200, { success: 'true' }), request)).toBeNull();
      expect(wire.errorOf(json(200, {}), request)).toEqual(UNCLEAR.error);
      expect(wire.errorOf(json(500, { success: true }), request)).toEqual(UNCLEAR.error);
    }
  });
});

describe('an answer that was lost', () => {
  const OWN_TEXT = 'Yes, from ten.';

  it('facebook: is found under the comment, last on the second page', () => {
    const other = fbItem({ id: '9001_9110', from: { id: '6001' } });
    const own = fbItem({ id: '9001_9111', message: OWN_TEXT, from: { id: PAGE } });
    expect(value(fbList(page([other], 'B'), C)).items.some((c) => c.own)).toBe(false);
    expect(facebookComments.list.request(fb, POST, C, 'B').url).toContain(`/${C}/comments?`);
    expect(value(fbList(page([other, own]), C, 'B')).items.at(-1)).toMatchObject({
      own: true,
      text: OWN_TEXT,
      parentExternalId: C,
    });
  });

  it('instagram: an answer to an answer stands under the parent', () => {
    const first = '17870000000000010';
    // The comment answered is itself an answer: its parent is the first comment.
    const answered = value(igList(page([igItem({ parent_id: first })]), first)).items[0];
    const under = answered?.parentExternalId ?? '';
    expect(under).toBe(first);
    expect(instagramComments.list.request(ig, MEDIUM, under, null).url).toContain(
      `/${first}/replies?`,
    );
    const own = igItem({ id: '17870000000000012', text: OWN_TEXT, user: { id: IG } });
    expect(value(igList(page([igItem()], 'B'), under)).items.some((c) => c.own)).toBe(false);
    expect(value(igList(page([igItem(), own]), under, 'B')).items.at(-1)).toMatchObject({
      own: true,
      text: OWN_TEXT,
      parentExternalId: first,
    });
  });
});

describe('the hook', () => {
  it('is that of the notices', () => {
    expect(facebookComments.hook).toEqual({ verify: verifyNotice, read: readFacebookNotice });
    expect(instagramComments.hook).toEqual({ verify: verifyNotice, read: readInstagramNotice });
  });
});
