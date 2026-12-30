// The door for an account that no tenant looks after (`own.ts`, `sendForSlot`; step TADMS07c). First
// the list alone: which finished requests may leave when no feature and no plan stands behind them.
// Then the door on the real database, gate and sockets, where our manager's credential could reach
// the account of every tenant.
import { newId } from '@erp/db/id';
import { closeConnections, restoreProcessEnv, withConn } from '@erp/db/testing';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { wire as google } from '../../../../ads-wire-google/src/index.ts';
import { wire as linkedin } from '../../../../ads-wire-linkedin/src/index.ts';
import { wire as meta } from '../../../../ads-wire-meta/src/index.ts';
import { wire as microsoft } from '../../../../ads-wire-microsoft/src/index.ts';
import { wire as tiktok } from '../../../../ads-wire-tiktok/src/index.ts';
import { withManagerRows } from '../../../../db/test/ads-managers-lock.ts';
import { setEgressForTests } from '../../../src/adapters/egress.ts';
import {
  registerPlatformStop,
  type SendAnswer,
  type SlotSendInput,
  sendForSlot,
  setFakeWire,
} from '../../../src/advertising/transport/index.ts';
import { mayOwn } from '../../../src/advertising/transport/own.ts';
import { setPaceScopeForTests } from '../../../src/advertising/transport/pacing.ts';
import {
  ADS_PLATFORMS,
  type BuiltAdsPlatform,
} from '../../../src/advertising/transport/platforms.ts';
import type { AdsPlatform, WireRequest } from '../../../src/advertising/transport/wire-types.ts';
import { foreignId, RAISING, REDUCING, SAMPLES, type Sample } from './requests.ts';
import {
  MANAGERS,
  PLATFORMS,
  type Platforms,
  putManager,
  startPlatforms,
  stubAds,
  stubManagerKey,
} from './support.ts';

// This file shares its worker: it starts and ends with fresh modules (vitest.config.ts).
const envBefore = vi.hoisted(() => {
  vi.resetModules();
  return { ...process.env };
});
afterAll(async () => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
  restoreProcessEnv(envBefore);
  await closeConnections();
  vi.resetModules();
});

const WIRES = { google, meta, microsoft, tiktok, linkedin };

// ---------------------------------------------------------------------------------------------
// The list
// ---------------------------------------------------------------------------------------------

/**
 * Every sample of `requests.ts` that may leave. Whose account it names is not asked here: two of
 * Google's are our manager's own, and `accounts.ts` refuses them. A download is any address on the
 * host of the reports: it carries nothing of ours.
 */
