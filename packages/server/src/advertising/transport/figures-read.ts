// The spending figures of an account the workspace holds (step TADSS07e): the second of the two reads
// that leave without the features. What an account spent in its last days must be read and booked, or
// no refund and no deletion ends without staff.
//
// The caller says `readsFigures`. That proves nothing; two things do, and both must hold:
// - the request is on the list below, whole: the wires' reads of figures (`packages/ads-wire-*`) for
//   the levels `account` and `campaign`, word for word but for the account, the days and the page.
//   Never by its method: a `POST` to Meta's `insights` starts a job there, and Google's and Microsoft's
//   reads are `POST`s. No ad group, ad or keyword, no search words, no country, no list of objects:
//   the money needs the two levels alone;
// - the workspace still holds the account: its route in `platform.ads_routes`, the one list that holds
//   over all workspaces. A row can outlive its account. The route of a managed account stays after
//   it was closed, and its last days are wanted.
// That the request names this account and no other is decided behind it, as for every request.
//
// Microsoft's poll names a report and its download nothing at all, so both leave only while a report
// of this account is under way in `tenant.ads_reads`.
import { platformApi } from '@erp/db';
import { routeText } from '../accounts/routes.ts';
import { addDays } from '../core/clock.ts';
import type { AccountRef, SendInput } from './index.ts';
import type { BuiltAdsPlatform } from './platforms.ts';
import { encoded, type Form, formOf, partsOf, readAs } from './read-back.ts';
import { addressParts, isDownloadHost } from './request.ts';
import type { AdsPlatform, WireRequest } from './wire-types.ts';

const HOLES = {
  account: String.raw`\d{1,30}`,
  from: String.raw`\d{4}-\d\d-\d\d`,
  to: String.raw`\d{4}-\d\d-\d\d`,
  /** A day in three numbers, as LinkedIn and Microsoft write it. */
  fromYear: String.raw`\d{4}`,
  fromMonth: String.raw`[1-9]\d?`,
  fromDay: String.raw`[1-9]\d?`,
  toYear: String.raw`\d{4}`,
  toMonth: String.raw`[1-9]\d?`,
  toDay: String.raw`[1-9]\d?`,
  /** Google's token is a text of JSON, Meta's cursor a value of the address; the first page has none. */
  pageToken: String.raw`(?:,"pageToken":"(?:[^"\\]|\\.)+")?`,
  after: String.raw`(?:&after=[\w.~%!*'()-]+)?`,
  page: String.raw`[1-9]\d{0,8}`,
  /** More than one is not the wire's: `isFiguresRead` says what becomes of it. */
  urns: String.raw`urn%3Ali%3AsponsoredAccount%3A\d{1,30}(?:,urn%3Ali%3AsponsoredAccount%3A\d{1,30})*`,
  ids: String.raw`"\d{1,30}"(?:,"\d{1,30}")*`,
  zone: '[A-Za-z]{1,60}',
};

/** One request of the list; `days`: the most it may cover, the first and the last included. */
interface Listed {
  form: Form;
  days: number;
}

const google = (fields: string, table: string): Listed => ({
  // The wire's own most; no reading of ours is longer (`figureDays` of a binding: 90).
  days: 100,
  form: formOf(
    'POST',
    'googleads.googleapis.com/v26/customers/<account>/googleAds:search',
    {
      body: `{"query":"SELECT ${fields}, segments.date, metrics.cost_micros, metrics.impressions, metrics.clicks, metrics.conversions, metrics.conversions_value FROM ${table} WHERE segments.date BETWEEN '<from>' AND '<to>'"<pageToken>}`,
    },
    HOLES,
  ),
});

const meta = (level: string, filtering = ''): Listed => ({
  // Its wire has no most: the same as Google's.
  days: 100,
  form: formOf(
    'GET',
    'graph.facebook.com/v27.0/act_<account>/insights',
    {
      query: [
        `level=${level}`,
        `time_range=${encoded('{"since":"<from>","until":"<to>"}')}`,
        'time_increment=1',
        `action_attribution_windows=${encoded('["7d_click","1d_view"]')}`,
        `fields=${encoded(`${level}_id,spend,impressions,inline_link_clicks,actions,action_values`)}`,
        ...(filtering === '' ? [] : [`filtering=${encoded(filtering)}`]),
        'limit=250<after>',
        'appsecret_proof={{secret:appSecretProof}}',
      ].join('&'),
    },
    HOLES,
  ),
});

