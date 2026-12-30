// @vitest-environment node
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { overTwice, type Room, WorkCounter, WorkLimitError } from '../../../tools/test/work.ts';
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

// The work is counted (`tools/test/work.ts`), not timed: beside other work on the machine a second
// says nothing of the build. The name keeps the second, which the build is far from at any time.
describe('uploadImage', () => {
  /** The counts of the largest image in millions; each has room for less than twice as much. */
  const TODAY: Room = { code: 0.0474, matching: 0.0001, builtIn: 9.4, memory: 377 };
  const MOST_STEPS = 100_000_000;
  const counter = new WorkCounter();
  let counted: typeof uploadImage;
  let largest: Uint8Array;
  beforeAll(async () => {
    largest = bytes(4_700_000);
    counter.start();
    vi.resetModules();
    ({ uploadImage: counted } = await import('../src/media.ts'));
  });
  afterAll(() => counter.stop());

  /** The counts of the build, or of the build and `more` beside it. */
  const workOf = (more: () => void = () => {}) => {
    const input = { ...INPUT, bytes: largest };
    const run = (upload: typeof uploadImage) => () => {
      more();
      return upload.build(CONTEXT, input);
    };
    return counter.countLarge(run(counted), run(uploadImage), MOST_STEPS);
  };
  const CHUNK = 8_192;
  const chunks = () =>
    Array.from({ length: Math.ceil(largest.length / CHUNK) }, (_, i) =>
      String.fromCharCode(...largest.subarray(i * CHUNK, (i + 1) * CHUNK)),
    );

  it('builds the largest image in under a second, within the gate', () => {
    expect(IMAGE_LIMITS).toEqual({ maxBytes: 4_700_000 });
    const { result: request, ...work } = workOf();
    process.stdout.write(`work, largest image: ${JSON.stringify(work)}\n`);
    expect(overTwice(work, TODAY)).toEqual({});
    expect(request.maxRequestBytes).toBe(6_291_456);
    expect(new TextEncoder().encode(request.body as string).length).toBeLessThan(6_291_456);
    const data = dataOf({ ...INPUT, bytes: largest });
    expect(Buffer.from(data, 'base64').equals(largest)).toBe(true);
  }, 60_000);

  it('the count finds a build that goes byte by byte, or again over what it has', () => {
    const byByte = workOf(() => {
      const parts: string[] = [];
      for (const byte of largest) parts.push(String.fromCharCode(byte));
      parts.join('');
    });
    expect(overTwice(byByte, TODAY)).toMatchObject({ builtIn: expect.any(Number) });
    const again = () => {
      let text = '';
      for (const chunk of chunks()) text = [text, chunk].join('');
    };
    expect(() => workOf(again)).toThrow(WorkLimitError);
  }, 60_000);
});
