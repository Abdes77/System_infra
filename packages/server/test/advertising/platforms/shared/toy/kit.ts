// The toy as a binding would hand it over, and what the speaker's check needs to know of it.
import { createHash } from 'node:crypto';
import type { WireContext } from '../../../../../src/advertising/transport/wire-types.ts';
import { type FixtureSource, readFixtures } from '../fixtures.ts';
import type { SpeakerKit } from '../kit.ts';
import type { AccountFacts, SpeakerLook } from '../speaker.ts';
import type { ForeignId, HearingRule, HearingSubject } from '../speaker-check.ts';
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
