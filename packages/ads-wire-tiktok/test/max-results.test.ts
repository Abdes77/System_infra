// How many results fit one request: `wire.maxResults` is the largest multiple of 50 whose body, with
// every optional field of every result filled, is no larger than the gate takes.
import { describe, expect, it } from 'vitest';
import { WIRE_NOTES, wire } from '../src/index.ts';
import type { WireContext, WireOperation, WireResult } from '../src/wire.ts';
import { expectRefusal } from './refusal.ts';
import { bytesOf } from './support.ts';

/** The gate's limit for a body (`WireRequest.body`). */
const GATE = 262_144;
const { maxResults } = wire;
const sendResults = wire.operations.sendResults as WireOperation<
  { conversionId: string; results: WireResult[] },
  unknown
>;
const ctx: WireContext = {
  accountId: '7000000000000000001',
  managerId: null,
  currency: 'USD',
  currencyDigits: 2,
  timeZone: 'America/New_York',
  identityId: null,
  now: '2026-12-22T15:00:00Z',
};

/** Every field filled; `qualified` is the longest name of an event that a CRM event set takes. */
const full = (source: string, i: number, keyLength = 64): WireResult => ({
  key: String(i).padStart(keyLength, 'k'),
  kind: source === 'crm' ? 'qualified' : 'won',
  at: '2026-12-21T10:15:30Z',
  valueMinor: 999_999_999,
  currency: 'USD',
  clickIds: { ttclid: 'E.C.P.made-up' },
  platformLeadId: '7300000000000000001',
  email: 'alice_abc@gmail.com',
  phone: '+12133734253',
  consent: 'granted',
});
const build = (source: string, count: number, keyLength?: number) =>
  sendResults.build(ctx, {
    conversionId: `${source}:7500000000000000001`,
    results: Array.from({ length: count }, (_, i) => full(source, i, keyLength)),
  });
const sizeOf = (source: string, count: number) =>
  bytesOf(build(source, count).body as string).length;

/** The body of `count` results, by adding up: more than `maxResults` cannot be built. */
function wouldBe(source: string, count: number): number {
  const [one, two] = [sizeOf(source, 1), sizeOf(source, 2)];
  return one + (count - 1) * (two - one);
}
const larger = (size: (source: string) => number) => Math.max(size('crm'), size('offline'));

describe('wire.maxResults', () => {
  it('is a multiple of 50 that fits, and the next one does not', () => {
    expect(maxResults % 50).toBe(0);
    expect(maxResults).toBeLessThanOrEqual(1_000);
    for (const source of ['crm', 'offline']) {
      expect(wouldBe(source, maxResults)).toBe(sizeOf(source, maxResults));
    }
    expect(larger((source) => sizeOf(source, maxResults))).toBeLessThanOrEqual(GATE);
    expect(larger((source) => wouldBe(source, maxResults + 50))).toBeGreaterThan(GATE);
  });

  it('was measured with every field filled', () => {
    for (const source of ['crm', 'offline']) {
      const { data } = JSON.parse(build(source, maxResults).body as string);
      expect(data).toHaveLength(maxResults);
      const event = data[0];
      expect(event.event_id).toHaveLength(64);
      expect(event.user).toEqual({
        email: expect.stringMatching(/^[0-9a-f]{64}$/),
        phone: expect.stringMatching(/^[0-9a-f]{64}$/),
      });
      expect(event.properties).toEqual({ currency: 'USD', value: 9_999_999.99 });
      expect(event.lead?.lead_id).toBe(source === 'crm' ? '7300000000000000001' : undefined);
    }
  });

  it('stands in the note with the size', () => {
    const size = larger((source) => sizeOf(source, maxResults)).toLocaleString('en-US');
    const note = WIRE_NOTES.sendResults?.note;
    expect(note).toContain(`${maxResults} results`);
    expect(note).toContain(`${size} bytes`);
    expect(note).toContain('test/max-results.test.ts');
  });

  it('is the most a request takes', () => {
    expectRefusal(() => build('crm', maxResults + 1), 'too_many', 'results');
  });

  it('does not help when the keys are longer', () => {
    expectRefusal(() => build('crm', maxResults, 80), 'body_too_large', 'body');
  });
});
