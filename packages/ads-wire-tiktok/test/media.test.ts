// @vitest-environment node
// Pictures and videos (Q41.916) beyond the fixtures: what is refused, that TikTok changes nothing,
// and which answers prove nothing.
import { describe, expect, it } from 'vitest';
import { uploadImage, uploadVideo, videoState } from '../src/media.ts';
import type { WireContext, WireResponse } from '../src/wire.ts';
import { expectRefusal } from './refusal.ts';
import { bytesOf } from './support.ts';

const ctx: WireContext = {
  accountId: '7000000000000000001',
  managerId: null,
  currency: 'USD',
  currencyDigits: 2,
  timeZone: 'America/New_York',
  identityId: null,
  now: '2027-01-05T15:00:00.000Z',
};
const image = {
  name: 'mk1-cover.png',
  mime: 'image/png' as const,
  bytes: null,
  url: 'https://media.example.com/cover.png',
  uploadUrl: null,
};
const video = { name: 'mk1.mp4', url: 'https://media.example.com/mk1.mp4' };
const answer = (data: unknown, code = 0): WireResponse => ({
  status: 200,
  headers: {},
  body: bytesOf(JSON.stringify({ code, message: 'OK', data })),
});
const lacks = (field: string) => ({
  ok: false,
  error: { class: 'unknown', code: 'answer_incomplete', field, outcome: 'unknown' },
});
type Input = Record<string, unknown>;
const buildImage = (changes: Input = {}, context = ctx) =>
  uploadImage.build(context, { ...image, ...changes } as typeof image);
const buildVideo = (changes: Input = {}, context = ctx) =>
  uploadVideo.build(context, { ...video, ...changes } as typeof video);

describe('uploadImage and uploadVideo', () => {
  const both = [
    ['uploadImage', buildImage],
    ['uploadVideo', buildVideo],
  ] as const;

  it.each(both)(
    '%s takes a file name of 1 to 100 characters and never cuts one',
    (_name, build) => {
      const longest = 'x'.repeat(100);
      expect(JSON.parse(build({ name: longest }).body as string).file_name).toBe(longest);
      expectRefusal(() => build({ name: `${longest}x` }), 'too_long', 'name');
      // TikTok would invent one.
      for (const name of ['', '  ', undefined]) {
        expectRefusal(() => build({ name }), 'text_not_supported', 'name');
      }
    },
  );

  it.each(both)('%s needs a link that can be fetched, and the account', (_name, build) => {
    const links = [
      null,
      undefined,
      '',
      'cover.png',
      'ftp://example.com/a',
      'https://a.example/a b',
    ];
    for (const url of links) expectRefusal(() => build({ url }), 'not_supported', 'url');
    const other = { ...ctx, accountId: 'act_1' };
    expectRefusal(() => build({}, other), 'id_invalid', 'accountId');
  });

  it('refuses bytes or an address to send them to without a link', () => {
    const bytes = new Uint8Array([1, 2, 3]);
    const uploadUrl = 'https://upload.example.com/1';
    for (const given of [{ bytes }, { uploadUrl }, { bytes, uploadUrl }]) {
      expectRefusal(() => buildImage({ ...given, url: null }), 'not_supported', 'url');
      // The link is the same picture, and all that is sent.
      expect(buildImage(given)).toEqual(buildImage());
    }
  });

  it('refuses a picture that is neither JPEG nor PNG', () => {
    expect(buildImage({ mime: 'image/jpeg' })).toEqual(buildImage());
    for (const mime of ['image/webp', undefined]) {
      expectRefusal(() => buildImage({ mime }), 'not_supported', 'mime');
    }
  });

  it('never lets TikTok change a video', () => {
    expect(JSON.parse(buildVideo().body as string)).toMatchObject({
      flaw_detect: false,
      auto_fix_enabled: false,
    });
  });

  it('a taken name is a conflict and did nothing', () => {
    const taken = {
      ok: false,
      error: { class: 'conflict', code: '40911', outcome: 'not_applied' },
    };
    expect(uploadImage.parse(ctx, image, answer({}, 40911))).toMatchObject(taken);
    expect(uploadVideo.parse(ctx, video, answer([], 40911))).toMatchObject(taken);
  });

  it('is unknown without the id', () => {
    for (const id of [undefined, null, '', ' ', 7, ['x']]) {
      const pictures = uploadImage.parse(ctx, image, answer({ image_id: id }));
      expect(pictures).toMatchObject(lacks('image_id'));
      const videos = uploadVideo.parse(ctx, video, answer([{ video_id: id }]));
      expect(videos).toMatchObject(lacks('video_id'));
    }
    expect(uploadImage.parse(ctx, image, answer(null))).toMatchObject(lacks('image_id'));
  });

  it('reads the video from a list with one entry only', () => {
    const row = { video_id: 'v0a1' };
    expect(uploadVideo.parse(ctx, video, answer([row]))).toEqual({
      ok: true,
      value: { id: 'v0a1' },
    });
    for (const data of [[], [row, { video_id: 'v0a2' }], row, null, 'v0a1']) {
      expect(uploadVideo.parse(ctx, video, answer(data))).toMatchObject(lacks('video_id'));
    }
  });
});

describe('videoState', () => {
  const state = (list: unknown) => videoState.parse(ctx, { id: 'v0a1' }, answer({ list }));
  const row = (changes: object) => ({ video_id: 'v0a1', width: 720, ...changes });

  it.each([
    ['ready', [row({ displayable: true })]],
    ['ready', [{ video_id: 'v0a2', displayable: false }, row({ displayable: true })]],
    ['failed', [row({ displayable: false })]],
    // Not said, or said of another video.
    ['running', [row({})]],
    ['running', [row({ displayable: null })]],
    ['running', [row({ displayable: 'true' })]],
    ['running', []],
    ['running', null],
    ['running', [{ video_id: 'v0a2', displayable: true }]],
    ['running', [{ displayable: true }]],
  ])('is %s for %j', (expected, list) => {
    expect(state(list)).toEqual({ ok: true, value: { state: expected } });
  });

  it('is an error, not a state, when the answer holds no list', () => {
    for (const list of [undefined, {}, 'x']) expect(state(list)).toMatchObject(lacks('list'));
  });

  it('needs an id', () => {
    for (const id of ['', ' ', 'a b', undefined]) {
      expectRefusal(() => videoState.build(ctx, { id: id as string }), 'id_invalid', 'id');
    }
    const other = { ...ctx, accountId: '' };
    expectRefusal(() => videoState.build(other, { id: 'v0a1' }), 'id_invalid', 'accountId');
  });
});
