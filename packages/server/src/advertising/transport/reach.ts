// How far a tenant's request may reach with our manager's credential (autobuild/SPEC.md Q41.420;
// docs/design/part-41.md A16). `accounts.ts` holds every id a request names against the row. But an
// answer can hold another tenant's account although the request names no foreign id: Meta follows
// `business{owned_ad_accounts}` from the tenant's own account up to our business and down to every
// account below it. A tenant's own connection sees only what its owner may see; ours sees them all.
//
// So a managed account has a list per platform of what it may ask, taken from the wires
// (`packages/ads-wire-*`), their specs and `test/advertising/transport/requests.ts`: method and path,
// and what of a request opens an answer further. What is not listed is refused. A binding that needs
// more adds it here after a look at what its answer can hold.
//
// Two rules hold at every platform. Whatever the request names beside the account, the caller must
// have vouched for: our credential may use an audience, a pixel or a video of every tenant, so the
// platform does not refuse it beside another account. And a member or a header that nobody here
// knows is refused, for nobody has looked at what it names.
//
// Runs after `checkRequest` and `checkAccount`: the ids are the row's, the request can be read, and a
// JSON body is written as `JSON.stringify` writes it. Pure.
import { isLinkedinDraft, isLinkedinTie, named } from './accounts.ts';
import type { BuiltAdsPlatform } from './platforms.ts';
import { addressParts, bodyText, isDownloadHost, memberName, queryMembers } from './request.ts';
import type { WireRequest } from './wire-types.ts';

interface Asked {
  request: WireRequest;
  host: string;
  path: string;
  /** The query, names as the platform reads them, values decoded. */
  query: readonly (readonly [name: string, value: string])[];
}

type Json = Readonly<Record<string, unknown>>;

const jsonOf = ({ body }: WireRequest): Json => {
  const value: unknown = JSON.parse(bodyText(body) || '{}');
  return typeof value === 'object' && value !== null ? (value as Json) : {};
};

const paths = (text: string): ReadonlySet<string> => new Set(text.trim().split(/\s+/));

/** Whether a value is an object with no member beside `members`, each written exactly so. */
const hasOnly = (value: unknown, members: string): value is Json => {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return false;
  const known = paths(members);
  return Object.keys(value).every((name) => known.has(name));
};
/** An id that is there: whose it is has been compared before. */
const filled = (id: unknown): boolean => typeof id === 'string' || typeof id === 'number';

/** The headers of the wires. One whose value is a placeholder holds our own credential. */
const HEADERS: Readonly<Record<BuiltAdsPlatform, ReadonlySet<string>>> = {
  google: paths('content-type login-customer-id'),
  meta: paths('content-type x-client-idempotent-key'),
  microsoft: paths('content-type customerid customeraccountid'),
  tiktok: paths('content-type x-lead-region'),
  linkedin: paths('content-type linkedin-version x-restli-protocol-version x-restli-method'),
};
const isKnownHeader = (platform: BuiltAdsPlatform, [name, value]: [string, string]): boolean =>
  HEADERS[platform].has(name.toLowerCase()) || /^(?:Bearer )?\{\{secret:[A-Za-z]+\}\}$/.test(value);

/** What stands behind `/v26/customers/<id>`. */
const GOOGLE_CHANGES = paths(`/googleAds:mutate /adGroupCriteria:mutate /campaignCriteria:mutate
  /assets:mutate /conversionActions:mutate /accountBudgetProposals:mutate`);
const GOOGLE_OPERATIONS =
  paths(`campaignBudgetOperation campaignOperation campaignCriterionOperation
  campaignAssetOperation adGroupOperation adGroupCriterionOperation adGroupAdOperation
  adGroupAssetOperation assetOperation assetGroupOperation assetGroupAssetOperation
  conversionActionOperation`);
/** The tables a search may be about. */
const GOOGLE_TABLES = paths(`customer campaign ad_group ad_group_ad asset_group keyword_view
  search_term_view geo_target_constant user_interest account_budget asset conversion_action
  lead_form_submission_data`);