const microsoft = (type: string, id: string): Listed => ({
  days: 100,
  form: formOf(
    'POST',
    'reporting.api.bingads.microsoft.com/Reporting/v13/GenerateReport/Submit',
    {
      body: `{"ReportRequest":{"Type":"${type}PerformanceReportRequest","Format":"Csv","FormatVersion":"2.0","ExcludeColumnHeaders":false,"ExcludeReportHeader":true,"ExcludeReportFooter":true,"ReturnOnlyCompleteData":false,"Aggregation":"Daily","Columns":["TimePeriod","AccountId",${id}"Spend","Impressions","Clicks","ConversionsQualified","Revenue"],"Scope":{"AccountIds":[<ids>]},"Time":{"CustomDateRangeStart":{"Day":<fromDay>,"Month":<fromMonth>,"Year":<fromYear>},"CustomDateRangeEnd":{"Day":<toDay>,"Month":<toMonth>,"Year":<toYear>},"ReportTimeZone":"<zone>"}}}`,
    },
    HOLES,
  ),
});

const tiktok = (level: string, id: string, filtering = ''): Listed => ({
  days: 30,
  form: formOf(
    'GET',
    'business-api.tiktok.com/open_api/v1.3/report/integrated/get/',
    {
      query: [
        'advertiser_id=<account>&service_type=AUCTION&report_type=BASIC',
        `data_level=${level}`,
        `dimensions=${encoded(`["${id}","stat_time_day"]`)}`,
        `metrics=${encoded('["spend","impressions","clicks","onsite_form","form","total_complete_payment_rate"]')}`,
        ...(filtering === '' ? [] : [`filtering=${encoded(filtering)}`]),
        'start_date=<from>&end_date=<to>&page=<page>&page_size=1000',
      ].join('&'),
    },
    HOLES,
  ),
});

const linkedin = (pivot: string, days: number): Listed => ({
  days,
  form: formOf(
    'GET',
    'api.linkedin.com/rest/adAnalytics',
    {
      query: `q=analytics&pivot=${pivot}&timeGranularity=DAILY&dateRange=(start:(year:<fromYear>,month:<fromMonth>,day:<fromDay>),end:(year:<toYear>,month:<toMonth>,day:<toDay>))&accounts=List(<urns>)&fields=dateRange,pivotValues,costInLocalCurrency,impressions,clicks,oneClickLeads,conversionValueInLocalCurrency`,
    },
    HOLES,
  ),
});

/** Per platform the level `account`, then `campaign`. */
const LIST: Readonly<Record<BuiltAdsPlatform, readonly Listed[]>> = {
  google: [
    google('customer.id', 'customer'),
    google('campaign.id, campaign.campaign_budget, campaign.advertising_channel_type', 'campaign'),
  ],
  meta: [
    meta('account'),
    meta(
      'campaign',
      '[{"field":"campaign.effective_status","operator":"IN","value":["ACTIVE","PAUSED","IN_PROCESS","WITH_ISSUES","ARCHIVED"]}]',
    ),
  ],
  microsoft: [microsoft('Account', ''), microsoft('Campaign', '"CampaignId",')],
  tiktok: [
    tiktok('AUCTION_ADVERTISER', 'advertiser_id'),
    tiktok(
      'AUCTION_CAMPAIGN',
      'campaign_id',
      String.raw`[{"field_name":"campaign_status","filter_type":"IN","filter_value":"[\"STATUS_ALL\"]"}]`,
    ),
  ],
  linkedin: [linkedin('ACCOUNT', 31), linkedin('CAMPAIGN_GROUP', 7)],
};

const POLL = formOf(
  'POST',
  'reporting.api.bingads.microsoft.com/Reporting/v13/GenerateReport/Poll',
  { body: '{"ReportRequestId":"<report>"}' },
  // Any text of JSON: the page of Microsoft allows every character.
  { report: String.raw`(?:[^"\\]|\\.){1,500}` },
);

