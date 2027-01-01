// @vitest-environment node
// `src/facebook/fields.ts`: the webhook fields of a Page, and one Page asked for by its id.
import type { CommentWire, PostWire, WireAccount, WireResponse } from '@erp/posts';
import { NO_ACCOUNT_FACTS } from '@erp/posts';
import { describe, expect, it } from 'vitest';
import { json, planOf } from '../../posts/test/walk/run.ts';
import { failed } from '../src/errors.ts';
import { facebook } from '../src/facebook/wire.ts';
import { instagram } from '../src/instagram/wire.ts';

const G = 'https://graph.facebook.com/v27.0';
const PROOF = 'appsecret_proof={{secret:appSecretProof}}';
const PAGE = '3001';
const PARENT = '4001';
const APP = '5001';
const UNCLEAR = failed('unclear', 'unknown');

const fb: WireAccount = planOf(PAGE).account;
const withParent: WireAccount = { ...fb, parentExternalId: PARENT };
const fields = facebook.comments?.fields as NonNullable<CommentWire['fields']>;
const facts = facebook.facts as NonNullable<PostWire['facts']>;
const readFacts = facebook.readFacts as NonNullable<PostWire['readFacts']>;

const of = (id: unknown, subscribed?: unknown) => ({
  name: 'App',
  id,
  ...(subscribed === undefined ? {} : { subscribed_fields: subscribed }),
});
const next = { cursors: { after: 'a' }, next: `${G}/x?access_token=x&after=a` };
const list = (data: unknown[], paging?: object): WireResponse =>
  json(200, { data, ...(paging === undefined ? {} : { paging }) });
const read = (data: unknown[], paging?: object, account = fb) =>
  fields.read(list(data, paging), APP, account);
const gives = (value: string[]) => ({ ok: true, value });

