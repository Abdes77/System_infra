// @vitest-environment node
// LinkedIn's notices: the signature, the body of the webhook and the list of the last 60 days.
import { createHmac } from 'node:crypto';
import { NO_ACCOUNT_FACTS, type WireResponse } from '@erp/posts';
import * as fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { bare, json } from '../../posts/test/walk/run.ts';
import { accountOf } from '../src/account-of.ts';
import { notices, readNotice, verifyNotice } from '../src/notice.ts';

const SECRET = 'example-secret';
const ACCOUNT = { externalId: '1000001', parentExternalId: null, facts: NO_ACCOUNT_FACTS };
const ORG = 'urn:li:organization:1000001';
const SHARE = 'urn:li:share:7000000000000000001';
const commentUrn = (id: string | number) =>
  `urn:li:comment:(urn:li:activity:7000000000000000002,${id})`;
const bytes = (text: string) => new TextEncoder().encode(text);
const BODY = bytes('{"type":"ORGANIZATION_SOCIAL_ACTION_NOTIFICATIONS", "notifications":[]}');
// Computed with node's own code, not with the one under test.
const signed = (body: Uint8Array, secret = SECRET, prefix = 'hmacsha256=') =>
  createHmac('sha256', secret).update(prefix).update(body).digest('hex');

describe('the signature of a notice', () => {
  const header = (value: string) => ({ 'x-li-signature': value });

  it('a right one is taken', () => {
    expect(verifyNotice(header(signed(BODY)), BODY, SECRET)).toBe(true);
  });

  it.each<[string, string]>([
    ['of another secret', signed(BODY, 'other')],
    ['cut', signed(BODY).slice(0, 63)],
    ['too long', `${signed(BODY)}0`],
    ['in capitals', signed(BODY).toUpperCase()],
    ['with the prefix', `hmacsha256=${signed(BODY)}`],
    ['of a body without the prefix', signed(BODY, SECRET, '')],
    ['that is empty', ''],
    ['with a blank behind', `${signed(BODY)} `],
    ['twice in one text', `${signed(BODY)}, ${signed(BODY)}`],
  ])('%s is refused', (_name, value) => {
    expect(verifyNotice(header(value), BODY, SECRET)).toBe(false);
  });

  it('a body that differs in one blank is refused', () => {
    const other = bytes(new TextDecoder().decode(BODY).replace(', ', ','));
    expect(verifyNotice(header(signed(BODY)), other, SECRET)).toBe(false);
  });

  it('a missing header, or the header twice, is refused', () => {
    expect(verifyNotice({}, BODY, SECRET)).toBe(false);
    const twice = { ...header(signed(BODY)), 'X-LI-Signature': signed(BODY) };
    expect(verifyNotice(twice, BODY, SECRET)).toBe(false);
  });

  it.each(['', '   '])('the secret %j is refused, also with its own signature', (secret) => {
    expect(verifyNotice(header(signed(BODY, secret)), BODY, secret)).toBe(false);
  });

  it('never throws, whatever is handed in', () => {
    const bad = null as unknown as Uint8Array;
    expect(verifyNotice(header(signed(BODY)), bad, SECRET)).toBe(false);
    expect(verifyNotice(null as unknown as Record<string, string>, BODY, SECRET)).toBe(false);
  });
});

const entry = (more: Record<string, unknown> = {}) => ({
  notificationId: 1000,
  action: 'COMMENT',
  organizationalEntity: ORG,
  generatedActivity: 'urn:li:comment:(activity:7000000000000000002, 7000000000000000003)',
  lastModifiedAt: 1800000000000,
  ...more,
});
const hook = (...notifications: unknown[]) =>
  bytes(JSON.stringify({ type: 'ORGANIZATION_SOCIAL_ACTION_NOTIFICATIONS', notifications }));
const ADDED = {
  accountExternalId: '1000001',
  change: 'added',
  externalId: commentUrn('7000000000000000003'),
  postExternalId: null,
  comment: null,
};

