// @vitest-environment node
// Meta's notices about comments: the signature, and reading what anybody may send.
import { createHmac } from 'node:crypto';
import * as fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { readFacebookNotice, readInstagramNotice, verifyNotice } from '../src/notice.ts';

const HEADER = 'x-hub-signature-256';
const SECRET = '0123456789abcdef0123456789abcdef';
const AT = 1_798_102_800;
const WHEN = '2026-12-24T09:00:00.000Z';
const SENT = '2026-12-24T09:00:02.000Z';

const bytes = (text: string) => new TextEncoder().encode(text);
const hexOf = (body: Uint8Array, secret = SECRET) =>
  createHmac('sha256', secret).update(body).digest('hex');
const signed = (body: Uint8Array, secret = SECRET) => ({
  [HEADER]: `sha256=${hexOf(body, secret)}`,
});

const value = (more: object = {}) => ({
  from: { id: '6001', name: 'Example Person' },
  item: 'comment',
  verb: 'add',
  post_id: '3001_9001',
  comment_id: '9001_9101',
  parent_id: '3001_9001',
  created_time: AT,
  message: 'Are you open on Sunday?',
  ...more,
});
const feed = (more: object = {}) => ({ field: 'feed', value: value(more) });
const entry = (id: unknown, ...changes: unknown[]) => ({ id, time: AT + 2, changes });
const page = (...entries: unknown[]) => ({ object: 'page', entry: entries });
const one = (more: object = {}) => page(entry('3001', feed(more)));

const json = (x: unknown) => bytes(typeof x === 'string' ? x : JSON.stringify(x));
const fb = (x: unknown) => readFacebookNotice(json(x));
const ig = (x: unknown) => readInstagramNotice(json(x));

const comments = (v: object) => ({ field: 'comments', value: v });
const igValue = (more: object = {}) => ({
  from: { id: '6002', username: 'example.person' },
  comment_id: '17870000000000001',
  text: 'Hello',
  media: { id: '17920238422000001' },
  ...more,
});
const insta = (...entries: unknown[]) => ({ object: 'instagram', entry: entries });
const igOne = (more: object = {}) => insta(entry('17841400000000001', comments(igValue(more))));
const igNotice = (more: object = {}) => ({
  accountExternalId: '17841400000000001',
  change: 'added',
  externalId: '17870000000000001',
  postExternalId: '17920238422000001',
  comment: null,
  ...more,
});

const BODY = json(one());

