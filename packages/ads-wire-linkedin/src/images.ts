// Q41.1586: whether an uploaded picture is ready is asked with `imageState`, below.
// Q41.1020: a picture goes up in two requests. LinkedIn's answer to the first names the address of
// the second, and the second carries the access token. So an address is taken only when it is
// certainly LinkedIn's, by one rule for both operations.
import { parsing, unreadable } from './errors.ts';
import { bareId, identityUrn, idOf, urn } from './ids.ts';
import { isObject, readJson } from './json.ts';
import { filled } from './names.ts';
import { BEARER, MAX_ADDRESS, MAX_BODY, MAX_QUERY, restRequest } from './request.ts';
import { value } from './restli.ts';
import { isUrl } from './url.ts';
import type { WireOperation, WireOperations } from './wire.ts';

const ORIGIN = 'https://www.linkedin.com';
const FOLDER = '/dms-uploads/';
/** The most the gate sends when a request asks for more than `MAX_BODY`. */
const MAX_IMAGE = 6_291_456;

/**
 * Whether the token may go to this address. The text is checked, because `URL` hides a port 443,
 * dots, tabs and an empty user; and `URL` is asked too, because it decides where the request goes.
 */
function isUploadAddress(text: unknown): text is string {
  if (typeof text !== 'string' || !text.startsWith(ORIGIN + FOLDER)) return false;
  if (text.length > MAX_ADDRESS) return false;
  // Only visible ASCII; no fragment, no backslash, no sign of a credential placeholder.
  if (!/^[\x21-\x7e]+$/.test(text) || /[#\\]|\{\{/.test(text) || !isUrl(text)) return false;
  const url = new URL(text);
  const path = text.slice(ORIGIN.length).split('?', 1)[0] ?? '';
  return (
    url.origin === ORIGIN &&
    url.port === '' &&
    url.username === '' &&
    url.password === '' &&
    url.hash === '' &&
    url.search.length <= MAX_QUERY + 1 &&
    // The same path to every reader: no dots to resolve, and nothing encoded, such as a slash.
    url.pathname === path &&
    !path.includes('%')
  );
}

export const startImageUpload: NonNullable<WireOperations['startImageUpload']> = {
  effect: 'change',
  build: (ctx, { name }) =>
    restRequest({
      method: 'POST',
      path: ['images'],
      query: [['action', value('initializeUpload')]],
      body: {
        initializeUploadRequest: {
          owner: identityUrn(ctx),
          mediaLibraryMetadata: {
            associatedAccount: urn('sponsoredAccount', ctx.accountId),
            assetName: filled(name, 'An image needs a name'),
          },
        },
      },
    }),
  parse: parsing([200], (_ctx, _input, response) => {
    const json = readJson(response.body);
    const answer = json.ok && isObject(json.value) ? json.value.value : null;
    const { image, uploadUrl } = isObject(answer) ? answer : {};
    const id = idOf(image, 'image');
    if (id === null) return unreadable('The answer names no image');
    if (!isUploadAddress(uploadUrl)) {
      return unreadable('The address for the upload is not certainly one of LinkedIn');
    }
    return { ok: true, value: { id, uploadUrl } };
  }),
};

/**
 * The address of one picture. LinkedIn's page has it without a word before the id; its answers of
 * today have `sp/v2/`, and the name of a file, which ends in `-`, before the number. The door of the
 * server reads it by the same rule (`transport/accounts.ts`): another form names no image for either.
 */
const PICTURE =
  /^\/dms-uploads\/(?:sp\/(?:sync\/)?(?:v2\/)?)?([A-Z]\d[A-Za-z0-9_-]{8,98})\/[a-z][A-Za-z-]*(?:\/[A-Za-z0-9._]{8,16}-)?\/\d+$/;

const readUpload: WireOperations['uploadImage']['parse'] = parsing([201], (_ctx, input) => {
  const address = input.uploadUrl;
  const id = isUploadAddress(address) ? PICTURE.exec(new URL(address).pathname)?.[1] : undefined;
  return id === undefined
    ? unreadable('The address of the upload names no image')
    : { ok: true, value: { id } };
});

export const uploadImage: WireOperations['uploadImage'] = {
  effect: 'change',
  build: (_ctx, { bytes, mime, uploadUrl }) => {
    if (!isUploadAddress(uploadUrl)) {
      throw new TypeError('The address for the upload is not certainly one of LinkedIn');
    }
    if (mime !== 'image/jpeg' && mime !== 'image/png') {
      throw new TypeError('An image is a JPEG or a PNG');
    }
    if (!(bytes instanceof Uint8Array) || bytes.length === 0) {
      throw new TypeError('An image needs its bytes');
    }
    if (bytes.length > MAX_IMAGE) throw new TypeError(`The image is over ${MAX_IMAGE} bytes`);
    return {
      method: 'PUT',
      url: uploadUrl,
      headers: { Authorization: BEARER, 'Content-Type': mime },
      body: bytes,
      secrets: ['oauthAccessToken'],
      ...(bytes.length > MAX_BODY ? { maxRequestBytes: MAX_IMAGE } : {}),
    };
  },
  // No page shows the body of an error here, so none is read: the status alone gives the class.
  parse: (ctx, input, response) => readUpload(ctx, input, { ...response, body: new Uint8Array() }),
};

export const imageState: WireOperation<
  { imageId: string },
  { id: string; state: 'waiting' | 'ready' | 'failed' }
> = {
  effect: 'read',
  build: (_, { imageId }) =>
    restRequest({ method: 'GET', path: ['images', value(urn('image', imageId))] }),
  parse: parsing([200], (_ctx, { imageId }, { body }) => {
    const id = bareId('image', imageId);
    const json = readJson(body);
    if (!json.ok || !isObject(json.value)) return unreadable('The answer is not one JSON object');
    if (idOf(json.value.id, 'image') !== id) {
      return unreadable('The answer is about another image, or names none');
    }
    const { status } = json.value;
    if (typeof status !== 'string' || status === '') {
      return unreadable('The answer has no status that can be read');
    }
    // Only these two words end the wait: a word nobody knows is no picture to use, and no failure.
    const state =
      status === 'AVAILABLE' ? 'ready' : status === 'PROCESSING_FAILED' ? 'failed' : 'waiting';
    return { ok: true, value: { id, state } };
  }),
};
