// What our own jobs may ask of an account under our manager that no tenant looks after any more
// (step TADMS07c; autobuild/steps/TADM-contract.md section 6, points 24 and 26): its tenant is
// closed, deleted or gone, so no feature key and no plan stands behind the request. They look, they
// stop and they cap; whoever asks, and whatever it says it wants, nothing else passes:
// - a read of the account, of its campaigns and of its figures, in the form its wire writes. No
//   other table, object or list: leads and search terms are of people, and no job of ours needs them;
// - a pause or a removal (`onlyReduces`);
// - Meta alone: the cap of the account.
//
// The finished request alone must prove it. A method, host, path, header or member that is not
// written here is a no, and so is one written another way or twice. A wire that asks for more adds it
// here after a look at what it can change and whom its answer can name.
//
// Whose account a request names is not decided here: `accounts.ts` and `reach.ts` run after it, as
// for every managed account. Pure, and it takes any request: it runs before `checkRequest`.
import type { BuiltAdsPlatform } from './platforms.ts';
import { onlyReduces } from './reduces.ts';
import { addressParts, bodyText, isDownloadHost, queryMembers } from './request.ts';
import type { AdsPlatform, WireRequest } from './wire-types.ts';

/**
 * The account's id as a slot must have it: the strictest form of the tree (`managed/tasks.ts`). A
 * slot can hold any visible sign, and `index.ts` takes letters for the accounts of tenants.
 */
export const SLOT_ACCOUNT_ID = /^[0-9]{1,30}$/;

type Json = Readonly<Record<string, unknown>>;

const names = (text: string): ReadonlySet<string> => new Set(text.trim().split(/\s+/));

/** An object with `needed` in it and no member that is not in `known`. */
const isOf = (value: unknown, known: ReadonlySet<string>, needed: string): value is Json =>
  typeof value === 'object' &&
  value !== null &&
  !Array.isArray(value) &&
  Object.hasOwn(value, needed) &&
  Object.keys(value).every((name) => known.has(name));

interface Read {
  method: WireRequest['method'];
  /** Host and path. */
  address: RegExp;
  /** The members the query may have, as written; left out, there is no query. */
  query?: ReadonlySet<string>;
  /** What the body must be; left out, there is none. */
  body?: (body: unknown) => boolean;
}

/** One search in the customer of the address, about the account, its campaigns or their figures. */
const GOOGLE_SEARCH = /^SELECT [a-z0-9_.]+(?:, [a-z0-9_.]+)* FROM (?:customer|campaign)(?: |$)/;

const MICROSOFT_REPORT = names(`Type Format FormatVersion ExcludeColumnHeaders ExcludeReportHeader
  ExcludeReportFooter ReturnOnlyCompleteData Aggregation Columns Scope Time`);

/** The figures of the account or of its campaigns: other reports name searches, calls and places. */
const isMicrosoftReport = (report: unknown): boolean =>
  isOf(report, MICROSOFT_REPORT, 'Scope') &&
  (report.Type === 'AccountPerformanceReportRequest' ||
    report.Type === 'CampaignPerformanceReportRequest') &&
  isOf(report.Scope, names('AccountIds'), 'AccountIds');

const microsoftRead = (address: RegExp, members: string, needed: string): Read => ({
  method: 'POST',
  address,
  body: (body) => isOf(body, names(members), needed),
});

const TIKTOK_CAMPAIGNS = names('advertiser_id fields filtering page page_size');

const READS: Readonly<Record<BuiltAdsPlatform, readonly Read[]>> = {
  google: [
    {
      method: 'POST',
      address: /^googleads\.googleapis\.com\/v26\/customers\/\d+\/googleAds:search$/,
      body: (body) =>
        isOf(body, names('query pageToken'), 'query') &&
        typeof body.query === 'string' &&
        GOOGLE_SEARCH.test(body.query),
    },
  ],
  meta: [
    {
      method: 'GET',
      address: /^graph\.facebook\.com\/v27\.0\/act_\d+$/,
      query: names('fields appsecret_proof'),
    },
    {
      method: 'GET',
      address: /^graph\.facebook\.com\/v27\.0\/act_\d+\/campaigns$/,
      query: names('fields filtering limit after appsecret_proof'),
    },
    {
      method: 'GET',
      address: /^graph\.facebook\.com\/v27\.0\/act_\d+\/insights$/,
      query:
        names(`level time_range time_increment action_attribution_windows fields filtering limit
        after appsecret_proof`),
    },
  ],
  microsoft: [
    microsoftRead(
      /^clientcenter\.api\.bingads\.microsoft\.com\/CustomerManagement\/v13\/Account\/Query$/,
      'AccountId ReturnAdditionalFields',
      'AccountId',
    ),
    microsoftRead(
      /^campaign\.api\.bingads\.microsoft\.com\/CampaignManagement\/v13\/Campaigns\/QueryByAccountId$/,
      'AccountId CampaignType ReturnAdditionalFields',
      'AccountId',
    ),
    {
      method: 'POST',
      address: /^reporting\.api\.bingads\.microsoft\.com\/Reporting\/v13\/GenerateReport\/Submit$/,
      body: (body) =>
        isOf(body, names('ReportRequest'), 'ReportRequest') &&
        isMicrosoftReport(body.ReportRequest),
    },
    microsoftRead(
      /^reporting\.api\.bingads\.microsoft\.com\/Reporting\/v13\/GenerateReport\/Poll$/,
      'ReportRequestId',
      'ReportRequestId',
    ),
  ],
  tiktok: [
    {
      method: 'GET',
      address: /^business-api\.tiktok\.com\/open_api\/v1\.3\/advertiser\/info\/$/,
      query: names('advertiser_ids fields'),
    },
    {
      method: 'GET',
      address: /^business-api\.tiktok\.com\/open_api\/v1\.3\/(?:smart_plus\/)?campaign\/get\/$/,
      query: TIKTOK_CAMPAIGNS,
    },
    {
      method: 'GET',
      address: /^business-api\.tiktok\.com\/open_api\/v1\.3\/report\/integrated\/get\/$/,
      query: names(`advertiser_id service_type report_type data_level dimensions metrics filtering
        start_date end_date page page_size`),
    },
  ],
  // Our campaign is LinkedIn's campaign group; its `adCampaigns` are our ad groups.
  linkedin: [
    { method: 'GET', address: /^api\.linkedin\.com\/rest\/adAccounts\/\d+$/ },
    {
      method: 'GET',
      address: /^api\.linkedin\.com\/rest\/adAccounts\/\d+\/adCampaignGroups$/,
      query: names('q search sortOrder pageSize pageToken'),
    },
    {
      method: 'GET',
      address: /^api\.linkedin\.com\/rest\/adAnalytics$/,
      query: names('q pivot timeGranularity dateRange accounts fields'),
    },
  ],
};