describe('verifyNotice', () => {
  it('takes a known value computed with node:crypto', () => {
    const body = bytes('{"object":"page"}');
    const known = createHmac('sha256', 'a secret').update('{"object":"page"}').digest('hex');
    expect(known).toMatch(/^[0-9a-f]{64}$/);
    expect(verifyNotice({ [HEADER]: `sha256=${known}` }, body, 'a secret')).toBe(true);
  });

  it('takes a right signature, also over bytes that are no UTF-8, over none and from a Buffer', () => {
    for (const body of [BODY, Uint8Array.of(0xff, 0, 0xc3, 0x28), new Uint8Array()]) {
      expect(verifyNotice(signed(body), body, SECRET)).toBe(true);
      expect(verifyNotice({ host: 'x', ...signed(body) }, Buffer.from(body), SECRET)).toBe(true);
    }
    for (const secret of ['a'.repeat(65), 'ä'.repeat(5_000)]) {
      expect(verifyNotice(signed(BODY, secret), BODY, secret)).toBe(true);
    }
  });

  it('refuses another secret', () => {
    for (const secret of [`${SECRET}0`, SECRET.slice(1), SECRET.toUpperCase(), 'x']) {
      expect(verifyNotice(signed(BODY), BODY, secret)).toBe(false);
    }
  });

  it('refuses every single changed digit', () => {
    const hex = hexOf(BODY);
    for (let i = 0; i < 64; i += 1) {
      const digit = (Number.parseInt(hex.charAt(i), 16) ^ 1).toString(16);
      const forged = `sha256=${hex.slice(0, i)}${digit}${hex.slice(i + 1)}`;
      expect(verifyNotice({ [HEADER]: forged }, BODY, SECRET)).toBe(false);
    }
  });

  it('refuses a signature that is cut or too long', () => {
    const hex = hexOf(BODY);
    for (const cut of [hex.slice(0, 63), hex.slice(0, 32), '', `${hex}0`, `${hex}\n`, `${hex} `]) {
      expect(verifyNotice({ [HEADER]: `sha256=${cut}` }, BODY, SECRET)).toBe(false);
    }
  });

  it('refuses digits in capitals', () => {
    const header = `sha256=${hexOf(BODY).toUpperCase()}`;
    expect(verifyNotice({ [HEADER]: header }, BODY, SECRET)).toBe(false);
  });

  it('refuses another prefix, and a good signature under another name', () => {
    const hex = hexOf(BODY);
    for (const prefix of ['', 'sha1=', 'SHA256=', 'sha256', 'sha256:', 'sha256==', ' sha256=']) {
      expect(verifyNotice({ [HEADER]: `${prefix}${hex}` }, BODY, SECRET)).toBe(false);
    }
    expect(verifyNotice({ 'x-hub-signature': `sha256=${hex}` }, BODY, SECRET)).toBe(false);
    expect(verifyNotice(Object.create(signed(BODY)), BODY, SECRET)).toBe(false);
  });

  it('refuses a body that differs in one blank', () => {
    const spaced = json(JSON.stringify(one()).replace(':', ': '));
    expect(spaced.length).toBe(BODY.length + 1);
    expect(verifyNotice(signed(BODY), spaced, SECRET)).toBe(false);
  });

  it('refuses a header that is missing, an array or no text, and never throws', () => {
    const header = signed(BODY)[HEADER];
    for (const headers of [{}, { [HEADER]: [header] }, { [HEADER]: 1 }, null, undefined]) {
      expect(verifyNotice(headers as never, BODY, SECRET)).toBe(false);
    }
  });

  it('refuses an empty or blank secret, though the signature fits it', () => {
    for (const secret of ['', ' ', '\n\t']) {
      expect(verifyNotice(signed(BODY, secret), BODY, secret)).toBe(false);
    }
    expect(verifyNotice(signed(BODY), BODY, undefined as never)).toBe(false);
    expect(verifyNotice(signed(BODY), 'text' as never, SECRET)).toBe(false);
  });
});

