// @vitest-environment node
// How many results of the greatest length fit in the largest body the gate sends. This test, not
// the spec, decides `maxResults` (autobuild/CHAIN_E.md, difference 11).
import { expect, it } from 'vitest';
import { WIRE_NOTES, wire } from '../src/index.ts';
import type { WireOperations, WireResult } from '../src/wire.ts';
import { BASE_CONTEXT } from './fixtures.ts';

const MAX_BODY = 262_144;
const STEP = 50;
const { sendResults } = wire.operations as Required<WireOperations>;

/** Each member as long as it can be. A hash is always 64 signs, whatever was hashed. */
const full = (i: number): WireResult => ({
  key: `${i}`.padEnd(100, 'k'),
  kind: 'qualified',
  at: '2026-12-20T10:00:00.000Z',
  valueMinor: Number.MAX_SAFE_INTEGER,
  currency: BASE_CONTEXT.currency,
  clickIds: { li_fat_id: 'c'.repeat(100) },
  platformLeadId: 'l'.repeat(100),
  email: 'someone@example.com',
  phone: '+16505551212',
  consent: 'granted',
});
const bytesOf = (count: number) => {
  const results = Array.from({ length: count }, (_, i) => full(i + 1));
  const input = { conversionId: '9'.repeat(30), results };
  return Buffer.byteLength(String(sendResults.build(BASE_CONTEXT, input).body));
};

it('maxResults is the largest multiple of 50 full results that fits', () => {
  const each = bytesOf(2) - bytesOf(1);
  // `{"elements":[]}`; the first element has no comma before it.
  const frame = bytesOf(0) - 1;
  const fit = Math.floor((MAX_BODY - frame) / each);
  console.log(`Bytes per result: ${each}; results that fit in ${MAX_BODY} bytes: ${fit}`);
  expect(wire.maxResults).toBe(Math.floor(fit / STEP) * STEP);
  const body = bytesOf(wire.maxResults);
  expect(body).toBe(frame + wire.maxResults * each);
  expect(body).toBeLessThanOrEqual(MAX_BODY);
  expect(body + STEP * each).toBeGreaterThan(MAX_BODY);
});

it('one more throws, and the note names the number and this test', () => {
  expect(() => bytesOf(wire.maxResults + 1)).toThrow(TypeError);
  expect(WIRE_NOTES.sendResults?.note).toContain(`At most ${wire.maxResults} results`);
  expect(WIRE_NOTES.sendResults?.note).toContain('max-results.test.ts');
});
