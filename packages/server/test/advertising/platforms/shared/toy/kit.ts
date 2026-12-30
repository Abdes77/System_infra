// The toy as a binding would hand it over, and what the speaker's check needs to know of it.
import { createHash } from 'node:crypto';
import type { WireContext } from '../../../../../src/advertising/transport/wire-types.ts';
import type { BlindSpotSubject } from '../blind-spots.ts';
import { type FixtureSource, readFixtures } from '../fixtures.ts';
import type { SpeakerKit } from '../kit.ts';
import type { AccountFacts, SpeakerLook } from '../speaker.ts';
import type { ForeignId, HearingRule, HearingSubject, SayingSubject } from '../speaker-check.ts';
import { makeToySpeaker } from './speaker.ts';
import { HOST, toyOperations } from './wire.ts';

/** The toy stands in for Meta, the one platform whose requests carry the token of a Page. */
export const toyKit: SpeakerKit = {
  platform: 'meta',
  makeSpeaker: makeToySpeaker,
  traits: [],
  operations: toyOperations,
  sameRequest: { 'manager.findAccounts': 'listAccounts' },
  faults: [],
};

export const toySource: FixtureSource = {
  folder: new URL('./fixtures/', import.meta.url),
  base: {
    accountId: '1001',
    managerId: '2001',
    currency: 'USD',
    currencyDigits: 2,
    timeZone: 'America/New_York',
    identityId: '3001',
    now: '2026-12-22T12:00:00.000Z',
  },
  operations: [...toyOperations.keys()],
};

/** What the toy knows for one fixture: its account owns every id but the foreign one. */
export function toyLook(ctx: WireContext, foreign?: ForeignId): SpeakerLook {
  const { accountId, currency, currencyDigits: digits, timeZone } = ctx;
  const facts: AccountFacts = { accountId, currency, digits, timeZone };
  const others = foreign && { ...facts, accountId: foreign.accountId };
  return {
    account: (id) => (id === accountId ? facts : id === others?.accountId ? others : null),
    owner: (id) => (others && id === foreign?.id ? others : facts),
    pageOf: () => ctx.identityId,
    ours: () => true,
    now: () => ctx.now,
  };
}

const rules: Readonly<Record<string, HearingRule>> = {
  emailHash: (email) =>
    typeof email === 'string'
      ? createHash('sha256').update(email.trim().toLowerCase()).digest('hex')
      : null,
  currencyOfValue: (currency, { owner }) =>
    (owner as { valueMinor: number | null }).valueMinor === null ? null : currency,
};

const asked = (path: string) => ({
  method: 'GET' as const,
  url: `https://${HOST}/v1/${path}`,
  headers: { authorization: 'Bearer {{secret:oauthAccessToken}}' },
  secrets: ['oauthAccessToken' as const],
});

export const toySubject = (): HearingSubject => ({
  kit: toyKit,
  fixtures: readFixtures(toySource),
  speakerFor: ({ ctx }, foreign) => makeToySpeaker(toyLook(ctx, foreign)),
  lists: {
    unheard: {
      createAdGroup: ['requestId', 'places[].label'],
      getObject: ['parentId'],
      'manager.findAccounts': ['marker'],
    },
    changed: {
      sendResults: [
        {
          path: 'results[].email',
          rule: 'emailHash',
          reason: 'an address leaves as its hash alone',
        },
        {
          path: 'results[].currency',
          rule: 'currencyOfValue',
          reason: 'the currency goes with the value or not at all',
        },
      ],
    },
    alike: {
      createAdGroup: [
        { path: 'goal', groups: [['visits', 'calls']], reason: 'the toy has one goal for both' },
      ],
    },
  },
  rules,
  namedIds: {
    createAdGroup: ({ campaignId }, { identityId }) => [String(campaignId), String(identityId)],
    getObject: ({ id }) => [String(id)],
    sendResults: ({ conversionId }) => [String(conversionId)],
  },
  malformed: [
    {
      wrong: 'other fields than the wire asks for',
      request: asked('ad_groups/5001?fields=id,name'),
    },
    {
      wrong: 'a list narrowed to a state',
      request: asked('accounts?limit=2&state=OPEN'),
    },
  ],
  notHeld: {},
});

/** The input of a build fixture, with other members where a value asks for them. */
const inputOf = (name: string, more: Readonly<Record<string, unknown>> = {}) => ({
  ...readFixtures(toySource).find((one) => one.name === name)?.input,
  ...more,
});

const account = (accountId: string, name: string, currency: string, timeZone: string) => ({
  ...{ accountId, name, currency, timeZone },
  usable: true,
});
const CLINIC = account('1005', 'Example Clinic [k3x9m2p7q4wd]', 'EUR', 'Europe/Berlin');
const SHOP = { ...account('1006', 'Example Shop [e5d4c3b2a1f0]', 'USD', 'UTC'), usable: false };
const JOB = {
  ...{ kind: 'ad_group', id: '5001', parentId: '4001', name: 'Night roofs', status: 'active' },
  ...{ dailyMinor: 205, bidMinor: null },
};
const DAY = { day: '2026-12-05', id: '4002', spendMinor: 5, clicks: 1 };

