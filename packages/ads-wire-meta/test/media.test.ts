// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { uploadImage, uploadVideo, videoState } from '../src/media.ts';
import { errorOf, expectSturdy, goodOf, respond, unreadable } from './answer.ts';
import { defaultContext as ctx } from './conformance/context.ts';
import { bodyOf } from './create-inputs.ts';

const LIMIT = 6_291_456;
const HASH = '0a1b2c3d4e5f60718293a4b5c6d7e8f9';

type ImageInput = Parameters<typeof uploadImage.build>[1];
const imageInput = (more: object = {}): ImageInput => ({
  name: 'spring.jpg',
  mime: 'image/jpeg',
  bytes: Uint8Array.of(255, 216, 255),
  url: null,
  uploadUrl: null,
  ...more,
});
const build = (more: object = {}) => uploadImage.build(ctx, imageInput(more));
/** Bytes of every value, in an order that does not repeat with the pieces of the encoding. */
const picture = (length: number) => Uint8Array.from({ length }, (_, i) => (i * 7 + (i >> 8)) & 255);

describe('uploadImage', () => {
  it('media-limit: a body over 6,291,456 bytes throws, one just under passes', () => {
    // `{"name":"spring.jpg","bytes":""}` has 32 bytes; three bytes become four characters.
    const fits = ((LIMIT - 32) / 4) * 3;
    const request = build({ bytes: picture(fits) });
    expect(request.maxRequestBytes).toBe(LIMIT);
    expect(Buffer.byteLength(request.body as string)).toBe(LIMIT);
    expect(() => build({ bytes: picture(fits + 1) })).toThrow(TypeError);
    expect(() => build({ bytes: picture(fits), name: 'spring2.jpg' })).toThrow(TypeError);
    // The same number of characters, but one of them has two bytes.
    expect(() => build({ bytes: picture(fits), name: 'sprinü.jpg' })).toThrow(TypeError);
    expect(() => build({ bytes: new Uint8Array(20_000_000) })).toThrow(TypeError);
  });

  it('media-limit: a small image sets maxRequestBytes too', () => {
    expect(build().maxRequestBytes).toBe(LIMIT);
  });

  it.each([
    ['null', null],
    ['absent', undefined],
    ['empty', new Uint8Array()],
  ])('media-limit: bytes that are %s throw, a link beside them or not', (_, bytes) => {
    expect(() => build({ bytes })).toThrow(TypeError);
    expect(() => build({ bytes, url: 'https://example.com/a.jpg' })).toThrow(TypeError);
  });

  it('media: a picture of 4.7 MB comes out of the base64 byte for byte', () => {
    const bytes = picture(4_700_000);
    const sent = Buffer.from(bodyOf(build({ bytes })).bytes, 'base64');
    expect(sent.equals(bytes)).toBe(true);
  });

  it.each([1, 2, 3, 24_575, 24_576, 24_577, 49_153])(
    'media: %i bytes give the same text as Node, a part of a buffer too',
    (length) => {
      const bytes = picture(length + 5).subarray(5);
      expect(bodyOf(build({ bytes })).bytes).toBe(Buffer.from(bytes).toString('base64'));
    },
  );

  it.each([
    ['Spring', 'image/jpeg', 'Spring.jpg'],
    ['Spring.JPG', 'image/jpeg', 'Spring.JPG'],
    ['spring.jpeg', 'image/jpeg', 'spring.jpeg'],
    ['spring.png', 'image/jpeg', 'spring.png.jpg'],
    ['v1.2', 'image/png', 'v1.2.png'],
  ])('media: the name %s of %s goes out as %s', (name, mime, sent) => {
    expect(bodyOf(build({ name, mime })).name).toBe(sent);
  });

  it.each([
    ['another kind', { mime: 'image/gif' }],
    ['no name', { name: ' ' }],
    ['a name over 100 characters', { name: 'a'.repeat(97) }],
  ])('media: %s throws', (_, more) => {
    expect(() => build(more)).toThrow(TypeError);
  });

  it('media-hash: the hash is the id, whatever key Meta uses', () => {
    for (const key of ['spring.jpg', 'bytes', 'hash', '0', '']) {
      const answer = respond({ images: { [key]: { hash: HASH, name: 'x', width: 1 } } });
      expect(goodOf(uploadImage.parse(ctx, imageInput(), answer))).toEqual({ id: HASH });
    }
  });

  it('media-hash: without a hash the answer is unknown', () => {
    for (const body of [
      ...[{}, [], '', { success: true }, { hash: HASH }, { id: '1' }],
      ...[{ images: {} }, { images: null }, { images: [{ hash: HASH }] }, { images: HASH }],
      ...[{ a: {} }, { a: null }, { a: { hash: null } }, { a: { hash: '' } }].map((images) => ({
        images,
      })),
      ...[{ a: { hash: 7 } }, { a: { hash: 'a b' } }].map((images) => ({ images })),
      { images: { a: { hash: HASH }, b: { hash: `${HASH}0` } } },
    ]) {
      const answer = uploadImage.parse(ctx, imageInput(), respond(body));
      expect(errorOf(answer)).toMatchObject(unreadable);
    }
    expectSturdy(uploadImage, imageInput(), [{ images: { a: { hash: HASH, width: 1 } } }]);
  });
});

