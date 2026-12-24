// Pictures and videos (Q41.720): an image goes up as bytes, a video by a link that Meta fetches.
import { isObject, part, readId } from './answers.ts';
import { member, readAnswer } from './errors.ts';
import { actPath, digits, getRequest, postRequest } from './request.ts';
import type { WireOperations } from './wire.ts';

type Mime = Parameters<WireOperations['uploadImage']['build']>[1]['mime'];

/** The most bytes the contract lets one request have: about 4.7 MB of image as base64. */
const MAX_BODY = 6_291_456;
const MAX_NAME = 100;
const TOO_BIG = `an image must fit a request of ${MAX_BODY} bytes`;

/** The endings a name may have; the first is added to a name without one. */
const ENDINGS: ReadonlyMap<Mime, readonly [string, ...string[]]> = new Map([
  ['image/jpeg', ['.jpg', '.jpeg']],
  ['image/png', ['.png']],
]);

/** What Meta calls an image by. Its pages show 32 hexadecimal digits but promise no form. */
export function imageHash(hash: unknown): string {
  if (typeof hash !== 'string' || !/^[\w-]+$/.test(hash)) throw new TypeError('hash is no hash');
  return hash;
}

/** A link as it will be sent: a name before the host (`@`) or a `\` makes it look like another one. */
export function webLink(link: string): string {
  const plain = /^https?:\/\/[^\s\p{Cc}\\@/?#]+(?:[/?#][^\s\p{Cc}\\]*)?$/u;
  // Not `URL.canParse`: Node 22 answers false for a link whose host has an `ü` once the call is optimised.
  if (typeof link !== 'string' || !plain.test(link) || URL.parse(link) === null) {
    throw new TypeError('a link must be a plain web address');
  }
  return link;
}

/** Meta wants a file name with an ending. */
function fileName(name: string, mime: Mime): string {
  const endings = ENDINGS.get(mime);
  if (!endings) throw new TypeError(`Meta takes no image of the kind ${mime}`);
  if (typeof name !== 'string' || name.trim() === '') throw new TypeError('an image needs a name');
  const lower = name.toLowerCase();
  const full = endings.some((ending) => lower.endsWith(ending)) ? name : `${name}${endings[0]}`;
  if (full.length > MAX_NAME) {
    throw new TypeError(`the name of an image has at most ${MAX_NAME} characters`);
  }
  return full;
}

/** In pieces: a whole image as the arguments of one call would overflow the stack. */
function base64(bytes: Uint8Array): string {
  // Divisible by 3, so that only the last piece can end with filling.
  const size = 24_576;
  const pieces: string[] = [];
  for (let at = 0; at < bytes.length; at += size) {
    pieces.push(btoa(String.fromCharCode(...bytes.subarray(at, at + size))));
  }
  return pieces.join('');
}

export const uploadImage: WireOperations['uploadImage'] = {
  effect: 'change',
  build: (ctx, { name, mime, bytes }) => {
    if (!bytes?.length) throw new TypeError('Meta takes an image only as bytes');
    // Before encoding: a huge image would need more text than the engine can hold.
    if (Math.ceil(bytes.length / 3) * 4 > MAX_BODY) throw new TypeError(TOO_BIG);
    const request = postRequest(
      `${actPath(ctx.accountId)}/adimages`,
      {},
      { name: fileName(name, mime), bytes: base64(bytes) },
      { maxRequestBytes: MAX_BODY },
    );
    if (new TextEncoder().encode(request.body as string).length > MAX_BODY) {
      throw new TypeError(TOO_BIG);
    }
    return request;
  },
  parse: (_ctx, _input, response) =>
    readAnswer(response, (json) => {
      const images = member(json, 'images');
      // One member under a key that Meta does not explain.
      const found = isObject(images) ? Object.values(images) : [];
      if (found.length > 1) throw new Error('images holds more than one');
      return { id: imageHash(member(found[0], 'hash')) };
    }),
};

export const uploadVideo: NonNullable<WireOperations['uploadVideo']> = {
  effect: 'change',
  build: (ctx, { name, url }) =>
    postRequest(`${actPath(ctx.accountId)}/advideos`, {}, { file_url: webLink(url), name }),
  parse: (_ctx, _input, response) =>
    readAnswer(response, (json) => {
      // Meta's page lists both and does not say when which one comes.
      const isOther = part(json, 'id') === undefined && part(json, 'video_id') !== undefined;
      return { id: readId(json, isOther ? 'video_id' : 'id') };
    }),
};

export const videoState: NonNullable<WireOperations['videoState']> = {
  effect: 'read',
  build: (_ctx, { id }) => getRequest(`/${digits(id)}`, { fields: 'status' }),
  parse: (_ctx, _input, response) =>
    readAnswer(response, (json) => {
      // Without any state it is an error: as `running` it would be waited for without end.
      const state = member(member(json, 'status'), 'video_status');
      if (state === 'ready') return { state: 'ready' };
      return { state: state === 'error' || state === 'expired' ? 'failed' : 'running' };
    }),
};
