// The first of the two reads that leave without the features (`read-back.ts`, step TADSS07e): which
// request is the read of one campaign, against every request the five wires record, and which row of
// the journal makes it the read-back of a pause under way. The door with it, at the billing stages of
// a real workspace and with the real journal, is in `send-wire.test.ts` and `managed.test.ts`.
import { readdirSync, readFileSync } from 'node:fs';
import type { TenantDb } from '@erp/db';
import { newId } from '@erp/db/id';
import { closeConnections } from '@erp/db/testing';
import { afterAll, describe, expect, it, vi } from 'vitest';
import { wire as googleWire } from '../../../../ads-wire-google/src/index.ts';
import { linkedinAds, wire as linkedinWire } from '../../../../ads-wire-linkedin/src/index.ts';
import { wire as metaWire } from '../../../../ads-wire-meta/src/index.ts';
import { wire as microsoftWire } from '../../../../ads-wire-microsoft/src/index.ts';
import { wire as tiktokWire } from '../../../../ads-wire-tiktok/src/index.ts';
import type { SendInput } from '../../../src/advertising/transport/index.ts';
import type { BuiltAdsPlatform } from '../../../src/advertising/transport/platforms.ts';
import { campaignRead, partsOf, readsBack } from '../../../src/advertising/transport/read-back.ts';
import type { AdsPlatform, WireRequest } from '../../../src/advertising/transport/wire-types.ts';
import { OVERRIDE_HEADERS, REDUCING, SAMPLES } from './requests.ts';
import { DISCOVERY_SAMPLES, PLATFORMS, rowOf } from './support.ts';

// This file shares its worker: it starts and ends with fresh modules (vitest.config.ts).
vi.hoisted(() => vi.resetModules());
afterAll(async () => {
  vi.unstubAllEnvs();
  await closeConnections();
  vi.resetModules();
});

const PACKAGES = new URL('../../../../', import.meta.url);

/** Every request that the fixtures of a wire build, by its file, as the wire writes it. */
const built = (platform: BuiltAdsPlatform): Map<string, WireRequest> => {
  const root = new URL(`ads-wire-${platform}/test/fixtures/`, PACKAGES);
  const files = readdirSync(root, { recursive: true, encoding: 'utf8' });
  return new Map(
    files.sort().flatMap((file): [string, WireRequest][] => {
      if (!/\/build[^/]*\.json$/.test(file)) return [];
      const { request } = JSON.parse(readFileSync(new URL(file, root), 'utf8'));
      // The webhook of a lead form is no request of ours.
      if (request === undefined) return [];
      const { json, body = json, query = {}, ...rest } = request;
      const text = (value: unknown) => (typeof value === 'string' ? value : JSON.stringify(value));
      const members = Object.entries(query).map(([k, v]) => `${k}=${encodeURIComponent(text(v))}`);
      const url = [rest.url, ...(members.length > 0 ? [members.join('&')] : [])].join('?');
      return [[file, { secrets: [], ...rest, url, ...(body ? { body: text(body) } : {}) }]];
    }),
  );
};

/** The files that are the read of one campaign, and that campaign: by the wire, and as a change has it. */
const CAMPAIGNS: Readonly<
  Record<BuiltAdsPlatform, { files: string[]; id: string; objectId: string }>
> = {
  google: { files: ['getObject/build.json'], id: '111', objectId: '111~777~S' },
  meta: { files: ['getObject/build-campaign.json'], id: '4001', objectId: '4001' },
  microsoft: {
    files: ['getObject/build-campaign.json'],
    id: '9000000301',
    objectId: '9000000301',
  },
  tiktok: {
    files: ['getObject/build-campaign.json'],
    id: '7300000000000000001',
    objectId: '7300000000000000001',
  },
  linkedin: {
    files: ['getObject/build-campaign.json', 'readState/build-group.json'],
    id: '610000001',
    objectId: '610000001',
  },
};
const readOf = (platform: BuiltAdsPlatform): WireRequest =>
  built(platform).get(CAMPAIGNS[platform].files[0] as string) as WireRequest;