describe('fb.fields.read', () => {
  it('asks the Page named in the address', () => {
    const r = fields.request(fb);
    expect(r.url).toBe(`${G}/3001/subscribed_apps?${PROOF}`);
    expect([r.method, r.body, r.account]).toEqual(['GET', undefined, undefined]);
    expect(facebook.accountOf(r)).toBe(PAGE);
  });

  it('the Instagram wire has no fields', () => {
    expect(instagram.comments?.fields).toBeUndefined();
  });

  it('our entry answers, whatever else stands there', () => {
    expect(read([of('6001', ['mention']), of(APP, ['feed', 'leadgen'])])).toStrictEqual(
      gives(['feed', 'leadgen']),
    );
    expect(read([of(Number(APP), ['feed'])])).toStrictEqual(gives(['feed']));
    expect(read([of(APP, ['feed']), of('6001')])).toStrictEqual(gives(['feed']));
    expect(read([of(APP, ['feed']), of(undefined, ['x'])])).toStrictEqual(gives(['feed']));
    expect(read([of(APP, ['feed'])], next)).toStrictEqual(gives(['feed']));
    expect(read([of(APP, ['feed']), of(PAGE)])).toStrictEqual(gives(['feed']));
  });

  it('two entries of ours give the fields of both, each once', () => {
    expect(read([of(APP, ['feed', 'leadgen']), of(APP, ['leadgen', 'mention'])])).toStrictEqual(
      gives(['feed', 'leadgen', 'mention']),
    );
  });

  it('other apps alone, none at all, and ours with an empty list are []', () => {
    expect(read([])).toStrictEqual(gives([]));
    expect(read([of('6001', ['feed']), of('6002', ['leadgen'])])).toStrictEqual(gives([]));
    expect(read([of('6001')])).toStrictEqual(gives([]));
    expect(read([of('6001', 'feed')])).toStrictEqual(gives([]));
    expect(read([of(APP, [])])).toStrictEqual(gives([]));
    expect(read([of(APP, [])], next)).toStrictEqual(gives([]));
  });

  it.each<[string, unknown[]]>([
    ['without the member', [of(APP)]],
    ['with a text for the list', [of(APP, 'feed')]],
    ['with a name such as a&b', [of(APP, ['feed', 'a&b'])]],
    ['with a number for a name', [of(APP, [1])]],
    ['with an empty name', [of(APP, [''])]],
    ['twice, one of them without a list', [of(APP, ['feed']), of(APP)]],
  ])('ours %s is unclear', (_name, data) => {
    expect(read(data)).toStrictEqual(UNCLEAR);
  });

  it('ours missing where it may stand unseen is unclear', () => {
    expect(read([of('6001', ['feed']), of(undefined, ['feed'])])).toStrictEqual(UNCLEAR);
    expect(read([of('abc', ['feed'])])).toStrictEqual(UNCLEAR);
    expect(read(['x'])).toStrictEqual(UNCLEAR);
    expect(read([of('6001', ['feed'])], next)).toStrictEqual(UNCLEAR);
    expect(read([], next)).toStrictEqual(UNCLEAR);
    expect(read([of(PAGE, ['feed'])], next)).toStrictEqual(UNCLEAR);
    expect(read([of(PAGE, ['feed']), of(undefined)])).toStrictEqual(UNCLEAR);
    expect(read([], { next: 7 })).toStrictEqual(UNCLEAR);
    // Whether the list goes on cannot be read.
    expect(fields.read(json(200, { data: [], paging: 'x' }), APP, fb)).toStrictEqual(UNCLEAR);
    expect(fields.read(json(200, { data: [], paging: null }), APP, fb)).toStrictEqual(gives([]));
  });

  it('an app id that is none never reads as "not there"', () => {
    for (const appId of ['', 'app', '05001']) {
      expect(fields.read(list([of(APP, ['leadgen'])]), appId, fb)).toStrictEqual(UNCLEAR);
    }
  });

  it.each([
    ['its own id', PAGE],
    ['the id of its parent', PARENT],
  ])('an entry with %s gives its fields', (_name, id) => {
    const at = (data: unknown[]) => read(data, undefined, withParent);
    expect(at([of('6001', ['x']), of(id, ['leadgen'])])).toStrictEqual(gives(['leadgen']));
    expect(at([of(id, [])])).toStrictEqual(UNCLEAR);
    // The guide's sample.
    expect(at([of(id)])).toStrictEqual(UNCLEAR);
    expect(at([of(id, ['leadgen']), of(id)])).toStrictEqual(UNCLEAR);
    expect(at([of(id, ['leadgen']), of(id, [])])).toStrictEqual(UNCLEAR);
    expect(at([of(id, ['a&b'])])).toStrictEqual(UNCLEAR);
    expect(at([of(APP, ['feed']), of(id, ['leadgen'])])).toStrictEqual(gives(['feed']));
  });

  it('the entries of the Page and of its parent count together', () => {
    const data = [of(PAGE, ['leadgen', 'feed']), of(PARENT, ['feed', 'mention'])];
    expect(read(data, undefined, withParent)).toStrictEqual(gives(['leadgen', 'feed', 'mention']));
    expect(read([of(PAGE, ['feed']), of(PARENT)], undefined, withParent)).toStrictEqual(UNCLEAR);
    // Without a parent that id is another app.
    expect(read(data.slice(1))).toStrictEqual(gives([]));
  });

  it('what is no list of entries, or an error, is never []', () => {
    for (const body of [{}, { data: null }, { data: {} }]) {
      expect(fields.read(json(200, body), APP, fb)).toStrictEqual(UNCLEAR);
    }
    expect(fields.read(json(500, { data: [] }), APP, fb)).toStrictEqual(UNCLEAR);
    expect(fields.read(json(401, { error: { code: 190 } }), APP, fb)).toStrictEqual(
      failed('sign_in', 'signed_out'),
    );
  });
});

