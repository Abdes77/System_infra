// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { metaAds } from '../src/dsa.ts';
import { errorOf, expectSturdy, goodOf, respond, unreadable } from './answer.ts';
import { defaultContext as ctx } from './conformance/context.ts';
import { bodyOf } from './create-inputs.ts';

const { readDsaDefaults, setDsaDefaults } = metaAds;
const names = { payor: 'Example Ads Ltd', beneficiary: 'Example Plumbing' };
const read = (body: unknown) => readDsaDefaults.parse(ctx, {}, respond(body));
const send = (more: object = {}) => setDsaDefaults.build(ctx, { ...names, ...more });

describe('readDsaDefaults', () => {
  it('dsa-read: asks for the two fields of the account', () => {
    const url = new URL(readDsaDefaults.build(ctx, {}).url);
    expect(url.pathname).toBe('/v27.0/act_1001');
    expect(url.searchParams.get('fields')).toBe('default_dsa_payor,default_dsa_beneficiary');
  });

  it.each([
    ['an empty object', {}],
    ['an empty list', []],
    ['null', null],
    ['true', true],
    ['a text', '"act_1001"'],
    ['nothing at all', ''],
    ['a success alone', { success: true }],
    ['an empty list of data', { data: [] }],
    ['the account in a list', [{ id: 'act_1001' }]],
    ['the account under data', { data: { id: 'act_1001' } }],
    ['another account', { id: 'act_1002' }],
    ['the id without act_', { id: '1001' }],
    ['the id as a number', { id: 1001 }],
    ['account_id only', { account_id: '1001' }],
    ['a null payor', { id: 'act_1001', default_dsa_payor: null }],
    ['a numbered beneficiary', { id: 'act_1001', default_dsa_beneficiary: 7 }],
    ['a listed payor', { id: 'act_1001', default_dsa_payor: ['a'] }],
  ])('dsa-read: %s is an error of class unknown, never two missing names', (_what, body) => {
    expect(errorOf(read(body)).class).toBe('unknown');
  });

  it('dsa-read: an error beside the id is that error', () => {
    expect(errorOf(read({ id: 'act_1001', error: { code: 1 } })).code).toBe('1');
  });

  it('dsa-read: a name reads as text without control characters', () => {
    const value = goodOf(read({ id: 'act_1001', default_dsa_payor: 'a\nb' }));
    expect(value).toEqual({ payor: 'a b', beneficiary: null });
    const broken = respond({ id: 'act_1001' }, 500);
    expect(errorOf(readDsaDefaults.parse(ctx, {}, broken)).class).toBe('transient');
    expect(errorOf(read({ id: 'act_9' }))).toMatchObject(unreadable);
  });

  it('dsa-read: 5,000 broken answers', () => {
    const samples = [{ id: 'act_1001', default_dsa_payor: 'a', default_dsa_beneficiary: 'b' }];
    expectSturdy(readDsaDefaults, {}, samples);
  });
});

describe('setDsaDefaults', () => {
  it('dsa-set: both names are always sent, as given', () => {
    const request = send({ payor: ' Example ' });
    expect(new URL(request.url).pathname).toBe('/v27.0/act_1001');
    expect(bodyOf(request)).toEqual({
      default_dsa_payor: ' Example ',
      default_dsa_beneficiary: 'Example Plumbing',
    });
  });

  it.each([
    ['empty', ''],
    ['only spaces', '   '],
    ['only other blanks', '\u00a0\u3000'],
    ['513 characters', 'a'.repeat(513)],
    ['a line break', 'a\nb'],
    ['a NUL', 'a\u0000'],
    ['a control character of the upper range', 'a\u0085'],
    ['half a character', 'a\ud83d'],
    ['absent', undefined],
    ['null', null],
    ['a number', 7],
  ])('dsa-set: a name that is %s throws, as payor and as beneficiary', (_what, bad) => {
    expect(() => send({ payor: bad })).toThrow(TypeError);
    expect(() => send({ beneficiary: bad })).toThrow(TypeError);
  });

  it('dsa-set: 512 characters pass', () => {
    const long = 'a'.repeat(512);
    expect(bodyOf(send({ payor: long, beneficiary: long })).default_dsa_payor).toBe(long);
  });

  it('dsa-set: 5,000 broken answers', () => {
    expectSturdy(setDsaDefaults, names, [{ success: true }]);
  });
});