describe('the body of a notice', () => {
  it.each([
    ['COMMENT', 'added'],
    ['ADMIN_COMMENT', 'added'],
    ['COMMENT_EDIT', 'edited'],
    ['COMMENT_DELETE', 'removed'],
  ])('%s is %s', (action, change) => {
    expect(readNotice(hook(entry({ action })))).toStrictEqual([{ ...ADDED, change }]);
  });

  it('names the share or ugcPost of the decorated post, and no activity', () => {
    const named = (entity: unknown) =>
      readNotice(hook(entry({ decoratedSourcePost: { entity } })))?.[0]?.postExternalId;
    expect(named(SHARE)).toBe(SHARE);
    expect(named('urn:li:ugcPost:7000000000000000004')).toBe('urn:li:ugcPost:7000000000000000004');
    expect(named('urn:li:activity:7000000000000000002')).toBeNull();
    const sourceOnly = entry({ sourcePost: SHARE });
    expect(readNotice(hook(sourceOnly))?.[0]?.postExternalId).toBeNull();
  });

  it('leaves out other actions, and entries whose ids cannot be read', () => {
    const body = hook(
      entry({ action: 'LIKE' }),
      entry({ action: 'SHARE' }),
      entry({ action: 'constructor' }),
      entry({ action: undefined }),
      entry({ organizationalEntity: 'urn:li:person:x' }),
      entry({ generatedActivity: 'urn:li:comment:(nothing)' }),
      null,
      entry(),
    );
    expect(readNotice(body)).toStrictEqual([ADDED]);
    expect(readNotice(hook(entry({ generatedActivity: 7 })))).toStrictEqual([]);
  });

  it('gives the same change once, and never tells events apart by notificationId', () => {
    const other = entry({ generatedActivity: commentUrn(9) });
    const edit = entry({ action: 'COMMENT_EDIT' });
    const later = entry({ action: 'COMMENT_EDIT', lastModifiedAt: 1800000000001 });
    expect(readNotice(hook(entry(), entry(), other))).toHaveLength(2);
    expect(readNotice(hook(edit, edit, later))).toHaveLength(2);
    expect(readNotice(hook(entry(), entry({ action: 'ADMIN_COMMENT' })))).toHaveLength(2);
    const second = entry({ organizationalEntity: 'urn:li:organization:2' });
    expect(readNotice(hook(entry(), second))).toHaveLength(2);
  });

  it('keeps the post of the same change told twice, whichever of the two names it', () => {
    const named = entry({ decoratedSourcePost: { entity: SHARE } });
    for (const pair of [
      [named, entry()],
      [entry(), named],
    ]) {
      expect(readNotice(hook(...pair))).toStrictEqual([{ ...ADDED, postExternalId: SHARE }]);
    }
  });

  it.each<[string, Uint8Array]>([
    ['no JSON', bytes('not json')],
    ['null', bytes('null')],
    ['a list', bytes('[1,2]')],
    ['no UTF-8', new Uint8Array([0xff, 0xfe, 0x7b])],
    ['no type', bytes('{"notifications":[]}')],
    ['another type', bytes('{"type":"LEAD_ACTION","notifications":[]}')],
    ['nested 100,000 times', bytes(`${'['.repeat(100_000)}${']'.repeat(100_000)}`)],
    ['empty', new Uint8Array()],
  ])('%s is null', (_name, body) => {
    expect(readNotice(body)).toBeNull();
  });

  it('ours without a list of notifications is an empty list', () => {
    const body = bytes('{"type":"ORGANIZATION_SOCIAL_ACTION_NOTIFICATIONS"}');
    expect(readNotice(body)).toStrictEqual([]);
  });

  it('keeps every digit of an id sent as a bare number, and is not fooled by __proto__', () => {
    const text = `{"type":"ORGANIZATION_SOCIAL_ACTION_NOTIFICATIONS","__proto__":{"a":1},"notifications":[{"__proto__":{"action":"COMMENT"}},{"action":"COMMENT","organizationalEntity":"${ORG}","notificationId":7000000000000000009,"lastModifiedAt":7000000000000000001,"generatedActivity":"${commentUrn('7000000000000000003')}"}]}`;
    expect(readNotice(bytes(text))).toStrictEqual([ADDED]);
    const numbers = `{"type":"ORGANIZATION_SOCIAL_ACTION_NOTIFICATIONS","notifications":[{"action":"COMMENT","organizationalEntity":7000000000000000009,"generatedActivity":7000000000000000003}]}`;
    expect(readNotice(bytes(numbers))).toStrictEqual([]);
  });

  it('reads 1,000 entries mixed with likes and shares', () => {
    const entries = Array.from({ length: 1000 }, (_, i) =>
      entry({
        action: ['COMMENT', 'LIKE', 'SHARE'][i % 3],
        generatedActivity: commentUrn(i),
      }),
    );
    expect(readNotice(hook(...entries))).toHaveLength(334);
  });

  it('never throws over 5,000 generated bodies', async () => {
    const word = fc.constantFrom(
      'type',
      'notifications',
      'action',
      'organizationalEntity',
      'generatedActivity',
      'decoratedSourcePost',
      'entity',
      '__proto__',
      'ORGANIZATION_SOCIAL_ACTION_NOTIFICATIONS',
      'COMMENT',
      ORG,
    );
    const value = fc.letrec((tie) => ({
      any: fc.oneof(
        { depthSize: 'small' },
        word,
        fc.jsonValue(),
        fc.array(tie('any'), { maxLength: 4 }),
        fc.dictionary(word, tie('any'), { maxKeys: 5 }),
      ),
    })).any;
    const text = fc.oneof(
      value.map((x) => JSON.stringify(x) ?? ''),
      value.map((x) =>
        JSON.stringify({ type: 'ORGANIZATION_SOCIAL_ACTION_NOTIFICATIONS', notifications: [x] }),
      ),
      fc.string(),
    );
    await fc.assert(
      fc.property(text, (t) => {
        const result = readNotice(bytes(t));
        expect(result === null || Array.isArray(result)).toBe(true);
      }),
      { seed: 20261225, numRuns: 5000 },
    );
  });
});

