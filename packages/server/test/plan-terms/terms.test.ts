// The terms put together without a payment service (TWS15S01), as the websites ask for them: what
// `soldTo` answers, and the price of the line. The states of the platform are written out, also those
// that last a moment: an offer that is found and has ended when it is read. What `signup.terms` answers
// with the price it checked at Stripe is proven in test/signup.
import type { PlanPrice } from '@erp/db';
import { describe, expect, it, vi } from 'vitest';
import {
  choiceOf,
  type PriceRead,
  priceOfLine,
  soldTo,
  termsOf,
} from '../../src/plan-terms/index.ts';
import { line, match, PLAN, platform, publicPlan, shownOffer } from './support.ts';

interface Asked {
  planKey?: string;
  code?: string | null;
  seats?: number;
}

/** The terms at the price of the line, and how the price was asked for. */
async function terms(api: ReturnType<typeof platform>, asked: Asked = {}) {
  const planKey = 'planKey' in asked ? asked.planKey : PLAN;
  const { code = null, seats = 1 } = asked;
  const sold = await soldTo(api, '', { planKey, code, seats, withoutOffer: false });
  if ('refused' in sold) throw new Error(`refused before the terms: ${sold.refused.code}`);
  const read = vi.fn(async (key: string, _pays: boolean, offerId?: string): Promise<PriceRead> => {
    const { choice, of } = await choiceOf(api, key, offerId, false);
    const price = choice?.by === 'line' ? priceOfLine(choice.line) : null;
    return { choice, price, ...of, away: choice?.by === 'lookup' };
  });
  return { answer: await termsOf(sold, { seats, named: planKey !== undefined }, read), read };
}

const inUse = (...prices: PlanPrice[]) => ({
  plan_prices_in_use: async () => ({ everInUse: true, saleCurrency: 'EUR', prices }),
});
const PRICE = { amount: 900, currency: 'eur', interval: 'month', tax: 'exclusive' };
const PUBLIC = { key: PLAN, name: 'Team', description: { en: 'For a team' } };

describe('the terms of a plan', () => {
  it('without an offer: the price of the line, who sells, and the total', async () => {
    const { answer, read } = await terms(platform(inUse(line())), { seats: 3 });
    expect(answer).toEqual({
      plan: PUBLIC,
      offer: null,
      seller: 'Seller Inc.',
      price: PRICE,
      seats: 3,
      total: 2_700,
      after: null,
    });
    expect(read.mock.calls).toEqual([[PLAN, true, undefined]]);
  });

  it('a price that cannot be read is said to be unknown, and no total and no seller', async () => {
    const { answer } = await terms(platform());
    expect(answer).toEqual({
      plan: PUBLIC,
      offer: null,
      price: null,
      seats: 1,
      total: null,
      priceUnknown: true,
      after: null,
    });
  });

  it('a rounded price has no total', async () => {
    const api = platform();
    const asked = { planKey: PLAN, code: null, seats: 2, withoutOffer: true };
    const sold = await soldTo(api, '', asked);
    if ('refused' in sold) throw new Error(sold.refused.code);
    const answer = await termsOf(sold, { seats: 2, named: true }, async () => ({
      choice: { by: 'lookup', planKey: PLAN, held: false },
      price: {
        amount: 2_991,
        currency: 'huf',
        interval: 'month',
        tax: 'unspecified',
        rounded: true,
      },
      away: false,
    }));
    expect(answer).toMatchObject({ price: { amount: 2_991 }, total: null });
    expect(answer).not.toHaveProperty('price.rounded');
  });
});

