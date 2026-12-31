// @vitest-environment node
// `edit` and `remove` of both wires: what is sent, and what counts as done.
import {
  NOTHING_PREPARED,
  type PostWire,
  type WireAccount,
  type WireRequest,
  type WireResponse,
} from '@erp/posts';
import { describe, expect, it } from 'vitest';
import { bare, json, planOf } from '../../posts/test/walk/run.ts';
import { failed } from '../src/errors.ts';
import { facebook } from '../src/facebook/wire.ts';
import { instagram } from '../src/instagram/wire.ts';

const G = 'https://graph.facebook.com/v27.0';
const PROOF = 'appsecret_proof={{secret:appSecretProof}}';
const TOKEN = 'Bearer {{secret:oauthAccessToken}}';
const SECRETS = ['oauthAccessToken', 'appSecretProof'];
const IG = '17841400000000001';
const PAGE = planOf('3001').account;
const PROFILE: WireAccount = { ...planOf(IG).account, parentExternalId: '3001' };
const UNCLEAR = failed('unclear', 'unknown').error;

const edit = facebook.edit as NonNullable<PostWire['edit']>;
const remove = facebook.remove as NonNullable<PostWire['remove']>;
const removeMedia = instagram.remove as NonNullable<PostWire['remove']>;

const changed = (id: string, body: object, account?: string) => ({
  method: 'POST',
  url: `${G}/${id}?${PROOF}`,
  headers: { authorization: TOKEN, 'content-type': 'application/json' },
  body: JSON.stringify(body),
  secrets: SECRETS,
  ...(account === undefined ? {} : { account }),
});
const removed = (id: string, account?: string) => ({
  method: 'DELETE',
  url: `${G}/${id}?${PROOF}`,
  headers: { authorization: TOKEN },
  secrets: SECRETS,
  ...(account === undefined ? {} : { account }),
});
const errorAnswer = (code: number, error_subcode?: number) =>
  json(400, { error: { message: 'Text', code, error_subcode } });

describe('what is sent', () => {
  it('a post of the Page names it in its id', () => {
    expect(edit(PAGE, '3001_9001', 'New')).toStrictEqual(changed('3001_9001', { message: 'New' }));
    expect(remove(PAGE, '3001_9001')).toStrictEqual(removed('3001_9001'));
  });

  it('a Reel has a description, and its id carries the account', () => {
    expect(edit(PAGE, '8001', 'New')).toStrictEqual(
      changed('8001', { description: 'New' }, '3001'),
    );
    expect(remove(PAGE, '8001')).toStrictEqual(removed('8001', '3001'));
  });

  it('a post on Instagram can be taken back alone', () => {
    expect(removeMedia(PROFILE, '9001')).toStrictEqual(removed('9001', IG));
    expect(instagram.edit).toBeUndefined();
  });

  it('the text arrives unchanged', () => {
    const text = 'a "b"\n \u{1F600} שלום {{secret:x}} {"access_token":"x"}';
    expect(JSON.parse(edit(PAGE, '3001_9001', text).body as string)).toStrictEqual({
      message: text,
    });
  });

  it.each(['4002_9001', '3001_9001', '8001'])(
    'from the id %s of a publishing to its change and removal, for this Page',
    (id) => {
      const answer = json(200, { id });
      const said = facebook.readPublish(answer, planOf('3001'), NOTHING_PREPARED);
      const isPost = id.includes('_');
      expect(said.ok).toBe(isPost);
      const known = said.ok ? (said.value.externalId as string) : id;
      const account = id.startsWith('3001_') ? undefined : '3001';
      expect(edit(PAGE, known, 'x')).toStrictEqual(
        changed(id, isPost ? { message: 'x' } : { description: 'x' }, account),
      );
      expect(remove(PAGE, known)).toStrictEqual(removed(id, account));
      expect(facebook.accountOf(edit(PAGE, known, 'x'))).toBe('3001');
      expect(facebook.accountOf(remove(PAGE, known))).toBe('3001');
    },
  );

  it('a removal on Instagram names its account', () => {
    expect(instagram.accountOf(removeMedia(PROFILE, '9001'))).toBe(IG);
  });

  it.each(['', 'x', '1_2_3', '3001_', '../3001', '3001/feed', '3001'])(
    'the id %j is no post of the Page',
    (id) => {
      expect(() => edit(PAGE, id, 'x')).toThrow(TypeError);
      expect(() => remove(PAGE, id)).toThrow(TypeError);
      expect(() => remove({ ...PAGE, externalId: '7', parentExternalId: '3001' }, '3001')).toThrow(
        TypeError,
      );
    },
  );

  it.each(['', 'x', '9001_1', IG, '3001'])('the id %j is no post on Instagram', (id) => {
    expect(() => removeMedia(PROFILE, id)).toThrow(TypeError);
  });
});

