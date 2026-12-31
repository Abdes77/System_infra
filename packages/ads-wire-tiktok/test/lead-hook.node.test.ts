// @vitest-environment node
// `leadHook.verify` against the HMAC of node:crypto, over 200 made-up bodies of any bytes; and the
// long ids of `read` under node (`lead-hook.test.ts` runs them under happy-dom).
import { isUtf8 } from 'node:buffer';
import { createHash, createHmac } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { wire } from '../src/index.ts';
import type { WireLeadHook } from '../src/wire.ts';

const hook = wire.leadHook as WireLeadHook;

/** `length` bytes that are always the same for one `seed`. */
function bytesFor(seed: string, length: number): Uint8Array {
  return new Uint8Array(createHash('shake256', { outputLength: length }).update(seed).digest());
}

/** Lengths around the block of SHA-256, then ever larger ones, up to 1 MB. */
const EDGES = [0, 1, 55, 56, 63, 64, 65, 119, 128, 1_048_576];
const CASES = Array.from({ length: 200 }, (_, i) => {
  const body = bytesFor(`body ${i}`, EDGES[i] ?? (i * 37) % 5_000);
  // Every third secret is not ASCII, and every fifth is longer than a block of the hash.
  const word = i % 3 === 0 ? 'hemlig-\u00e4\u00f6\u00e5-\u{1f511}' : 'made-up';
  const secret = `${word}-${i}`.repeat(i % 5 === 0 ? 12 : 1);
  return { body, secret };
});

const sign = (body: Uint8Array, secret: string) =>
  createHmac('sha256', Buffer.from(secret, 'utf8')).update(body).digest('hex');

describe('leadHook.verify and node:crypto', () => {
  it('agree over 200 bodies, most of them not UTF-8', () => {
    expect(CASES).toHaveLength(200);
    expect(CASES.filter(({ body }) => !isUtf8(body)).length).toBeGreaterThan(150);
    for (const [i, { body, secret }] of CASES.entries()) {
      const headers = { 'x-open-signature': sign(body, secret) };
      expect(hook.verify(headers, body, secret), `body ${i}`).toBe(true);
      expect(hook.verify(headers, body, `${secret}x`), `body ${i}, secret`).toBe(false);
      const changed = new Uint8Array([...body, 0]);
      expect(hook.verify(headers, changed, secret), `body ${i}, longer`).toBe(false);
      if (body.length === 0) continue;
      const flipped = body.slice();
      flipped[i % body.length] = (flipped[i % body.length] as number) ^ 1;
      expect(hook.verify(headers, flipped, secret), `body ${i}, one bit`).toBe(false);
    }
  });

  it('agree on a Buffer that is a view into a larger one', () => {
    const whole = Buffer.from('xx{"object":1}yy');
    const view = whole.subarray(2, -2);
    const headers = { 'x-open-signature': sign(Buffer.from('{"object":1}'), 'made-up') };
    expect(hook.verify(headers, view, 'made-up')).toBe(true);
    expect(hook.verify(headers, whole, 'made-up')).toBe(false);
  });
});

describe('leadHook.read under node', () => {
  it('gives ids of 19 digits alike as numbers and as text', () => {
    const json =
      '{"object":1,"entry":[{"id":7300000000000000001,"advertiser_id":"7000000000000000001"}]}';
    expect(hook.read(Buffer.from(json))).toStrictEqual([
      { routeKind: 'account', routeId: '7000000000000000001', leadIds: ['7300000000000000001'] },
    ]);
  });
});
