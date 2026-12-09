// Sealing for the device copy (docs/design/part-13.md 2.3, 4.1): AES-GCM through Web Crypto with
// a key the page holds only in memory (`device.open` hands it out; it is imported not
// extractable). A sealed value is JSON, a random 12-byte IV, the 128-bit tag at the end of the
// data, and additional data that binds it to its place: the index to `erp-device-index-v1` (so
// the server's `openIndex` opens it), an entry to `erp-device-entry-v1|<profile>|<handle>`.
import type { Sealed } from './format.ts';

/** The additional data of an entry when no other context is given. */
export const DEVICE_ENTRY_AAD = 'erp-device-entry-v1';

const KEY_BYTES = 32;
const IV_BYTES = 12;
const TAG_BYTES = 16;
const BASE64URL = /^[A-Za-z0-9_-]*$/;

/** Unpadded base64url text of `bytes`. */
export function toBase64url(bytes: Uint8Array): string {
  let text = '';
  for (const byte of bytes) text += String.fromCharCode(byte);
  return btoa(text).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

/** The bytes of unpadded, canonical base64url text, or `null` when it is not exactly that. */
export function fromBase64url(text: unknown): Uint8Array<ArrayBuffer> | null {
  if (typeof text !== 'string' || !BASE64URL.test(text) || text.length % 4 === 1) return null;
  let binary: string;
  try {
    binary = atob(text.replace(/-/g, '+').replace(/_/g, '/'));
  } catch {
    return null;
  }
  const bytes = new Uint8Array(binary.length);
  for (let n = 0; n < binary.length; n++) bytes[n] = binary.charCodeAt(n);
  return toBase64url(bytes) === text ? bytes : null;
}

/** The device key handed out by `device.open` (base64url, 32 bytes), for AES-GCM only. */
export async function importDeviceKey(raw: string): Promise<CryptoKey> {
  const bytes = fromBase64url(raw);
  if (!bytes || bytes.length !== KEY_BYTES) {
    throw new Error('importDeviceKey: the key is not 32 bytes of base64url text.');
  }
  return crypto.subtle.importKey('raw', bytes, { name: 'AES-GCM' }, false, ['encrypt', 'decrypt']);
}

/** `value` as JSON, sealed with `key` and bound to `context`. */
export async function seal(
  key: CryptoKey,
  value: unknown,
  context: string = DEVICE_ENTRY_AAD,
): Promise<Sealed> {
  const json = JSON.stringify(value);
  if (json === undefined) throw new TypeError('seal: the value has no JSON form.');
  const iv = crypto.getRandomValues(new Uint8Array(IV_BYTES));
  const data = await crypto.subtle.encrypt(
    { name: 'AES-GCM', iv, additionalData: new TextEncoder().encode(context), tagLength: 128 },
    key,
    new TextEncoder().encode(json),
  );
  return { iv: toBase64url(iv), data: toBase64url(new Uint8Array(data)) };
}

/** The value sealed in `sealed`, or `null` (never a throw) when it does not open or parse. */
export async function unseal(
  key: CryptoKey,
  sealed: Sealed,
  context: string = DEVICE_ENTRY_AAD,
): Promise<unknown | null> {
  try {
    if (typeof sealed !== 'object' || sealed === null) return null;
    const iv = fromBase64url(sealed.iv);
    const data = fromBase64url(sealed.data);
    if (!iv || iv.length !== IV_BYTES || !data || data.length < TAG_BYTES) return null;
    const plain = await crypto.subtle.decrypt(
      { name: 'AES-GCM', iv, additionalData: new TextEncoder().encode(context), tagLength: 128 },
      key,
      data,
    );
    return JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(plain));
  } catch {
    return null;
  }
}
