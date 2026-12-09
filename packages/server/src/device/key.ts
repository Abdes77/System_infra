// The device key, the store id and the sealed index (docs/design/part-13.md §2.2, §2.3, §2.5).
// The key and the store id are derived from the session on every `device.open` and never stored:
// HKDF-SHA256 over `authSecret()`, salt `erp-device-copy`, one info text per purpose. The derived
// bytes serve nothing else. The sealed index is what the browser's `seal` writes (Web Crypto
// AES-GCM: a 12-byte IV, the 16-byte tag at the end of the data, additional data
// `erp-device-index-v1`); `openIndex` opens and checks it and answers `null` for anything else.
// Nothing here logs, and no thrown message carries key material, the store id or the index.
import { createDecipheriv, hkdfSync } from 'node:crypto';
import { z } from 'zod';
import { authSecret } from '../auth/instance.ts';

/** The most ids a sealed index may hold (`device.open` refuses more with `index_too_large`). */
export const DEVICE_INDEX_MAX = 1000;
/** The most record types a sealed index may hold. */
export const DEVICE_INDEX_TYPES_MAX = 20;
/** The most changed rows one `device.open` returns. */
export const DEVICE_CHANGED_MAX = 200;
/** The additional data every sealed index is bound to. */
export const DEVICE_INDEX_AAD = 'erp-device-index-v1';

const SALT = 'erp-device-copy';
const KEY_BYTES = 32;
const STORE_ID_BYTES = 16;
const IV_BYTES = 12;
const TAG_BYTES = 16;

/** A value sealed with AES-GCM: base64url text of the IV and of the ciphertext plus tag. */
export interface Sealed {
  iv: string;
  data: string;
}
/** One stored record: its type id, its id and the version it was stored at. */
export interface IndexItem {
  t: string;
  i: string;
  v: number;
}

function derive(purpose: 'key' | 'store', parts: string[], length: number): Buffer {
  return Buffer.from(
    hkdfSync('sha256', authSecret(), SALT, `v1|${purpose}|${parts.join('|')}`, length),
  );
}

/** The session's device key (32 bytes) and store id (22 base64url characters). */
export function deriveDevice(
  sessionId: string,
  userId: string,
  tenantId: string,
): { key: Buffer; storeId: string } {
  const parts = [tenantId, userId, sessionId];
  for (const [n, name] of ['tenant', 'user', 'session'].entries()) {
    const part = parts[n];
    if (typeof part !== 'string' || part === '') {
      throw new Error(`deriveDevice: the ${name} id is empty.`);
    }
    // The info text joins the ids with `|`: an id holding one could stand for another triple.
    if (part.includes('|')) throw new Error(`deriveDevice: the ${name} id holds a "|".`);
  }
  return {
    key: derive('key', parts, KEY_BYTES),
    storeId: derive('store', parts, STORE_ID_BYTES).toString('base64url'),
  };
}

const BASE64URL = /^[A-Za-z0-9_-]*$/;

/** The bytes of unpadded base64url text, or `null` when it is not exactly that. */
function fromBase64url(text: unknown): Buffer | null {
  if (typeof text !== 'string' || !BASE64URL.test(text)) return null;
  const bytes = Buffer.from(text, 'base64url');
  // Only the one text each byte string encodes to: no stray characters, no unused bits.
  return bytes.toString('base64url') === text ? bytes : null;
}

const indexSchema = z
  .object({
    v: z.literal(1),
    items: z.array(
      z.object({ t: z.string(), i: z.string(), v: z.number().int().nonnegative() }).strict(),
    ),
  })
  .strict();

/**
 * The items of a sealed index, or `null` (never a throw) when it does not open with `key` or is
 * not `{ v: 1, items: { t, i, v }[] }`. It does not count the items.
 */
export function openIndex(key: Buffer, sealed: Sealed): IndexItem[] | null {
  try {
    if (!Buffer.isBuffer(key) || key.length !== KEY_BYTES) return null;
    if (typeof sealed !== 'object' || sealed === null) return null;
    const iv = fromBase64url(sealed.iv);
    const data = fromBase64url(sealed.data);
    if (!iv || iv.length !== IV_BYTES || !data || data.length < TAG_BYTES) return null;
    const decipher = createDecipheriv('aes-256-gcm', key, iv, { authTagLength: TAG_BYTES });
    decipher.setAAD(Buffer.from(DEVICE_INDEX_AAD, 'utf8'));
    decipher.setAuthTag(data.subarray(data.length - TAG_BYTES));
    const plain = Buffer.concat([
      decipher.update(data.subarray(0, data.length - TAG_BYTES)),
      decipher.final(),
    ]);
    const text = new TextDecoder('utf-8', { fatal: true }).decode(plain);
    const parsed = indexSchema.safeParse(JSON.parse(text));
    return parsed.success ? parsed.data.items : null;
  } catch {
    return null;
  }
}