/** The headers of these requests in the wires: another one could make another request of it. */
const HEADERS: Readonly<Record<BuiltAdsPlatform, ReadonlySet<string>>> = {
  google: names('authorization content-type login-customer-id'),
  meta: names('authorization content-type'),
  microsoft: names('authorization content-type developertoken customerid customeraccountid'),
  tiktok: names('access-token'),
  linkedin: names('authorization linkedin-version x-restli-protocol-version'),
};

const hasKnownHeaders = (platform: BuiltAdsPlatform, headers: WireRequest['headers']): boolean => {
  const written = Object.keys(headers).map((name) => name.toLowerCase());
  return (
    new Set(written).size === written.length && written.every((name) => HEADERS[platform].has(name))
  );
};

/** The body as JSON; undefined when it is not written as `JSON.stringify` writes it. */
function jsonOf(request: WireRequest): unknown {
  const text = bodyText(request.body) ?? '';
  const value: unknown = JSON.parse(text);
  // A member written twice, of which the platform may read the one we do not see.
  return JSON.stringify(value) === text ? value : undefined;
}

function isRead(platform: BuiltAdsPlatform, request: WireRequest): boolean {
  const at = addressParts(request.url);
  if (at === null) return false;
  // A finished report lies at an address of its own; whoever has it may read it, without a credential.
  if (isDownloadHost(platform, at.host))
    return (
      request.method === 'GET' &&
      request.body === undefined &&
      request.secrets.length === 0 &&
      Object.keys(request.headers).length === 0
    );
  const read = READS[platform].find(({ address }) => address.test(`${at.host}${at.path}`));
  if (read === undefined || read.method !== request.method) return false;
  if (!hasKnownHeaders(platform, request.headers)) return false;
  const members = queryMembers(at.query).map(([name]) => name);
  if (at.query !== null && read.query === undefined) return false;
  if (new Set(members).size < members.length) return false;
  if (!members.every((name) => read.query?.has(name))) return false;
  if (read.body === undefined) return request.body === undefined;
  return read.body(jsonOf(request));
}

/**
 * Meta's cap of the whole account and nothing beside it. An amount of 0 means "no cap" there, so it
 * would open the account; no wire sends it. How high the cap is the request cannot tell: that it lets
 * nothing more be spent is the caller's (`askSlot` of `managed/door.ts` takes `moreMinor` 0 alone).
 */
function isCap(platform: BuiltAdsPlatform, request: WireRequest): boolean {
  const at = addressParts(request.url);
  if (platform !== 'meta' || request.method !== 'POST' || at === null) return false;
  if (!/^graph\.facebook\.com\/v27\.0\/act_\d+$/.test(`${at.host}${at.path}`)) return false;
  if (at.query !== 'appsecret_proof={{secret:appSecretProof}}') return false;
  if (!hasKnownHeaders(platform, request.headers)) return false;
  const body = jsonOf(request);
  if (!isOf(body, names('spend_cap'), 'spend_cap')) return false;
  const { spend_cap: cap } = body;
  return typeof cap === 'string' && /^\d+(?:\.\d{1,2})?$/.test(cap) && /[1-9]/.test(cap);
}

/** Whether our own jobs may send the request for an account that no tenant looks after. */
export function mayOwn(platform: AdsPlatform, request: WireRequest): boolean {
  if (!Object.hasOwn(READS, platform)) return false;
  const built = platform as BuiltAdsPlatform;
  try {
    return isRead(built, request) || onlyReduces(built, request) || isCap(built, request);
  } catch {
    return false;
  }
}
