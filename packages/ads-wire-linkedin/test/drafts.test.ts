// @vitest-environment node
// Q41.1586: what the fixtures of `deleteDraft` do not show.
import { describe, expect, it } from 'vitest';
import { linkedinAds, wire } from '../src/index.ts';
import { BASE_CONTEXT } from './fixtures.ts';

const { deleteDraft } = linkedinAds;
type Input = Parameters<typeof deleteDraft.build>[1];
const KINDS = ['campaign', 'ad_group', 'ad'] as const;
const build = (kind: unknown, id: unknown) =>
  deleteDraft.build(BASE_CONTEXT, { kind, id } as Input);
const answer = (status: number) => ({
  status,
  headers: {},
  body: new Uint8Array(),
});

describe('deleteDraft', () => {
  it('sends DELETE without a body, and the header for an ad alone', () => {
    for (const kind of KINDS) {
      const request = build(kind, '5');
      expect(request.method).toBe('DELETE');
      expect(request.body).toBeUndefined();
      expect(request.headers['X-RestLi-Method']).toBe(kind === 'ad' ? 'DELETE' : undefined);
      // The account is that of the context, so the server can check it.
      expect(wire.accountOf(request)).toBe(BASE_CONTEXT.accountId);
    }
  });

  it.each(['keyword', 'account', 'constructor', '', undefined])('refuses the kind %s', (kind) => {
    expect(() => build(kind, '5')).toThrow(TypeError);
  });

  it.each(['', '..', '1,2', 'List(1,2)', 'urn:li:sponsoredCreative:5', null, undefined])(
    'refuses the id %s, so nothing but one object is ever named',
    (id) => {
      for (const kind of KINDS) expect(() => build(kind, id)).toThrow(TypeError);
    },
  );

  it('gives the id at 204 alone', () => {
    const input = { kind: 'ad', id: '5' } as const;
    for (let status = 100; status < 600; status += 1) {
      const parsed = deleteDraft.parse(BASE_CONTEXT, input, answer(status));
      if (status === 204) expect(parsed).toStrictEqual({ ok: true, value: { id: '5' } });
      else expect(parsed.ok, `${status}`).toBe(false);
    }
  });
});
