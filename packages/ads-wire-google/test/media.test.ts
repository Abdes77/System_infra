// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { accountOf } from '../src/account-of.ts';
import { IMAGE_LIMITS, uploadImage } from '../src/media.ts';
import type { WireResponse } from '../src/wire.ts';
import { jsonBody, unknownNames } from './fields.ts';
import { CONTEXT, expectRequest, fixturesOf, responseOf } from './fixtures.ts';

type Input = Parameters<typeof uploadImage.build>[1];
const INPUT: Input = {
  name: 'House in spring',
  mime: 'image/png',
  bytes: new Uint8Array([1, 2, 3]),
  url: null,
  uploadUrl: null,
};
/** Bytes with every value from 0 to 255, in an order that repeats late. */
const bytes = (length: number): Uint8Array =>
  Uint8Array.from({ length }, (_, i) => (i * 31 + (i >> 8)) & 255);
const dataOf = (input: Input): string => {
  const body = jsonBody(uploadImage.build(CONTEXT, input)) as {
    operations: { create: { imageAsset: { data: string } } }[];
  };
  return body.operations[0]?.create.imageAsset.data ?? '';
};
const answered = (body: unknown, status = 200): WireResponse => ({
  status,
  headers: {},
  body: new TextEncoder().encode(JSON.stringify(body)),
});
const made = (resourceName: string) => ({ results: [{ resourceName }] });

describe('uploadImage', () => {
  const fixtures = fixturesOf('uploadImage');

  it('changes, and has fixtures of each sort', () => {
    expect(uploadImage.effect).toBe('change');
    expect(new Set(fixtures.map((f) => f.kind))).toEqual(new Set(['build', 'answer', 'error']));
  });

  it.each(fixtures.map((f) => [f.file, f] as const))('%s', (_file, f) => {
    const input = f.input as Input;
    const request = uploadImage.build(f.context, input);
    expect(unknownNames(request)).toEqual([]);
    expect(accountOf(request)).toBe(f.context.accountId);
    if (f.kind === 'build') expectRequest(request, f);
    else expect(uploadImage.parse(f.context, input, responseOf(f))).toEqual(f.answer);
  });

  it('builds the largest image in under a second, within the gate', () => {
    expect(IMAGE_LIMITS).toEqual({ maxBytes: 4_700_000 });
    const largest = bytes(4_700_000);
    const begin = performance.now();
    const request = uploadImage.build(CONTEXT, { ...INPUT, bytes: largest });
    const took = performance.now() - begin;
    expect(took).toBeLessThan(1_000);
    expect(request.maxRequestBytes).toBe(6_291_456);
    expect(new TextEncoder().encode(request.body as string).length).toBeLessThan(6_291_456);
    const data = dataOf({ ...INPUT, bytes: largest });
    expect(Buffer.from(data, 'base64').equals(largest)).toBe(true);
  });

  it('refuses one byte more, whatever comes back', () => {
    const input = { ...INPUT, bytes: bytes(4_700_001) };
    expect(jsonBody(uploadImage.build(CONTEXT, input))).toEqual({
      query: 'SELECT customer.id FROM customer LIMIT 1',
    });
    for (const response of [answered(made('customers/1234567890/assets/666')), answered({}, 500)]) {
      expect(uploadImage.parse(CONTEXT, input, response)).toMatchObject({
        ok: false,
        error: {
          class: 'invalid',
          code: 'image_too_large',
          field: 'bytes',
          outcome: 'not_applied',
        },
      });
    }
  });

  it.each([1, 2, 3, 255, 8_191, 8_192, 8_193, 16_385])('writes %i bytes as base64', (length) => {
    const image = bytes(length);
    expect(dataOf({ ...INPUT, bytes: image })).toBe(Buffer.from(image).toString('base64'));
  });

  it('takes only the bytes of the view, not those around them', () => {
    const view = bytes(100).subarray(10, 20);
    expect(dataOf({ ...INPUT, bytes: view })).toBe(Buffer.from(view).toString('base64'));
  });

  it.each([null, new Uint8Array(0), 'AQID' as unknown as Uint8Array])(
    'throws for bytes %j, also with an address beside them',
    (none) => {
      const input = { ...INPUT, bytes: none, url: 'https://example.com/house.png' };
      expect(() => uploadImage.build(CONTEXT, input)).toThrow(TypeError);
    },
  );

  it.each([
    ['nothing', {}],
    ['an empty result', { results: [{}] }],
    ['another account', made('customers/9876543210/assets/666')],
    ['another object', made('customers/1234567890/campaigns/666')],
    ['a link', made('customers/1234567890/assets/1~2')],
  ])('is unknown when the answer has %s', (_what, body) => {
    expect(uploadImage.parse(CONTEXT, INPUT, answered(body))).toMatchObject({
      ok: false,
      error: { class: 'unknown', outcome: 'unknown' },
    });
  });
});
