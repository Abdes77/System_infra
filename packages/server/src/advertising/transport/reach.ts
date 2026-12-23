// How far a tenant's request may reach with our manager's credential (autobuild/SPEC.md Q41.420;
// docs/design/part-41.md A16). `accounts.ts` holds every id a request names against the row. But an
// answer can hold another tenant's account although the request names no foreign id: Meta follows
// `business{owned_ad_accounts}` from the tenant's own account up to our business and down to every
// account below it. A tenant's own connection sees only what its owner may see; ours sees them all.
//
// So a managed account has a table per platform. At Meta and LinkedIn, and at Microsoft outside its
// campaign service, it lists the paths of the wire, and a binding that needs a new one adds it here
// after a look at what its answer can hold. Google, TikTok and Microsoft's campaign service hold
// every call to the account it names, so there only the ways out we know are closed.
//
// Runs after `checkRequest` and `checkAccount`: the ids are the row's, the request can be read, and a
// JSON body is written as `JSON.stringify` writes it. Pure.
import { named } from './accounts.ts';
import type { BuiltAdsPlatform } from './platforms.ts';
import { addressParts, bodyText, isDownloadHost, memberName, queryMembers } from './request.ts';
import type { WireRequest } from './wire-types.ts';

interface Asked {
  request: WireRequest;
  host: string;
  path: string;
  /** The query, names as the platform reads them, values decoded. */
  query: readonly (readonly [name: string, value: string])[];
  /** Whether the caller gave `objects`; what the request names is then among them and owned. */
  vouched: boolean;
}

type Json = Readonly<Record<string, unknown>>;

const jsonOf = ({ body }: WireRequest): Json => {
  const value: unknown = JSON.parse(bodyText(body) || '{}');
  return typeof value === 'object' && value !== null ? (value as Json) : {};
};

/**
 * Google: changes and searches inside the customer of the address, and the upload of results. The
 * tables of the hierarchy are left out: below a manager account they list its customers. A GET
 * such as `paymentsAccounts` answers for the managers above the customer.
 */
function google({ request, host, path }: Asked): boolean {
  if (request.method !== 'POST') return false;
  if (host === 'datamanager.googleapis.com') return path === '/v1/events:ingest';
  if (!/^\/v26\/customers\/\d+[/:]/.test(path)) return false;
  const { query } = jsonOf(request);
  return query === undefined
    ? !/googleAds:search/i.test(path)
    : typeof query === 'string' && !/customer_(?:client|manager)/i.test(query);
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
  const inBody = Object.entries(jsonOf(request)).map(([name, value]) => [memberName(name), value]);
  return [...query, ...inBody].every(([name, value]) => {
    if (name !== 'fields') return true;
    if (typeof value !== 'string') return false;
    const plain = value.replace(META_OPENED, 'creative,$1');
    return /^[a-z0-9_]+(?:,[a-z0-9_]+)*$/.test(plain) && !META_LISTS.test(plain);
  });
}

/**
 * Microsoft: Customer Management answers for our user, whatever account the headers name, so only
 * the read of one named account is left there. A report names its account itself: without one it
 * is about whatever the user may see. A finished one is fetched by its id alone, so the caller must
 * have vouched for it.
 */
function microsoft({ request, host, path, vouched }: Asked): boolean {
  if (host.startsWith('campaign.')) return true;
  const body = jsonOf(request);
  const filled = (id: unknown): boolean => typeof id === 'string' || typeof id === 'number';
  if (host.startsWith('clientcenter.'))
    return (
      request.method === 'POST' &&
      path === '/CustomerManagement/v13/Account/Query' &&
      filled(body.AccountId)
    );
  if (path === '/Reporting/v13/GenerateReport/Poll') return vouched;
  if (path !== '/Reporting/v13/GenerateReport/Submit') return false;
  const { Scope } = Object(body.ReportRequest) as { Scope?: unknown };
  const { AccountIds: ids } = Object(Scope) as { AccountIds?: unknown };
  return Array.isArray(ids) && ids.length > 0 && ids.every(filled);
}

/**
 * TikTok: nothing in the name of our Business Center (`report_type=BC` and the catalogs of a center
 * cover every advertiser in it), and no list of who has allowed our app.
 */
const tiktok = ({ request, path }: Asked): boolean =>
  /^\/open_api\/v1\.3\/(?!(?:bc|oauth2|user)\/)[a-z0-9_]+\//.test(path) &&
  !named('tiktok', request).ids.some(({ role }) => role === 'manager');

const LINKEDIN_PATH =
  /^\/rest\/(?:adAccounts\/\d+(?:\/(?:adCampaignGroups|adCampaigns|creatives)(?:\/[^/]+)?)?|adAnalytics|adTargetingEntities|conversionEvents|conversions|images|leadFormResponses|leadForms)$/;

/**
 * LinkedIn: the paths of its wire, so none that lists by our signed-in member (`adAccountUsers`,
 * `organizationAcls`), and no projection, which goes on from a URN to what it names.
 */
const linkedin = ({ path, query }: Asked): boolean =>
  LINKEDIN_PATH.test(path) &&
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
  // A download goes out without a credential; an upload address is LinkedIn's own, for one picture.
  if (isDownloadHost(platform, host) || host === 'www.linkedin.com') return true;
  try {
    const query = queryMembers(at.query).map(
      ([name, value]) =>
        [memberName(name) ?? '', decodeURIComponent(value.replaceAll('+', ' '))] as const,
    );
    return TABLE[platform]({ request, host, path, query, vouched });
  } catch {
    return false;
  }
}
