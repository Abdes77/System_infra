// Whether a request can only reduce spending (step TADHS16e): it pauses or ends campaigns, their
// groups or ads, and does nothing beside it. Such a request leaves whatever the plan or the billing
// stage of the workspace is; `sendWire` skips the check of the features for it and nothing else.
//
// The request alone must prove it. No option and no word of the caller counts, so the list holds the
// exact method, address, headers and body of the wires' `setStatus` (`packages/ads-wire-*`). One
// member more, another spelling, a member written twice: no. What is not in the list, and why:
// - a budget, a cap, a bid or an end day, also a lower one: the request does not show the value it
//   replaces, so nobody can tell from it that it is lower;
// - Google's criteria of an ad group: a keyword and an excluded one have the same name, and the end
//   of an exclusion shows ads to more people. The same holds for the criteria of a campaign;
// - the end of a Microsoft insertion order or of a Google account budget: these are amounts, and the
//   next one may begin when this one ends;
// - Meta's `DELETED`: no wire sends it, and an automatic rule that stops ads can be deleted by it too.
//
// Pure. It runs before `checkRequest`, so it takes any request and never throws.
import { LINKEDIN_DRAFT } from './accounts.ts';
import type { BuiltAdsPlatform } from './platforms.ts';
import { addressParts, bodyText } from './request.ts';
import type { AdsPlatform, WireRequest } from './wire-types.ts';

type Json = Readonly<Record<string, unknown>>;

interface Asked {
  method: string;
  /** Host and path as written. */
  address: string;
  query: string | null;
  /** The value of a header by its name in lower case. */
  header(name: string): string | undefined;
  /** Null: there is none, or it is no JSON in the one form `JSON.stringify` writes. */
  body: unknown;
  hasBody: boolean;
}

/** An object with exactly these members. */
const isExactly = (value: unknown, ...members: string[]): value is Json =>
  typeof value === 'object' &&
  value !== null &&
  !Array.isArray(value) &&
  Object.keys(value).length === members.length &&
  members.every((name) => Object.hasOwn(value, name));

/** At least one, and every one is of the kind. */
const all = (list: unknown, fits: (item: unknown) => boolean): boolean =>
  Array.isArray(list) && list.length > 0 && list.every(fits);

/** An id of something that exists: Google writes one that is only being made as `-1`. */
const isId = (id: unknown): boolean => typeof id === 'string' && /^\d+$/.test(id);

const GOOGLE_ADDRESS = /^googleads\.googleapis\.com\/v26\/customers\/(\d+)\/googleAds:mutate$/;
/** The operations whose objects serve ads, each with what its resource name ends in. */
const GOOGLE_OBJECTS: Readonly<Record<string, RegExp>> = {
  campaignOperation: /^campaigns\/\d+$/,
  adGroupOperation: /^adGroups\/\d+$/,
  adGroupAdOperation: /^adGroupAds\/\d+~\d+$/,
  assetGroupOperation: /^assetGroups\/\d+$/,
};

function google({ method, address, query, body }: Asked): boolean {
  const customer = GOOGLE_ADDRESS.exec(address)?.[1];
  if (method !== 'POST' || customer === undefined || query !== null) return false;
  const start = `customers/${customer}/`;
  return (
    isExactly(body, 'mutateOperations') &&
    all(body.mutateOperations, (one) => {
      const [type = ''] = Object.keys(Object(one));
      if (!Object.hasOwn(GOOGLE_OBJECTS, type) || !isExactly(one, type)) return false;
      const isObject = (name: unknown): boolean =>
        typeof name === 'string' &&
        name.startsWith(start) &&
        GOOGLE_OBJECTS[type]?.test(name.slice(start.length)) === true;
      const change = one[type];
      if (isExactly(change, 'remove')) return isObject(change.remove);
      return (
        isExactly(change, 'update', 'updateMask') &&
        change.updateMask === 'status' &&
        isExactly(change.update, 'resourceName', 'status') &&
        change.update.status === 'PAUSED' &&
        isObject(change.update.resourceName)
      );
    })
  );
}

const meta = ({ method, address, query, body }: Asked): boolean =>
  method === 'POST' &&
  /^graph\.facebook\.com\/v27\.0\/\d+$/.test(address) &&
  query === 'appsecret_proof={{secret:appSecretProof}}' &&
  isExactly(body, 'status') &&
  (body.status === 'PAUSED' || body.status === 'ARCHIVED');

/** Below `/CampaignManagement/v13/`: what an object is in, the ids of a removal, and an ad's kind. */
const MICROSOFT_OBJECTS: Readonly<Record<string, { parent: string; ids: string; type?: string }>> =
  {
    Campaigns: { parent: 'AccountId', ids: 'CampaignIds' },
    AdGroups: { parent: 'CampaignId', ids: 'AdGroupIds' },
    Ads: { parent: 'AdGroupId', ids: 'AdIds', type: 'ResponsiveSearch' },
    // Excluded keywords are no `Keywords` here but `EntityNegativeKeywords`.
    Keywords: { parent: 'AdGroupId', ids: 'KeywordIds' },
  };

