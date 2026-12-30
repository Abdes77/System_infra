// The second of the two reads that leave without the features (`figures-read.ts`, step TADSS07e):
// which request reads what an account spent, against every request the five wires record, and which
// route and which report under way it needs. The door with it, at the billing stages of a real
// workspace and with the real routes, is in `send-wire.test.ts` and `managed.test.ts`.
import { readdirSync, readFileSync } from 'node:fs';
import type { AdsRoute, TenantDb } from '@erp/db';
import { newId } from '@erp/db/id';
import { closeConnections } from '@erp/db/testing';
import { afterAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { wire as googleWire } from '../../../../ads-wire-google/src/index.ts';
import { wire as linkedinWire } from '../../../../ads-wire-linkedin/src/index.ts';
import { wire as metaWire } from '../../../../ads-wire-meta/src/index.ts';
import { wire as microsoftWire } from '../../../../ads-wire-microsoft/src/index.ts';
import { wire as tiktokWire } from '../../../../ads-wire-tiktok/src/index.ts';
import {
  type FiguresAsked,
  figuresAsked,
  isFiguresRead,
} from '../../../src/advertising/transport/figures-read.ts';
import type { AccountRef, SendInput } from '../../../src/advertising/transport/index.ts';
import type { BuiltAdsPlatform } from '../../../src/advertising/transport/platforms.ts';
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

/** The routes of the workspace, and how often they were asked for. */
const routes = vi.hoisted(() => ({ held: [] as unknown[], asked: [] as string[] }));
vi.mock('@erp/db', async (importActual) => {
  const actual = await importActual<typeof import('@erp/db')>();
  const platformApi: typeof actual.platformApi = (...args) => ({
    ...actual.platformApi(...args),
    async ads_routes_of(tenantId) {
      routes.asked.push(tenantId);
      return routes.held as AdsRoute[];
    },
  });
  return { ...actual, platformApi };
});
beforeEach(() => {
  routes.held = [];
  routes.asked = [];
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

const inFolder = (folder: string, ...names: string[]) =>
  names.map((name) => `${folder}/${name}.json`);
const REPORT = '30000000000000901';
/** The account the fixtures of a wire name, and its reads of the levels `account` and `campaign`. */
const FIGURES: Readonly<Record<BuiltAdsPlatform, { account: string; files: string[] }>> = {
  google: {
    account: '1234567890',
    files: inFolder(
      'readFigures',
      ...['build-campaign-next', 'build-campaign', 'build-hundred-days', 'build-one-day', 'build'],
    ),
  },
  meta: {
    account: '1001',
    files: inFolder('readFigures', 'build-account', 'build-campaign'),
  },
  microsoft: {
    account: '9000000101',
    files: [
      ...inFolder('submitReport', 'build-account', 'build-one-day', 'build-over-new-year'),
      ...inFolder('submitReport', 'build-zone-newfoundland'),
      ...inFolder('submitReport', 'build-zone-spelled-so-only-in-reports', 'build'),
    ],
  },
  tiktok: {
    account: '7000000000000000001',
    files: inFolder('readFigures', 'build-account', 'build-campaigns'),
  },
  linkedin: { account: '510000001', files: inFolder('readFigures', 'build-campaign', 'build') },
};

/**
 * The wires themselves. A recorded request is not always the text a wire writes (Google's fixtures
 * leave the order of a query's fields free), so what `build` gives is asked too.
 */
type Build = (ctx: object, input: object) => WireRequest;
const BUILDS: Readonly<Record<BuiltAdsPlatform, Build>> = {
  google: googleWire.operations.readFigures?.build as Build,
  meta: metaWire.operations.readFigures?.build as Build,
  microsoft: microsoftWire.operations.submitReport?.build as Build,
  tiktok: tiktokWire.operations.readFigures?.build as Build,
  linkedin: linkedinWire.operations.readFigures?.build as Build,
};
const contextOf = (platform: BuiltAdsPlatform) => ({
  accountId: FIGURES[platform].account,
  managerId: platform === 'microsoft' ? '9000000201' : null,
  ...{ currency: 'USD', currencyDigits: 2, timeZone: 'America/New_York', identityId: null },
  now: '2026-12-30T10:00:00.000Z',
});

const requestsOf = (platform: BuiltAdsPlatform): [string, WireRequest][] => {
  const all = built(platform);
  return FIGURES[platform].files.map((file) => [file, all.get(file) as WireRequest]);
};
/** Whether the request is one of the list: with two accounts it is none, whoever they are. */
const isListed = (asked: FiguresAsked | null): boolean =>
  asked !== null && (asked.kind !== 'figures' || asked.accounts.length === 1);

type Change = [what: string, change: (request: WireRequest) => Partial<WireRequest>];
const inUrl = (from: string | RegExp, to: string): Change => [
  `${from} -> ${to}`,
  ({ url }) => ({ url: url.replace(from, to) }),
];
const inBody = (from: string | RegExp, to: string): Change => [
  `${from} -> ${to}`,
  ({ body }) => ({ body: String(body).replace(from, to) }),
];

/** One field, member, day or id more, or another level: of every accepted request. */
const ONE_MORE: Readonly<Record<BuiltAdsPlatform, readonly Change[]>> = {
  google: [
    inBody('metrics.clicks,', 'metrics.clicks, metrics.ctr,'),
    inBody('segments.date,', 'segments.date, segments.device,'),
    inBody('metrics.clicks, ', ''),
    inBody('\'"', '\' AND campaign.id = 111"'),
    inBody('\'"', '\' LIMIT 5"'),
    inBody(/ WHERE [^"]*/, ''),
    inBody(/BETWEEN '[\d-]+' AND/, "BETWEEN '2026-02-30' AND"),
    inBody(/BETWEEN '[\d-]+' AND/, "BETWEEN '2026-09-12' AND"),
    inBody(/BETWEEN '[\d-]+' AND/, "BETWEEN '2026-12-22' AND"),
    inBody(/BETWEEN .*'"/, "IN ('2026-12-01', '2026-12-02', '2026-12-03')\""),
    inBody(/FROM \w+/, 'FROM ad_group'),
    inBody(/FROM \w+/, 'FROM geographic_view'),
    inBody(/\}$/, ',"pageSize":5}'),
    inBody(/(?:,"pageToken":"\w+")?\}$/, ',"pageToken":""}'),
    inBody(/(?:,"pageToken":"\w+")?\}$/, ',"pageToken":["a"]}'),
    inBody(/(?:,"pageToken":"\w+")?\}$/, ',"pageToken":"a","pageToken":"b"}'),
    inUrl('googleAds:search', 'googleAds:mutate'),
    inUrl('googleAds:search', 'googleAds:searchStream'),
    inUrl('googleAds:search', 'googleAds:search?alt=json'),
    inUrl('customers/1234567890', 'customers/1234567890/customers/1234567891'),
  ],
  meta: [
    inUrl('spend', 'spend%2Creach'),
    inUrl(/level=\w+/, 'level=ad'),
    inUrl(/level=\w+/, 'level=adset'),
    inUrl('time_increment=1', 'time_increment=all_days'),
    inUrl('&limit', '&breakdowns=country&limit'),
    inUrl('limit=250', 'limit=500'),
    inUrl('&appsecret', '&async=1&appsecret'),
    inUrl('&appsecret', '&after=&appsecret'),
    inUrl('&appsecret', '&after=a&after=b&appsecret'),
    inUrl('2026-12-01', '2026-08-29'),
    inUrl('2026-12-01', '2026-12-08'),
    inUrl('2026-12-01', '2026-13-01'),
    inUrl('act_1001', 'act_1001,1002'),
    inUrl('act_1001', '4001'),
    ['a body', () => ({ body: '{}' })],
  ],
  microsoft: [
    inBody('"Spend"', '"Spend","Ctr"'),
    inBody('"Spend",', ''),
    inBody(/"\w+PerformanceReportRequest"/, '"AdGroupPerformanceReportRequest"'),
    inBody(/"\w+PerformanceReportRequest"/, '"SearchQueryPerformanceReportRequest"'),
    inBody('"Aggregation":"Daily"', '"Aggregation":"Hourly"'),
    inBody('["9000000101"]', '["9000000101","9000000102"]'),
    inBody('["9000000101"]', '["9000000101"],"Campaigns":[]'),
    inBody('["9000000101"]', '[]'),
    inBody('["9000000101"]', 'null'),
    inBody('}}}', '},"Filter":null}}'),
    inBody('}}}', '}},"Other":1}'),
    inBody(/"Year":\d{4}/, '"Year":2025'),
    inBody(/"Day":\d+,"Month":\d+/, '"Day":31,"Month":2'),
    inBody(/"Day":\d+,"Month":\d+,"Year":\d+/, '"Day":31,"Month":12,"Year":2027'),
    inUrl('Submit', 'Submit?x=1'),
    inUrl('Submit', 'Other'),
  ],
  tiktok: [
    inUrl('%22spend%22', '%22spend%22%2C%22cpc%22'),
    inUrl('%22stat_time_day%22', '%22stat_time_day%22%2C%22country_code%22'),
    inUrl(/data_level=\w+/, 'data_level=AUCTION_AD'),
    inUrl('report_type=BASIC', 'report_type=BC'),
    inUrl('report_type=BASIC', 'report_type=AUDIENCE'),
    inUrl('&start_date', '&bc_id=7100000000000000001&start_date'),
    inUrl('?advertiser_id', '?advertiser_ids=%5B%227000000000000000001%22%5D&advertiser_id'),
    inUrl('?advertiser_id', '?advertiser_id=7000000000000000001&advertiser_id'),
    inUrl('start_date=2026-12-01', 'start_date=2026-11-30'),
    inUrl('start_date=2026-12-01', 'start_date=2026-12-31'),
    inUrl('page=1&', 'page=0&'),
    inUrl('page_size=1000', 'page_size=10'),
    ['a member more', ({ url }) => ({ url: `${url}&query_lifetime=true` })],
    ['a body', () => ({ body: '{}' })],
  ],
  linkedin: [
    inUrl('impressions', 'impressions,reach'),
    inUrl('impressions,', ''),
    inUrl(/pivot=\w+/, 'pivot=CREATIVE'),
    inUrl(/pivot=\w+/, 'pivot=MEMBER_COUNTRY_V2'),
    inUrl('q=analytics', 'q=statistics'),
    inUrl('DAILY', 'ALL'),
    inUrl(')&fields', ',urn%3Ali%3AsponsoredAccount%3A510000002)&fields'),
    inUrl(
      'accounts=List(',
      'campaigns=List(urn%3Ali%3AsponsoredCampaign%3A140000001)&accounts=List(',
    ),
    inUrl(/start:\(year:\d+,month:\d+,day:\d+\)/, 'start:(year:2026,month:11,day:14)'),
    inUrl(/start:\(year:\d+,month:\d+,day:\d+\)/, 'start:(year:2026,month:12,day:31)'),
    inUrl(/start:\(year:\d+,month:\d+,day:\d+\)/, 'start:(year:2026,month:2,day:30)'),
    inUrl(/dateRange=[^&]*&/, ''),
    ['a member more', ({ url }) => ({ url: `${url}&projection=(elements*(costInUsd))` })],
    ['a body', () => ({ body: '{}' })],
  ],
};

describe.each(PLATFORMS)('%s: the list', (platform) => {
  it('holds of all that its wire builds the two levels, and at Microsoft poll and download', () => {
    const requests = built(platform);
    expect(requests.size).toBeGreaterThan(70);
    const found = [...requests].filter(([, one]) => figuresAsked(platform, one) !== null);
    const { account, files } = FIGURES[platform];
    const more =
      platform === 'microsoft'
        ? [
            'downloadReport/build.json',
            // The list of places lies in the same kind of store, and its address says nothing either:
            // like every download it leaves only while a report of the account is under way.
            ...[...requests.keys()].filter((file) => file.startsWith('placesFile/')),
            'pollReport/build-longest-id.json',
            'pollReport/build.json',
          ]
        : [];
    expect(found.map(([file]) => file).sort()).toEqual([...files, ...more].sort());
    for (const file of files)
      expect(figuresAsked(platform, requests.get(file) as WireRequest), file).toEqual({
        kind: 'figures',
        accounts: [account],
      });
  });

  it('holds what its wire itself builds for the two levels, and nothing below them', () => {
    const days = { from: '2026-12-01', to: '2026-12-07', cursor: null };
    const ask = (level: string) =>
      figuresAsked(platform, BUILDS[platform](contextOf(platform), { level, ...days }));
    for (const level of ['account', 'campaign'])
      expect(ask(level), level).toEqual({ kind: 'figures', accounts: [FIGURES[platform].account] });
    for (const level of ['ad_group', 'ad']) expect(ask(level), level).toBeNull();
  });

  it('holds none of the pauses, of discovery and of the other samples', () => {
    for (const { operation, request } of [
      ...REDUCING[platform],
      ...DISCOVERY_SAMPLES.filter((one) => one.platform === platform),
      ...SAMPLES[platform].filter((one) => !/^(?:poll|download)Report$/.test(one.operation)),
    ]) {
      // Files of a store: see above.
      if (request.method === 'GET' && Object.keys(request.headers).length === 0) continue;
      expect(figuresAsked(platform, request), `${operation} ${request.url}`).toBeNull();
    }
  });

  it.each(ONE_MORE[platform])('not: %s', (_, change) => {
    let changed = 0;
    for (const [file, request] of requestsOf(platform)) {
      const other = { ...request, ...change(request) };
      if (JSON.stringify(other) === JSON.stringify(request)) continue;
      changed += 1;
      expect(isListed(figuresAsked(platform, other)), `${file} ${other.url} ${other.body}`).toBe(
        false,
      );
    }
    expect(changed).toBeGreaterThan(0);
  });

  it('not with another method, host, version or header', () => {
    for (const [file, request] of requestsOf(platform)) {
      const { url, headers } = request;
      const others: Partial<WireRequest>[] = [
        ...(['GET', 'POST', 'PUT', 'PATCH', 'DELETE'] as const)
          .filter((method) => method !== request.method)
          .map((method) => ({ method })),
        { url: url.replace('https://', 'http://') },
        { url: url.replace('https://', 'https://other.') },
        { url: url.replace(/\/v[\d.]+\//, '/v1/').replace('/rest/', '/v2/') },
        { url: `${url}#x` },
        { url: undefined as unknown as string },
        { headers: undefined as unknown as Record<string, string> },
        { headers: {} },
        ...[...OVERRIDE_HEADERS, 'x-restli-method', 'x-other'].map((name) => ({
          headers: { ...headers, [name]: 'GET' },
        })),
        ...Object.keys(headers).map((name) => ({
          headers: { ...headers, [name.toUpperCase()]: 'x', [name.toLowerCase()]: 'y' },
        })),
      ];
      for (const change of others)
        expect(
          figuresAsked(platform, { ...request, ...change }),
          `${file} ${JSON.stringify(change)}`,
        ).toBeNull();
    }
  });

  it('not at another platform', () => {
    for (const other of [...PLATFORMS.filter((p) => p !== platform), 'amazon', 'constructor'])
      for (const [file, request] of requestsOf(platform))
        expect(figuresAsked(other as AdsPlatform, request), `${file} at ${other}`).toBeNull();
  });
});

it('the next page: with the platform’s own token, whatever it holds', () => {
  const first = (platform: BuiltAdsPlatform, file: string) =>
    built(platform).get(`readFigures/${file}.json`) as WireRequest;
  for (const token of ['Qg', 'a"b\\c', 'é=&"}'])
    for (const file of ['build', 'build-campaign']) {
      const google = first('google', file);
      const body = JSON.stringify({ ...JSON.parse(String(google.body)), pageToken: token });
      expect(isListed(figuresAsked('google', { ...google, body })), token).toBe(true);
    }
  for (const file of ['build-account', 'build-campaign'])
    for (const [cursor, isIn] of [
      ['QVFIUg%3D%3D', true],
      ['a{{secret:oauthAccessToken}}', false],
    ] as const) {
      const meta = first('meta', file);
      const url = meta.url.replace('limit=250', `limit=250&after=${cursor}`);
      expect(isListed(figuresAsked('meta', { ...meta, url })), cursor).toBe(isIn);
    }
  for (const file of ['build-account', 'build-campaigns']) {
    const tiktok = first('tiktok', file);
    const url = tiktok.url.replace('page=1&', 'page=27&');
    expect(isListed(figuresAsked('tiktok', { ...tiktok, url }))).toBe(true);
  }
});

describe('Microsoft: the poll and the download', () => {
  const poll = built('microsoft').get('pollReport/build.json') as WireRequest;
  const download = built('microsoft').get('downloadReport/build.json') as WireRequest;

  it('are those its wire itself builds', () => {
    const { pollReport, downloadReport } = microsoftWire.operations as Required<
      typeof microsoftWire.operations
    >;
    const ctx = contextOf('microsoft');
    expect((pollReport.build as Build)(ctx, { reportId: REPORT })).toEqual(poll);
    const days = { level: 'campaign', from: '2026-12-01', to: '2026-12-07' };
    const file = (downloadReport.build as Build)(ctx, { ...days, downloadUrl: download.url });
    expect(figuresAsked('microsoft', file)).toEqual({ kind: 'download' });
  });

  it('says which report a poll asks for', () => {
    expect(figuresAsked('microsoft', poll)).toEqual({ kind: 'poll', reportId: REPORT });
    const longest = built('microsoft').get('pollReport/build-longest-id.json') as WireRequest;
    expect(figuresAsked('microsoft', longest)).toEqual({
      kind: 'poll',
      reportId: '30000000000000901_{a}/b+c="d";é:12345678',
    });
    expect(figuresAsked('microsoft', download)).toEqual({ kind: 'download' });
  });

  it.each<Change>([
    inBody('}', ',"Other":1}'),
    inBody(/"\d+"/, '["30000000000000901"]'),
    inBody(/"\d+"/, '30000000000000901'),
    inBody(/"\d+"/, '""'),
    inBody('{', '{"ReportRequestId":"1",'),
    inUrl('Poll', 'Poll?x=1'),
    ['a header', ({ headers }) => ({ headers: { ...headers, 'x-other': '1' } })],
    ['another method', () => ({ method: 'PUT' })],
    ['no body', () => ({ body: undefined as never })],
  ])('no poll: %s', (_, change) => {
    expect(figuresAsked('microsoft', { ...poll, ...change(poll) })).toBeNull();
  });

  it.each<Change>([
    ['a secret', () => ({ secrets: ['oauthAccessToken'] })],
    inUrl('sig=example', 'sig={{secret:oauthAccessToken}}'),
    ['a header', () => ({ headers: { accept: '*/*' } })],
    ['a body', () => ({ body: '' })],
    ['another method', () => ({ method: 'PUT' })],
    inUrl('example0001.blob.core.windows.net', 'reporting.api.bingads.microsoft.com'),
    inUrl('example0001.blob.core.windows.net', 'blob.core.windows.net.example.test'),
    inUrl('https://', 'http://'),
  ])('no download: %s', (_, change) => {
    expect(figuresAsked('microsoft', { ...download, ...change(download) })).toBeNull();
  });
});

// ---------------------------------------------------------------------------------------------
// The account and the report
// ---------------------------------------------------------------------------------------------

type Route = Pick<AdsRoute, 'platform' | 'kind' | 'externalId' | 'accountId'>;
interface Case {
  what: string;
  leaves: boolean;
  request?: WireRequest;
  readsFigures?: unknown;
  /** The route of the account's row, changed; null: it was given back, or another workspace has it. */
  route?: Partial<Route> | null;
  reports?: string[];
}

const ACCOUNT_ID = newId();
function casesOf(platform: BuiltAdsPlatform): Case[] {
  const all = built(platform);
  const own = requestsOf(platform);
  const below = [...all].filter(
    ([file]) =>
      /^(?:readFigures|submitReport)\//.test(file) && !FIGURES[platform].files.includes(file),
  );
  const [[, first]] = own as [[string, WireRequest]];
  const cases: Case[] = [
    ...own.map(([file, request]) => ({ what: file, leaves: true, request })),
    ...below.map(([what, request]) => ({ what, leaves: false, request })),
    { what: 'without the purpose', leaves: false, readsFigures: undefined },
    ...['true', 1, {}].map((readsFigures) => ({
      what: `the purpose as ${JSON.stringify(readsFigures)}`,
      leaves: false,
      readsFigures,
    })),
    { what: 'given back', leaves: false, route: null },
    { what: 'the route of another row', leaves: false, route: { accountId: newId() } },
    { what: 'the route of another id', leaves: false, route: { externalId: '123' } },
    { what: 'a route of its Page', leaves: false, route: { kind: 'page' } },
    { what: 'a route elsewhere', leaves: false, route: { platform: 'amazon' } },
    { what: 'a change', leaves: false, request: { ...first, method: 'PUT' } },
  ];
  if (platform === 'linkedin' || platform === 'microsoft') {
    const { account } = FIGURES[platform];
    const text = JSON.stringify(first);
    const twice =
      platform === 'linkedin'
        ? text.replace(')&fields', `,urn%3Ali%3AsponsoredAccount%3A${account})&fields`)
        : text.replace('\\"]}', `\\",\\"${account}\\"]}`);
    expect(twice).not.toBe(text);
    cases.push({ what: 'its account twice', leaves: false, request: JSON.parse(twice) });
  }
  if (platform !== 'microsoft') return cases;
  const poll = all.get('pollReport/build.json') as WireRequest;
  const download = all.get('downloadReport/build.json') as WireRequest;
  return [
    ...cases,
    { what: 'the poll', leaves: true, request: poll, reports: ['1', REPORT] },
    { what: 'the poll of another report', leaves: false, request: poll, reports: ['1'] },
    { what: 'a poll and no report', leaves: false, request: poll },
    { what: 'a poll, given back', leaves: false, request: poll, reports: [REPORT], route: null },
    { what: 'the download', leaves: true, request: download, reports: ['1'] },
    { what: 'a download and no report', leaves: false, request: download },
    {
      what: 'a download, given back',
      leaves: false,
      request: download,
      reports: ['1'],
      route: null,
    },
  ];
}

/** The cases that come out wrong with this question. */
async function verdicts(
  platform: BuiltAdsPlatform,
  ask: typeof isFiguresRead = isFiguresRead,
): Promise<string[]> {
  const wrong: string[] = [];
  const externalId = FIGURES[platform].account;
  const row: AccountRef = rowOf(platform, newId(), { id: ACCOUNT_ID, externalId });
  for (const one of casesOf(platform)) {
    const tenantId = newId();
    const route: Route = { platform, kind: 'account', externalId, accountId: ACCOUNT_ID };
    routes.held = one.route === null ? [] : [{ ...route, ...one.route }];
    const query = async (_text: string, params: unknown[]) => {
      expect(params).toEqual([tenantId, ACCOUNT_ID]);
      return (one.reports ?? []).map((report_id) => ({ report_id }));
    };
    const db = { tenantId, read: (fn: (tx: unknown) => unknown) => fn({ tenantId, query }) };
    const input = {
      db: db as unknown as TenantDb,
      request: one.request ?? (requestsOf(platform)[0] as [string, WireRequest])[1],
      readsFigures: 'readsFigures' in one ? one.readsFigures : true,
    };
    if ((await ask(input as SendInput, row)) !== one.leaves) wrong.push(one.what);
    expect(routes.asked.every((asked) => asked === tenantId)).toBe(true);
    routes.asked = [];
  }
  return wrong;
}

describe.each(PLATFORMS)('%s: the account', (platform) => {
  it('leaves for an account the workspace holds, and for no other', async () => {
    expect(await verdicts(platform)).toEqual([]);
  });

  it('planted: the route not asked, the level not asked, the method alone asked', async () => {
    const noRoute: typeof isFiguresRead = async (input, row) => {
      const { platform: at, externalId, id: accountId } = row;
      routes.held = [{ platform: at, kind: 'account', externalId, accountId }];
      return isFiguresRead(input, row);
    };
    expect(await verdicts(platform, noRoute)).toEqual(
      expect.arrayContaining(['given back', 'the route of another row']),
    );
    const files = built(platform);
    const below = [...files].filter(([file]) => /^(?:readFigures|submitReport)\/.*ad/.test(file));
    const texts = new Set(below.map(([, request]) => JSON.stringify(request)));
    const noLevel: typeof isFiguresRead = async (input, row) =>
      texts.has(JSON.stringify(input.request)) || isFiguresRead(input, row);
    const wrong = await verdicts(platform, noLevel);
    expect(wrong.length).toBeGreaterThan(1);
    expect(wrong.every((what) => /^(?:readFigures|submitReport)\/.*ad/.test(what))).toBe(true);
    const { method } = (requestsOf(platform)[0] as [string, WireRequest])[1];
    const byMethod: typeof isFiguresRead = async (input) => input.request.method === method;
    expect(await verdicts(platform, byMethod)).toEqual(expect.arrayContaining(wrong));
  });
});
