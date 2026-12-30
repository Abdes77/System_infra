// The second look at an advertising request (autobuild/SPEC.md Q41.417): which accounts, objects
// and identities the finished request names, read from the request alone, and whether it may. The
// caller's `accountOf` is not trusted by itself: a mistake in one binding must not be enough to
// spend for another tenant. What cannot be read is a mismatch, never a pass.
//
// The transport has three doors, and the check is told which one it serves; a caller that names
// none gets the strictest, the tenant's:
// - `tenant` (`sendWire`): the row's own account and its own objects;
// - `discovery` (`sendDiscovery`): reads with the tenant's own connection, before a row exists. What
//   they name is compared with nothing but our own Business Center, so they can only read, and never
//   at our manager's calls;
// - `manager` (`sendManager`): a fixed table of calls of our own manager account.
//
// Ids are compared as exact text after one percent-decoding in an address, as the platform decodes
// it. Texts that people write (a name, a headline, a landing address) are not searched: only member
// names, resource names and URNs that make up the whole value. Constants of a platform (places,
// interests, languages) are no objects. Ids inside a GAQL text are not read: it runs inside the
// customer of its address.
//
// Pure: no database, no gate, no clock.
import type { BuiltAdsPlatform } from './platforms.ts';
import {
  type AddressParts,
  addressParts,
  bodyText,
  isDownloadHost,
  isUpload,
  memberName,
  queryMembers,
} from './request.ts';
import type { WireRequest } from './wire-types.ts';

export type NamedRole = 'account' | 'manager' | 'object' | 'identity';

export interface NamedId {
  role: NamedRole;
  /** As the request names it: exact text, so a changed form is another id. */
  id: string;
  /** Where: `path`, `query`, `header` or `body`. */
  place: 'path' | 'query' | 'header' | 'body';
  /** TikTok: the center an identity hangs under, not one the request is about (`bc_id`). */
  ofIdentity?: true;
}

export interface Named {
  ids: readonly NamedId[];
  /** Something stands in the request that a platform might read and we cannot. */
  unreadable: boolean;
  /**
   * A member that says by its name that it holds an id, and that neither `MEMBERS` nor `PLAIN_IDS`
   * knows: what it names is not among `ids`. `reach.ts` refuses it with our manager's credential.
   */
  strange: boolean;
}

// ---------------------------------------------------------------------------------------------
// What a member names, by its name in lower case
// ---------------------------------------------------------------------------------------------

const words = (text: string): string[] => text.trim().split(/\s+/);

const members = (roles: Partial<Record<NamedRole, string>>): ReadonlyMap<string, NamedRole> =>
  new Map(
    Object.entries(roles).flatMap(([role, names]) =>
      words(names).map((name): [string, NamedRole] => [name, role as NamedRole]),
    ),
  );

const MEMBERS: Readonly<Record<BuiltAdsPlatform, ReadonlyMap<string, NamedRole>>> = {
  google: members({
    account: 'accountid customerid customer_id',
    object: 'productdestinationid',
  }),
  meta: members({
    // The last one is the account a picture is copied from (`copy_from` of `/adimages`).
    account: 'account_id ad_account_id source_account_id',
    manager: 'business business_id',
    identity: 'page_id instagram_user_id instagram_actor_id',
    // From `fb_pixel` on: members of `tracking_specs` and `targeting` that list bare ids, although
    // their names do not say so.
    object: `ids campaign_id adset_id adgroup_id ad_id creative_id lead_gen_form_id form_id video_id
      image_hash lead_id pixel_id dataset_id object_id object_story_id custom_conversion_id
      fb_pixel dataset leadgen page post application offer connections excluded_connections
      custom_audiences excluded_custom_audiences`,
  }),
  microsoft: members({
    account: 'accountid accountids customeraccountid',
    manager: 'customerid parentcustomerid',
    identity: 'userid',
    object: `id campaignid campaignids adgroupid adgroupids adid adids keywordid keywordids entityid
      entityids adextensionid adextensionids campaigncriterionid campaigncriterionids budgetid
      mediaid mediaids imageid conversionname conversiongoalid conversiongoalids audienceid
      reportrequestid`,
  }),
  tiktok: members({
    // The last one is in the `filtering` of the list of transfers.
    account: 'advertiser_id advertiser_ids account_ids',
    manager: 'bc_id identity_authorized_bc_id',
    identity: 'identity_id identity_ids',
    object: `campaign_id campaign_ids adgroup_id adgroup_ids ad_id ad_ids smart_plus_ad_id
      smart_plus_ad_ids video_id video_ids image_id image_ids web_uri page_id page_ids audience_ids
      excluded_audience_ids event_source_id event_source_ids pixel_id lead_id task_id
      call_to_action_id`,
  }),
  linkedin: members({
    account: 'account accounts sponsoredaccount owner dscadaccount associatedaccount',
    object: 'ids search campaigns campaign campaigngroup campaigngroups creatives lead',
  }),
};

/** How a member says that it holds an id: `campaign_id`, `ids`, `AdGroupIds`, but not `bid` or `valid`. */
const ID_NAME = /(?:^|_)ids?$|(?<=[a-z])Ids?$|^(?:id|ID)s?$/;
/** The same at Microsoft, which reads a member in any letter case. */
const ID_NAME_IN_ANY_CASE = /(?<!b|val|pa)ids?$/i;
/** Ids that name nothing of anybody: a repeat's key, a click, a place, an interest. */
const PLAIN_IDS: Readonly<Record<BuiltAdsPlatform, ReadonlySet<string>>> = {
  google: new Set(['transactionid']),
  meta: new Set(['event_id', 'interests.id']),
  microsoft: new Set(['locationid', 'microsoftclickid']),
  tiktok: new Set(['request_id', 'event_id', 'location_ids', 'interest_category_ids']),
  linkedin: new Set(['eventid']),
};

/** The kinds of a LinkedIn URN that are no object of an account. */
const URN_ROLES: ReadonlyMap<string, NamedRole> = members({
  account: 'sponsoredaccount',
  identity: 'organization organizationbrand person member',
});
const URN_CONSTANTS: ReadonlySet<string> = new Set(
  words(`geo country region locale adtargetingfacet industry seniority function title skill
    interest gender agerange staffcountrange degree fieldofstudy`),
);
/** Google's names below a customer that are the same for everybody. */
const GOOGLE_CONSTANTS: ReadonlySet<string> = new Set(['userinterests']);

const HEADERS: Readonly<Partial<Record<BuiltAdsPlatform, ReadonlyMap<string, NamedRole>>>> = {
  google: members({ manager: 'login-customer-id', account: 'linked-customer-id' }),
  microsoft: members({ account: 'customeraccountid', manager: 'customerid' }),
};