describe('a Page', () => {
  it.each([
    ['add', 'added'],
    ['edit', 'edited'],
    ['edited', 'edited'],
    ['update', 'edited'],
    ['remove', 'removed'],
    ['delete', 'removed'],
    ['hide', 'hidden'],
    ['unhide', 'shown'],
  ])('reads the verb %s as %s, with the comment for a new one alone', (verb, change) => {
    const [notice] = fb(one({ verb })) ?? [];
    expect(notice?.change).toBe(change);
    expect(notice?.comment === null).toBe(change !== 'added');
  });

  it('leaves out every other verb, and answers an empty list', () => {
    for (const verb of [
      'block',
      'follow',
      'mute',
      'unblock',
      'ADD',
      '',
      undefined,
      1,
      'toString',
    ]) {
      expect(fb(one({ verb }))).toEqual([]);
    }
  });

  it.each(['3001', 3001])('tells an own comment as own, from.id %j', (id) => {
    expect(fb(one({ from: { id } }))?.[0]?.comment).toMatchObject({ own: true, authorRef: '3001' });
  });

  it('tells an own comment as own when both ids are long bare numbers', () => {
    const body = `{"object":"page","entry":[{"id":12345678901234567,"changes":[{"field":"feed","value":{"item":"comment","verb":"add","from":{"id":"12345678901234567"},"post_id":"1_2","comment_id":"2_3","created_time":${AT}}}]}]}`;
    expect(fb(body)?.[0]?.comment?.own).toBe(true);
    // One digit apart, beyond what a JavaScript number can tell.
    expect(fb(body.replace('"12345678901234567"', '12345678901234568'))?.[0]?.comment?.own).toBe(
      false,
    );
  });

  it('has no comment without a readable from.id, post or time, but the notice', () => {
    const notice = { accountExternalId: '3001', change: 'added', externalId: '9001_9101' };
    for (const from of [undefined, null, {}, { id: 'x' }, { name: 'Example Page' }]) {
      expect(fb(one({ from }))).toEqual([
        { ...notice, postExternalId: '3001_9001', comment: null },
      ]);
    }
    for (const post_id of [undefined, 'x', {}]) {
      expect(fb(one({ post_id }))).toEqual([{ ...notice, postExternalId: null, comment: null }]);
    }
    const noTime = page({ id: '3001', changes: [feed({ created_time: undefined })] });
    expect(fb(noTime)).toEqual([{ ...notice, postExternalId: '3001_9001', comment: null }]);
  });

  it('takes the time of the entry where the comment has none', () => {
    expect(fb(one())?.[0]?.comment?.at).toBe(WHEN);
    expect(fb(one({ created_time: undefined }))?.[0]?.comment?.at).toBe(SENT);
    expect(fb(one({ created_time: 'yesterday' }))?.[0]?.comment?.at).toBe(SENT);
  });

  it('has no parent for the post itself or none, and one for a comment', () => {
    const parent = (parent_id: unknown) => fb(one({ parent_id }))?.[0]?.comment?.parentExternalId;
    expect(parent('3001_9001')).toBeNull();
    expect(parent(undefined)).toBeNull();
    expect(parent('x')).toBeNull();
    expect(parent('9001_9100')).toBe('9001_9100');
  });

  it('knows the post as parent in each way its id can be written', () => {
    const parent = (post_id: unknown, parent_id: unknown) =>
      fb(one({ post_id, parent_id }))?.[0]?.comment?.parentExternalId;
    expect(parent('3001_9001', '9001')).toBeNull();
    expect(parent('3001_9001', 9001)).toBeNull();
    expect(parent('9001', '3001_9001')).toBeNull();
    expect(parent('3001_9001', '7777_9001')).toBeNull();
    expect(parent('9001', '9001_9100')).toBe('9001_9100');
    expect(parent('3001_9001', '3001')).toBe('3001');
  });

  it('takes the id of a post or a comment for no account and no author', () => {
    expect(fb(page(entry('3001_9001', feed())))).toEqual([]);
    expect(fb(one({ from: { id: '3001_9001' } }))).toMatchObject([{ comment: null }]);
  });

  it('has an empty text for a sticker and null for a name not given', () => {
    const comment = fb(one({ message: undefined, from: { id: '6001' } }))?.[0]?.comment;
    expect(comment).toMatchObject({ text: '', authorName: null });
  });

  it('puts the replacement sign for half a character and for U+0000', () => {
    const body = JSON.stringify(
      one({ message: 'a\ud800b\0', from: { id: '6001', name: '\udc00' } }),
    );
    expect(fb(body)?.[0]?.comment).toMatchObject({ text: 'a\ufffdb\ufffd', authorName: '\ufffd' });
  });

  it('gives hidden, shown, hidden of one id as shown, hidden', () => {
    const changes = ['hide', 'unhide', 'hide'].map((verb) => feed({ verb }));
    expect(fb(page(entry('3001', ...changes)))?.map((n) => n.change)).toEqual(['shown', 'hidden']);
  });

  it('gives the last of several alike, and keeps other accounts and ids apart', () => {
    const body = page(
      entry('3001', feed({ message: 'first' }), feed({ comment_id: '9001_9102' })),
      entry('3002', feed()),
      entry('3001', feed({ message: 'last' })),
    );
    expect(fb(body)?.map((n) => [n.accountExternalId, n.externalId, n.comment?.text])).toEqual([
      ['3001', '9001_9102', 'Are you open on Sunday?'],
      ['3002', '9001_9101', 'Are you open on Sunday?'],
      ['3001', '9001_9101', 'last'],
    ]);
  });

  it('keeps every digit of ids sent as bare numbers of 17 digits', () => {
    const body = `{"object":"page","entry":[{"id":12345678901234567,"changes":[{"field":"feed","value":{"item":"comment","verb":"add","from":{"id":76543210987654321},"post_id":11111111111111111,"comment_id":99999999999999999,"created_time":${AT}}}]}]}`;
    expect(fb(body)).toMatchObject([
      {
        accountExternalId: '12345678901234567',
        externalId: '99999999999999999',
        postExternalId: '11111111111111111',
        comment: { authorRef: '76543210987654321', own: false },
      },
    ]);
  });

  it('is null when nothing is about a comment', () => {
    const others = [
      one({ item: 'post' }),
      one({ item: 'reaction' }),
      page(entry('3001', { field: 'leadgen', value: value() })),
      page({ id: '3001', messaging: [{}] }),
      page({ id: '3001', field: 'feed', value: value() }),
      { ...one(), object: 'instagram' },
      { object: 'page' },
      { object: 'page', entry: {} },
      page(),
    ];
    for (const other of others) expect(fb(other)).toBeNull();
  });

  it('reads its comments among leads and messages', () => {
    const body = page(
      { id: '3001', messaging: [{ message: { text: 'x' } }] },
      entry(
        '3001',
        { field: 'leadgen', value: { leadgen_id: '1' } },
        { field: 'messages' },
        feed(),
      ),
    );
    expect(fb(body)).toHaveLength(1);
  });

  it('leaves out a change whose ids cannot be read, and the others count', () => {
    const bad = [{ comment_id: undefined }, { comment_id: 'x' }, { comment_id: {} }];
    for (const more of bad) {
      expect(fb(one(more))).toEqual([]);
      expect(fb(page(entry('3001', feed(more), feed())))).toHaveLength(1);
    }
    expect(fb(page(entry('x', feed())))).toEqual([]);
    expect(fb(page(entry(undefined, feed()), entry('3001', feed())))).toHaveLength(1);
  });
});

