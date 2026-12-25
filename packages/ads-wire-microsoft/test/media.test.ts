// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { accountOf } from '../src/account-of.ts';
import { IMAGE_LIMITS, MEDIA_NOTES, uploadImage } from '../src/media.ts';
import { BASE_CONTEXT, refusalProblems, runFixtures } from './fixtures.ts';

runFixtures('uploadImage', uploadImage, accountOf);

type Input = Parameters<typeof uploadImage.build>[1];
const INPUT: Input = {
  name: 'van',
  mime: 'image/png',
  bytes: Uint8Array.of(0, 127, 128, 255),
  url: null,
  uploadUrl: null,
};
const build = (change: Partial<Input> = {}) =>
  uploadImage.build(BASE_CONTEXT, { ...INPUT, ...change });

it('names the limits', () => {
  expect(IMAGE_LIMITS).toEqual({
    maxBytes: 76800,
    minWidth: 40,
    minHeight: 20,
    maxWidth: 2592,
    maxHeight: 2048,
  });
});

describe('the bytes', () => {
  it.each([1, 2, 3, 4, 255, 256, 1000])('%i of them come back out of the base64', (length) => {
    const bytes = Uint8Array.from({ length }, (_, i) => (i * 7) % 256);
    const [{ Data }] = JSON.parse(String(build({ bytes }).body)).Media;
    expect(Uint8Array.from(Buffer.from(Data, 'base64'))).toEqual(bytes);
    expect(Data).toBe(Buffer.from(bytes).toString('base64'));
  });

  it('are taken from a view, not from the memory behind it', () => {
    const bytes = Uint8Array.of(9, 9, 1, 2, 3, 9).subarray(2, 5);
    expect(JSON.parse(String(build({ bytes }).body)).Media[0].Data).toBe('AQID');
  });

  it('at the limit fit the normal size of a request', () => {
    const request = build({ bytes: new Uint8Array(IMAGE_LIMITS.maxBytes) });
    expect(request).not.toHaveProperty('maxRequestBytes');
    expect(String(request.body).length).toBeLessThan(262144);
  });

  it('are refused when there are none or too many', () => {
    for (const bytes of [null, new Uint8Array(0)]) {
      expect(
        refusalProblems({ code: 'missing_field', field: 'bytes' }, () => build({ bytes })),
      ).toEqual([]);
    }
    const bytes = new Uint8Array(IMAGE_LIMITS.maxBytes + 1);
    expect(refusalProblems({ code: 'too_large', field: 'bytes' }, () => build({ bytes }))).toEqual(
      [],
    );
  });
});

it('every member of the input is sent or named in the note', () => {
  const changes: Record<keyof Input, Partial<Input>> = {
    name: { name: 'truck' },
    mime: { mime: 'image/jpeg' },
    bytes: { bytes: Uint8Array.of(1) },
    url: { url: 'https://www.example.com/van.png' },
    uploadUrl: { uploadUrl: 'https://www.example.com/upload' },
  };
  const sent = Object.entries(changes)
    .filter(([, change]) => build(change).body !== build().body)
    .map(([name]) => name);
  expect(sent).toEqual(['name', 'bytes']);
  expect(MEDIA_NOTES.uploadImage?.note).toContain('Not sent here: mime (');
  expect(MEDIA_NOTES.uploadImage?.note).toContain('; url, uploadUrl (');
});

it('an id beside an error leaves the outcome open', () => {
  const fault = { MediaIds: ['9000000602'], OperationErrors: [{ Code: 4003, Message: 'No.' }] };
  const body = new TextEncoder().encode(JSON.stringify(fault));
  const result = uploadImage.parse(BASE_CONTEXT, INPUT, { status: 400, headers: {}, body });
  expect(result).toMatchObject({ ok: false, error: { code: '4003', outcome: 'unknown' } });
});
