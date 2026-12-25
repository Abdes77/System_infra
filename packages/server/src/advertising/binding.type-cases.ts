// Type cases of `binding.ts` (TADSS07b): the contract nine tracks are written against. Vitest does not
// typecheck, and this package's tsconfig includes only `src`, so these cases live here and not in a test
// file; `pnpm typecheck` holds them. Nothing here is called; each `@ts-expect-error` line must stay an
// error, or typecheck fails with "Unused '@ts-expect-error' directive". `binding.test.ts` checks that
// the file is here.
import type { AdsPlatform } from '@erp/ads';
import type { lengthRules } from '@erp/ads-text';
import type { schemas } from '@erp/api-contract';
import type { AdsPlatformKey } from '@erp/db';
import {
  type AdsBinding,
  type ApplyFacts,
  type ApplyStep,
  applyStep,
  type LeadSubscriptionStep,
  type ObjectId,
} from './binding.ts';
import type { AdsObjectRow } from './core/objects.ts';
import type { AdsWire as DoorWire } from './transport/wire-types.ts';
import type { AdsWire, Paged, WireOperation } from './wire.ts';

type Same<A, B> = [A] extends [B] ? ([B] extends [A] ? true : false) : false;

/** One `AdsPlatform` (design 14.3): the kernel's, and what the five other declarations say. */
export const ONE_PLATFORM: {
  wire: Same<AdsPlatform, AdsWire['platform']>;
  door: Same<AdsPlatform, DoorWire['platform']>;
  adsText: Same<AdsPlatform, Parameters<typeof lengthRules>[0]>;
  database: Same<AdsPlatform, AdsPlatformKey>;
  api: Same<AdsPlatform, (typeof schemas.advertisingPlatformSchema)['_output']>;
} = { wire: true, door: true, adsText: true, database: true, api: true };

/** Every member and no other: a name that is dropped, added or changed is an error here. */
export const BINDING_MEMBERS: Record<keyof AdsBinding, true> = {
  // Q41.1103.
  platform: true,
  connectorKey: true,
  feature: true,
  wire: true,
  prepare: true,
  leads: true,
  results: true,
  nextStep: true,
  joins: true,
  checksBeforeStart: true,
  sameId: true,
  namesAlways: true,
  figureDays: true,
  capAvailable: true,
  // Q41.1519.
  onError: true,
  namedAs: true,
  idsOf: true,
  findPlace: true,
  identityRefusal: true,
  identityNames: true,
  markerSettleMinutes: true,
  // The chain session, 23 and 25 December 2026.
  pauseAfterFailedCheck: true,
  tieConversion: true,
  placeFound: true,
  countrySpend: true,
  billedUnitMinor: true,
  capCounter: true,
  capTraits: true,
};
export const STEP_MEMBERS: Record<keyof ApplyStep, true> = {
  key: true,
  operation: true,
  input: true,
  objectIds: true,
  after: true,
  keep: true,
  expect: true,
  fineWhen: true,
  pageId: true,
  cost: true,
  name: true,
  raises: true,
  readBack: true,
  confirm: true,
  whenFine: true,
  waitWhen: true,
  asset: true,
  carry: true,
  limitMinor: true,
};
export const FACT_MEMBERS: Record<keyof ApplyFacts, true> = {
  goal: true,
  campaign: true,
  group: true,
  campaignRow: true,
  adGroupRows: true,
  objectRow: true,
  assets: true,
  media: true,
  marker: true,
  requestId: true,
  account: true,
  advertiser: true,
  joined: true,
  language: true,
  phones: true,
  carried: true,
  conversions: true,
  effect: true,
  places: true,
  foundPlaces: true,
  cap: true,
};
/** The members of a row; `binding.test.ts` compares them with the columns of the table. */
export const OBJECT_MEMBERS: Record<keyof AdsObjectRow, true> = {
  tenantId: true,
  id: true,
  accountId: true,
  kind: true,
  externalId: true,
  parentId: true,
  marker: true,
  ours: true,
  planId: true,
  planKey: true,
  status: true,
  review: true,
  reviewReasons: true,
  dailyMinor: true,
  lifetimeMinor: true,
  sharedBudgetId: true,
  endDay: true,
  planLastDay: true,
  budgetSince: true,
  budgetPreviousMax: true,
  endDayMoved: true,
  edits: true,
  pausedBy: true,
  finalUrl: true,
  contentHash: true,
  data: true,
  firstSeenAt: true,
  seenAt: true,
  changedAt: true,
  unconfirmedSince: true,
  budgetAlarmOn: true,
  createdAt: true,
  updatedAt: true,
};