describe('the terms with an offer', () => {
  const offered = (more = {}, shown = {}) => ({
    trial_offer_resolve: async () => match(more),
    offer_get: async () => shownOffer(shown),
  });

  it('its plan, its own price, its limits and what follows', async () => {
    const api = platform({
      ...inUse(line()),
      ...offered({}, { limits: { seats: 2 }, next: { en: 'Free' } }),
      offer_price: async () => line({ amountMinor: 500 }),
    });
    const { answer, read } = await terms(api);
    expect(answer).toEqual({
      plan: { key: PLAN, name: 'Team of the offer', description: { en: 'As offered' } },
      offer: {
        id: 'offer-1',
        days: 14,
        cardRequired: false,
        featuresOff: [],
        limits: { seats: 2, records: null },
      },
      seller: 'Seller Inc.',
      price: { ...PRICE, amount: 500 },
      seats: 1,
      total: 500,
      after: { kind: 'next_offer', title: { en: 'Free' } },
    });
    expect(read.mock.calls).toEqual([[PLAN, false, 'offer-1']]);
  });

  it('with a card the price is needed and charged after it; without an end nothing follows', async () => {
    const card = await terms(platform({ ...inUse(line()), ...offered({ cardRequired: true }) }));
    expect(card.read.mock.calls).toEqual([[PLAN, true, 'offer-1']]);
    expect(card.answer).toMatchObject({ after: { kind: 'charged' } });
    const endless = await terms(platform({ ...inUse(line()), ...offered({ days: null }) }));
    expect(endless.answer).toMatchObject({ offer: { days: null }, after: null });
    const plain = await terms(platform({ ...inUse(line()), ...offered() }));
    expect(plain.answer).toMatchObject({ after: { kind: 'read_only' } });
  });

  it.each([
    ['of another plan', line({ planKey: 'other' })],
    ['of the other mode', line({ livemode: true })],
  ])(
    'a price of its own that cannot be sold, %s: `unsold`, never the price of the plan',
    async (_name, own) => {
      const api = platform({ ...inUse(line()), ...offered(), offer_price: async () => own });
      const { answer } = await terms(api);
      expect(answer).toMatchObject({
        offer: { id: 'offer-1' },
        price: null,
        total: null,
        unsold: true,
      });
      expect(answer).not.toHaveProperty('seller');
      expect(answer).not.toHaveProperty('priceUnknown');
    },
  );

  it('a code that gives what applies without it is said to be unused', async () => {
    const api = platform({ ...inUse(line()), ...offered() });
    expect((await terms(api, { code: 'SPRING' })).answer).toHaveProperty('codeUnused', true);
    expect((await terms(api)).answer).not.toHaveProperty('codeUnused');
    const byCode = platform({
      ...inUse(line()),
      ...offered(),
      trial_offer_resolve: async (_plan, code) => (code ? match() : null),
    });
    expect((await terms(byCode, { code: 'SPRING' })).answer).not.toHaveProperty('codeUnused');
  });
});

describe('an offer that ended after it was found (`offer_get` null)', () => {
  const ended = { trial_offer_resolve: async () => match(), offer_get: async () => null };

  it('a public plan: its own terms at its own price, without the offer', async () => {
    const api = platform({
      ...inUse(line()),
      ...ended,
      offer_price: async () => line({ amountMinor: 500 }),
    });
    const { answer, read } = await terms(api);
    expect(answer).toEqual({
      plan: PUBLIC,
      offer: null,
      seller: 'Seller Inc.',
      price: PRICE,
      seats: 1,
      total: 900,
      after: null,
    });
    // The price is that of a plan without an offer, paid at once.
    expect(read.mock.calls).toEqual([[PLAN, true, undefined]]);
    expect((await terms(api, { code: 'SPRING' })).answer).toHaveProperty('codeUnused', true);
  });

  it('a plan only that offer had opened: not sold, and no price is asked for', async () => {
    const opened = (key: string) =>
      platform({
        ...inUse(line()),
        ...ended,
        plans_public: async () => [publicPlan({ key: 'another' })],
        plan_by_offer: async () => ({ key, seatMin: 1, seatMax: null }),
        // Nothing applies without the code, so the offer opens the plan.
        trial_offer_resolve: async (_plan, code) => (code ? match() : null),
      });
    const named = await terms(opened(PLAN), { code: 'SPRING' });
    expect(named.answer).toEqual({ refused: { path: 'planKey', code: 'unknown' } });
    expect(named.read).not.toHaveBeenCalled();
    const standard = await terms(opened('standard'), { planKey: undefined, code: 'SPRING' });
    expect(standard.answer).toEqual({
      refused: { path: 'planKey', code: 'standard_unavailable' },
    });
  });
});