/**
 * The wires themselves. A recorded request is not always the text a wire writes: Google's fixtures
 * leave the order of a query's fields free. So what `build` gives is asked too.
 */
type Build = (ctx: object, input: object) => WireRequest;
const BUILDS: Readonly<Record<BuiltAdsPlatform, { account: string; builds: Build[] }>> = {
  google: { account: '1234567890', builds: [googleWire.operations.getObject.build as Build] },
  meta: { account: '1001', builds: [metaWire.operations.getObject.build as Build] },
  microsoft: { account: '9000000101', builds: [microsoftWire.operations.getObject.build as Build] },
  tiktok: {
    account: '7000000000000000001',
    builds: [tiktokWire.operations.getObject.build as Build],
  },
  linkedin: {
    account: '510000001',
    builds: [
      linkedinWire.operations.getObject.build as Build,
      linkedinAds.readState.build as Build,
    ],
  },
};
/** The read of the campaign of `CAMPAIGNS`, as each operation of the wire that reads one writes it. */
const builtByWire = (platform: BuiltAdsPlatform): WireRequest[] => {
  const { account, builds } = BUILDS[platform];
  const ctx = {
    accountId: account,
    managerId: readOf(platform).headers.CustomerId ?? null,
    ...{ currency: 'USD', currencyDigits: 2, timeZone: 'UTC', identityId: null },
    now: '2026-12-30T10:00:00.000Z',
  };
  const input = { kind: 'campaign', id: CAMPAIGNS[platform].objectId, parentId: null };
  return builds.map((build) => build(ctx, input));
};

type Change = [what: string, change: (request: WireRequest) => Partial<WireRequest>];
const inUrl = (from: string, to: string): Change => [
  `${from} -> ${to}`,
  ({ url }) => ({ url: url.replace(from, to) }),
];
const inBody = (from: string, to: string): Change => [
  `${from} -> ${to}`,
  ({ body }) => ({ body: String(body).replace(from, to) }),
];

/** One field, one condition, one member or one id more, and what is no campaign. */
const ONE_MORE: Readonly<Record<BuiltAdsPlatform, readonly Change[]>> = {
  google: [
    inBody('campaign.name,', 'campaign.name, campaign.start_date_time,'),
    inBody(' FROM', ', metrics.cost_micros FROM'),
    inBody('campaign.name, ', ''),
    inBody(' LIMIT', " AND campaign.status = 'PAUSED' LIMIT"),
    inBody('= 111', 'IN (111, 112)'),
    inBody('= 111', '= 111 OR campaign.id = 112'),
    inBody('= 111', '!= 111'),
    inBody(' LIMIT 1', ''),
    inBody('LIMIT 1', 'LIMIT 10'),
    inBody('FROM campaign ', 'FROM ad_group '),
    inBody('"}', '","pageToken":"x"}'),
    inBody('"}', '","validateOnly":false}'),
    inBody('{"query"', '{"query":"SELECT customer.id FROM customer","query"'),
    inUrl('googleAds:search', 'googleAds:searchStream'),
    inUrl('googleAds:search', 'googleAds:mutate'),
    inUrl('googleAds:search', 'googleAds:search?alt=json'),
  ],
  meta: [
    inUrl('fields=id', 'fields=id%2Cspend'),
    inUrl('issues_info', 'issues_info%2Cinsights'),
    inUrl('%2Cissues_info', ''),
    inUrl('?fields', '?ids=4002&fields'),
    inUrl('&appsecret', '&limit=5&appsecret'),
    inUrl('4001?', '4001,4002?'),
    inUrl('4001?', '4001/adsets?'),
    inUrl('4001?', 'act_4001?'),
    inUrl('appsecret_proof', 'appsecret%5Fproof'),
    ['a body', () => ({ body: '{}' })],
  ],
  microsoft: [
    inBody('["9000000301"]', '["9000000301","9000000302"]'),
    inBody('["9000000301"]', '[]'),
    inBody('["9000000301"]', '"9000000301"'),
    inBody('"CampaignIds"', '"CampaignId":"1","CampaignIds"'),
    inBody('App, ', ''),
    inBody('ManualCpc, ', 'ManualCpc, Other, '),
    inUrl('Campaigns/QueryByIds', 'Campaigns/QueryByAccountId'),
    inUrl('Campaigns/QueryByIds', 'Campaigns'),
    inUrl('QueryByIds', 'QueryByIds?x=1'),
  ],
  tiktok: [
    inUrl('%5D%7D', '%2C%227300000000000000002%22%5D%7D'),
    inUrl('%5D%7D', '%5D%2C%22campaign_name%22%3A%22x%22%7D'),
    inUrl('STATUS_ALL', 'STATUS_NOT_DELETE'),
    inUrl('campaign_ids', 'adgroup_ids'),
    inUrl('&filtering', '&page=1&filtering'),
    ['a field more', ({ url }) => ({ url: `${url}&fields=%5B%22budget%22%5D` })],
    inUrl('smart_plus/campaign', 'smart_plus/adgroup'),
    inUrl('smart_plus/campaign', 'campaign'),
    ['no filter', ({ url }) => ({ url: url.replace(/&filtering=.*$/, '') })],
    ['a body', () => ({ body: '{}' })],
  ],
  linkedin: [
    ['a query', ({ url }) => ({ url: `${url}?fields=id` })],
    ['an empty query', ({ url }) => ({ url: `${url}?` })],
    ['two ids', ({ url }) => ({ url: `${url},610000002` })],
    ['the list', ({ url }) => ({ url: url.replace(/\/\d+$/, '') })],
    ['the account', ({ url }) => ({ url: url.replace(/\/adCampaignGroups.*$/, '') })],
    ['a path more', ({ url }) => ({ url: `${url}/adCampaigns` })],
    inUrl('adCampaignGroups', 'adCampaigns'),
    ['a body', () => ({ body: '{}' })],
  ],
};

