import type { WireContext } from '../../src/wire.ts';

/** The context of a fixture, unless its `ctx` says otherwise. Every id is invented. */
export const defaultContext: Readonly<WireContext> = {
  accountId: '1001',
  managerId: null,
  currency: 'USD',
  currencyDigits: 2,
  timeZone: 'America/New_York',
  identityId: '3001',
  now: '2026-12-22T12:00:00.000Z',
};