const PASS: Readonly<Record<BuiltAdsPlatform, string>> = {
  google: `
    listAccounts POST /v26/customers/1111111111/googleAds:search
    getAccount POST /v26/customers/1111111111/googleAds:search
    listObjects POST /v26/customers/1111111111/googleAds:search
    getObject POST /v26/customers/1111111111/googleAds:search
    findByMarker POST /v26/customers/1111111111/googleAds:search
    readFigures POST /v26/customers/1111111111/googleAds:search
    setStatus POST /v26/customers/1111111111/googleAds:mutate PAUSED
    setStatus POST /v26/customers/1111111111/googleAds:mutate PAUSED
    setAccountCap POST /v26/customers/1111111111/googleAds:search
    closeAccount POST /v26/customers/2222222222/googleAds:search
  `,
  meta: `
    getAccount GET /v27.0/act_4111111111111111
    listObjects GET /v27.0/act_4111111111111111/campaigns
    findByMarker GET /v27.0/act_4111111111111111/campaigns
    readFigures GET /v27.0/act_4111111111111111/insights
    setStatus POST /v27.0/4333333333333331 PAUSED
    setStatus POST /v27.0/4333333333333333 ARCHIVED
    setAccountCap POST /v27.0/act_4111111111111111
  `,
  microsoft: `
    getAccount POST /CustomerManagement/v13/Account/Query
    listObjects POST /CampaignManagement/v13/Campaigns/QueryByAccountId
    findByMarker POST /CampaignManagement/v13/Campaigns/QueryByAccountId
    submitReport POST /Reporting/v13/GenerateReport/Submit
    pollReport POST /Reporting/v13/GenerateReport/Poll
    downloadReport GET /reports/invented-0001.zip
    setStatus PUT /CampaignManagement/v13/Campaigns Paused
    setStatus PUT /CampaignManagement/v13/Ads Paused
    setStatus PUT /CampaignManagement/v13/Keywords Paused
    setStatus DELETE /CampaignManagement/v13/Campaigns
    setStatus DELETE /CampaignManagement/v13/AdGroups
    setStatus DELETE /CampaignManagement/v13/Ads
    setStatus DELETE /CampaignManagement/v13/Keywords
    placesFile GET /places/invented.zip
  `,
  tiktok: `
    listAccounts GET /open_api/v1.3/advertiser/info/
    getAccount GET /open_api/v1.3/advertiser/info/
    listObjects GET /open_api/v1.3/smart_plus/campaign/get/
    listObjects GET /open_api/v1.3/campaign/get/
    getObject GET /open_api/v1.3/smart_plus/campaign/get/
    findByMarker GET /open_api/v1.3/smart_plus/campaign/get/
    readFigures GET /open_api/v1.3/report/integrated/get/
    setStatus POST /open_api/v1.3/smart_plus/campaign/status/update/ DISABLE
    setStatus POST /open_api/v1.3/smart_plus/ad/status/update/ DELETE
  `,
  linkedin: `
    getAccount GET /rest/adAccounts/511111111
    listObjects GET /rest/adAccounts/511111111/adCampaignGroups
    findByMarker GET /rest/adAccounts/511111111/adCampaignGroups
    readFigures GET /rest/adAnalytics
    setStatus POST /rest/adAccounts/511111111/adCampaignGroups/533333331 PAUSED
    setStatus POST /rest/adAccounts/511111111/creatives/urn%3Ali%3AsponsoredCreative%3A533333333 PENDING_DELETION
    setStatus DELETE /rest/adAccounts/511111111/adCampaignGroups/533333331
    setStatus DELETE /rest/adAccounts/511111111/adCampaigns/533333332
    setStatus DELETE /rest/adAccounts/511111111/creatives/urn%3Ali%3AsponsoredCreative%3A533333333
  `,
};
const linesOf = (text: string): string[] => text.trim().split(/\n\s*/);

/** Operation, method and path, and the status it sets. */
function lineOf({ operation, request }: Sample): string {
  const status = /"(?:\w*[sS]tatus)":"(\w+)"/.exec(String(request.body))?.[1];
  const path = new URL(request.url).pathname;
  return [operation, request.method, path, ...(operation === 'setStatus' && status ? [status] : [])]
    .join(' ')
    .trim();
}
const sampleOf = (platform: BuiltAdsPlatform, operation: string): Sample => {
  const found = SAMPLES[platform].find((s) => s.operation === operation);
  if (found === undefined) throw new Error(`no sample ${platform} ${operation}`);
  return found;
};

/** What the wires build for the look at an account (contract point 24), and what stops it. */
const CONTEXT = {
  currency: 'EUR',
  currencyDigits: 2,
  timeZone: 'Europe/Berlin',
  identityId: null,
  now: '2026-12-25T00:00:00Z',
};
const ids = {
  google: { accountId: '1111111111', managerId: MANAGERS.google },
  meta: { accountId: '4111111111111111', managerId: MANAGERS.meta },
  microsoft: { accountId: '3111111111', managerId: '3222222222' },
  tiktok: { accountId: '7111111111111111111', managerId: MANAGERS.tiktok },
  linkedin: { accountId: '511111111', managerId: null },
};
const CAMPAIGN = {
  google: '1333333331',
  meta: '4333333333333331',
  microsoft: '3555555551',
  tiktok: '7333333333333333331',
  linkedin: '533333331',
};