const row = (i: number, more: Record<string, unknown> = {}) =>
  entry({ generatedActivity: commentUrn(i), ...more });
const listed = (elements: unknown[], links: unknown[] = [], count?: number): WireResponse =>
  json(200, { elements, paging: { start: 0, ...(count ? { count } : {}), links } });
const NEXT = [{ rel: 'next' }];
const read = (r: WireResponse, page: string | null = null) =>
  notices.read(r, ACCOUNT, '2027-01-15T08:00:00.000Z', page);
const rows = (n: number, from = 0) => Array.from({ length: n }, (_, i) => row(from + i));

describe('the list of notices', () => {
  it('asks for the four actions since an instant, in the account it names', () => {
    const r = notices.request(ACCOUNT, '2020-01-01T00:00:00.000Z', '50');
    expect(r.url).toBe(
      'https://api.linkedin.com/rest/organizationalEntityNotifications?q=criteria&actions=List(COMMENT,ADMIN_COMMENT,COMMENT_EDIT,COMMENT_DELETE)&organizationalEntity=urn%3Ali%3Aorganization%3A1000001&timeRange=(start:1577836800000)&count=50&start=50',
    );
    expect(accountOf(r)).toBe('1000001');
    expect(r).not.toHaveProperty('account');
  });

  it('refuses a page or an instant of no reader', () => {
    expect(() => notices.request(ACCOUNT, 'yesterday', null)).toThrow(TypeError);
    for (const page of ['', '-1', 'x', '1.5']) {
      expect(() => notices.request(ACCOUNT, '2027-01-15T08:00:00Z', page)).toThrow(TypeError);
    }
    expect(read(listed([]), 'x').ok).toBe(false);
  });

  it('reads two pages, and the second one from the row the first names', () => {
    const first = read(listed(rows(50), NEXT));
    expect(first).toMatchObject({ ok: true, value: { next: '50' } });
    const second = read(listed(rows(3, 50)), '50');
    expect(second).toMatchObject({ ok: true, value: { next: null } });
    expect(second.ok && second.value.items).toHaveLength(3);
  });

  it('goes on by the count that LinkedIn names, not by the one asked', () => {
    const answer = read(listed(rows(10), NEXT, 10));
    expect(answer).toMatchObject({ ok: true, value: { next: '10' } });
    expect(answer.ok && answer.value.items).toHaveLength(10);
    expect(read(listed(rows(10), NEXT, 10), '10')).toMatchObject({ value: { next: '20' } });
  });

  it('never names a post', () => {
    const answer = read(listed([row(1, { decoratedSourcePost: { entity: SHARE } })]));
    expect(answer.ok && answer.value.items[0]?.postExternalId).toBeNull();
  });

  it.each<[string, Record<string, unknown>]>([
    ['without an id', { generatedActivity: undefined }],
    ['without an organisation', { organizationalEntity: undefined }],
    ['of another organisation', { organizationalEntity: 'urn:li:organization:2' }],
    ['without an action', { action: undefined }],
    ['with an empty action', { action: '' }],
    ['with an action that is no text', { action: 4 }],
  ])('a row %s makes the page unclear', (_name, more) => {
    expect(read(listed([row(1), row(2, more)]))).toMatchObject({
      ok: false,
      error: { class: 'unclear' },
    });
  });

  it('leaves out a row of another action, also one whose ids cannot be read', () => {
    const like = row(2, { action: 'LIKE', generatedActivity: 'x' });
    expect(read(listed([like, row(1)]))).toMatchObject({
      ok: true,
      value: { items: [{ externalId: commentUrn(1) }], next: null },
    });
  });

  it('refuses without a list and for an answer that is no success', () => {
    expect(read(json(200, { paging: {} })).ok).toBe(false);
    expect(read(bare(500))).toMatchObject({ ok: false, error: { class: 'unclear' } });
    expect(read(json(403, { status: 403, message: 'no' }))).toMatchObject({
      error: { class: 'refused', code: 'no_right' },
    });
  });
});