describe('uploadVideo', () => {
  const input = { name: 'Spring', url: 'https://example.com/v.mp4?key=a%2Bb&v=1' };

  it('ad-no-id: a video is read by id, else video_id; with neither it is unknown', () => {
    const parse = (body: unknown) => uploadVideo.parse(ctx, input, respond(body));
    expect(goodOf(parse({ id: '8001', video_id: '8002' }))).toEqual({ id: '8001' });
    expect(goodOf(parse({ id: null, video_id: '8002' }))).toEqual({ id: '8002' });
    for (const body of [{}, { success: true }, { id: null }, { id: '' }, { video_id: 'x' }, []]) {
      expect(errorOf(parse(body))).toMatchObject(unreadable);
    }
    expectSturdy(uploadVideo, input, [{ id: '8001' }, { video_id: '8001', success: true }]);
  });

  it('media: a signed link over 1,000 characters goes out unchanged', () => {
    // Links that storage signs for a short time are often this long; the limit is the ad's alone.
    const url = `https://example.com/v.mp4?token=${'a'.repeat(1_500)}`;
    expect(bodyOf(uploadVideo.build(ctx, { name: 'Spring', url }))).toEqual({
      file_url: url,
      name: 'Spring',
    });
  });

  it('media: a scheme in capitals passes and the link goes out as written', () => {
    const url = 'HTTPS://EXAMPLE.com/v.mp4';
    expect(bodyOf(uploadVideo.build(ctx, { name: 'Spring', url }))).toMatchObject({
      file_url: url,
    });
  });

  it('media: a video whose link is no web address throws', () => {
    for (const url of ['', 'spring.mp4', 'ftp://example.com/v.mp4', 'https://a b', undefined]) {
      expect(() => uploadVideo.build(ctx, { name: 'Spring', url: url as string })).toThrow(
        TypeError,
      );
    }
  });
});

describe('videoState', () => {
  const input = { id: '8001' };
  const parse = (body: unknown) => videoState.parse(ctx, input, respond(body));
  const said = (video_status: unknown) => ({ status: { video_status }, id: '8001' });

  it.each([
    ['ready', 'ready'],
    ['error', 'failed'],
    ['expired', 'failed'],
    ['processing', 'running'],
    ['uploading', 'running'],
    ['a new word', 'running'],
    ['READY', 'running'],
  ])('video-state: %s is %s', (word, state) => {
    expect(goodOf(parse(said(word)))).toEqual({ state });
  });

  it('video-state: an answer without any state is an error, not a video to wait for', () => {
    for (const body of [{ id: '8001' }, { status: {} }, { status: null }, said(null), []]) {
      expect(errorOf(parse(body))).toMatchObject(unreadable);
    }
    expectSturdy(videoState, input, [said('processing')]);
  });

  it('video-state: an id that is none throws', () => {
    expect(() => videoState.build(ctx, { id: '8001/ads' })).toThrow(TypeError);
  });
});
