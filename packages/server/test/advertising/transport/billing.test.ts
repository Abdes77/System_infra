// Who pays for a new account, from the wires' own requests to our manager's door (TADF2-door-3): what
// `createAccount` of Meta and TikTok writes for a configured billing id is what the door expects of it.
import { type CreateAccountInput, wire as meta, type WireContext } from '@erp/ads-wire-meta';
import { wire as tiktok } from '@erp/ads-wire-tiktok';
import { describe, expect, it } from 'vitest';
import { checkAccount } from '../../../src/advertising/transport/accounts.ts';

const OURS = '7200000000000000001';
const ctx: WireContext = {
  accountId: OURS,
  managerId: null,
  currency: 'USD',
  currencyDigits: 2,
  timeZone: 'America/New_York',
  identityId: null,
  now: '2027-01-05T15:00:00.000Z',
};
const input = (billingId: string | null): CreateAccountInput => ({
  name: 'Fjord Dental [mk12345678]',
  marker: 'mk12345678',
  currency: 'USD',
  timeZone: 'America/New_York',
  country: 'US',
  advertiser: {
    legalName: 'Fjord Dental LLC',
    websiteUrl: 'https://fjord-dental.example',
    trade: '29030301',
    street: '1 Example Street',
    city: 'New York',
    region: 'NY',
    postalCode: '10001',
    phone: null,
  },
  identityId: null,
  billingId,
});

describe.each([
  {
    platform: 'meta' as const,
    build: (id: string | null) => meta.manager?.createAccount?.build(ctx, input(id)),
    ids: ['group:8001', 'group:8002', 'credit-line'],
  },
  {
    platform: 'tiktok' as const,
    build: (id: string | null) => tiktok.manager?.createAccount?.build(ctx, input(id)),
    ids: ['7500000000000000001', '7500000000000000002'],
  },
])('$platform', ({ platform, build, ids }) => {
  it('passes with the billing id it was built for, and with no other', () => {
    const all = [null, ...ids];
    for (const built of all) {
      const request = build(built);
      if (!request) throw new Error('the wire makes no account');
      for (const billingId of all) {
        const answer = checkAccount({
          ...{ door: 'manager', platform, request, manager: OURS, accountOf: OURS, billingId },
        });
        const said = answer.ok ? 'ok' : answer.reason;
        expect(said, `${built} at ${billingId}`).toBe(built === billingId ? 'ok' : 'other_billing');
      }
    }
  });
});