const MESSAGES = {
  TOKEN_EXPIRED: 'The access token is no longer valid.',
  TOO_MANY_CALLS: 'Too many calls. Wait and try again.',
  INVALID_FIELD: 'A field has a value we do not take.',
  DOWN: 'We are working on it.',
  BAD_HASH: 'This is no hash of an address.',
} as const;
const refused = { outcome: 'not_applied', retryAfterMs: null, field: null } as const;
const badHash = { class: 'invalid', code: 'BAD_HASH', message: MESSAGES.BAD_HASH, ...refused };
const uncounted = {
  ...{ class: 'unknown', code: 'unreadable', message: 'another count of results' },
  ...{ retryAfterMs: null, field: null, outcome: 'unknown' },
};

type Entry = SayingSubject['errors'][number];
const expired = (operation: string): Entry => ({
  ...{ operation, code: 'TOKEN_EXPIRED', class: 'auth', outcome: 'not_applied' },
  message: MESSAGES.TOKEN_EXPIRED,
});
const down = (operation: string): Entry => ({
  ...{ operation, code: 'DOWN', class: 'transient', outcome: 'unknown' },
  message: MESSAGES.DOWN,
});
const tooMany = (operation: string, retryAfterMs: number): Entry => ({
  ...{ operation, code: 'TOO_MANY_CALLS', class: 'rate', outcome: 'not_applied' },
  ...{ message: MESSAGES.TOO_MANY_CALLS, retryAfterMs },
});

export const toySaying = (): SayingSubject => ({
  ...toySubject(),
  given: [
    {
      ...{ name: 'another ad group', operation: 'createAdGroup' },
      ...{ input: inputOf('createAdGroup/build.json'), value: { id: '5009' } },
    },
    {
      ...{ name: 'an amount below one, and a bid', operation: 'getObject' },
      ...{ input: inputOf('getObject/build.json'), value: { ...JOB, bidMinor: 250 } },
    },
    {
      ...{ name: 'yen', operation: 'getObject', ctx: { currency: 'JPY', currencyDigits: 0 } },
      ...{ input: inputOf('getObject/build.json'), value: { ...JOB, dailyMinor: 2050 } },
    },
    {
      ...{ name: 'a page in the middle', operation: 'listAccounts', input: { cursor: 'c2' } },
      value: { items: [CLINIC, SHOP], nextCursor: 'c4' },
    },
    {
      ...{ name: 'one of two is ours', operation: 'manager.findAccounts' },
      input: { cursor: 'c2', marker: 'k3x9m2p7q4wd' },
      value: { items: [CLINIC, SHOP], nextCursor: 'c4' },
      reads: { items: [CLINIC], nextCursor: 'c4' },
    },
    {
      ...{ name: 'the first one fails', operation: 'sendResults' },
      input: inputOf('sendResults/build.json'),
      value: [
        { key: 'result-1', error: badHash },
        { key: 'result-2', error: null },
      ],
    },
    {
      ...{ name: 'one is not counted', operation: 'sendResults', received: 1 },
      input: inputOf('sendResults/build.json'),
      value: [
        { key: 'result-1', error: null },
        { key: 'result-2', error: null },
      ],
      reads: [
        { key: 'result-1', error: uncounted },
        { key: 'result-2', error: uncounted },
      ],
    },
    {
      ...{ name: 'a day without summer time', operation: 'toyAds.extra', input: {} },
      value: { balanceMinor: 7, endDay: '2027-07-04' },
    },
    {
      ...{ name: 'another day', operation: 'readFigures' },
      ...{ input: inputOf('readFigures/build.json'), value: [DAY] },
    },
  ],
  lost: { getObject: ['bidMinor'] },
  errors: [
    {
      ...{ operation: 'createAdGroup', code: 'INVALID_FIELD', class: 'invalid' },
      ...{ outcome: 'not_applied', message: MESSAGES.INVALID_FIELD, field: 'daily_budget' },
    },
    tooMany('createAdGroup', 30_000),
    down('createAdGroup'),
    expired('getObject'),
    down('getObject'),
    expired('listAccounts'),
    expired('manager.findAccounts'),
    down('sendResults'),
    expired('toyAds.extra'),
    tooMany('readFigures', 60_000),
  ],
});

/** What of the toy's answers nothing reads. */
export const toyBlindSpots = (): BlindSpotSubject => ({
  ...toySaying(),
  unread: {
    getObject: [{ path: 'answer.body.currency', reason: "the wire takes the account's currency" }],
    'toyAds.extra': [
      { path: 'answer.body.currency', reason: 'a balance is read in the currency of the account' },
    ],
  },
});
