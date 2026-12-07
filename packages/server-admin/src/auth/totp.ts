// Authenticator-app codes (RFC 6238: HMAC-SHA-1, six digits, 30-second steps) for a Base32
// secret, as an authenticator app computes them. The staff instance verifies codes itself; this
// file serves the seed (which stores a known secret) and the tests (which act as the app).
import { createHmac, randomBytes } from 'node:crypto';

const ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
export const TOTP_PERIOD_SECONDS = 30;
export const TOTP_DIGITS = 6;

/** The bytes of a Base32 text (RFC 4648, padding and spaces ignored, any case). */
export function base32Bytes(text: string): Buffer {
  const clean = text.replace(/[\s=]/g, '').toUpperCase();
  const out: number[] = [];
  let buffer = 0;
  let bits = 0;
  for (const char of clean) {
    const value = ALPHABET.indexOf(char);
    if (value < 0) throw new Error(`totp: "${char}" is not a Base32 character`);
    buffer = ((buffer << 5) | value) & 0xffff;
    bits += 5;
    if (bits >= 8) {
      bits -= 8;
      out.push((buffer >> bits) & 0xff);
    }
  }
  return Buffer.from(out);
}

/** The Base32 text of some bytes (RFC 4648, no padding). */
export function base32Text(bytes: Uint8Array): string {
  let out = '';
  let buffer = 0;
  let bits = 0;
  for (const byte of bytes) {
    buffer = ((buffer << 8) | byte) & 0xffff;
    bits += 8;
    while (bits >= 5) {
      bits -= 5;
      out += ALPHABET[(buffer >> bits) & 31];
    }
  }
  if (bits > 0) out += ALPHABET[(buffer << (5 - bits)) & 31];
  return out;
}

/** A new random authenticator secret: 20 bytes as 32 Base32 characters. */
export const newTotpSecret = (): string => base32Text(randomBytes(20));

/** True for a Base32 secret of at least 16 bytes (the size authenticator apps expect). */
export const isTotpSecret = (text: string): boolean =>
  /^[A-Z2-7]+$/.test(text) && text.length % 8 === 0 && text.length >= 26;

/** The code an authenticator app shows for `secret` (Base32) at time `at` (ms). */
export function totpCode(secret: string, at: number = Date.now()): string {
  const counter = Math.floor(at / 1000 / TOTP_PERIOD_SECONDS);
  const message = Buffer.alloc(8);
  message.writeBigUInt64BE(BigInt(counter));
  const mac = createHmac('sha1', base32Bytes(secret)).update(message).digest();
  const offset = (mac[mac.length - 1] as number) & 0x0f;
  const value = mac.readUInt32BE(offset) & 0x7fffffff;
  return String(value % 10 ** TOTP_DIGITS).padStart(TOTP_DIGITS, '0');
}

/** The Base32 secret of an `otpauth://totp/...` URI, as an app reads it from the QR code. */
export function totpSecretOf(uri: string): string {
  const secret = new URL(uri).searchParams.get('secret');
  if (!secret) throw new Error('totp: the URI carries no secret');
  return secret.toUpperCase();
}
