// Pictures for the account's library. A search ad has none, so nothing in this package uses the id.
import { createdId } from './create.ts';
import type { WireNote } from './note.ts';
import { campaignRequest, idText, refuse } from './request.ts';
import type { WireOperations } from './wire.ts';

/** `maxBytes` is 102,400 characters of base64; another page of Microsoft's says 5 MB. */
export const IMAGE_LIMITS = Object.freeze({
  maxBytes: 76_800,
  minWidth: 40,
  minHeight: 20,
  maxWidth: 2592,
  maxHeight: 2048,
} as const);

export const base64 = (bytes: Uint8Array) =>
  btoa(Array.from(bytes, (byte) => String.fromCharCode(byte)).join(''));

export const uploadImage: WireOperations['uploadImage'] = {
  effect: 'change',
  build(ctx, { name, bytes }) {
    if (bytes === null || bytes.length === 0) {
      return refuse('missing_field', 'bytes', 'Microsoft takes the picture itself, no address.');
    }
    if (bytes.length > IMAGE_LIMITS.maxBytes) {
      refuse('too_large', 'bytes', 'Microsoft takes at most 76,800 bytes.');
    }
    return campaignRequest(ctx, 'POST', 'Media', {
      AccountId: idText(ctx.accountId, 'accountId'),
      Media: [{ Type: 'Image', MediaType: 'GenericImage', Text: name, Data: base64(bytes) }],
    });
  },
  parse: (_ctx, _input, response) => createdId(response, 'MediaIds'),
};

export const MEDIA_NOTES: Record<string, WireNote> = {
  uploadImage: {
    page: 'https://learn.microsoft.com/en-us/advertising/campaign-management-service/addmedia?view=bingads-13',
    read: '2026-12-22',
    confirmed: false,
    note:
      'Puts one picture into the library of the account; name becomes its alternative text. Not sent ' +
      'here: mime (Microsoft reads it from the bytes); url, uploadUrl (Microsoft takes bytes only). ' +
      'Refused: no bytes, or more than 76,800. Width and height are not looked at: the caller keeps ' +
      'IMAGE_LIMITS. Open: one page allows 102,400 characters of base64, which are 76,800 bytes, another ' +
      '5 MB; the smaller holds under both. The answer has no list of partial errors: a refusal is a ' +
      'fault. A picture has no marker, and nothing here finds it again: after the outcome unknown it may ' +
      'be there, and a repeat may leave a second one, which no ad shows.',
  },
};
