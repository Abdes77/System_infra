// The token of a pay address (autobuild/SPEC.md Q45.904): an HMAC over the tenant and the payment,
// so the same payment has the same address whenever it is asked for, and nobody without the key can
// make one. The key is derived from `SITES_SIGNING_KEY` under a label of its own; whatever else is
// signed with that variable has another label and passes for no pay address.
//
// Only a caller that starts payments needs the key. The client app, which opens the addresses, has
// none: it compares hashes, and the database holds nothing but the hash.
import { createHash, createHmac, hkdfSync } from 'node:crypto';

/** The label the key is derived under (the pattern of `KEY_INFO` in ../auth/signin-step.ts). */
const KEY_INFO = 'erp.site_pay/v1';
/** The fewest characters of `SITES_SIGNING_KEY`, blanks around it not counted. */
const MIN_KEY_CHARACTERS = 32;
/** 32 bytes in base64url. */
const TOKEN = /^[A-Za-z0-9_-]{43}$/;

/** The key of the pay addresses; null when the variable is missing or too short. */
export function payKey(): Buffer | null {
  const secret = (process.env.SITES_SIGNING_KEY ?? '').trim();
  if (secret.length < MIN_KEY_CHARACTERS) return null;
  return Buffer.from(hkdfSync('sha256', secret, Buffer.alloc(0), KEY_INFO, 32));
}

/** The token of a payment; the same for the same key, tenant and payment. */
export const payToken = (key: Buffer, tenantId: string, paymentId: string): string =>
  createHmac('sha256', key)
    .update(JSON.stringify([tenantId.toLowerCase(), paymentId]))
    .digest('base64url');

/** Whether a text has the form of a token. */
export const isPayToken = (text: string): boolean => TOKEN.test(text);

/** What the database keeps of a token. */
export const payTokenHash = (token: string): string =>
  createHash('sha256').update(token, 'utf8').digest('hex');