function looks(platform: BuiltAdsPlatform): [string, WireRequest][] {
  const { operations } = WIRES[platform];
  const ctx = { ...CONTEXT, ...ids[platform] };
  const days = { from: '2026-12-01', to: '2026-12-07' };
  const list = { kind: 'campaign', parentId: null } as const;
  const out: [string, WireRequest | undefined][] = [
    ['getAccount', operations.getAccount.build(ctx, {})],
    ['listObjects', operations.listObjects.build(ctx, { ...list, cursor: null })],
    ...(['account', 'campaign'] as const).flatMap((level): [string, WireRequest | undefined][] => [
      ['readFigures', operations.readFigures?.build(ctx, { level, ...days, cursor: null })],
      ['submitReport', operations.submitReport?.build(ctx, { level, ...days })],
    ]),
    ['pollReport', operations.pollReport?.build(ctx, { reportId: '30000000000000901' })],
  ];
  return out.flatMap(([name, request]) => (request === undefined ? [] : [[name, request]]));
}

/** The pause and the removal of one campaign. Google's campaign id holds more than its number. */
const stops = (platform: BuiltAdsPlatform): WireRequest[] =>
  REDUCING[platform]
    .filter(({ objects }) => objects.length === 1 && objects[0] === CAMPAIGN[platform])
    .map(({ request }) => request);

