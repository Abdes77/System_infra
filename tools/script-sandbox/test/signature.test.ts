// The signature rules of the dispatch Worker (docs/design/part-19.md 4.1 and section 5): the
// parsing rules of `verifyWebhookSignature`, HMAC-SHA256 checked by Web Crypto's `verify`, a
// window of 300 seconds both ways. The platform's own signer is the oracle.
import { createHmac } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { signWebhookBody } from '../../../packages/server/src/workflows/hook-signature.ts';
import { checkSignature, parseSignature } from '../cloudflare/dispatch.mjs';

const SECRET = 'a-dispatch-secret-of-more-than-32-bytes';
const BODY = '{"name":"erp-s-0123456789abcdef0123456789abcdef","input":{"ü":"ok"}}';
const T = 1_800_000_000;
const at = (seconds: number) => new Date(seconds * 1000);
const hex = (t: number, body: string, secret = SECRET) =>
  createHmac('sha256', secret).update(`${t}.${body}`, 'utf8').digest('hex');
const HEX64 = 'a'.repeat(64);

describe('parseSignature', () => {
  it('reads t and every well-formed v1', () => {
    expect(parseSignature(`t=${T},v1=${HEX64},v1=${'b'.repeat(64)}`)).toEqual({
      t: T,
      v1: [HEX64, 'b'.repeat(64)],
    });
  });

  it('takes the last of two t= parts', () => {
    expect(parseSignature(`t=1,v1=${HEX64},t=2`)?.t).toBe(2);
    expect(parseSignature(`t=2,t=1,v1=${HEX64}`)?.t).toBe(1);
  });

  it('ignores a t= that is not 1 to 12 digits', () => {
    expect(parseSignature(`t=5,t=abc,v1=${HEX64}`)?.t).toBe(5);
    expect(parseSignature(`t=1234567890123,v1=${HEX64}`)).toBeNull();
    expect(parseSignature(`t=,v1=${HEX64}`)).toBeNull();
  });

  it('ignores a 63-hex and an upper-case v1', () => {
    expect(parseSignature(`t=${T},v1=${'a'.repeat(63)},v1=${'A'.repeat(64)},v1=${HEX64}`)).toEqual({
      t: T,
      v1: [HEX64],
    });
    expect(parseSignature(`t=${T},v1=${'a'.repeat(63)}`)).toBeNull();
    expect(parseSignature(`t=${T},v1=${'A'.repeat(64)}`)).toBeNull();
    expect(parseSignature(`t=${T},v1=${'a'.repeat(65)}`)).toBeNull();
  });

  it('refuses a header over 2,000 characters without parsing it', () => {
    const base = `t=${T},v1=${HEX64},`;
    const exact = base + 'x'.repeat(2000 - base.length);
    expect(exact).toHaveLength(2000);
    expect(parseSignature(exact)).not.toBeNull();
    expect(parseSignature(`${exact}x`)).toBeNull();
  });

  it('refuses a missing part, a part with two = and a non-string', () => {
    expect(parseSignature(`t=${T}`)).toBeNull();
    expect(parseSignature(`v1=${HEX64}`)).toBeNull();
    expect(parseSignature(`t=${T}=1,v1=${HEX64}`)).toBeNull();
    expect(parseSignature(null)).toBeNull();
    expect(parseSignature('')).toBeNull();
  });
});

describe('checkSignature', () => {
  const header = `t=${T},v1=${hex(T, BODY)}`;

  it('accepts a header made by signWebhookBody of hook-signature.ts', async () => {
    const signed = signWebhookBody(SECRET, BODY, at(T));
    expect(await checkSignature(signed, BODY, SECRET, at(T))).toBe(true);
    expect(await checkSignature(signed, new TextEncoder().encode(BODY), SECRET, at(T))).toBe(true);
  });

  it('accepts at t and t ± 300, refuses at t ± 301', async () => {
    expect(await checkSignature(header, BODY, SECRET, at(T))).toBe(true);
    expect(await checkSignature(header, BODY, SECRET, at(T + 300))).toBe(true);
    expect(await checkSignature(header, BODY, SECRET, at(T - 300))).toBe(true);
    expect(await checkSignature(header, BODY, SECRET, at(T + 301))).toBe(false);
    expect(await checkSignature(header, BODY, SECRET, at(T - 301))).toBe(false);
  });

  it('refuses a changed body and a changed secret', async () => {
    expect(await checkSignature(header, `${BODY} `, SECRET, at(T))).toBe(false);
    expect(await checkSignature(header, BODY.replace('ok', 'no'), SECRET, at(T))).toBe(false);
    expect(await checkSignature(header, BODY, `${SECRET}x`, at(T))).toBe(false);
  });

  it('refuses a malformed header and a wrong-length v1', async () => {
    const digest = hex(T, BODY);
    expect(await checkSignature('nonsense', BODY, SECRET, at(T))).toBe(false);
    expect(await checkSignature(null, BODY, SECRET, at(T))).toBe(false);
    expect(await checkSignature(`t=${T},v1=${digest.slice(0, 62)}`, BODY, SECRET, at(T))).toBe(
      false,
    );
    expect(await checkSignature(`t=${T},v1=${digest}00`, BODY, SECRET, at(T))).toBe(false);
    expect(await checkSignature(`v1=${digest}`, BODY, SECRET, at(T))).toBe(false);
  });

  it('refuses a signature moved to another time', async () => {
    const moved = `t=${T + 1},v1=${hex(T, BODY)}`;
    expect(await checkSignature(moved, BODY, SECRET, at(T))).toBe(false);
    // Two t= parts: the last one is signed against, so an earlier one cannot smuggle a time in.
    const twoTimes = `t=${T},t=${T + 10},v1=${hex(T, BODY)}`;
    expect(await checkSignature(twoTimes, BODY, SECRET, at(T))).toBe(false);
  });

  it('accepts when any of several v1 matches (a rotated secret)', async () => {
    const both = `t=${T},v1=${hex(T, BODY, 'an-older-secret')},v1=${hex(T, BODY)}`;
    expect(await checkSignature(both, BODY, SECRET, at(T))).toBe(true);
  });

  it('refuses an empty secret and an invalid date', async () => {
    expect(await checkSignature(header, BODY, '', at(T))).toBe(false);
    expect(await checkSignature(header, BODY, SECRET, new Date(Number.NaN))).toBe(false);
  });
});