function microsoft({ method, address, query, body }: Asked): boolean {
  const [, list = ''] =
    /^campaign\.api\.bingads\.microsoft\.com\/CampaignManagement\/v13\/(\w+)$/.exec(address) ?? [];
  if (query !== null || !Object.hasOwn(MICROSOFT_OBJECTS, list)) return false;
  const { parent = '', ids = '', type } = MICROSOFT_OBJECTS[list] ?? {};
  if (method === 'DELETE')
    return isExactly(body, parent, ids) && isId(body[parent]) && all(body[ids], isId);
  if (method !== 'PUT' || !isExactly(body, parent, list) || !isId(body[parent])) return false;
  return all(
    body[list],
    (one) =>
      isExactly(one, 'Id', 'Status', ...(type === undefined ? [] : ['Type'])) &&
      isId(one.Id) &&
      one.Status === 'Paused' &&
      one.Type === type,
  );
}

/** Below `/open_api/v1.3/smart_plus/`: the member with the ids. One status holds for all of them. */
const TIKTOK_IDS: Readonly<Record<string, string>> = {
  campaign: 'campaign_ids',
  adgroup: 'adgroup_ids',
  ad: 'smart_plus_ad_ids',
};

function tiktok({ method, address, query, body }: Asked): boolean {
  const [, kind = ''] =
    /^business-api\.tiktok\.com\/open_api\/v1\.3\/smart_plus\/(campaign|adgroup|ad)\/status\/update\/$/.exec(
      address,
    ) ?? [];
  const ids = TIKTOK_IDS[kind];
  return (
    method === 'POST' &&
    ids !== undefined &&
    query === null &&
    isExactly(body, 'advertiser_id', ids, 'operation_status') &&
    isId(body.advertiser_id) &&
    all(body[ids], isId) &&
    (body.operation_status === 'DISABLE' || body.operation_status === 'DELETE')
  );
}

function linkedin({ method, address, query, header, body, hasBody }: Asked): boolean {
  const [host = ''] = address.split('/', 1);
  const path = address.slice(host.length);
  if (host !== 'api.linkedin.com' || !LINKEDIN_DRAFT.test(path) || query !== null) return false;
  const restli = header('x-restli-method');
  // A draft: it has never served, and it is gone.
  if (method === 'DELETE') return !hasBody && (restli === undefined || restli === 'DELETE');
  if (method !== 'POST' || restli !== 'PARTIAL_UPDATE') return false;
  const status = path.includes('/creatives/') ? 'intendedStatus' : 'status';
  if (!isExactly(body, 'patch') || !isExactly(body.patch, '$set')) return false;
  const { $set: set } = body.patch;
  return isExactly(set, status) && (set[status] === 'PAUSED' || set[status] === 'PENDING_DELETION');
}

const LIST: Readonly<Record<BuiltAdsPlatform, (asked: Asked) => boolean>> = {
  google,
  meta,
  microsoft,
  tiktok,
  linkedin,
};

/** The headers of the wires' `setStatus`: another one could make another request of it. */
const HEADERS: Readonly<Record<BuiltAdsPlatform, readonly string[]>> = {
  google: ['authorization', 'content-type', 'login-customer-id'],
  meta: ['authorization', 'content-type'],
  microsoft: ['authorization', 'content-type', 'developertoken', 'customerid', 'customeraccountid'],
  tiktok: ['access-token', 'content-type'],
  linkedin: [
    'authorization',
    'content-type',
    'linkedin-version',
    'x-restli-protocol-version',
    'x-restli-method',
  ],
};

/** The body as JSON; null when it is none, or is not written as `JSON.stringify` writes it. */
function jsonOf(request: WireRequest): unknown {
  const text = bodyText(request.body);
  if (text === null || text === '') return null;
  const value: unknown = JSON.parse(text);
  // A member written twice, of which the platform may read the one we do not see.
  return JSON.stringify(value) === text ? value : null;
}

/** Whether the request does nothing but pause or end what serves ads. Unknown or unreadable: no. */
export function onlyReduces(platform: AdsPlatform, request: WireRequest): boolean {
  if (!Object.hasOwn(LIST, platform)) return false;
  const built = platform as BuiltAdsPlatform;
  try {
    const at = addressParts(request.url);
    if (at === null) return false;
    const headers = Object.entries(request.headers).map(
      ([name, value]) => [name.toLowerCase(), value] as const,
    );
    const names = headers.map(([name]) => name);
    if (new Set(names).size < names.length) return false;
    if (!names.every((name) => HEADERS[built].includes(name))) return false;
    return LIST[built]({
      method: request.method,
      address: `${at.host}${at.path}`,
      query: at.query,
      header: (name) => headers.find(([known]) => known === name)?.[1],
      body: jsonOf(request),
      hasBody: request.body !== undefined,
    });
  } catch {
    return false;
  }
}