/** The tables a field may come from: also those that belong to a row of the first. */
const GOOGLE_FIELDS = new Set([
  ...GOOGLE_TABLES,
  ...paths('metrics segments campaign_budget ad_group_criterion'),
]);

/**
 * A search in the form the wire writes: names only between `SELECT` and `FROM`, one table, and every
 * field of a table listed. Left out are the tables of the hierarchy (`customer_client`,
 * `customer_manager_link`), which list the customers of a manager, those of users and of payments,
 * and every table nobody has looked at. Texts in quotes are values and are passed over.
 */
function isGoogleSearch(query: unknown): boolean {
  if (typeof query !== 'string') return false;
  const bare = query.replace(/'(?:[^'\\]|\\.)*'/gs, '?');
  const [, table = '', rest = ''] =
    /^SELECT [a-z0-9_., ]+ FROM ([a-z_]+)( (?:WHERE|ORDER BY|LIMIT) [^'"`\\]+)?$/.exec(bare) ?? [];
  if (!GOOGLE_TABLES.has(table) || /\b(?:SELECT|FROM)\b/i.test(rest)) return false;
  // `ad.` of `ad_group_ad.ad.id` has a dot before it: a part of a field whose table is checked.
  const tables = bare.match(/(?<![A-Za-z0-9_.])[A-Za-z0-9_]+(?=\s*\.)/g) ?? [];
  return tables.every((name) => GOOGLE_FIELDS.has(name));
}

/**
 * Google: the changes and searches of the wire inside the customer of the address, and the upload of
 * results. A GET such as `paymentsAccounts` answers for the managers above the customer.
 */
function google({ request, host, path }: Asked): boolean {
  if (request.method !== 'POST') return false;
  if (host === 'datamanager.googleapis.com') return path === '/v1/events:ingest';
  const [, tail = ''] = /^\/v26\/customers\/\d+(\/.+)$/.exec(path) ?? [];
  const body = jsonOf(request);
  if (tail === '/googleAds:search')
    return (
      isGoogleSearch(body.query) &&
      Object.keys(body).every((name) => name === 'query' || name === 'pageToken')
    );
  if (!GOOGLE_CHANGES.has(tail)) return false;
  if (tail !== '/googleAds:mutate') return true;
  const { mutateOperations: operations } = body;
  return (
    Array.isArray(operations) &&
    operations.every((one) => Object.keys(Object(one)).every((name) => GOOGLE_OPERATIONS.has(name)))
  );
}

const META_PATH =
  /^\/v27\.0\/(?:search|me|(?:(?:act_)?\d+(?:\/(?:ads|adsets|adimages|advideos|adspixels|campaigns|events|insights|leadgen_forms|leads|subscribed_apps))?)?)$/;
/** The one member the wire opens (`objects.ts` of `@erp/ads-wire-meta`): the ad's own creative. */
const META_OPENED = /(?<![a-z0-9_])creative\{([a-z0-9_]+(?:,[a-z0-9_]+)*)\}/g;
/** Lists of accounts, businesses or people, which Meta may also bring by their bare name. */
const META_LISTS =
  /(?:^|,)(?:(?:owned|client)_[a-z_]*|[a-z_]*(?:accounts|agencies|businesses|users))(?=,|$)/;

/**
 * Meta: the account, its objects and their own lists. `fields` holds plain names: a brace, or a dot
 * as in `business.fields(...)`, goes on to another object, whose lists may be our business's. A
 * plain `business` is its id and name.
 */
function meta({ request, path, query }: Asked): boolean {
  if (!META_PATH.test(path)) return false;
  // `/?id=<number>` reads another object than the path names; `ids` has been compared.
  if (query.some(([name]) => name === 'id')) return false;
  // Places and interests: other kinds of search are about people, Pages and accounts.
  if (path === '/v27.0/search') {
    const types = query.filter(([name]) => name === 'type');
    if (types.length !== 1 || !/^ad(?:geolocation|interest)$/.test(types[0]?.[1] ?? ''))
      return false;
  }
  const inBody = Object.entries(jsonOf(request)).map(([name, value]) => [memberName(name), value]);
  return [...query, ...inBody].every(([name, value]) => {
    if (name !== 'fields') return true;
    if (typeof value !== 'string') return false;
    const plain = value.replace(META_OPENED, 'creative,$1');
    return /^[a-z0-9_]+(?:,[a-z0-9_]+)*$/.test(plain) && !META_LISTS.test(plain);
  });
}

/** The calls of the campaign service, below `/CampaignManagement/v13/`. */
const MICROSOFT_CALLS: Readonly<Record<string, ReadonlySet<string>>> = {
  POST: paths(`Campaigns AdGroups Ads Keywords EntityNegativeKeywords CampaignCriterions
    AdExtensions AdExtensionsAssociations/Set Media ConversionGoals OfflineConversions/Apply
    Campaigns/QueryByAccountId Campaigns/QueryByIds AdGroups/QueryByCampaignId AdGroups/QueryByIds
    Ads/QueryByAdGroupId Ads/QueryByIds Keywords/QueryByAdGroupId Keywords/QueryByIds
    CampaignCriterions/QueryByIds ConversionGoals/QueryByIds GeoLocationsFileUrl/Query`),
  PUT: paths('Campaigns AdGroups Ads Keywords CampaignCriterions'),
  DELETE: paths('Campaigns AdGroups Ads Keywords'),
};

/** The orders of one account, by the one condition that says whose they are. */
function isOrderSearch(body: Json): boolean {
  if (!hasOnly(body, 'Predicates Ordering PageInfo')) return false;
  const { Predicates: list } = body;
  const [one] = Array.isArray(list) && list.length === 1 ? list : [];
  return (
    hasOnly(one, 'Field Operator Value') &&
    one.Field === 'AccountId' &&
    one.Operator === 'Equals' &&
    filled(one.Value)
  );
}

/**
 * One insertion order, the money of an account, with the account inside it: made, changed or ended,
 * with the members TADB2 Q41.1558 names and no other. Microsoft reads a member in any letter case,
 * so one written otherwise is refused as well.
 */
function isOrder(method: WireRequest['method'], body: Json): boolean {
  const { InsertionOrder: order } = body;
  if (!hasOnly(body, 'InsertionOrder') || !filled(Object(order).AccountId)) return false;
  if (method === 'POST') return hasOnly(order, 'AccountId Name SpendCapAmount StartDate EndDate');
  if (method !== 'PUT' || !filled(Object(order).Id)) return false;
  return (
    (hasOnly(order, 'AccountId Id PendingChanges') &&
      hasOnly(order.PendingChanges, 'SpendCapAmount EndDate')) ||
    (hasOnly(order, 'AccountId Id Status') && order.Status === 'Canceled')
  );
}

/**
 * Microsoft: a call is about the account of its header, so the header must be there. Customer
 * Management and Billing answer for our user, whatever account the headers name, so only the read of
 * one named account is left there, and the insertion orders of one. A report names its account
 * itself: without one it is about whatever the user may see. A finished one is fetched by its id
 * alone; the caller has vouched for it.
 */
function microsoft({ request, host, path, query }: Asked): boolean {
  if (query.length > 0) return false;
  const body = jsonOf(request);
  if (host.startsWith('clientcenter.')) {
    if (path === '/CustomerBilling/v13/InsertionOrder') return isOrder(request.method, body);
    if (path === '/CustomerBilling/v13/InsertionOrders/Search')
      return request.method === 'POST' && isOrderSearch(body);
    return (
      request.method === 'POST' &&
      path === '/CustomerManagement/v13/Account/Query' &&
      filled(body.AccountId)
    );
  }
  if (!Object.keys(request.headers).some((name) => name.toLowerCase() === 'customeraccountid'))
    return false;
  if (host.startsWith('campaign.')) {
    const [, call = ''] = /^\/CampaignManagement\/v13\/(.+)$/.exec(path) ?? [];
    return MICROSOFT_CALLS[request.method]?.has(call) === true;
  }
  if (request.method !== 'POST') return false;
  if (path === '/Reporting/v13/GenerateReport/Poll') return true;
  if (path !== '/Reporting/v13/GenerateReport/Submit') return false;
  const { Scope } = Object(body.ReportRequest) as { Scope?: unknown };
  const { AccountIds: ids } = Object(Scope) as { AccountIds?: unknown };
  return Array.isArray(ids) && ids.length > 0 && ids.every(filled);
}

/** The calls below `/open_api/v1.3/`; none of a Business Center, of our app or of our user. */
const TIKTOK_CALLS: Readonly<Record<string, ReadonlySet<string>>> = {
  GET: paths(`advertiser/info/ identity/get/ campaign/get/ adgroup/get/ ad/get/
    smart_plus/campaign/get/ smart_plus/adgroup/get/ smart_plus/ad/get/ targeting/search/
    report/integrated/get/ file/video/ad/info/ page/get/ page/lead/task/download/ crm/list/
    offline/get/`),
  POST: paths(`tool/targeting/search/ smart_plus/campaign/create/ smart_plus/adgroup/create/
    smart_plus/ad/create/ smart_plus/campaign/status/update/ smart_plus/adgroup/status/update/
    smart_plus/ad/status/update/ smart_plus/campaign/update/ smart_plus/adgroup/update/
    smart_plus/adgroup/budget/update/ file/image/ad/upload/ file/video/ad/upload/ page/lead/task/
    crm/create/ event/track/`),
};

/** Text that begins like JSON is read for its members, so it has not been compared as an id. */
const isPlainId = (id: unknown): boolean => typeof id === 'string' && /^[^\s[{]+$/.test(id);

/**
 * An ad without the centers that may stand in it: with each video, beside the TikTok account it is
 * shown under (`create-ad.ts` of `@erp/ads-wire-tiktok`). A center anywhere else stays.
 */
function withoutCenters(request: WireRequest): WireRequest {
  const body = jsonOf(request);
  const videos: unknown[] = Array.isArray(body.creative_list) ? body.creative_list : [];
  for (const video of videos) {
    const info = Object(Object(video).creative_info) as Record<string, unknown>;
    const { identity_type: type, identity_id: id, identity_authorized_bc_id: center } = info;
    if (type !== 'BC_AUTH_TT' || !isPlainId(id) || !isPlainId(center)) continue;
    delete info.identity_authorized_bc_id;
  }
  return { ...request, body: JSON.stringify(body) };
}

/**
 * TikTok: nothing in the name of our Business Center. `report_type=BC` and the catalogs of a center
 * cover every advertiser in it, and `/identity/get/` with a center lists the TikTok accounts of that
 * center, which every tenant may have linked there. An ad may use one of them: it names the identity
 * beside the center, so the caller has vouched for it, and the center has been held against the row.
 */
function tiktok({ request, path, query }: Asked): boolean {
  const [, call = ''] = /^\/open_api\/v1\.3\/(.+)$/.exec(path) ?? [];
  if (TIKTOK_CALLS[request.method]?.has(call) !== true) return false;
  const rest = call === 'smart_plus/ad/create/' ? withoutCenters(request) : request;
  if (named('tiktok', rest).ids.some(({ role }) => role === 'manager')) return false;
  // As an object, or as its text, a center has no id that was held against the row.
  if (/identity_authorized_bc_id/i.test(bodyText(rest.body) ?? '')) return false;
  if (request.method === 'POST') return query.length === 0;
  if (request.body !== undefined) return false;
  const only = (member: string, values: RegExp): boolean =>
    query.every(([name, value]) => name !== member || values.test(value));
  if (call === 'identity/get/')
    return (
      query.some(([name]) => name === 'identity_type') &&
      only('identity_type', /^(?:TT_USER|CUSTOMIZED_USER)$/) &&
      only('identity_authorized_bc_id', /^$/)
    );
  return only('report_type', /^BASIC$/);
}

const LINKEDIN_PATH =
  /^\/rest\/(?:adAccounts\/\d+(?:\/(?:adCampaignGroups|adCampaigns|creatives)(?:\/[^/]+)?)?|adAnalytics|adTargetingEntities|conversionEvents|conversions|leadFormResponses|leadForms)$/;

/** One picture by its URN, plain or percent-encoded once (TADL2 Q41.1586, `imageState`). */
const LINKEDIN_IMAGE = /^\/rest\/images\/urn(?::li:image:|%3Ali%3Aimage%3A)[A-Za-z0-9_-]+$/;

/** The words of LinkedIn's targeting that are the same for everybody. */
const LINKEDIN_FACET =
  /^urn:li:adTargetingFacet:(?:locations|interests|industries|jobFunctions|seniorities|staffCountRanges)$/;

/** One facet of those words: `audienceMatchingSegments` would list the audiences our member sees. */
function isLinkedinWords(query: Asked['query']): boolean {
  const of = (member: string) => query.filter(([name]) => name === member).map(([, v]) => v);
  const [facet = '', ...more] = of('facet');
  return (
    more.length === 0 &&
    LINKEDIN_FACET.test(facet) &&
    of('q').every((finder) => finder === 'typeahead' || finder === 'adTargetingFacet')
  );
}

/**
 * Whether the wire has the call. Not `organizationsLookup`: it names any Page there is, and only a
 * tenant's own sign-in asks for it (`sendDiscovery`).
 */
function isLinkedinCall({ request, path }: Asked): boolean {
  const { method, url, body } = request;
  if (method === 'PUT') return isLinkedinTie(request);
  if (method === 'DELETE') return isLinkedinDraft(request);
  if (path === '/rest/images') return method === 'POST';
  if (LINKEDIN_PATH.test(path)) return true;
  // `?ids=` would make a batch of it.
  return method === 'GET' && !url.includes('?') && body === undefined && LINKEDIN_IMAGE.test(path);
}

/**
 * LinkedIn: the calls of its wire, so none that lists by our signed-in member (`adAccountUsers`,
 * `organizationAcls`), and no projection, which goes on from a URN to what it names. The objects of
 * a path are among the ids the caller has vouched for.
 */
const linkedin = (asked: Asked): boolean => isLinkedinCall(asked) && isLinkedinQuery(asked);

const isLinkedinQuery = ({ path, query }: Asked): boolean =>
  (path !== '/rest/adTargetingEntities' || isLinkedinWords(query)) &&
  query.every(
    ([name, value]) =>
      name !== 'projection' &&
      name !== 'decoration' &&
      (name !== 'fields' || /^[A-Za-z0-9_,]+$/.test(value)),
  );

const TABLE: Readonly<Record<BuiltAdsPlatform, (asked: Asked) => boolean>> = {
  google,
  meta,
  microsoft,
  tiktok,
  linkedin,
};

/**
 * Whether the answer to a request that passed `checkAccount` can only be about the account of the
 * row and its own objects. Asked for accounts under our manager alone. `vouched`: the caller gave
 * `objects`, and `checkAccount` has compared them.
 */
export function staysInAccount(
  platform: BuiltAdsPlatform,
  request: WireRequest,
  vouched: boolean,
): boolean {
  const at = addressParts(request.url);
  if (at === null) return false;
  const { host, path } = at;
  const knowsHeaders = () =>
    Object.entries(request.headers).every((header) => isKnownHeader(platform, header));
  // A download goes out without a credential; an upload address is LinkedIn's own, for one picture.
  if (isDownloadHost(platform, host)) return true;
  if (host === 'www.linkedin.com') return knowsHeaders();
  try {
    const { ids, payers, strange } = named(platform, request);
    // Who pays for an account below our manager is no tenant's to say.
    if (strange || payers.length > 0) return false;
    if (!vouched && ids.some(({ role }) => role === 'object' || role === 'identity')) return false;
    if (!knowsHeaders()) return false;
    const query = queryMembers(at.query).map(
      ([name, value]) =>
        [memberName(name) ?? '', decodeURIComponent(value.replaceAll('+', ' '))] as const,
    );
    return TABLE[platform]({ request, host, path, query });
  } catch {
    return false;
  }
}