describe('Instagram', () => {
  it('reads both forms, always as added and without the comment', () => {
    expect(ig(igOne())).toEqual([igNotice()]);
    const { comment_id, ...rest } = igValue();
    const beside = { id: '17841400000000001', time: AT, ...comments({ ...rest, id: comment_id }) };
    expect(ig(insta(beside))).toEqual([igNotice()]);
  });

  it('takes comment_id before id', () => {
    expect(ig(igOne({ id: '5' }))).toEqual([igNotice()]);
  });

  it('takes the original medium of an ad, else the medium, else no post', () => {
    const post = (media: unknown) => ig(igOne({ media }))?.[0]?.postExternalId;
    expect(post({ id: '2', original_media_id: '1' })).toBe('1');
    expect(post({ id: '2', original_media_id: 'x' })).toBe('2');
    expect(post(undefined)).toBeNull();
  });

  it('never gives a comment, also for what the account wrote itself', () => {
    expect(ig(igOne({ from: { id: '17841400000000001' }, verb: 'remove' }))).toEqual([igNotice()]);
  });

  it('is null for live comments, mentions, messages and a Page', () => {
    for (const other of [
      insta(entry('1', { field: 'live_comments', value: igValue() })),
      insta({ id: '1', field: 'mentions', value: {} }),
      insta({ id: '1', messaging: [] }),
      { ...igOne(), object: 'page' },
    ]) {
      expect(ig(other)).toBeNull();
    }
  });

  it('answers an empty list when no comment can be read', () => {
    expect(ig(igOne({ comment_id: 'x' }))).toEqual([]);
    expect(ig(insta(entry(null, comments(igValue()))))).toEqual([]);
  });

  it('keeps every digit of a bare id, and gives one of two alike', () => {
    const body =
      '{"object":"instagram","entry":[{"id":17841400000000001,"field":"comments","value":{"id":17870000000000001,"media":{"id":17920238422000001}}},{"id":"17841400000000001","changes":[{"field":"comments","value":{"comment_id":"17870000000000001","media":{"id":"17920238422000001"}}}]}]}';
    expect(ig(body)).toEqual([igNotice()]);
  });
});