/** LinkedIn: members whose value is a text of a person or a mark of its own, not its notation. */
const LINKEDIN_TEXTS: ReadonlySet<string> = new Set(['query', 'pagetoken']);
/** What stands in a list of LinkedIn: an object of an account by its whole URN, or a word. */
const LISTED_URN = /^urn:li:sponsored(?:Account|CampaignGroup|Campaign|Creative):\d+$/;
const LISTED_WORD = /^[A-Z]+(?:_[A-Z]+)*$/;

/** Five digits or more in a row: an id where nothing else is expected. */
const DIGITS = /\d{5}/;
/** The same at LinkedIn, in the digits of any script. */
const LINKEDIN_DIGITS = /\p{Nd}{5}/u;
/**
 * LinkedIn: a whole part of an address with digits of any script and no letter, so also with a sign
 * or a blank. Where ids stand it is an id of any length, compared as it is written.
 */
const NUMBER = /^(?=.*\p{Nd})\P{L}+$/su;

// ---------------------------------------------------------------------------------------------
// Reading
// ---------------------------------------------------------------------------------------------

class Unreadable extends Error {}

/** One look at one request. Any way in which it cannot be read ends it with `Unreadable`. */
class Look {
  readonly ids: NamedId[] = [];
  strange = false;
  private readonly platform: BuiltAdsPlatform;
  private place: NamedId['place'] = 'path';
  private path = '';

  constructor(platform: BuiltAdsPlatform) {
    this.platform = platform;
  }

  read(request: WireRequest): void {
    const at = addressParts(request.url);
    if (at === null) throw new Unreadable();
    // An upload address of LinkedIn and a download address are opaque: only what stands around
    // them is read, and of the first the picture it is for. An upload's bytes are no text.
    const opaque = isOpaque(this.platform, at);
    if (opaque && isUpload(at)) this.add('object', pictureOf(at.path));
    if (!opaque) {
      this.path = at.path;
      this.readPath(at.path);
      this.place = 'query';
      this.readQuery(at.query);
    }
    this.place = 'header';
    this.readHeaders(request.headers);
    if (request.body === undefined || (opaque && isUpload(at))) return;
    this.place = 'body';
    const text = bodyText(request.body);
    if (text === null) throw new Unreadable();
    this.walk(parsed(text), '', []);
  }

  private add(role: NamedRole, id: string, name = ''): void {
    if (id === '') throw new Unreadable();
    const ofIdentity = name === 'identity_authorized_bc_id';
    this.ids.push({ role, id, place: this.place, ...(ofIdentity ? { ofIdentity } : {}) });
  }

  private readPath(path: string): void {
    let before = '';
    for (const raw of path.split('/')) {
      const segment = decoded(raw);
      // A second layer of encoding, or a sign that would split or end the segment at the far end:
      // Java servers cut a segment at `;`.
      if (/[%/\\;\p{Cc}]/u.test(segment)) throw new Unreadable();
      if (this.platform === 'linkedin') checkLists('', raw);
      this.readSegment(segment, before);
      before = segment.toLowerCase();
    }
  }

  private readSegment(segment: string, before: string): void {
    if (this.platform === 'google' && before === 'customers') {
      this.add('account', segment.replace(/:[A-Za-z]+$/, ''));
    } else if (this.platform === 'meta') {
      if (/^act_/i.test(segment)) this.add('account', segment.slice(4));
      else if (!/^(?:[a-z_]*|v\d+\.\d+)$/i.test(segment)) this.add('object', segment);
    } else if (this.platform === 'linkedin' && this.readUrns(segment)) {
      // The URNs of the segment are its ids.
    } else if (this.platform === 'linkedin' && before === 'adaccounts') {
      this.add('account', segment);
    } else if (this.platform === 'linkedin') {
      if (LINKEDIN_DIGITS.test(segment) || NUMBER.test(segment)) this.add('object', segment);
    } else if (DIGITS.test(segment)) this.add('object', segment);
  }