describe('fb.fields.write', () => {
  const sent = () => fields.write(fb, ['feed']);

  it('writes the whole list to the Page', () => {
    const r = sent();
    expect(r.url).toBe(`${G}/3001/subscribed_apps?${PROOF}`);
    expect([r.method, r.body, r.account]).toEqual([
      'POST',
      '{"subscribed_fields":["feed"]}',
      undefined,
    ]);
    expect(facebook.accountOf(r)).toBe(PAGE);
  });

  it('what was read from the entry of the Page still holds leadgen when written with feed', () => {
    const before = read([of(PAGE, ['leadgen'])]);
    if (!before.ok) throw new Error('not read');
    const r = fields.write(fb, [...new Set([...before.value, 'feed'])]);
    expect(JSON.parse(String(r.body))).toEqual({ subscribed_fields: ['leadgen', 'feed'] });
  });

  it('is proven by success alone', () => {
    for (const success of [true, 'true']) {
      expect(facebook.errorOf(json(200, { success }), sent())).toBeNull();
    }
    for (const body of [{}, { success: false }]) {
      expect(facebook.errorOf(json(200, body), sent())).toStrictEqual(UNCLEAR.error);
    }
    expect(facebook.errorOf(json(500, { success: true }), sent())).toStrictEqual(UNCLEAR.error);
  });

  it('refuses an empty list and a wrong name', () => {
    for (const bad of [[], ['a&b'], ['feed', ''], ['Feed'], ['feed', 1], 'feed', new Array(1)]) {
      expect(() => fields.write(fb, bad as string[])).toThrow(TypeError);
    }
  });

  it('refuses a wrong externalId', () => {
    for (const externalId of ['', 'me', '3001_9001', '03001']) {
      expect(() => fields.write({ ...fb, externalId }, ['feed'])).toThrow(TypeError);
      expect(() => fields.request({ ...fb, externalId })).toThrow(TypeError);
    }
  });
});

describe('facts: one Page by its id', () => {
  it('asks for the id alone, and carries the account', () => {
    expect(facts(fb)).toStrictEqual({
      method: 'GET',
      url: `${G}/3001?fields=id&${PROOF}`,
      headers: { authorization: 'Bearer {{secret:oauthAccessToken}}' },
      secrets: ['oauthAccessToken', 'appSecretProof'],
      account: PAGE,
    });
    expect(facts(fb).url).not.toContain('access_token');
    expect(facebook.accountOf(facts(fb))).toBe(PAGE);
  });

  it('its own id proves that it is there', () => {
    const there = { ok: true, value: NO_ACCOUNT_FACTS };
    expect(readFacts(json(200, { id: PAGE }), fb)).toStrictEqual(there);
    expect(readFacts(json(200, { a: 1, id: PAGE, name: 'x' }), fb)).toStrictEqual(there);
  });

  it('another id, none or half a body is unclear', () => {
    for (const body of [{ id: PARENT }, { id: `${PAGE}_1` }, {}, { id: null }]) {
      expect(readFacts(json(200, body), fb)).toStrictEqual(UNCLEAR);
    }
    const whole = json(200, { id: PAGE });
    expect(readFacts({ ...whole, body: whole.body.slice(0, 6) }, fb)).toStrictEqual(UNCLEAR);
  });

  it.each<[number, object, 'unclear' | 'not_found' | 'refused' | 'sign_in', string]>([
    [500, {}, 'unclear', 'unknown'],
    [400, { code: 100, error_subcode: 33 }, 'not_found', 'gone_or_no_right'],
    [403, { code: 200 }, 'refused', 'no_right'],
    [401, { code: 190 }, 'sign_in', 'signed_out'],
    [400, { code: 190, error_subcode: 492 }, 'refused', 'role_missing'],
  ])('%i %o', (status, error, kind, code) => {
    expect(readFacts(json(status, { error }), fb)).toStrictEqual(failed(kind, code));
  });

  it('refuses a wrong externalId', () => {
    for (const externalId of ['', 'me', '3001_9001', '03001']) {
      expect(() => facts({ ...fb, externalId })).toThrow(TypeError);
    }
  });
});