describe('bodies of anybody', () => {
  const read = [readFacebookNotice, readInstagramNotice];
  const deep = (inner: string) => `${'['.repeat(100_000)}${inner}${']'.repeat(100_000)}`;

  it.each([
    ['no JSON', 'OK'],
    ['nothing', ''],
    ['a page of HTML', '<!DOCTYPE html>'],
    ['null', 'null'],
    ['a number', '1'],
    ['a list', '[{"object":"page"}]'],
    ['deeply nested', deep('')],
    ['deeply nested with a long number', deep('12345678901234567')],
    ['deeply nested inside a notice', `{"object":"page","entry":${deep('')}}`],
    ['a __proto__ for the object', '{"__proto__":{"object":"page"},"entry":[]}'],
  ])('is null for %s', (_name, body) => {
    for (const r of read) expect(r(bytes(body))).toBeNull();
  });

  it('takes nothing from __proto__', () => {
    const body = `{"object":"page","entry":[{"id":"3001","changes":[{"field":"feed","value":{"item":"comment","verb":"add","comment_id":"1","post_id":"2","created_time":${AT},"__proto__":{"from":{"id":"6001"}}}}]}]}`;
    expect(fb(body)).toMatchObject([{ externalId: '1', comment: null }]);
    expect(
      fb('{"object":"page","entry":[{"__proto__":{"id":"1"},"changes":[]}],"__proto__":1}'),
    ).toBeNull();
    expect(Object.hasOwn(Object.prototype, 'from')).toBe(false);
  });

  it('is null for bytes that are no UTF-8, and for what is no bytes', () => {
    for (const r of read) {
      expect(r(Uint8Array.of(0x7b, 0xff, 0x7d))).toBeNull();
      expect(r(undefined as never)).toBeNull();
    }
  });

  it('reads 1,000 changes in their order', () => {
    const changes = Array.from({ length: 1000 }, (_, i) => feed({ comment_id: `9001_${i + 1}` }));
    const notices = fb(page(entry('3001', ...changes)));
    expect(notices).toHaveLength(1000);
    expect(notices?.[999]?.externalId).toBe('9001_1000');
  });

  it('reads 100,000 small changes, alike and unlike, in good time', () => {
    const small = (id: number) =>
      `{"field":"feed","value":{"item":"comment","verb":"add","comment_id":"${id}"}}`;
    const body = (id: (i: number) => number) =>
      `{"object":"page","entry":[{"id":"1","changes":[${Array.from({ length: 100_000 }, (_, i) => small(id(i)))}]}]}`;
    expect(fb(body((i) => i + 1))).toHaveLength(100_000);
    expect(fb(body(() => 7))).toHaveLength(1);
  });

  it('never throws for 5,000 generated bodies', async () => {
    const leaf = fc.oneof(
      fc.constantFrom<unknown>(
        'page',
        'instagram',
        'feed',
        'comments',
        'comment',
        'add',
        'hide',
        '3001',
        '1_2',
        AT,
        12345678901234567n.toString(),
        null,
        true,
        'a\ud800',
      ),
      fc.string(),
      fc.double(),
      fc.integer(),
    );
    const names = fc.constantFrom(
      'object',
      'entry',
      'id',
      'time',
      'changes',
      'field',
      'value',
      'item',
      'verb',
      'comment_id',
      'post_id',
      'parent_id',
      'from',
      'message',
      'created_time',
      'media',
      'original_media_id',
      '__proto__',
      'toString',
    );
    const { tree } = fc.letrec((tie) => ({
      tree: fc.oneof(
        { maxDepth: 4 },
        leaf,
        fc.array(tie('tree'), { maxLength: 3 }),
        fc.dictionary(names, tie('tree'), { maxKeys: 5 }),
      ),
    }));
    const shaped = fc.record({
      object: fc.constantFrom('page', 'instagram'),
      entry: fc.array(
        fc.record({
          id: tree,
          time: tree,
          changes: fc.array(
            fc.record({
              field: fc.constantFrom('feed', 'comments'),
              value: fc.oneof(tree, fc.constant(value())),
            }),
            { maxLength: 3 },
          ),
        }),
        { maxLength: 2 },
      ),
    });
    const body = fc.oneof(
      shaped.map((x) => json(x)),
      tree.map((x) => json(JSON.stringify(x) ?? '')),
      fc.string().map(bytes),
      fc.uint8Array(),
    );
    let runs = 0;
    await fc.assert(
      fc.property(body, (b) => {
        runs += 1;
        for (const r of read) {
          const notices = r(b);
          expect(notices === null || Array.isArray(notices)).toBe(true);
        }
        expect(verifyNotice({ [HEADER]: 'sha256=0' }, b, SECRET)).toBe(false);
      }),
      { seed: 1009, numRuns: 5_000 },
    );
    expect(runs).toBe(5_000);
  });
});