describe.each(PLATFORMS)('%s: the list', (platform) => {
  const read = readOf(platform);
  const { files, id } = CAMPAIGNS[platform];

  it('holds of all that its wire builds the read of one campaign alone', () => {
    const requests = built(platform);
    expect(requests.size).toBeGreaterThan(70);
    const found = [...requests].filter(([, one]) => campaignRead(platform, one) !== null);
    expect(found.map(([file]) => file)).toEqual(files);
    for (const [, one] of found) expect(campaignRead(platform, one)).toBe(id);
  });

  it('holds what its wire itself builds for a campaign', () => {
    const requests = builtByWire(platform);
    expect(requests).toHaveLength(files.length);
    for (const one of requests) expect(campaignRead(platform, one), one.url).toBe(id);
  });

  it('holds none of the pauses, and no other read of the samples', () => {
    for (const { operation, request } of [
      ...REDUCING[platform],
      ...DISCOVERY_SAMPLES.filter((one) => one.platform === platform),
      ...SAMPLES[platform].filter((one) => one.operation !== 'getObject'),
    ])
      expect(campaignRead(platform, request), `${operation} ${request.url}`).toBeNull();
  });

  it.each(ONE_MORE[platform])('not: %s', (_, change) => {
    const other = { ...read, ...change(read) };
    expect(other, 'the change must change something').not.toEqual(read);
    expect(campaignRead(platform, other)).toBeNull();
  });

  it('not with another method, host, version or header', () => {
    const { url, headers } = read;
    const others: Partial<WireRequest>[] = [
      ...(['GET', 'POST', 'PUT', 'PATCH', 'DELETE'] as const)
        .filter((method) => method !== read.method)
        .map((method) => ({ method })),
      { url: url.replace('https://', 'http://') },
      { url: url.replace('https://', 'https://other.') },
      { url: url.replace(/\/v[\d.]+\//, '/v1/').replace('/rest/', '/v2/') },
      { url: `${url}#x` },
      { url: undefined as unknown as string },
      { headers: undefined as unknown as Record<string, string> },
      { headers: {} },
      ...[...OVERRIDE_HEADERS, 'x-restli-method', 'x-other', 'a,b', 'é'].map((name) => ({
        headers: { ...headers, [name]: 'GET' },
      })),
      ...Object.keys(headers).map((name) => ({
        headers: { ...headers, [name.toUpperCase()]: 'x', [name.toLowerCase()]: 'y' },
      })),
    ];
    for (const change of others)
      expect(campaignRead(platform, { ...read, ...change }), JSON.stringify(change)).toBeNull();
  });

  it('not at another platform', () => {
    for (const other of [...PLATFORMS.filter((p) => p !== platform), 'amazon', 'constructor'])
      expect(campaignRead(other as AdsPlatform, read), other).toBeNull();
  });
});

it('Google: the fields of the query in any order, each once and no other', () => {
  const read = readOf('google');
  const [, fields = ''] = /SELECT (.*) FROM/.exec(String(read.body)) ?? [];
  const names = fields.split(', ');
  expect(names).toHaveLength(11);
  const withFields = (list: string[]): WireRequest => ({
    ...read,
    body: String(read.body).replace(fields, list.join(', ')),
  });
  const [first = '', second = '', ...rest] = names;
  // Its wire wrote the status last when its recorded request did not.
  const statusLast = [...names.filter((name) => name !== 'campaign.status'), 'campaign.status'];
  for (const order of [
    statusLast,
    [...names].reverse(),
    [...names].sort(),
    [second, first, ...rest],
  ])
    expect(campaignRead('google', withFields(order)), order.join()).toBe('111');
  for (const wrong of [
    [first, first, ...rest],
    [first, 'metrics.cost_micros', ...rest],
    [first, 'campaign.labels', ...rest],
    [...names, first],
    [first, ...rest],
    [],
  ])
    expect(campaignRead('google', withFields(wrong)), wrong.join()).toBeNull();
  for (const [from, to] of [
    [', ', ','],
    [', ', ',  '],
    [`${first}, `, `${first}, , `],
    [first, `${first} AS x`],
    [first, first.toUpperCase()],
    [first, `${first}\\n`],
  ] as const)
    expect(
      campaignRead('google', { ...read, body: String(read.body).replace(from, to) }),
      `${from} -> ${to}`,
    ).toBeNull();
});

it('a request in its parts: bytes as their text, and nothing that cannot be read', () => {
  const read = readOf('google');
  const bytes = Buffer.from(String(read.body));
  const withBody = (body: unknown) => partsOf({ ...read, body } as WireRequest);
  expect(partsOf(read)).toEqual({
    method: 'POST',
    address: 'googleads.googleapis.com/v26/customers/1234567890/googleAds:search',
    query: null,
    headers: 'authorization,content-type,login-customer-id',
    body: read.body,
  });
  expect(withBody(new Uint8Array(bytes))).toEqual(partsOf(read));
  for (const body of [
    Buffer.concat([bytes, Buffer.from([0xff])]),
    '',
    ` ${read.body}`,
    '{',
    null,
    7,
  ])
    expect(withBody(body), String(body)).toBeNull();
});

// ---------------------------------------------------------------------------------------------
// The journal
// ---------------------------------------------------------------------------------------------

type Row = Record<string, unknown>;
interface Case {
  what: string;
  leaves: boolean;
  row?: Row;
  /** Null: there is none, or it is another workspace's, which its journal does not have. */
  noRow?: true;
  readBackOf?: unknown;
}

const OPEN = { key: 'status', at: '2027-02-10T12:00:00.000Z' };
/** Every state of the row beside the right one, and what else can be wrong with it. */
const casesOf = (platform: BuiltAdsPlatform): Case[] => {
  const { objectId } = CAMPAIGNS[platform];
  const action = (change: Row): Row => ({
    action: { kind: 'set_status', objectId, planKey: null, status: 'paused', ...change },
  });
  return [
    { what: 'a pause', leaves: true },
    { what: 'a removal', leaves: true, row: action({ status: 'removed' }) },
    { what: 'one in doubt', leaves: true, row: { state: 'unknown' } },
    { what: 'no such change', leaves: false, noRow: true },
    { what: 'no change named', leaves: false, readBackOf: undefined },
    ...['', 'x', objectId, 7, null, {}].map((readBackOf) => ({
      what: `no id: ${JSON.stringify(readBackOf)}`,
      leaves: false,
      readBackOf,
    })),
    { what: 'another account', leaves: false, row: { account_id: newId() } },
    ...['proposed', 'waiting', 'ready', 'applied', 'failed', 'refused', 'cancelled'].map(
      (state) => ({ what: state, leaves: false, row: { state } }),
    ),
    { what: 'nothing was about to leave', leaves: false, row: { open_step: null } },
    { what: 'a start', leaves: false, row: action({ status: 'active' }) },
    { what: 'it raises', leaves: false, row: { raising: true } },
    ...['set_budget', 'set_end_day', 'set_account_cap', 'create_campaign'].map((kind) => ({
      what: kind,
      leaves: false,
      row: action({ kind }),
    })),
    { what: 'another campaign', leaves: false, row: action({ objectId: `9${objectId}` }) },
    { what: 'no campaign yet', leaves: false, row: action({ objectId: null }) },
    { what: 'an id that is no text', leaves: false, row: action({ objectId: Number(objectId) }) },
    { what: 'no action', leaves: false, row: { action: null } },
  ];
};

/** What the door answers for each case; `answer` is what the journal says of the row it holds. */
async function verdicts(
  platform: BuiltAdsPlatform,
  { answer = (row: Row) => row, ask = readsBack } = {},
): Promise<string[]> {
  const wrong: string[] = [];
  for (const one of casesOf(platform)) {
    const account = rowOf(platform, newId());
    const id = newId();
    const tenantId = newId();
    const { objectId } = CAMPAIGNS[platform];
    const row = {
      account_id: account.id,
      action: { kind: 'set_status', objectId, planKey: null, status: 'paused' },
      raising: false,
      state: 'sending',
      open_step: OPEN,
      ...one.row,
    };
    const query = async (_text: string, params: unknown[]) => {
      expect(params).toEqual([tenantId, id]);
      return one.noRow ? [] : [answer(row)];
    };
    const db = { tenantId, read: (fn: (tx: unknown) => unknown) => fn({ tenantId, query }) };
    const readBackOf = 'readBackOf' in one ? one.readBackOf : id;
    const input = { db: db as unknown as TenantDb, request: readOf(platform), readBackOf };
    if ((await ask(input as SendInput, account)) !== one.leaves) wrong.push(one.what);
  }
  return wrong;
}

describe.each(PLATFORMS)('%s: the journal', (platform) => {
  it('makes a read the read-back of a pause under way, and of nothing else', async () => {
    expect(await verdicts(platform)).toEqual([]);
  });

  it('planted: the journal not asked, the campaign not compared, the state not asked', async () => {
    const { objectId } = CAMPAIGNS[platform];
    const byRequest: typeof readsBack = async ({ request }, row) =>
      campaignRead(row.platform, request) !== null;
    expect(await verdicts(platform, { ask: byRequest })).toContain('no such change');
    const sameCampaign = (row: Row) => ({
      ...row,
      action: row.action && { ...(row.action as Row), objectId },
    });
    expect(await verdicts(platform, { answer: sameCampaign })).toContain('another campaign');
    const underWay = (row: Row) => ({ ...row, state: 'sending', open_step: OPEN });
    expect(await verdicts(platform, { answer: underWay })).toEqual(
      expect.arrayContaining(['ready', 'applied', 'nothing was about to leave']),
    );
  });
});

it('Google: an id of an ad group, an ad or a keyword names no campaign', async () => {
  for (const objectId of ['111', 'g111', '111~444', 'g111~ad', '111~777~X', '111~777~S~1']) {
    const answer = (row: Row) => ({ ...row, action: { ...(row.action as Row), objectId } });
    expect(await verdicts('google', { answer }), objectId).toEqual([
      'a pause',
      'a removal',
      'one in doubt',
    ]);
  }
});
