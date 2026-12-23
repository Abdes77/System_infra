// @vitest-environment node
// Q41.1586 and Q41.1595: the total of a group in every kind of currency, and what is refused. Its
// schedule is held in `run.test.ts`, with the one of `setRun`.
import { describe, expect, it } from 'vitest';
import { LINKEDIN_NOTES, linkedinAds } from '../src/index.ts';
import { BASE_CONTEXT } from './fixtures.ts';

const { setGroupTotal } = linkedinAds;
const TOTAL = {
  campaignId: '610000001',
  startAt: Date.parse('2026-12-01T00:00:00Z'),
  endDay: '2027-01-10',
  totalMinor: 300_000,
};

describe('setGroupTotal', () => {
  it.each([
    ['USD', 2, 300_000, '3000.00'],
    ['USD', 2, 1, '0.01'],
    ['JPY', 0, 300_000, '300000'],
    ['JPY', 0, 1, '1'],
    ['KWD', 3, 300_000, '300.000'],
    ['KWD', 3, 1, '0.001'],
    ['USD', 2, Number.MAX_SAFE_INTEGER, '90071992547409.91'],
  ])('in %s with %i digits: %i is %s', (currency, currencyDigits, totalMinor, amount) => {
    const ctx = { ...BASE_CONTEXT, currency, currencyDigits };
    const request = setGroupTotal.build(ctx, { ...TOTAL, totalMinor });
    expect(request.url).toBe(
      'https://api.linkedin.com/rest/adAccounts/510000001/adCampaignGroups/610000001',
    );
    expect(JSON.parse(String(request.body))).toStrictEqual({
      patch: {
        $set: {
          totalBudget: { amount, currencyCode: currency },
          runSchedule: { start: TOTAL.startAt, end: Date.parse('2027-01-11T00:00:00Z') },
        },
      },
    });
  });

  it.each([null, undefined, 0, -1, 0.5, Number.NaN, 2 ** 53, Number.POSITIVE_INFINITY, '300000'])(
    'refuses the total %s',
    (totalMinor) => {
      const input = { ...TOTAL, totalMinor } as never;
      expect(() => setGroupTotal.build(BASE_CONTEXT, input)).toThrow(TypeError);
    },
  );

  it('says in its note that only the live check sends it', () => {
    expect(LINKEDIN_NOTES.setGroupTotal?.note).toContain(
      'Nothing sends it but the live check (Q41.1595)',
    );
    expect(LINKEDIN_NOTES.setGroupTotal?.note).toContain('may start a group again');
  });
});
