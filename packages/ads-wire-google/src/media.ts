// Images (Q41.615). Google takes the bytes themselves, in base64, and keeps the same image once: a
// repeated upload gives the asset that is there. The side ratio is checked when the image is used.
import { madeIn } from './create/links.ts';
import { digits } from './ids.ts';
import { operation } from './operation.ts';
import { type JsonObject, listAt } from './read.ts';
import { refusal } from './refuse.ts';
import { adsPost, IMAGE_BODY_BYTES } from './request.ts';
import type { WireOperations } from './wire.ts';

/** In base64 this is 6,266,668 bytes, just under what the gate takes. */
export const IMAGE_LIMITS = { maxBytes: 4_700_000 } as const;

/** Bytes turned into text at once: few enough for the arguments of one call. */
const CHUNK = 8_192;

function base64(bytes: Uint8Array): string {
  const parts: string[] = [];
  for (let at = 0; at < bytes.length; at += CHUNK) {
    parts.push(String.fromCharCode(...bytes.subarray(at, at + CHUNK)));
  }
  return btoa(parts.join(''));
}

function bytesOf(bytes: Uint8Array | null): Uint8Array {
  if (!(bytes instanceof Uint8Array) || bytes.length === 0) {
    throw new TypeError('bytes is empty: Google takes an image by its bytes only');
  }
  return bytes;
}

export const uploadImage: WireOperations['uploadImage'] = operation({
  effect: 'change',
  check(_ctx, { bytes }) {
    bytesOf(bytes);
  },
  refuse(_ctx, { bytes }) {
    if (bytesOf(bytes).length <= IMAGE_LIMITS.maxBytes) return null;
    return refusal('image_too_large', 'bytes', 'An image has at most 4,700,000 bytes.');
  },
  build(ctx, { name, bytes }) {
    const create = { name, imageAsset: { data: base64(bytesOf(bytes)) } };
    return adsPost(
      ctx,
      '/assets:mutate',
      { operations: [{ create }] },
      { maxRequestBytes: IMAGE_BODY_BYTES },
    );
  },
  read(ctx, _input, json) {
    const [first] = listAt(json, 'results');
    return { ok: true, value: { id: digits(madeIn(ctx, first as JsonObject, 'assets'), 'asset') } };
  },
});