/** What a request of the list is about. */
export type FiguresAsked =
  /** The accounts it names; the wires name one. */
  | { kind: 'figures'; accounts: readonly string[] }
  | { kind: 'poll'; reportId: string }
  | { kind: 'download' };

/** Whether both are days that exist, in order, and no more than `most` of them. */
function isRange(hit: Readonly<Record<string, string>>, most: number): boolean {
  const day = (end: 'from' | 'to'): string =>
    hit[end] ??
    [`${end}Year`, `${end}Month`, `${end}Day`]
      .map((part) => (hit[part] ?? '').padStart(2, '0'))
      .join('-');
  const [from, to] = [day('from'), day('to')];
  // Throws for a day that does not exist. Real days compare as text.
  return addDays(from, 0) <= addDays(to, 0) && to <= addDays(from, most - 1);
}

/** The file of a finished report: an address that is its own right to read, and nothing beside it. */
function isDownload({ method, url, headers, body, secrets }: WireRequest): boolean {
  const at = addressParts(url);
  return (
    method === 'GET' &&
    at !== null &&
    isDownloadHost('microsoft', at.host) &&
    !url.includes('{') &&
    secrets.length === 0 &&
    Object.keys(headers).length === 0 &&
    body === undefined
  );
}

/** Which read of figures the request is, whole; null for every other request. Never throws. */
export function figuresAsked(platform: AdsPlatform, request: WireRequest): FiguresAsked | null {
  if (!Object.hasOwn(LIST, platform)) return null;
  const built = platform as BuiltAdsPlatform;
  try {
    if (built === 'microsoft' && isDownload(request)) return { kind: 'download' };
    const parts = partsOf(request);
    if (parts === null) return null;
    for (const { form, days } of LIST[built]) {
      const hit = readAs(built, form, parts);
      if (hit === null) continue;
      if (!isRange(hit, days)) return null;
      const accounts = (hit.account ?? hit.urns ?? hit.ids ?? '').split(',');
      return {
        kind: 'figures',
        accounts: accounts.map((one) => /\d+(?="?$)/.exec(one)?.[0] ?? ''),
      };
    }
    const report = built === 'microsoft' ? readAs(built, POLL, parts)?.report : undefined;
    return report === undefined ? null : { kind: 'poll', reportId: JSON.parse(`"${report}"`) };
  } catch {
    return null;
  }
}

/** Whether the workspace holds the account of the row at this moment, under the row's own id. */
async function isHeld(
  tenantId: string,
  { id, platform, externalId }: AccountRef,
): Promise<boolean> {
  const text = routeText('account', { platform, externalId, namedAs: undefined });
  const routes = await platformApi().ads_routes_of(tenantId);
  return routes.some(
    (route) =>
      route.kind === 'account' &&
      route.platform === platform &&
      route.accountId === id &&
      route.externalId === text,
  );
}

/** Whether a report of the account is under way: the one with this id, for null any one. */
async function hasReport(
  db: SendInput['db'],
  accountId: string,
  reportId: string | null,
): Promise<boolean> {
  const reads = await db.read((tx) =>
    tx.query<{ report_id: string }>(
      `select report_id from tenant.ads_reads
        where tenant_id = $1::uuid and account_id = $2::uuid and report_id is not null`,
      [tx.tenantId, accountId],
    ),
  );
  return reads.some((read) => reportId === null || read.report_id === reportId);
}

/** Whether the request reads the spending figures of the row's account, which the workspace holds. */
export async function isFiguresRead(input: SendInput, row: AccountRef): Promise<boolean> {
  if (input.readsFigures !== true) return false;
  const asked = figuresAsked(row.platform, input.request);
  if (asked === null) return false;
  // The same account twice is no request of a wire. With another one among them it goes on to the
  // check of the account, which refuses it for that and tells staff; `feature_off` would not.
  if (asked.kind === 'figures' && asked.accounts.length > 1)
    if (asked.accounts.every((id) => id === row.externalId)) return false;
  if (!(await isHeld(input.db.tenantId, row))) return false;
  return (
    asked.kind === 'figures' ||
    hasReport(input.db, row.id, asked.kind === 'poll' ? asked.reportId : null)
  );
}