const campaign: ObjectId = { kind: 'campaign', id: '12' };

/** An id says what it is the id of: a bare text is refused, and so is a kind nobody knows. */
export function caseObjectIds(step: ApplyStep): ApplyStep[] {
  return [
    { ...step, objectIds: [campaign] },
    // @ts-expect-error an id without its kind
    { ...step, objectIds: ['12'] },
    // @ts-expect-error no such kind
    { ...step, objectIds: [{ kind: 'budget', id: '12' }] },
  ];
}

/** Whether the row is managed is known for every kind of change. */
export function caseFacts(facts: ApplyFacts, rest: Omit<ApplyFacts, 'account'>): ApplyFacts[] {
  return [
    facts,
    // @ts-expect-error facts without the account
    { ...rest },
  ];
}

/** No answer subscribes without what was seen: the write would take the Page's other notices away. */
export function caseSubscription(readAt: string, seen: unknown): LeadSubscriptionStep[] {
  return [
    { kind: 'nothing' },
    { kind: 'subscribe', input: { identityId: '7', seen }, readAt },
    { kind: 'need', code: 'lead_subscription' },
    // @ts-expect-error a subscription without `seen`
    { kind: 'subscribe', input: { identityId: '7' }, readAt },
  ];
}

/** What was read has no form outside the binding: nobody else can look into it. */
export function caseSeen(step: LeadSubscriptionStep): unknown {
  if (step.kind !== 'subscribe') return null;
  // @ts-expect-error the form of `seen` is the binding's own
  return step.input.seen.fields;
}

/** The read and the judgement belong together. */
export function caseLeads(read: ApplyStep): AdsBinding['leads'][] {
  const next = (): LeadSubscriptionStep => ({ kind: 'nothing' });
  return [
    { pollMinutes: 5 },
    { pollMinutes: 5, subscription: { read: () => read, next } },
    // @ts-expect-error nobody knows what to read
    { pollMinutes: 5, subscription: { next } },
  ];
}

/** `tiktokAds.readSpendByCountry` as TADT2S02b declares it: it is handed over as it is. */
export function caseCountrySpend(
  readSpendByCountry: WireOperation<
    { from: string; to: string; cursor: string | null },
    Paged<{ country: string | null; day: string; spendMinor: number; known: boolean }>
  >,
): AdsBinding['countrySpend'][] {
  return [
    { days: 30, wire: { read: readSpendByCountry } },
    // @ts-expect-error one way or the other
    { days: 30, wire: {} },
  ];
}

/** `applyStep` checks the functions of a step against its operation. */
export function caseApplyStep(wire: AdsWire): ApplyStep[] {
  const step = {
    key: 'state_run',
    operation: wire.operations.getObject,
    objectIds: [campaign],
    after: 'repeat',
    keep: () => null,
  } as const;
  const input = { kind: 'campaign', id: '12', parentId: null } as const;
  return [
    applyStep({ ...step, input, expect: (found) => found?.status === 'paused' }),
    // @ts-expect-error the input of another operation
    applyStep({ ...step, input: { campaignId: '12' } }),
    // @ts-expect-error a member the answer does not have
    applyStep({ ...step, input, expect: (found) => found?.state === 'paused' }),
  ];
}