describe('what may leave without a tenant', () => {
  it.each(PLATFORMS)('%s: of every sample these, and no other', (platform) => {
    const passed = SAMPLES[platform].filter((s) => mayOwn(platform, s.request));
    expect(passed.map(lineOf)).toEqual(linesOf(PASS[platform]));
  });

  it.each(PLATFORMS)('%s: what its real wire builds to look, and each stop', (platform) => {
    const names = looks(platform).map(([name, request]) => {
      expect(mayOwn(platform, request), `${name} ${request.url}`).toBe(true);
      return name;
    });
    expect(new Set(names)).toEqual(
      new Set([
        'getAccount',
        'listObjects',
        ...(platform === 'microsoft' ? ['submitReport', 'pollReport'] : ['readFigures']),
      ]),
    );
    for (const { request } of REDUCING[platform]) expect(mayOwn(platform, request)).toBe(true);
    expect(stops(platform).length).toBeGreaterThan(0);
  });

  it.each(PLATFORMS)('%s: no change that starts, raises or makes something', (platform) => {
    for (const { what, sample } of RAISING[platform])
      expect(mayOwn(platform, sample.request), what).toBe(false);
    const reducing = new Set(REDUCING[platform]);
    const changes = SAMPLES[platform].filter(
      (s) =>
        /^(?:create|set|add|attach|change|end|link|upload|start|subscribe|send|move|accountCap)/.test(
          s.operation,
        ) && !reducing.has(s),
    );
    expect(changes.length).toBeGreaterThan(8);
    const passed = changes.filter((s) => mayOwn(platform, s.request)).map(lineOf);
    // Google's cap is a search of the wire that then always refuses (TADG).
    expect(passed).toEqual(
      linesOf(PASS[platform]).filter((line) => line.startsWith('setAccountCap')),
    );
  });

  it.each(PLATFORMS)('%s: a look in no other form', (platform) => {
    for (const [name, request] of looks(platform)) {
      const { url, method, headers, body } = request;
      const more = `${url}${url.includes('?') ? '&' : '?'}`;
      const first = url.split('?')[1]?.split('&')[0];
      const others: [string, Partial<WireRequest>][] = [
        ...(['GET', 'POST', 'PUT', 'PATCH', 'DELETE'] as const)
          .filter((other) => other !== method)
          .map((other): [string, Partial<WireRequest>] => [other, { method: other }]),
        ['a member more', { url: `${more}x=1` }],
        ['another method in the query', { url: `${more}method=post` }],
        ...(first === undefined
          ? []
          : ([['a member twice', { url: `${more}${first}` }]] as [string, Partial<WireRequest>][])),
        ['a slash more', { url: url.replace(/(\?|$)/, '/$1') }],
        ['another host', { url: url.replace('https://', 'https://x.') }],
        ['no TLS', { url: url.replace('https://', 'http://') }],
        ['a header more', { headers: { ...headers, 'x-other': '1' } }],
        ['a header twice', { headers: { ...headers, AUTHORIZATION: 'x', authorization: 'y' } }],
        ['no headers', { headers: undefined as never }],
        ['no address', { url: undefined as never }],
        ...(body === undefined
          ? ([['a body', { body: '{}' }]] as [string, Partial<WireRequest>][])
          : ([
              ['no body', { body: undefined as never }],
              ['a member more in the body', { body: String(body).replace(/^\{/, '{"X":1,') }],
              ['a space in the body', { body: String(body).replace(/^\{/, '{ ') }],
              ['a list as the body', { body: `[${String(body)}]` }],
            ] as [string, Partial<WireRequest>][])),
      ];
      for (const [what, change] of others)
        expect(mayOwn(platform, { ...request, ...change }), `${name}: ${what}`).toBe(false);
    }
  });

  it('Google: about the account and its campaigns alone', () => {
    const { request } = sampleOf('google', 'getAccount');
    const asks = (query: unknown, more = {}) =>
      mayOwn('google', { ...request, body: JSON.stringify({ query, ...more }) });
    expect(asks('SELECT campaign.id FROM campaign', { pageToken: 'x' })).toBe(true);
    for (const query of [
      'SELECT lead_form_submission_data.id FROM lead_form_submission_data',
      "SELECT asset.id FROM asset WHERE asset.name = ' FROM customer'",
      'SELECT customer_client.id FROM customer_client',
      'SELECT campaign_budget.id FROM campaign_budget',
      'SELECT search_term_view.search_term FROM search_term_view',
      'SELECT a.b from asset FROM customer',
      'SELECT customer.id\nFROM customer',
      ['SELECT customer.id FROM customer'],
      null,
    ])
      expect(asks(query), String(query)).toBe(false);
    expect(asks('SELECT customer.id FROM customer', { validateOnly: true })).toBe(false);
  });

  it('Microsoft: a report of the account or its campaigns, of whole accounts', () => {
    const { request } = sampleOf('microsoft', 'submitReport');
    const { ReportRequest: report } = JSON.parse(String(request.body));
    const asks = (change: object) =>
      mayOwn('microsoft', {
        ...request,
        body: JSON.stringify({ ReportRequest: { ...report, ...change } }),
      });
    expect(asks({})).toBe(true);
    expect(asks({ Type: 'AccountPerformanceReportRequest' })).toBe(true);
    for (const change of [
      { Type: 'SearchQueryPerformanceReportRequest' },
      { Type: ['AccountPerformanceReportRequest'] },
      { Scope: null },
      { Scope: {} },
      { Scope: { ...report.Scope, Campaigns: [{ CampaignId: '1' }] } },
      { ReportName: 'x' },
    ])
      expect(asks(change), JSON.stringify(change)).toBe(false);
  });

  it('Microsoft: the download without a credential, a body or a header', () => {
    const { request } = sampleOf('microsoft', 'downloadReport');
    for (const change of [
      { secrets: ['oauthAccessToken'] as const },
      { headers: { authorization: 'Bearer {{secret:oauthAccessToken}}' } },
      { headers: { range: 'bytes=0-1' } },
      { body: '' },
      { method: 'PUT' as const },
      { method: 'DELETE' as const },
    ])
      expect(
        mayOwn('microsoft', { ...request, ...change } as WireRequest),
        JSON.stringify(change),
      ).toBe(false);
    // Only Microsoft has a host that is no API.
    for (const platform of PLATFORMS.filter((p) => p !== 'microsoft'))
      expect(mayOwn(platform, request)).toBe(false);
  });

  it('Meta’s cap: `spend_cap` alone, once, in the body, on the account itself, and never 0', () => {
    const { request } = sampleOf('meta', 'setAccountCap');
    const { url } = request;
    const cap = (body: string | undefined, change: Partial<WireRequest> = {}) =>
      mayOwn('meta', { ...request, ...change, body } as WireRequest);
    for (const amount of ['23.50', '0.01', '1500', '5000.5'])
      expect(cap(`{"spend_cap":"${amount}"}`), amount).toBe(true);
    for (const body of [
      '{"spend_cap":"1","name":"x"}',
      '{"spend_cap":"1","spend_cap_action":"delete"}',
      '{"spend_cap_action":"reset"}',
      '{"spend_cap":"1","spend_cap":"2"}',
      '{"spend_cap":"1","Spend_cap":"2"}',
      '{"SPEND_CAP":"1"}',
      '{"spend_cap":"1","account_status":1}',
      '{"account_status":1}',
      '{ "spend_cap":"1"}',
      '[{"spend_cap":"1"}]',
      'spend_cap=1',
      '{}',
      undefined,
      // No cap at Meta.
      '{"spend_cap":"0"}',
      '{"spend_cap":"0.00"}',
      '{"spend_cap":0}',
      '{"spend_cap":""}',
      '{"spend_cap":null}',
      '{"spend_cap":"-1"}',
      '{"spend_cap":"1e9"}',
      '{"spend_cap":100}',
      '{"spend_cap":["1"]}',
    ])
      expect(cap(body), body).toBe(false);
    const right = '{"spend_cap":"1"}';
    for (const other of [
      url.replace('?', '?spend_cap=5&'),
      `${url}&spend_cap=5`,
      `${url}&name=x`,
      url.split('?')[0] ?? '',
      url.replace('act_', ''),
      url.replace('?', '/?'),
      url.replace('?', '/campaigns?'),
      url.replace('v27.0', 'v26.0'),
    ])
      expect(cap(right, { url: other }), other).toBe(false);
    expect(cap(right, { method: 'PUT' })).toBe(false);
    expect(cap(right, { headers: { ...request.headers, 'x-other': '1' } })).toBe(false);
  });

  it('a request of one platform at no other, and none at a platform that is not built', () => {
    for (const platform of PLATFORMS)
      for (const s of SAMPLES[platform])
        for (const other of [...PLATFORMS, 'amazon', 'constructor', ''])
          if (other !== platform)
            expect(mayOwn(other as AdsPlatform, s.request), `${other}: ${lineOf(s)}`).toBe(false);
  });
});

// ---------------------------------------------------------------------------------------------
// The door
// ---------------------------------------------------------------------------------------------

describe('sendForSlot', () => {
  let world: Platforms;
  let log: ReturnType<typeof vi.spyOn>;
  let release: (() => Promise<void>) | undefined;
  let scope = '';

  beforeAll(async () => {
    world = await startPlatforms();
    release = await withManagerRows();
  }, 120_000);
  beforeEach(async () => {
    world.reset();
    stubAds();
    stubManagerKey();
    setEgressForTests(world.gate());
    nextScope();
    log = vi.spyOn(console, 'error').mockImplementation(() => {});
    for (const platform of PLATFORMS) await putManager(platform);
  });
  afterAll(async () => {
    await release?.();
    await world?.close();
  });

  /** The window of our app is one of a second, and these cases are many. */
  const nextScope = () => {
    scope = `${newId()}:`;
    setPaceScopeForTests(scope);
  };
  const refused = (reason: string, retryAfterMs: number | null = null) => ({
    kind: 'not_sent',
    reason,
    retryAfterMs,
  });

  const slotOf = (
    platform: BuiltAdsPlatform,
    change: Partial<SlotSendInput['slot']> = {},
  ): SlotSendInput['slot'] => ({
    id: newId(),
    platform,
    externalId: ids[platform].accountId,
    parentExternalId: ids[platform].managerId,
    ...change,
  });
  /** A sample as `managed/` would send it, with every id vouched for. */
  const inputOf = (s: Sample, change: Partial<SlotSendInput> = {}): SlotSendInput => ({
    slot: slotOf(s.platform, { externalId: s.account, parentExternalId: s.manager }),
    hosts: ADS_PLATFORMS[s.platform].hosts,
    request: s.request,
    accountOf: () => (s.accountOf === 'throws' ? null : s.accountOf),
    objects: { ids: [...s.objects, ...s.identities], owned: async () => true },
    priority: 'safety',
    ...change,
  });
  /** Refused, nothing sent, and one line with the id of our slot. */
  const wrong = async (input: SlotSendInput, what: string): Promise<void> => {
    log.mockClear();
    expect(await sendForSlot(input), what).toEqual(refused('wrong_account'));
    const { id: slotId, platform } = input.slot;
    expect(log.mock.calls, what).toEqual([['ads.wrong_account', { slotId, platform }]]);
    expect([world.api.length, world.tokens.length], what).toEqual([0, 0]);
  };

  describe.each(PLATFORMS)('%s', (platform) => {
    const passing = SAMPLES[platform].filter((s) => mayOwn(platform, s.request));
    const ofRow = passing.filter((s) => s.account !== MANAGERS[platform] && s.kind !== 'manager');
    // Google's account without a manager is no account of ours.
    const ours = ofRow.filter((s) => platform !== 'google' || s.manager === MANAGERS.google);

    it('sends each sample on the list once with our credential, and no other sample', async () => {
      expect(ours.length).toBeGreaterThan(3);
      const { access } = await putManager(platform);
      for (const s of ours) {
        nextScope();
        world.api.length = 0;
        // The one host of the reports that the server here stands for.
        const url = s.request.url.replace('fakereports0001', 'store');
        const answer = await sendForSlot(inputOf(s, { request: { ...s.request, url } }));
        expect(answer.kind, lineOf(s)).toBe('answered');
        expect(world.api.map(({ body }) => body)).toEqual([s.request.body ?? '']);
        const [sent] = world.api;
        if (s.request.secrets.length > 0)
          expect(sent?.headers.authorization ?? sent?.headers['access-token']).toContain(access);
      }
      expect(log).not.toHaveBeenCalled();
      world.reset();
      const others = [
        ...SAMPLES[platform].filter((s) => !passing.includes(s)),
        ...RAISING[platform].map(({ sample }) => sample),
      ];
      for (const s of others) await wrong(inputOf(s), lineOf(s));
    }, 30_000);

    it('looks with what the real wire builds and reads back whose it is', async () => {
      const { accountOf, hosts } = WIRES[platform];
      for (const [name, request] of looks(platform)) {
        nextScope();
        const objects = { ids: ['30000000000000901'], owned: async () => true };
        const input = {
          slot: slotOf(platform),
          hosts,
          request,
          accountOf,
          ...(name === 'pollReport' ? { objects } : {}),
        };
        expect((await sendForSlot(input)).kind, name).toBe('answered');
      }
      expect(log).not.toHaveBeenCalled();
    });

    it('refuses the account of somebody else, in address, body and header', async () => {
      let seen = 0;
      const places = new Set<string>();
      for (const s of ofRow)
        for (const { what, request } of s.swapped) {
          seen += 1;
          places.add(/ in (\w+)/.exec(what)?.[1] ?? what);
          try {
            expect(await sendForSlot(inputOf(s, { request })), what).toEqual(
              refused('wrong_account'),
            );
          } catch (error) {
            expect((error as Error).message, what).toMatch(/^advertising request: /);
          }
        }
      expect(seen).toBeGreaterThan(100);
      expect(places.size).toBeGreaterThan(0);
      expect(world.api).toHaveLength(0);
      // The whole request of another account, with its own true `accountOf`: for T1's slot.
      const { accountOf, operations } = WIRES[platform];
      const other = foreignId(ids[platform].accountId);
      const ctx = { ...CONTEXT, ...ids[platform], accountId: other };
      const request = operations.getAccount.build(ctx, {});
      const { hosts } = WIRES[platform];
      await wrong({ slot: slotOf(platform), hosts, request, accountOf }, 'the account of T2');
      const mine = () => ids[platform].accountId;
      await wrong({ slot: slotOf(platform), hosts, request, accountOf: mine }, 'and a lie');
    }, 60_000);

    it('refuses what nobody vouched for, and what `owned` does not say is ours', async () => {
      const named = ofRow.filter((s) => s.objects.length > 0 && s.operation === 'setStatus');
      expect(named.length).toBeGreaterThan(0);
      for (const s of named)
        for (const objects of [
          undefined,
          { ids: s.objects, owned: async () => false },
          { ids: s.objects, owned: (async () => 'yes') as unknown as () => Promise<boolean> },
          { ids: s.objects.map(foreignId), owned: async () => true },
          {
            ids: s.objects,
            owned: async () => {
              throw new Error('no');
            },
          },
        ]) {
          const { objects: _, ...rest } = inputOf(s);
          await wrong({ ...rest, ...(objects === undefined ? {} : { objects }) }, lineOf(s));
        }
      const [s] = named as [Sample];
      const owned = vi.fn(async () => true);
      await sendForSlot(inputOf(s, { objects: { ids: s.objects, owned } }));
      expect(owned.mock.calls).toEqual([[[...s.objects]]]);
    });

    it('refuses our manager itself, and an account below another manager', async () => {
      const { accountOf, hosts, operations } = WIRES[platform];
      const own = `${ids[platform].accountId}`;
      const request = operations.getAccount.build({ ...CONTEXT, ...ids[platform] }, {});
      const input = { slot: slotOf(platform), hosts, request, accountOf };
      await putManager(platform, { externalId: own });
      await wrong({ ...input, slot: slotOf(platform, { parentExternalId: null }) }, 'the manager');
      if (!['google', 'meta', 'tiktok'].includes(platform)) return;
      await putManager(platform);
      const parentExternalId = foreignId(MANAGERS[platform]);
      await wrong({ ...input, slot: slotOf(platform, { parentExternalId }) }, 'another manager');
    });

    it('takes an id in digits alone, before anything of the caller is asked', async () => {
      const accountOf = vi.fn(() => null);
      const s = sampleOf(platform, 'getAccount');
      for (const externalId of [
        '',
        'abc',
        `act_${s.account}`,
        `${s.account} `,
        `${s.account}\n`,
        `-${s.account}`,
        '1'.repeat(31),
        '*',
        '١٢٣',
        null as unknown as string,
      ])
        await wrong(
          inputOf(s, { slot: slotOf(platform, { externalId }), accountOf }),
          `${externalId}`,
        );
      expect(accountOf).not.toHaveBeenCalled();
    });

    it('sends nothing while the platform is stopped or not available', async () => {
      for (const s of ours) {
        registerPlatformStop(async () => true);
        expect(await sendForSlot(inputOf(s))).toEqual(refused('platform_stopped', 60_000));
        // Sealed between the check and the moment it leaves.
        const answers = [false, true];
        registerPlatformStop(async () => answers.shift() ?? true);
        nextScope();
        expect(await sendForSlot(inputOf(s))).toEqual(refused('platform_stopped', 60_000));
        expect(answers).toEqual([]);
      }
      registerPlatformStop(null);
      vi.stubEnv(ADS_PLATFORMS[platform].env[0] ?? '', '');
      expect(await sendForSlot(inputOf(ours[0] as Sample))).toEqual(refused('not_available'));
      expect(world.api).toHaveLength(0);
    });
  });

  it('refuses a look that `own.ts` lets pass and whose answer would hold more than the account', async () => {
    const built = (platform: BuiltAdsPlatform, name: string): WireRequest => {
      const found = looks(platform).find(([known]) => known === name)?.[1];
      if (found === undefined) throw new Error(`no ${name} at ${platform}`);
      return found;
    };
    /** The request with one text in place of another, which must stand in it. */
    const changed = (request: WireRequest, part: 'url' | 'body', from: RegExp, to: string) => {
      const text = String(request[part]);
      expect(text).toMatch(from);
      return { ...request, [part]: text.replace(from, to) };
    };
    const account = built('meta', 'getAccount');
    const fields = (names: string) => changed(account, 'url', /fields=[^&]*/, `fields=${names}`);
    const cases: [BuiltAdsPlatform, string, WireRequest][] = [
      ['meta', 'every account of our business', fields('business%7Bowned_ad_accounts%7D')],
      ['meta', 'a list of accounts by its bare name', fields('id%2Cowned_ad_accounts')],
      ['meta', 'the people of the account', fields('id%2Cusers')],
      [
        'microsoft',
        'a report of no account, so of all our user sees',
        changed(
          built('microsoft', 'submitReport'),
          'body',
          /"AccountIds":\[[^\]]*\]/,
          '"AccountIds":[]',
        ),
      ],
      [
        'tiktok',
        'the report of a Business Center',
        changed(built('tiktok', 'readFigures'), 'url', /report_type=BASIC/, 'report_type=BC'),
      ],
      [
        'google',
        'the customers below a manager',
        changed(
          built('google', 'getAccount'),
          'body',
          /^.*$/s,
          '{"query":"SELECT customer_client.id FROM customer"}',
        ),
      ],
    ];
    for (const [platform, what, request] of cases) {
      // The list of `own.ts` reads names, not values: what an answer can hold is `reach.ts`.
      expect(mayOwn(platform, request), what).toBe(true);
      const input = { slot: slotOf(platform), hosts: WIRES[platform].hosts, request };
      await wrong({ ...input, accountOf: () => ids[platform].accountId }, what);
    }
  });

  it('counts in the window of our app, and in the reserve only as a pause', async () => {
    const s = sampleOf('linkedin', 'getAccount');
    const used = async () => {
      const rows = await withConn('migrator', 'platform', (c) =>
        c.query('select used from platform.ads_pace where bucket = $1 order by window_start', [
          `${scope}app`,
        ]),
      );
      return rows.reduce((sum, row) => sum + Number(row.used), 0);
    };
    for (const priority of ['normal', 'safety', undefined] as const)
      expect((await sendForSlot(inputOf(s, { priority }))).kind).toBe('answered');
    expect(await used()).toBe(3);
  });

  it('a request that no wire builds is a TypeError with its line, and nothing is sent', async () => {
    const s = sampleOf('meta', 'getAccount');
    const slot = slotOf('meta');
    for (const change of [
      { hosts: ['evil.example.test'] },
      { request: { ...s.request, secrets: ['oauthAccessToken'] as const } },
    ]) {
      log.mockClear();
      await expect(sendForSlot(inputOf(s, { slot, ...change }))).rejects.toThrow(TypeError);
      expect(log.mock.calls).toEqual([
        ['ads.wrong_account', { slotId: slot.id, platform: 'meta' }],
      ]);
    }
    expect(world.api).toHaveLength(0);
  });

  it('judges the request it was given, not what the caller makes of it meanwhile', async () => {
    const s = sampleOf('meta', 'setAccountCap');
    const request = { ...s.request };
    const seen: WireRequest[] = [];
    setFakeWire(async (_, sent): Promise<SendAnswer> => {
      seen.push(sent);
      return { kind: 'lost', code: 'faked' };
    });
    const input = inputOf(s, {
      request,
      accountOf: (copy) => {
        for (const one of [request, copy]) one.body = '{"spend_cap":"0"}';
        return s.accountOf as string;
      },
    });
    expect(await sendForSlot(input)).toEqual({ kind: 'lost', code: 'faked' });
    expect(seen).toEqual([s.request]);
  });
});

afterEach(() => {
  registerPlatformStop(null);
  setFakeWire(null);
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
});
afterAll(() => {
  setEgressForTests(null);
  setPaceScopeForTests(null);
});