  private readQuery(query: string | null): void {
    // Some servers split members at `;` too. Every wire writes one as `%3B`.
    if (query?.includes(';')) throw new Unreadable();
    for (const [rawName, rawValue] of queryMembers(query)) {
      const name = memberName(rawName);
      // `promoted_object[page_id]=1` hides its member in the brackets; no wire writes one.
      if (name === null || decoded(rawName).includes('[')) throw new Unreadable();
      const value = decoded(rawValue.replaceAll('+', ' '));
      this.noteName(decoded(rawName).trim(), value, '');
      if (this.platform === 'linkedin') checkLists(name, rawValue);
      // A search word may begin like JSON; with a quoted member in it, it is JSON.
      if (/^\s*[[{]/.test(value) && (isJson(value) || value.includes('"')))
        this.walk(parsed(value), name, []);
      else if (this.platform === 'linkedin') this.readRestli(name, value);
      else if (this.platform === 'meta' && name === 'ids')
        for (const id of value.split(',')) this.scalar(name, id, []);
      else this.scalar(name, value, []);
    }
  }

  /** LinkedIn's own notation in a query: `List(a,b)`, `(name:value)`, with URNs inside. */
  private readRestli(name: string, value: string): void {
    if (/urn%/i.test(value)) throw new Unreadable();
    const found = this.readUrns(value);
    const role = MEMBERS.linkedin.get(name);
    if (role === undefined) return;
    const rest = value.replace(URN, '');
    if (role === 'account' && !found) this.add('account', value);
    else if (name === 'ids')
      for (const id of rest.replace(/^List\(|\)$/g, '').split(',')) {
        if (id !== '') this.add('object', id);
      }
    else if (LINKEDIN_DIGITS.test(rest)) this.add('object', rest);
    else
      for (const part of rest.split(/[(),:\s]+/)) if (NUMBER.test(part)) this.add('object', part);
  }

  /** Reads every URN of a text, and a number left beside one; false when there is none. */
  private readUrns(text: string): boolean {
    let found = false;
    for (const [, kind = '', id = ''] of text.matchAll(URN)) {
      found = true;
      const word = kind.toLowerCase();
      if (!URN_CONSTANTS.has(word)) this.add(URN_ROLES.get(word) ?? 'object', id);
    }
    const rest = text.replace(URN, '');
    if (found && LINKEDIN_DIGITS.test(rest)) this.add('object', rest);
    return found;
  }

  private readHeaders(headers: WireRequest['headers']): void {
    for (const [name, value] of Object.entries(headers)) {
      const role = HEADERS[this.platform]?.get(name.toLowerCase());
      if (role !== undefined) this.add(role, value);
    }
  }

  /** `name` is the member the value stands under, `above` the members around that one. */
  private walk(value: unknown, name: string, above: readonly string[]): void {
    if (Array.isArray(value)) {
      for (const item of value) this.walk(item, name, above);
      return;
    }
    if (value === null || typeof value !== 'object') {
      this.scalar(name, value, above);
      return;
    }
    const entries = Object.entries(value);
    this.readCondition(entries);
    const inside = name === '' ? above : [...above, name];
    for (const [member, inner] of entries) {
      if (this.platform === 'linkedin') this.readMemberName(member, name);
      this.noteName(member, inner, name);
      this.walk(inner, lower(member), inside);
    }
  }

  private noteName(member: string, value: unknown, parent: string): void {
    const name = lower(member);
    const saysId =
      ID_NAME.test(member) || (this.platform === 'microsoft' && ID_NAME_IN_ANY_CASE.test(member));
    if (!saysId || MEMBERS[this.platform].has(name)) return;
    const plain = PLAIN_IDS[this.platform];
    if (plain.has(name) || plain.has(`${parent}.${name}`)) return;
    // A URN says itself what it names (`readWhole`), and members of an object have their own names.
    const holdsId = (one: unknown): boolean =>
      one !== null && typeof one !== 'object' && !/^\s*urn[:%]/i.test(String(one));
    if (Array.isArray(value) ? value.some(holdsId) : holdsId(value)) this.strange = true;
  }

  /** The members of LinkedIn's `entities` are the ids of a batch; others can be ids too. */
  private readMemberName(member: string, parent: string): void {
    if (/^\s*urn[:%]/i.test(member)) this.readUrns(decoded(member));
    else if (parent === 'entities' || LINKEDIN_DIGITS.test(member)) this.add('object', member);
  }

  /**
   * A condition names its member as a value: Microsoft's `Predicates`, Meta's `filtering`, TikTok's
   * `filtering` of a report.
   */
  private readCondition(entries: readonly [string, unknown][]): void {
    const field = entries.find(([name]) => /^field(?:_name)?$/.test(lower(name)))?.[1];
    if (typeof field !== 'string') return;
    const values = entries
      .filter(([name]) => /^(?:filter_)?value$/.test(lower(name)))
      .map(([, value]) => value);
    const name = lower(field);
    if (this.platform === 'microsoft' || this.platform === 'tiktok') {
      for (const value of values) this.walk(value, name, []);
    } else if (this.platform === 'meta' && /(?:^|[._])ids?$/.test(name)) {
      const word = name.replaceAll('.', '_');
      const known = MEMBERS.meta.has(word) ? word : 'object_id';
      for (const value of values) this.walk(value, known, []);
    }
  }

  private scalar(name: string, value: unknown, above: readonly string[]): void {
    if (typeof value === 'string' && this.readInner(value, name, above)) return;
    if (typeof value === 'string' && this.readWhole(value, name)) return;
    const role = this.roleOf(name, value, above);
    if (role === undefined || value === null) return;
    if (typeof value === 'string') this.add(role, value, name);
    else if (Number.isSafeInteger(value)) this.add(role, String(value), name);
    else throw new Unreadable();
  }

  /**
   * Meta and TikTok take an object also as its JSON text: `"promoted_object":"{\"page_id\":...}"`.
   * A text of a person may begin like one; only what a parser reads counts.
   */
  private readInner(value: string, name: string, above: readonly string[]): boolean {
    if (this.platform !== 'meta' && this.platform !== 'tiktok') return false;
    if (!/^\s*[[{]/.test(value) || !isJson(value)) return false;
    // Written in another way than ours it could hold a member twice.
    if (value.includes('"')) this.walk(parsed(value), name, above);
    return value.includes('"');
  }

  private roleOf(name: string, value: unknown, above: readonly string[]): NamedRole | undefined {
    if (this.platform === 'google' && name === 'accountid') {
      const around = above.findLast((n) => n === 'loginaccount' || n === 'operatingaccount');
      return around === 'loginaccount' ? 'manager' : 'account';
    }
    // TikTok finds one account of a Business Center by its number as the search word.
    if (this.platform === 'tiktok' && name === 'keyword')
      return this.path === TIKTOK_BALANCES && DIGITS.test(String(value)) ? 'account' : undefined;
    return MEMBERS[this.platform].get(name);
  }

  /** A value that says itself what it names; true when it is read. */
  private readWhole(value: string, name: string): boolean {
    if (this.platform === 'google' && /^\s*customers\/[\d%]/i.test(value)) {
      this.readResource(value);
      return true;
    }
    if (this.platform === 'meta' && /^\s*act_[\d%]/i.test(value)) {
      this.add('account', value.replace(/^\s*act_/i, ''));
      return true;
    }
    if (this.platform !== 'linkedin' || !/^\s*urn[:%]/i.test(value)) return false;
    const text = /^\s*urn%/i.test(value) ? decoded(value) : value;
    if (this.readUrns(text)) return true;
    // Begins like a URN and is none: only free text may do that.
    if (MEMBERS.linkedin.has(name)) throw new Unreadable();
    return true;
  }

  /** `customers/<id>/<collection>/<id>~<id>`; a negative number is made in this very request. */
  private readResource(value: string): void {
    const [, account = '', collection = '', ...rest] = value.split('/');
    this.add('account', account);
    if (GOOGLE_CONSTANTS.has(collection.toLowerCase())) return;
    const ids = rest.join('/');
    if (ids === '') return;
    for (const id of ids.split('~')) if (!/^-\d+$/.test(id)) this.add('object', id);
  }
}

/** A value without any layer of encoding. One that has more than a few, or a broken one, is not read. */
function bare(raw: string): string {
  let text = raw;
  for (let layer = 0; layer < 5; layer += 1) {
    const next = decoded(text);
    if (next === text) return text;
    text = next;
  }
  throw new Unreadable();
}

/**
 * Holds every list in a value of a LinkedIn address to the way its wire writes one (`restli.ts` of
 * `@erp/ads-wire-linkedin`). Where ids stand each entry is a whole URN, or in `ids` itself each a
 * number, so that `Look` reads every one of them; elsewhere each is a word. A value with brackets
 * that holds ids or a list and is not in that notation, each sign plain and all else encoded, is not
 * read. Other values with brackets (a projection) hold neither, and `reach.ts` looks at them.
 */
function checkLists(member: string, raw: string): void {
  if (LINKEDIN_TEXTS.has(member) && !/[()]/.test(raw)) return;
  const plain = bare(raw);
  if (!/[()]/.test(plain)) return;
  if (!MEMBERS.linkedin.has(member) && !/list|urn:/i.test(plain)) return;
  let rest = raw;
  const take = (form: RegExp): string => {
    const hit = form.exec(rest)?.[0];
    if (hit === undefined) throw new Unreadable();
    rest = rest.slice(hit.length);
    return hit;
  };
  const text = (): string => {
    const entry = decoded(take(/^[\w.~%-]+/));
    if (/[(),%\s\p{Cc}]/u.test(entry)) throw new Unreadable();
    return entry;
  };
  const value = (name: string): void => {
    if (rest.startsWith('List(')) {
      const isWhole = rest === raw;
      take(/^List/);
      const entries: string[] = [];
      do {
        take(/^[(,]/);
        entries.push(text());
      } while (rest.startsWith(','));
      const all = (form: RegExp) => entries.every((entry) => form.test(entry));
      const fits =
        all(LISTED_URN) ||
        (isWhole && name === 'ids' && all(/^\d+$/)) ||
        (!MEMBERS.linkedin.has(name) && all(LISTED_WORD));
      if (!fits) throw new Unreadable();
    } else if (rest.startsWith('(')) {
      do {
        take(/^[(,]/);
        const inner = lower(take(/^[A-Za-z]\w*/));
        take(/^:/);
        // `search=(campaignGroup:(values:List(...)))`: the ids are those of `campaignGroup`.
        value(inner === 'values' ? name : inner);
      } while (rest.startsWith(','));
    } else {
      text();
      return;
    }
    take(/^\)/);
  };
  value(member);
  if (rest !== '') throw new Unreadable();
}

const lower = (name: string): string => name.trim().toLowerCase();

const TIKTOK_BALANCES = '/open_api/v1.3/advertiser/balance/get/';
const URN = /urn:[a-z]+:([a-z]+):([^,()\s[\]{}"']*)/gi;

/**
 * One picture's own address below LinkedIn's folder, in the forms it is known to have and no other:
 * the words `sp`, `sync` and `v2`, or none; the picture; what it is (`uploaded-image`), at times a
 * file of it, whose name ends in `-`; a number. A picture's id begins with a capital and a digit, so
 * no word is taken for one, and no second id has a place. The wire has the same rule (`images.ts`
 * of `@erp/ads-wire-linkedin`); `platforms/linkedin/door.test.ts` holds the two together.
 */
const PICTURE =
  /^\/dms-uploads\/(?:sp\/(?:sync\/)?(?:v2\/)?)?([A-Z]\d[A-Za-z0-9_-]{8,98})\/[a-z][A-Za-z-]*(?:\/[A-Za-z0-9._]{8,16}-)?\/\d+$/;

/** The picture whose bytes go to an upload address. An address that does not name one is not read. */
function pictureOf(path: string): string {
  const id = PICTURE.exec(path)?.[1];
  if (id === undefined) throw new Unreadable();
  return id;
}

const isOpaque = (platform: BuiltAdsPlatform, at: AddressParts): boolean =>
  isDownloadHost(platform, at.host) || (platform === 'linkedin' && isUpload(at));

function isJson(text: string): boolean {
  try {
    JSON.parse(text);
    return true;
  } catch {
    return false;
  }
}

function decoded(raw: string): string {
  try {
    return decodeURIComponent(raw);
  } catch {
    throw new Unreadable();
  }
}

/**
 * JSON in the one form `JSON.stringify` writes. A member written twice, of which a parser keeps
 * one and the platform perhaps the other, and a number too long for JavaScript do not come out
 * the same, and are not read.
 */
function parsed(text: string): unknown {
  let value: unknown;
  try {
    value = JSON.parse(text);
  } catch {
    throw new Unreadable();
  }
  if (JSON.stringify(value) !== text) throw new Unreadable();
  return value;
}

/** Every account, object and identity a request names, with its place. Never throws. */
export function named(platform: BuiltAdsPlatform, request: WireRequest): Named {
  const look = new Look(platform);
  try {
    look.read(request);
    return { ids: look.ids, unreadable: false, strange: look.strange };
  } catch {
    // `Unreadable`, or a nesting too deep to walk: both are a request nobody can vouch for.
    return { ids: look.ids, unreadable: true, strange: true };
  }
}

// ---------------------------------------------------------------------------------------------
// The fixed lists
// ---------------------------------------------------------------------------------------------

/** The tenant's door: reads that name neither account nor object, by method and exact path. */
const NAMES_NOTHING: ReadonlySet<string> = new Set([
  'GET graph.facebook.com/v27.0/search',
  'GET graph.facebook.com/v27.0/me',
  // `findTargets` of LinkedIn: the words of its targeting, the same for everybody.
  'GET api.linkedin.com/rest/adTargetingEntities',
]);

/** What a sign-in can see at all: refused at the tenant's door, whoever is named beside it. */
const SIGN_IN_READS: readonly string[] = [
  'GET googleads.googleapis.com/v26/customers:listAccessibleCustomers',
  'GET graph.facebook.com/v27.0/me/adaccounts',
  'GET graph.facebook.com/v27.0/me/accounts',
  'POST clientcenter.api.bingads.microsoft.com/CustomerManagement/v13/User/Query',
  'GET business-api.tiktok.com/open_api/v1.3/bc/get/',
  'GET api.linkedin.com/rest/adAccounts',
  'GET api.linkedin.com/rest/organizationAcls',
];

/**
 * The door of discovery: a GET must be below the root its wire uses. Another version of the same
 * API would be a second address for our manager's calls, and no download or upload host is one.
 */
const API_ROOTS: Readonly<Record<BuiltAdsPlatform, string>> = {
  google: 'googleads.googleapis.com/v26/',
  meta: 'graph.facebook.com/v27.0/',
  microsoft: 'clientcenter.api.bingads.microsoft.com/CustomerManagement/v13/',
  tiktok: 'business-api.tiktok.com/open_api/v1.3/',
  linkedin: 'api.linkedin.com/rest/',
};

/** The door of discovery: every POST it takes. Each only reads, whatever its body holds. */
const DISCOVERY_POSTS: readonly { platform: BuiltAdsPlatform; path: string; byUser?: true }[] = [
  // `listAccounts` and `getAccount`: https://developers.google.com/google-ads/api/rest/common/search
  { platform: 'google', path: 'googleads.googleapis.com/v26/customers/{id}/googleAds:search' },
  // The three below, TADB Q41.808: https://learn.microsoft.com/en-us/advertising/guides/get-started
  {
    platform: 'microsoft',
    path: 'clientcenter.api.bingads.microsoft.com/CustomerManagement/v13/User/Query',
  },
  {
    // Our manager finds its accounts here too, by name or by customer (TADB Q41.822).
    platform: 'microsoft',
    path: 'clientcenter.api.bingads.microsoft.com/CustomerManagement/v13/Accounts/Search',
    byUser: true,
  },
  {
    platform: 'microsoft',
    path: 'clientcenter.api.bingads.microsoft.com/CustomerManagement/v13/Account/Query',
  },
];

/** GETs a tenant's own discovery needs at a path of our manager's table. */
const DISCOVERY_SHARED: readonly string[] = [
  'api.linkedin.com/rest/adAccounts', // `listAccounts`, TADL Q41.1010
  'api.linkedin.com/rest/adAccounts/{id}', // `getAccount`; the manager's POST there closes it
  'api.linkedin.com/rest/organizationAcls', // `listIdentities`, TADL Q41.1011
  // `listIdentities`; for our own center it is refused before (`centersAsked`).
  'business-api.tiktok.com/open_api/v1.3/identity/get/',
];

/** A text, a pattern for one, or exactly these entries or members. */
type Form = string | RegExp | readonly Form[] | { readonly [name: string]: Form };

interface ManagerCall {
  platform: BuiltAdsPlatform;
  method: WireRequest['method'];
  /** Host and path; `{manager}` is our own id, `{id}` a number. */
  path: string;
  /** What the call may name beside our manager, and whether it always does. */
  target: { role: 'account' | 'identity'; always: boolean } | null;
  /** A tenant's own request can have the same method and path. */
  shared?: true;
  /**
   * All that the query of a GET or the body of a POST holds, as the wire writes it. What TikTok does
   * not find in its place it may pass over, and a list without its account is that of every tenant.
   */
  form?: (target: string, manager: string) => Form;
  /** With `form`: what `accountOf` answers. Left out, our manager. */
  accountOf?: 'target' | 'nobody';
  /**
   * Our own jobs make it without a tenant too (step TADMS07c): a list of our accounts or of trades, or
   * the end of an account whose tenant is gone. Never a call that makes, pays or asks for something.
   */
  noTenant?: true;
}

const COUNT = /^[1-9]\d*$/;
const TIKTOK_TIME = /^\d{4}-\d\d-\d\d \d\d:\d\d:\d\d$/;

const MANAGER_CALLS: readonly ManagerCall[] = [
  {
    platform: 'google',
    method: 'POST',
    path: 'googleads.googleapis.com/v26/customers/{manager}:createCustomerClient',
    target: null,
  },
  {
    platform: 'google',
    method: 'POST',
    path: 'googleads.googleapis.com/v26/customers/{manager}/googleAds:search',
    target: null,
    shared: true,
    noTenant: true,
  },
  {
    platform: 'meta',
    method: 'POST',
    path: 'graph.facebook.com/v27.0/{manager}/adaccount',
    target: null,
  },
  {
    platform: 'meta',
    method: 'GET',
    path: 'graph.facebook.com/v27.0/{manager}/owned_ad_accounts',
    target: null,
    noTenant: true,
  },
  {
    platform: 'meta',
    method: 'GET',
    path: 'graph.facebook.com/v27.0/{manager}',
    target: null,
    shared: true,
  },
  {
    platform: 'meta',
    method: 'POST',
    path: 'graph.facebook.com/v27.0/{manager}/client_pages',
    target: { role: 'identity', always: true },
  },
  {
    platform: 'microsoft',
    method: 'POST',
    path: 'clientcenter.api.bingads.microsoft.com/CustomerManagement/v13/Customer/Signup',
    target: null,
  },
  {
    // By name or by our customer. By a user is a tenant's own discovery, and refused here.
    platform: 'microsoft',
    method: 'POST',
    path: 'clientcenter.api.bingads.microsoft.com/CustomerManagement/v13/Accounts/Search',
    target: null,
    noTenant: true,
  },
  {
    platform: 'tiktok',
    method: 'POST',
    path: 'business-api.tiktok.com/open_api/v1.3/bc/advertiser/create/',
    target: null,
  },
  {
    // All accounts of our Business Center, or the balance of the one that is named. Without a tenant
    // only the list.
    platform: 'tiktok',
    method: 'GET',
    path: `business-api.tiktok.com${TIKTOK_BALANCES}`,
    target: { role: 'account', always: false },
    shared: true,
    noTenant: true,
  },
  {
    platform: 'tiktok',
    method: 'POST',
    path: 'business-api.tiktok.com/open_api/v1.3/bc/transfer/',
    target: { role: 'account', always: true },
  },
  {
    platform: 'tiktok',
    method: 'GET',
    path: 'business-api.tiktok.com/open_api/v1.3/bc/account/transaction/get/',
    target: { role: 'account', always: true },
    form: (target, manager) => ({
      bc_id: manager,
      filtering: { account_ids: [target], start_time: TIKTOK_TIME, end_time: TIKTOK_TIME },
      page: COUNT,
      page_size: COUNT,
    }),
  },
  {
    // Closes the account for good.
    platform: 'tiktok',
    method: 'POST',
    path: 'business-api.tiktok.com/open_api/v1.3/bc/advertiser/disable/',
    target: { role: 'account', always: true },
    form: (target, manager) => ({ bc_id: manager, advertiser_ids: [target] }),
    noTenant: true,
  },
  {
    // The trades of TikTok, the same for everybody.
    platform: 'tiktok',
    method: 'GET',
    path: 'business-api.tiktok.com/open_api/v1.3/bc/industry/get/',
    target: null,
    form: () => ({ lang: 'en' }),
    accountOf: 'nobody',
    noTenant: true,
  },
  {
    // The TikTok accounts linked to our Business Center. The answer names those of every tenant: only
    // `managed/` may ask, and compares it with one id.
    platform: 'tiktok',
    method: 'GET',
    path: 'business-api.tiktok.com/open_api/v1.3/identity/get/',
    target: { role: 'account', always: true },
    shared: true,
    form: (target, manager) => ({
      advertiser_id: target,
      identity_type: 'BC_AUTH_TT',
      identity_authorized_bc_id: manager,
      page: COUNT,
      page_size: COUNT,
    }),
    accountOf: 'target',
  },
  {
    // The page of the advertiser is optional (TADL Q41.1025).
    platform: 'linkedin',
    method: 'POST',
    path: 'api.linkedin.com/rest/adAccounts',
    target: { role: 'identity', always: false },
  },
  {
    platform: 'linkedin',
    method: 'GET',
    path: 'api.linkedin.com/rest/adAccounts',
    target: null,
    noTenant: true,
  },
  {
    platform: 'linkedin',
    method: 'GET',
    path: 'api.linkedin.com/rest/organizationAcls',
    target: null,
  },
  {
    platform: 'linkedin',
    method: 'PUT',
    path: 'api.linkedin.com/rest/organizationAcls/(organization:urn%3Ali%3Aorganization%3A{id},role:DIRECT_SPONSORED_CONTENT_POSTER,roleAssignee:urn%3Ali%3Aperson%3A{manager})',
    target: { role: 'identity', always: true },
  },
  {
    // Closes the account, and changes nothing else of it: the same address sets it active again.
    platform: 'linkedin',
    method: 'POST',
    path: 'api.linkedin.com/rest/adAccounts/{id}',
    target: { role: 'account', always: true },
    form: () => ({ patch: { $set: { status: 'PENDING_DELETION' } } }),
    accountOf: 'target',
    noTenant: true,
  },
];

const escaped = (text: string): string => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

const pattern = (path: string, manager: string, id: string, flags: string): RegExp =>
  new RegExp(
    `^${path
      .split(/(\{manager\}|\{id\})/)
      .map((part) => (part === '{manager}' ? manager : part === '{id}' ? id : escaped(part)))
      .join('')}$`,
    flags,
  );

const managerCall = (
  platform: BuiltAdsPlatform,
  method: string,
  address: string,
  manager: string,
): ManagerCall | undefined =>
  MANAGER_CALLS.find(
    (call) =>
      call.platform === platform &&
      call.method === method &&
      pattern(call.path, escaped(manager), '\\d+', '').test(address),
  );

/** An address without the encoding and the slashes a server may overlook. */
const tidied = (address: string): string =>
  decoded(address)
    .replace(/\/{2,}/g, '/')
    .replace(/\/$/, '');

/** The same without letter case. */
const widened = (address: string): string => tidied(address).toLowerCase();

const LISTINGS: ReadonlySet<string> = new Set(
  SIGN_IN_READS.map((entry) => {
    const [method = '', address = ''] = entry.split(' ');
    return `${method} ${widened(address)}`;
  }),
);

/** Whether the address is that of a manager's call; seen more widely than the manager's table. */
const isPathOf = (call: ManagerCall, address: string, manager: string): boolean =>
  pattern(widened(call.path), manager, '[^/]+', 'i').test(tidied(address));

/**
 * A call only `sendManager` may make, whoever it names: moving a balance or closing an account
 * names the tenant's own account and would pass every other line. A path at which our manager
 * changes something takes no other changing method either: DELETE would end an account as well.
 */
const isManagerOnly = (platform: BuiltAdsPlatform, method: string, address: string): boolean =>
  MANAGER_CALLS.some(
    (call) =>
      call.platform === platform &&
      call.shared !== true &&
      (call.method === method || (call.method !== 'GET' && method !== 'GET')) &&
      isPathOf(call, address, '[^/]+'),
  );

/**
 * The one form in which a `DELETE` may leave for LinkedIn: one campaign group, LinkedIn campaign or
 * creative below an account, named as the wire names it (TADL2 Q41.1586, `deleteDraft`). A server
 * may read any other address as that of the account itself, which only our manager closes, by a
 * `POST`. An id of fewer than five digits is refused here whoever vouched for it.
 */
export const LINKEDIN_DRAFT =
  /^\/rest\/adAccounts\/\d+\/(?:(?:adCampaignGroups|adCampaigns)\/\d{5,}|creatives\/urn%3Ali%3AsponsoredCreative%3A\d{5,})$/;

/** Whether a `DELETE` removes that one object: `?ids=` or a body could name more beside it. */
export function isLinkedinDraft({ method, url, body }: WireRequest): boolean {
  const at = addressParts(url);
  return (
    method === 'DELETE' &&
    at?.host === 'api.linkedin.com' &&
    at.query === null &&
    body === undefined &&
    LINKEDIN_DRAFT.test(at.path)
  );
}

const LINKEDIN_TIE =
  /^\/rest\/campaignConversions\/\(campaign:(urn%3Ali%3AsponsoredCampaign%3A\d+),conversion:(urn%3Alla%3AllaPartnerConversion%3A\d+)\)$/;

/**
 * Whether the request ties one LinkedIn campaign to one conversion rule, exactly as the wire writes
 * it (TADL2 Q41.1586, `tieConversion`): the two members in this order, no query, and a body that says
 * what the path says and nothing else. It is the one `PUT` at LinkedIn's API for a tenant's account.
 * It names no account, so all that stands behind it is that both ids are vouched for; and ids have no
 * kind here, so that the first is a LinkedIn campaign and the second a rule is for `owned` to say.
 */
export function isLinkedinTie({ method, url, body }: WireRequest): boolean {
  const at = addressParts(url);
  if (method !== 'PUT' || at?.host !== 'api.linkedin.com' || at.query !== null) return false;
  const [, campaign, conversion] = (LINKEDIN_TIE.exec(at.path) ?? []).map(decoded);
  return conversion !== undefined && bodyText(body) === JSON.stringify({ campaign, conversion });
}

/** TikTok's paths of a Business Center: under ours, its answers name every tenant's account. */
const OF_BUSINESS_CENTER =
  /^business-api\.tiktok\.com\/open_api\/[^/]+\/(?:bc\/|advertiser\/balance\/)/;

/**
 * TikTok's lists about identities, seen more widely than `/open_api/v1.3/identity/get/`: in every
 * version and spelling, and with whatever stands behind.
 */
const OF_IDENTITIES = /^business-api\.tiktok\.com\/.*identity/;

/**
 * The Business Centers whose identities a request asks TikTok for, else none. Under our own center
 * that list names the TikTok accounts of every tenant, so the doors read which center is ours before
 * they ask `checkAccount` about such a request. Never throws.
 */
export function centersAsked(platform: BuiltAdsPlatform, request: WireRequest): string[] {
  const at = addressParts(request.url);
  if (platform !== 'tiktok' || at === null || isOpaque(platform, at)) return [];
  const { ids, unreadable } = named(platform, request);
  if (unreadable || !OF_IDENTITIES.test(widened(`${at.host}${at.path}`))) return [];
  // The query once more as it stands: `[]` or `{"7":1}` names a center without an id in `ids`.
  const asked = queryMembers(at.query)
    .filter(([name]) => MEMBERS.tiktok.get(memberName(name) ?? '') === 'manager')
    .map(([, value]) => decoded(value.replaceAll('+', ' ')));
  return [...ids.filter(({ role }) => role === 'manager').map(({ id }) => id), ...asked];
}

/** A center in the one form that can be compared: TikTok could read ` 07` as `7`. */
const CENTER = /^[1-9]\d*$/;

// ---------------------------------------------------------------------------------------------
// The check
// ---------------------------------------------------------------------------------------------

export interface AccountIds {
  /** The row's `externalId`; at the manager's door our manager's own id. */
  externalId: string;
  parentExternalId: string | null;
}

/** What the doors of a tenant know of our own manager account. */
interface KnownManager {
  /**
   * TikTok: our Business Center, as our manager's row has it; null when there is no row, so no
   * center is ours. Needed only when `centersAsked` names one; left out, that request is refused.
   */
  ourCenter?: string | null;
}

export type AccountCheck =
  | ({
      /** `sendWire`. The default: a caller that names no door gets this one. */
      door?: 'tenant';
      platform: BuiltAdsPlatform;
      request: WireRequest;
      row: AccountIds;
      /** What the wire's `accountOf` answered. */
      accountOf: string | null;
      /** What the caller gave, and whether `owned` said `true`. */
      objects?: { ids: readonly string[]; owned: boolean };
    } & KnownManager)
  | ({ door: 'discovery'; platform: BuiltAdsPlatform; request: WireRequest } & KnownManager)
  | {
      door: 'manager';
      platform: BuiltAdsPlatform;
      request: WireRequest;
      /** Our manager's own id at the platform. */
      manager: string;
      accountOf: string | null;
      /** No tenant asks, but our own jobs: only the rows marked for it. */
      noTenant?: boolean;
    };

export type AccountRefusal =
  | 'unreadable'
  | 'account_of' // `accountOf` says another account
  | 'other_account'
  | 'other_manager'
  | 'other_object' // an object or identity that is not in `objects.ids`, or is not owned
  | 'no_account' // it names no account, and no objects were given
  | 'objects_missing' // it names an identity or a Microsoft child or order, and no objects were given
  | 'names_nothing'
  | 'manager_call' // only for `sendManager`: its paths, our center's identities, ending an account
  | 'not_listed'; // not on the fixed list of its door

export type AccountAnswer =
  | {
      ok: true;
      /**
       * Manager's door only, else empty: the one id the call names beside our manager. The check
       * cannot know whose it is; the caller must hold it against its target (Q41.420).
       */
      open: readonly NamedId[];
      /** Manager's door only: the call is never right without a target. */
      needsTarget: boolean;
      /** Manager's door only: `accountOf` and the place of our manager's id are compared already. */
      settled?: true;
    }
  | { ok: false; reason: AccountRefusal };

const FINE: AccountAnswer = Object.freeze({ ok: true, open: [], needsTarget: false });
const no = (reason: AccountRefusal): AccountAnswer => ({ ok: false, reason });

/**
 * Whether the request may go out at its door. The caller has asked `accountOf` and `owned`, and
 * has run `checkRequest`; one of them that threw is `wrong_account` before this.
 */
export function checkAccount(input: AccountCheck): AccountAnswer {
  const { platform, request } = input;
  const found = named(platform, request);
  const at = addressParts(request.url);
  if (found.unreadable || at === null) return no('unreadable');
  const address = `${at.host}${at.path}`;
  if (input.door === 'manager') return checkManager(input, found.ids, address);
  const { ourCenter } = input;
  const centers = centersAsked(platform, request);
  if (centers.some((id) => ourCenter === undefined || id === ourCenter || !CENTER.test(id)))
    return no('manager_call');
  if (input.door === 'discovery') return checkDiscovery(platform, request, at);
  return checkTenant(input, found.ids, at);
}

function checkTenant(
  input: Extract<AccountCheck, { door?: 'tenant' }>,
  ids: readonly NamedId[],
  at: AddressParts,
): AccountAnswer {
  const { platform, request, row, accountOf, objects } = input;
  const address = `${at.host}${at.path}`;
  // Its path has been read, so it can be decoded, unless it is opaque and no API's.
  if (!isOpaque(platform, at)) {
    if (isManagerOnly(platform, request.method, address)) return no('manager_call');
    if (platform === 'linkedin' && request.method === 'DELETE' && !isLinkedinDraft(request))
      return no('manager_call');
    if (platform === 'linkedin' && request.method === 'PUT' && !isLinkedinTie(request))
      return no('not_listed');
    // Naming the own account beside it does not turn a listing into a request for that account.
    if (LISTINGS.has(`${request.method} ${widened(address)}`)) return no('not_listed');
  }
  // What a Business Center holds is read by its own row alone, not by an account below it.
  const itself = ids.some(
    ({ role, id, ofIdentity }) => role === 'manager' && !ofIdentity && id === row.externalId,
  );
  if (platform === 'tiktok' && !itself && OF_BUSINESS_CENTER.test(widened(address)))
    return no('manager_call');
  if (accountOf !== null && accountOf !== row.externalId) return no('account_of');
  if (ids.some(({ role, id }) => role === 'account' && id !== row.externalId))
    return no('other_account');
  const manager = managerIdOf(platform, row);
  if (ids.some(({ role, id }) => role === 'manager' && id !== manager)) return no('other_manager');

  const rest = ids.filter(({ role }) => role === 'object' || role === 'identity');
  if (objects !== undefined) {
    const known = new Set(objects.ids);
    if (objects.owned !== true || rest.some(({ id }) => !known.has(id))) return no('other_object');
  }

  // At TikTok an own Business Center can be the account itself.
  if (ids.some(({ role }) => role === 'account') || (platform === 'tiktok' && itself)) {
    // Microsoft may not notice another account's object, and Meta acts on the object of the path
    // whatever account a member names. A `PUT` at the host of Microsoft's customers and orders
    // changes what its `Id` names, also when that stands where nobody here reads it.
    const needs =
      rest.some(
        ({ role, place }) =>
          role === 'identity' ||
          (platform === 'microsoft' && at.host.startsWith('campaign.')) ||
          (platform === 'meta' && place === 'path'),
      ) ||
      (platform === 'microsoft' && at.host.startsWith('clientcenter.') && request.method === 'PUT');
    return needs && objects === undefined ? no('objects_missing') : FINE;
  }

  if (platform === 'linkedin' && isUpload(at))
    return request.method === 'PUT' && objects !== undefined ? FINE : no('no_account');
  if (rest.length > 0) return objects === undefined ? no('no_account') : FINE;
  const nothing =
    NAMES_NOTHING.has(`${request.method} ${address}`) ||
    (isDownloadHost(platform, at.host) &&
      request.method === 'GET' &&
      request.secrets.length === 0 &&
      request.body === undefined);
  // Beside our manager alone no tenant is named either.
  if (!nothing || ids.length > 0) return no('names_nothing');
  // Meta's `/me` lists the accounts and Pages of its token when `fields` asks for them.
  return at.path === '/v27.0/me' && !asksForNameOnly(at) ? no('not_listed') : FINE;
}

const asksForNameOnly = (at: AddressParts): boolean =>
  queryMembers(at.query).every(
    ([name, value]) =>
      memberName(name) !== 'fields' || /^(?:id|name)(?:,(?:id|name))*$/.test(decoded(value)),
  );

/**
 * Q41.419: a tenant's own connection before a row exists. There is nothing to compare an id with;
 * the platform shows the token what its owner may see. So it holds that nothing can change, and
 * that no path of our manager is reached, but for what discovery itself needs there.
 */
function checkDiscovery(
  platform: BuiltAdsPlatform,
  request: WireRequest,
  at: AddressParts,
): AccountAnswer {
  const address = `${at.host}${at.path}`;
  const fits = (path: string) => pattern(path, '', '\\d+', '').test(address);
  if (request.method === 'POST') {
    const post = DISCOVERY_POSTS.find((entry) => entry.platform === platform && fits(entry.path));
    if (post === undefined || at.query !== null) return no('not_listed');
    return post.byUser && !searchesByUser(request.body) ? no('manager_call') : FINE;
  }
  if (request.method !== 'GET' || request.body !== undefined) return no('not_listed');
  if (!address.startsWith(API_ROOTS[platform])) return no('not_listed');
  const ours = MANAGER_CALLS.some(
    (call) =>
      call.platform === platform &&
      // Meta's read of our business has the path of any object: a number alone.
      isPathOf(call, address, call.shared ? '\\d+' : '[^/]+'),
  );
  if (ours && !DISCOVERY_SHARED.some(fits)) return no('manager_call');
  return platform === 'meta' && !isPlainMetaRead(request, at) ? no('not_listed') : FINE;
}

/**
 * Meta's two fields that hold the token of a Page (its Page reference names both), and its lists of
 * Pages: `/<user>/accounts` brings the tokens without being asked ("Access Tokens", the sample
 * without `fields`). Of the other lists its pages say neither yes nor no, so they count as well.
 */
const PAGE_TOKEN = /(?:access|page)_?token|(?<![a-z_])(?:accounts|[a-z_]*pages)(?![a-z_])/i;

/**
 * Whether the answer to a request at Meta could hold the token of a Page. An answer is cleaned of
 * the values of its own call only, so that token would reach the caller: no request may ask for it.
 * Only the path and `fields` are looked at: a search holds words that people write. `checkRequest`
 * has passed: the address can be read, and a body is a JSON object. `but` is a path that may be a
 * list of Pages.
 */
export function asksForPageToken(request: WireRequest, but?: string): boolean {
  const at = addressParts(request.url);
  const body = JSON.parse(bodyText(request.body) || '{}') as object;
  const asked = [
    ...queryMembers(at?.query ?? null),
    ...Object.entries(body).map(([name, value]) => [name, JSON.stringify(value)] as const),
  ].flatMap(([name, value]) => (memberName(name) === 'fields' ? [value] : []));
  const path = at?.path === but ? '' : (at?.path ?? '');
  return [path, ...asked].some((text) => PAGE_TOKEN.test(asRead(text)));
}

/** A text of an address as Meta reads it; one that cannot be read stays as it is. */
function asRead(text: string): string {
  try {
    return decodeURIComponent(text.replaceAll('+', ' '));
  } catch {
    return text;
  }
}

/** `listIdentities` (TADF): the one list of Pages that discovery needs. */
const OWN_PAGES = '/v27.0/me/accounts';

/**
 * Without `id` or `ids`, which name another object than the path does (`/?id=<number>` reads what
 * `/<number>` is refused for), and without the token of a Page. Meta puts it into the list of a
 * user's Pages when no `fields` are named, so that list needs them: once, written so that Meta
 * cannot overlook them, and not empty.
 */
function isPlainMetaRead(request: WireRequest, at: AddressParts): boolean {
  const query = queryMembers(at.query);
  if (query.some(([name]) => /^ids?$/.test(memberName(name) ?? ''))) return false;
  if (/access_token/i.test(decoded(`${at.path}?${at.query ?? ''}`))) return false;
  if (asksForPageToken(request, OWN_PAGES)) return false;
  if (at.path !== OWN_PAGES) return true;
  const [fields, ...more] = query.filter(([name]) => memberName(name) === 'fields');
  return fields?.[0] === 'fields' && more.length === 0 && /^[a-z]/.test(decoded(fields[1]));
}

/** Microsoft's `Accounts/Search` for the accounts of one user, and by nothing else. */
function searchesByUser(body: WireRequest['body']): boolean {
  if (body === undefined) return false;
  const root = Object(parsed(bodyText(body) ?? '')) as Record<string, unknown>;
  const lists = Object.keys(root).filter((name) => lower(name) === 'predicates');
  const list = root.Predicates;
  if (lists.length !== 1 || !Array.isArray(list) || list.length !== 1) return false;
  const { Field, Operator, Value, ...more } = Object(list[0]) as Record<string, unknown>;
  return (
    Field === 'UserId' &&
    Operator === 'Equals' &&
    typeof Value === 'string' &&
    /^\d+$/.test(Value) &&
    Object.keys(more).length === 0
  );
}

/**
 * What a manager field must hold. At Microsoft the row's parent is the account's own customer, not
 * our manager. Google's Data Manager wants a login account always, and TADG sends the account
 * itself when it has no manager.
 */
function managerIdOf(platform: BuiltAdsPlatform, row: AccountIds): string | null {
  if (platform === 'linkedin') return null;
  if (platform === 'google' && row.parentExternalId === null) return row.externalId;
  return row.parentExternalId;
}

function checkManager(
  input: Extract<AccountCheck, { door: 'manager' }>,
  ids: readonly NamedId[],
  address: string,
): AccountAnswer {
  const { platform, request, manager, accountOf } = input;
  const call = managerCall(platform, request.method, address, manager);
  if (manager === '' || call === undefined) return no('not_listed');
  const open = ids.filter(({ id }) => id !== manager);
  for (const { role } of open) {
    if (role === call.target?.role) continue;
    return no(role === 'account' || role === 'manager' ? 'other_account' : 'other_object');
  }
  // A list for our own jobs names nobody beside our manager; only a closing names its account.
  if (input.noTenant === true) {
    const closes = call.target?.always === true;
    if (call.noTenant !== true || open.length > 0 !== closes) return no('not_listed');
  }
  // One call has one target: a second id beside it is somebody else's.
  if (new Set(open.map(({ id }) => id)).size > 1) return no('other_object');
  if (call.form !== undefined) {
    const target = open[0]?.id ?? '';
    if (!fits(membersOf(request), call.form(target, manager))) return no('not_listed');
    const said = { target, nobody: null, manager }[call.accountOf ?? 'manager'];
    if (accountOf !== said) return no('account_of');
    return { ok: true, open, needsTarget: call.target?.always === true, settled: true };
  }
  if (accountOf !== null && accountOf !== manager) {
    const target = open.find(({ role, id }) => role === 'account' && id === accountOf);
    if (platform !== 'linkedin' || target === undefined) return no('account_of');
  }
  return { ok: true, open, needsTarget: call.target?.always === true };
}

/**
 * The members of the query of a GET or of the body of another method, by their names as written.
 * Null when there are members in the other place too, or one stands twice in the query.
 */
function membersOf({ method, url, body }: WireRequest): unknown {
  const query = addressParts(url)?.query ?? null;
  if (method !== 'GET')
    return query === null && body !== undefined ? parsed(bodyText(body) ?? '') : null;
  const pairs = queryMembers(query).map(([name, raw]): [string, unknown] => {
    const value = decoded(raw);
    return [decoded(name), /^[[{]/.test(value) && isJson(value) ? JSON.parse(value) : value];
  });
  const members = Object.fromEntries(pairs);
  return body === undefined && Object.keys(members).length === pairs.length ? members : null;
}

function fits(value: unknown, form: Form): boolean {
  if (typeof form === 'string') return value === form;
  if (form instanceof RegExp) return typeof value === 'string' && form.test(value);
  if (typeof value !== 'object' || value === null) return false;
  if (Array.isArray(value) !== Array.isArray(form)) return false;
  const inside = new Map<string, unknown>(Object.entries(value));
  const wanted = Object.entries(form) as [string, Form][];
  return (
    inside.size === wanted.length &&
    wanted.every(([name, one]) => inside.has(name) && fits(inside.get(name), one))
  );
}
