// Typed facts for the tests of the staff views (TADMS26c), and the marked texts that must never come out.
import type { RequestRow } from '@erp/server';
import type { AccountFacts } from '../../src/advertising/account-views.ts';
import type { AccountMoneyFacts, DepositRowFact } from '../../src/advertising/money-views.ts';

export const uuid = (n: number) => `0197a000-0000-7000-8000-${String(n).padStart(12, '0')}`;
export const [T1, T2, ACCOUNT, STAFF] = [1, 2, 4, 6].map(uuid) as [string, string, string, string];
export const H = 3_600_000;
export const D = 24 * H;
const START = Date.parse('2027-03-01T00:00:00.000Z');
export const time = (ms: number) => new Date(START + ms).toISOString();
export const EXTERNAL = '7111111111111111111';
export const MARKER = 'abcdefghijkl';
/** A platform's message, a token, a name and an amount. */
export const MARKS = 'ZZMESSAGE access_token=ZZTOKEN ZZNAME 7654321';
export const BAKERY = { id: T1, name: 'Bakery GmbH' };

export const row = (
  deltaMinor: number,
  more: Partial<DepositRowFact> = {},
  n = Math.abs(deltaMinor) % 1000,
): DepositRowFact => ({
  id: uuid(1000 + n),
  tenantId: T1,
  accountId: ACCOUNT,
  currency: 'EUR',
  deltaMinor,
  movedMinor: null,
  cause: deltaMinor > 0 ? 'top_up' : 'lower',
  state: 'done',
  failedHow: null,
  sentAt: time(4 * H),
  transactionId: null,
  transfer: true,
  netMinor: null,
  endedAt: time(4 * H + 1000),
  balanceBeforeMinor: null,
  createdAt: time(n),
  nextLookAt: null,
  note: null,
  error: null,
  ...more,
});

export const balanceOf = (
  more: Partial<NonNullable<AccountMoneyFacts['balance']>> = {},
): NonNullable<AccountMoneyFacts['balance']> => ({
  tenantId: T1,
  accountId: ACCOUNT,
  balanceMinor: null,
  balanceReadAt: null,
  seenMinor: null,
  minInMinor: null,
  maxBackMinor: null,
  outMinor: null,
  baseMonth: null,
  baseMinor: null,
  transfersReadAt: null,
  transfersLongReadAt: null,
  smallSince: null,
  backSince: null,
  backAskedAt: null,
  backAskedMinor: null,
  readings: [],
  suspendedSince: null,
  unreadableSince: null,
  closedByHandAt: null,
  closedAt: null,
  createdAt: time(0),
  updatedAt: time(0),
  ...more,
});

export const moneyFacts = (more: Partial<AccountMoneyFacts> = {}): AccountMoneyFacts => ({
  tenant: BAKERY,
  platform: 'tiktok',
  accountId: ACCOUNT,
  externalId: EXTERNAL,
  state: 'open',
  currency: 'EUR',
  timeZone: 'UTC',
  deposits: [row(100_00)],
  balance: balanceOf(),
  spentMinor: 0,
  spentThrough: null,
  writeOffSpent: null,
  lastPauseAt: null,
  stops: [],
  spendingRefused: null,
  mayMoney: true,
  now: time(20 * D),
  ...more,
});

export const request = (more: Partial<RequestRow> = {}): RequestRow => ({
  tenantId: T1,
  platform: 'tiktok',
  round: 1,
  accountId: ACCOUNT,
  marker: MARKER,
  state: 'open',
  reason: null,
  reasonSince: null,
  wantedBy: 'asked',
  attempt: 1,
  sentAt: time(H),
  missingReads: 0,
  lastCompleteAt: null,
  lookedAt: time(2 * H),
  pausedSeconds: 0,
  advertiser: null,
  error: null,
  externalId: EXTERNAL,
  parentExternalId: null,
  madeHow: 'api',
  hold: false,
  identityId: null,
  identityState: 'none',
  identityProof: null,
  identityWanted: null,
  identityAskedAt: null,
  identityNoneAt: null,
  identityProvedFrom: null,
  identitySignedFrom: null,
  identitySignedAt: null,
  identityStaffAt: null,
  identityMissingAt: null,
  identityChangedAt: null,
  identitySignedBy: null,
  identityLeaseUntil: null,
  lookAskedAt: null,
  identityLookedAt: null,
  billingReadyAt: null,
  extraReadyAt: null,
  firstReadAt: null,
  nextAt: time(3 * D),
  madeAt: time(3 * H),
  openedAt: time(4 * H),
  leaveAt: null,
  closeTriedSince: null,
  closeSentAt: null,
  passedOverAt: null,
  barredAt: null,
  createdAt: time(0),
  updatedAt: time(5 * H),
  ...more,
});

export const accountFacts = (more: Partial<AccountFacts> = {}): AccountFacts => ({
  tenant: BAKERY,
  platform: 'tiktok',
  request: request(),
  closed: null,
  legalName: 'Bakery GmbH',
  currency: 'EUR',
  timeZone: 'Europe/Berlin',
  stops: [],
  openTasks: [],
  money: moneyFacts({ spentMinor: 30_00 }),
  spentMinor: 30_00,
  mayManage: true,
  mayMoney: true,
  now: time(20 * D),
  ...more,
});