describe('what counts as done', () => {
  const EDIT = edit(PAGE, '3001_9001', 'New');
  const EDIT_REEL = edit(PAGE, '8001', 'New');
  const REMOVE = remove(PAGE, '3001_9001');
  const REMOVE_REEL = remove(PAGE, '8001');
  const REMOVE_MEDIA = removeMedia(PROFILE, '9001');
  const all: [PostWire, WireRequest][] = [
    [facebook, EDIT],
    [facebook, EDIT_REEL],
    [facebook, REMOVE],
    [facebook, REMOVE_REEL],
    [instagram, REMOVE_MEDIA],
  ];

  it.each([true, 'true'])('success %j', (success) => {
    for (const [wire, sent] of all) expect(wire.errorOf(json(200, { success }), sent)).toBeNull();
  });

  it.each<[string, WireResponse]>([
    ['{}', json(200, {})],
    ['an empty body', bare(200)],
    ['success false', json(200, { success: false })],
    ['a 500', json(500, { success: true })],
    ['a 302', json(302, { success: true })],
    ['an id alone', json(200, { id: '3001_9001' })],
  ])('%s is unclear', (_name, answer) => {
    for (const [wire, sent] of all) expect(wire.errorOf(answer, sent)).toStrictEqual(UNCLEAR);
  });

  // "Only select developers can perform this operation": a person does it by hand.
  it.each<[string, WireResponse, [string, string], [string, string]]>([
    [
      '100/33',
      errorAnswer(100, 33),
      ['not_found', 'gone_or_no_right'],
      ['refused', 'gone_or_no_right'],
    ],
    ['803', errorAnswer(803), ['not_found', 'gone_or_no_right'], ['refused', 'gone_or_no_right']],
    [
      '-2/2207020',
      errorAnswer(-2, 2207020),
      ['not_found', 'draft_gone'],
      ['refused', 'gone_or_no_right'],
    ],
    [
      '-2/2207020 that may pass',
      json(400, { error: { code: -2, error_subcode: 2207020, is_transient: true } }),
      ['unclear', 'unknown'],
      ['unclear', 'unknown'],
    ],
    ['100', errorAnswer(100), ['refused', 'invalid'], ['refused', 'invalid']],
    ['200', errorAnswer(200), ['refused', 'no_right'], ['refused', 'by_hand']],
    ['10', errorAnswer(10), ['refused', 'no_right'], ['refused', 'by_hand']],
    [
      '200/2069030',
      errorAnswer(200, 2069030),
      ['refused', 'not_supported'],
      ['refused', 'by_hand'],
    ],
    ['190', errorAnswer(190), ['sign_in', 'signed_out'], ['sign_in', 'signed_out']],
  ])('%s: a change and a removal', (_name, answer, onChange, onRemoval) => {
    for (const [wire, sent] of all) {
      const [kind, code] = sent.method === 'DELETE' ? onRemoval : onChange;
      expect(wire.errorOf(answer, sent)).toStrictEqual({ class: kind, code, retryAfterMs: null });
    }
  });

  it.each<[string, object, object | null]>([
    ['the same', { deleted_id: '9001' }, null],
    ['the same as a number', { deleted_id: 9001 }, null],
    ['missing', {}, null],
    ['another', { deleted_id: '9002' }, UNCLEAR],
    ['the end of it', { deleted_id: '1' }, UNCLEAR],
    ['a word', { deleted_id: 'x' }, UNCLEAR],
    ['null', { deleted_id: null }, UNCLEAR],
  ])('Instagram, deleted_id: %s', (_name, more, expected) => {
    expect(instagram.errorOf(json(200, { success: true, ...more }), REMOVE_MEDIA)).toStrictEqual(
      expected,
    );
    // It never makes up for a missing success.
    expect(instagram.errorOf(json(200, more), REMOVE_MEDIA)).toStrictEqual(UNCLEAR);
  });

  it('deleted_id is read for a removal alone, and nothing throws', () => {
    const answer = json(200, { success: true, deleted_id: '9002' });
    expect(instagram.errorOf(answer)).toBeNull();
    expect(instagram.errorOf(answer, { ...REMOVE_MEDIA, method: 'POST' })).toBeNull();
    expect(instagram.errorOf(answer, { method: 'DELETE' } as WireRequest)).toStrictEqual(UNCLEAR);
  });
});
