// @vitest-environment node
// Orders 456 and 510: `idsOfInput` finds every id in the input of an operation, with its kind. And its table
// cannot fall behind: whatever the door reads as an object or identity in a request that a wire was
// recorded with has a kind here, and stands in the input, the context or a place that is named below.
import { readdirSync, readFileSync } from 'node:fs';
import { closeConnections } from '@erp/db/testing';
import { afterAll, describe, expect, it, vi } from 'vitest';
import type { ObjectId, ObjectIdKind } from '../../src/advertising/binding.ts';
import { idsOfInput, unlistedId } from '../../src/advertising/core/named-ids.ts';
import { raising } from '../../src/advertising/platforms/linkedin/raising.ts';
import { checkAccount, named } from '../../src/advertising/transport/accounts.ts';
import type { BuiltAdsPlatform } from '../../src/advertising/transport/platforms.ts';
import type { WireRequest } from '../../src/advertising/transport/wire-types.ts';
import { attackCase } from './attacks/cases.ts';
import { PLATFORMS, withoutComments } from './binding-setup.ts';

// This file shares its worker: it starts and ends with fresh modules (vitest.config.ts).
vi.hoisted(() => vi.resetModules());
afterAll(async () => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
  await closeConnections();
  vi.resetModules();
});

const PACKAGES = new URL('../../../', import.meta.url);
const read = (path: string) => readFileSync(new URL(path, PACKAGES), 'utf8');

// ---------- what the door counts, and as what it is vouched for ----------

/** `operation`: what the operation's input says. `none`: no wire writes one, so none is ever vouched for. */
type DoorKind = ObjectIdKind | readonly ObjectIdKind[] | 'operation' | 'none';

const lines = (kinds: Record<string, DoorKind>): ReadonlyMap<string, DoorKind> =>
  new Map(
    Object.entries(kinds).flatMap(([names, kind]) =>
      names.split(' ').map((name) => [name, kind] as const),
    ),
  );

/**
 * By member in lower case, as `MEMBERS` of the door has them. Beside those: `path` for an id in the address,
 * `customers/…/<collection>` of Google and `urn:<type>` of LinkedIn, which say it in the value.
 */
const DOOR: Readonly<Record<BuiltAdsPlatform, ReadonlyMap<string, DoorKind>>> = {
  google: lines({
    productdestinationid: 'conversion',
    'customers/campaigns customers/campaignbudgets': 'campaign',
    'customers/adgroups customers/assetgroups': 'ad_group',
    'customers/adgroupads': 'ad',
    'customers/adgroupcriteria': 'keyword',
    'customers/assets': ['image', 'lead_form'],
    'customers/accountbudgets': 'account_budget',
    'customers/billingsetups': 'billing_setup',
  }),
  meta: lines({
    path: 'operation',
    ids: 'operation',
    campaign_id: 'campaign',
    'adset_id adgroup_id': 'ad_group',
    ad_id: 'ad',
    'page_id page': 'identity',
    'instagram_user_id instagram_actor_id': 'none',
    'lead_gen_form_id form_id leadgen': 'lead_form',
    image_hash: 'image',
    video_id: 'video',
    lead_id: 'lead',
    'pixel_id dataset_id fb_pixel dataset': 'dataset',
    'custom_audiences excluded_custom_audiences': 'target',
    object_id: 'operation',
    'creative_id object_story_id custom_conversion_id post application offer': 'none',
    'connections excluded_connections': 'none',
  }),
  microsoft: lines({
    // Our signed-in user, in discovery alone.
    userid: 'none',
    'id entityid entityids': 'operation',
    'campaignid campaignids': 'campaign',
    'adgroupid adgroupids': 'ad_group',
    'adid adids': 'ad',
    'keywordid keywordids': 'keyword',
    'adextensionid adextensionids': 'extension',
    'campaigncriterionid campaigncriterionids': 'target',
    budgetid: 'none',
    'mediaid mediaids imageid': 'image',
    conversionname: 'conversion',
    'conversiongoalid conversiongoalids': 'conversion',
    audienceid: 'target',
    reportrequestid: 'report',
  }),
  tiktok: lines({
    'identity_id identity_ids': 'identity',
    'campaign_id campaign_ids': 'campaign',
    'adgroup_id adgroup_ids': 'ad_group',
    'ad_id ad_ids smart_plus_ad_id smart_plus_ad_ids': 'ad',
    'video_id video_ids': 'video',
    'image_id image_ids web_uri': 'image',
    'page_id page_ids': 'lead_form',
    'audience_ids excluded_audience_ids': 'target',
    // A result target of TikTok is stored as `crm:<event source>`, and then named by it.
    'event_source_id event_source_ids pixel_id': ['dataset', 'conversion'],
    lead_id: 'lead',
    task_id: 'task',
    call_to_action_id: 'call_to_action',
  }),
  linkedin: lines({
    path: 'operation',
    'ids search campaigns campaign campaigngroup campaigngroups creatives lead': 'operation',
    'urn:sponsoredcampaigngroup': 'campaign',
    'urn:sponsoredcampaign': 'ad_group',
    'urn:sponsoredcreative': 'ad',
    'urn:organization': 'identity',
    'urn:image': 'image',
    'urn:adform': 'lead_form',
    'urn:llapartnerconversion': 'conversion',
    'urn:leadgenformresponse': 'lead',
  }),
};

/** The object and identity members of the door's `MEMBERS`, read as text. */
function membersOf(source: string): [BuiltAdsPlatform, string][] {
  const [, table = ''] = /\nconst MEMBERS\b[^=]*= \{\n([\s\S]*?)\n\};/.exec(source) ?? [];
  const parts = withoutComments(table).split(/^ {2}(\w+): members\(\{$/m);
  const found: [BuiltAdsPlatform, string][] = [];
  for (let at = 1; at < parts.length; at += 2) {
    for (const [, names = ''] of (parts[at + 1] ?? '')
      .matchAll(/\b(?:object|identity):\s*(?:'([^']*)'|`([^`]*)`)/g)
      .map((hit) => ['', hit[1] ?? hit[2]])) {
      for (const name of names.trim().split(/\s+/))
        found.push([parts[at] as BuiltAdsPlatform, name]);
    }
  }
  return found;
}
const withoutLine = (source: string): string[] =>
  membersOf(source)
    .filter(([platform, name]) => !DOOR[platform].has(name))
    .map((one) => one.join(' '));

describe('the members the door reads', () => {
  const source = read('server/src/advertising/transport/accounts.ts');

  it('have a line each', () => {
    const found = membersOf(source);
    // Fewer: the file has another form, and this test no longer reads it.
    expect(found.length).toBeGreaterThanOrEqual(60);
    expect([...new Set(found.map(([platform]) => platform))].sort()).toEqual([...PLATFORMS].sort());
    expect(withoutLine(source)).toEqual([]);
  });

  it.each([
    ['google', "object: 'productdestinationid'", "object: 'productdestinationid planted_id'"],
    ['tiktok', "identity: 'identity_id identity_ids'", "identity: 'identity_id planted_id'"],
    ['linkedin', 'creatives lead', 'creatives planted_id'],
    ['meta', 'fb_pixel dataset', 'fb_pixel planted_id dataset'],
  ])('a planted one at %s is missed', (platform, from, to) => {
    expect(source).toContain(from);
    expect(withoutLine(source.replace(from, to))).toEqual([`${platform} planted_id`]);
  });
});

// ---------- the recorded requests ----------

type Members = Record<string, unknown>;
interface Recorded {
  file: string;
  operation: string;
  input: Members;
  identityId: string | null;
  request: WireRequest;
}

/** Calls of our manager are not vouched for: only `sendManager` makes them. */
const MANAGERS = /^(?:manager\..*|createAccount|findAccounts|requestIdentity|identityState)$/;
/** The identity of a context where a fixture does not say it: that of the wire's own tests. */
const IDENTITY: Partial<Record<BuiltAdsPlatform, string>> = { meta: '3001', linkedin: '2414183' };

const bytes = (_name: string, value: unknown) =>
  typeof value === 'object' && value !== null && '$base64' in value
    ? Buffer.from(String(value.$base64), 'base64')
    : value;

function recorded(platform: BuiltAdsPlatform): Recorded[] {
  const root = `ads-wire-${platform}/test/fixtures/`;
  const files = readdirSync(new URL(root, PACKAGES), { recursive: true, encoding: 'utf8' });
  return files.sort().flatMap((file): Recorded[] => {
    if (!file.endsWith('.json')) return [];
    const { request, input, ctx, context = ctx } = JSON.parse(read(root + file), bytes);
    const operation = (file.split('/')[0] as string).replace(/^googleAds\./, '');
    if (request === undefined || MANAGERS.test(operation)) return [];
    // The wires write a body and a query as JSON values, each in its own way.
    const { json, body = json, query = {}, ...rest } = request;
    const text = (value: unknown) => (typeof value === 'string' ? value : JSON.stringify(value));
    const members = Object.entries(query).map(([k, v]) => `${k}=${encodeURIComponent(text(v))}`);
    const url = members.length === 0 ? request.url : `${request.url}?${members.join('&')}`;
    const sent = body instanceof Uint8Array ? body : text(body);
    const identityId = context?.identityId ?? IDENTITY[platform] ?? null;
    const whole = { headers: {}, secrets: [], ...rest, url, ...(body ? { body: sent } : {}) };
    return [{ file, operation, input, identityId, request: whole }];
  });
}

/** Where the request has an id: the member as `DOOR` names it, and the id as the door gives it. */
function placesOf(platform: BuiltAdsPlatform, request: WireRequest): [string, string][] {
  const found: [string, string][] = [];
  const scalar = (value: unknown, member: string): void => {
    const text = String(value);
    if (typeof value === 'string' && /^\s*[[{]/.test(value)) {
      try {
        walk(JSON.parse(value), member);
        return;
      } catch {
        // A text of a person.
      }
    }
    const resource = /^customers\/\d+\/(\w+)\/(.+)$/.exec(text);
    if (platform === 'google' && resource !== null) {
      const collection = `customers/${resource[1]?.toLowerCase()}`;
      for (const id of (resource[2] as string).split('~')) found.push([collection, id]);
      return;
    }
    const urns = platform === 'linkedin' ? [...text.matchAll(/urn:\w+:(\w+):([\w-]+)/g)] : [];
    for (const [, type = '', id = ''] of urns) found.push([`urn:${type.toLowerCase()}`, id]);
    if (urns.length > 0) return;
    for (const id of platform === 'linkedin' ? (text.match(/[\w-]+/g) ?? []) : [text])
      found.push([member, id]);
    if (member === 'ids') for (const id of text.split(',')) found.push([member, id]);
  };
  const walk = (value: unknown, member: string): void => {
    if (Array.isArray(value)) for (const one of value) walk(one, member);
    else if (typeof value === 'object' && value !== null) {
      const all = Object.fromEntries(
        Object.entries(value).map(([name, inner]) => [name.toLowerCase(), inner]),
      );
      // A condition names its member as a value.
      const field = all.field ?? all.field_name;
      if (typeof field === 'string')
        walk(all.value ?? all.filter_value, field.toLowerCase().replaceAll('.', '_'));
      for (const [name, inner] of Object.entries(all)) walk(inner, name);
    } else scalar(value, member);
  };
  const { pathname, searchParams } = new URL(request.url);
  for (const segment of pathname.split('/')) scalar(decodeURIComponent(segment), 'path');
  for (const [name, value] of searchParams) scalar(value, name.toLowerCase());
  if (typeof request.body === 'string') walk(JSON.parse(request.body), '');
  return found;
}

/** The forms in which a request of the platform writes an id of ours. */
const written = (platform: BuiltAdsPlatform, id: string): string[] => {
  if (platform === 'google') return [id, ...(id.match(/\d+/g) ?? [])];
  // `TT_USER:72…`, `BC_AUTH_TT:72…:71…`, `crm:75…`: the word stands in a member of its own.
  return platform === 'tiktok' ? [id, ...id.split(':')] : [id];
};

/** The two ids that a request has from elsewhere than its input or the identity of its context. */
function besideInput(platform: BuiltAdsPlatform, { operation, input }: Recorded): ObjectId[] {
  if (platform === 'linkedin' && operation === 'uploadImage') {
    // The address that `startImageUpload` of the same change was given, with the picture in it.
    const id = /\/([A-Z]\d[\w-]+)\/uploaded-image/.exec(String(input.uploadUrl))?.[1];
    return [{ kind: 'image', id: id as string }];
  }
  if (platform === 'tiktok' && operation === 'listLeads') {
    const id = /^(?:ask|file):[^:]+:(\d+)$/.exec(String(input.cursor))?.[1];
    return id === undefined ? [] : [{ kind: 'task', id }];
  }
  return [];
}

/** What is wrong with the kinds of one request, as sentences. */
function faults(platform: BuiltAdsPlatform, one: Recorded): string[] {
  const { ids, unreadable } = named(platform, one.request);
  if (unreadable) return [`${one.file}: the door cannot read it`];
  const identity =
    one.identityId === null ? [] : [{ kind: 'identity' as const, id: one.identityId }];
  const known: ObjectId[] = [
    ...idsOfInput(one.operation, one.input),
    ...identity,
    ...besideInput(platform, one),
  ];
  const places = placesOf(platform, one.request);
  return ids
    .filter(({ role }) => role === 'object' || role === 'identity')
    .flatMap(({ id }) => {
      const at = places.filter(([, text]) => text === id).map(([member]) => member);
      const kinds = known
        .filter((mine) => written(platform, mine.id).includes(id))
        .map((k) => k.kind);
      const fits = at.filter((member) => {
        const line = DOOR[platform].get(member);
        if (line === undefined || line === 'none') return false;
        if (line === 'operation') return kinds.length > 0;
        // A kind is one whole word: `lead` is no `lead_form`, and `ad` no `ad_group`.
        const wanted: readonly ObjectIdKind[] = typeof line === 'string' ? [line] : line;
        return kinds.some((kind) => wanted.includes(kind));
      });
      return fits.length > 0 ? [] : [`${one.file}: ${id} at ${at} known as ${kinds}`];
    });
}

describe('the requests the wires were recorded with', () => {
  const LEAST = { google: 200, meta: 80, microsoft: 120, tiktok: 70, linkedin: 60 } as const;

  /** Its input names a product, to show that the wire leaves it out. A step may not name one at all. */
  const REFUSED = 'createAd/build-parts-not-sent.json';

  it('no product is ever named', () => {
    const one = recorded('microsoft').find(({ file }) => file === REFUSED) as Recorded;
    expect(() => idsOfInput('createAd', one.input)).toThrow(
      'createAd: productIds may name nothing',
    );
    expect(faults('microsoft', { ...one, input: { ...one.input, productIds: [] } })).toEqual([]);
  });

  /** Microsoft's list of accounts names our signed-in user: discovery sends it, and vouches for nothing. */
  const isDiscovery = (platform: BuiltAdsPlatform, { operation }: Recorded) =>
    platform === 'microsoft' && operation === 'listAccounts';

  it('the one that only discovery sends has no way through the door of a tenant', () => {
    const ours = recorded('microsoft').filter((one) => isDiscovery('microsoft', one));
    expect(ours.length).toBeGreaterThan(0);
    for (const { request } of ours) {
      const objects = { ids: named('microsoft', request).ids.map(({ id }) => id), owned: true };
      const row = { externalId: '9000000101', parentExternalId: '9000000201' };
      const answer = checkAccount({
        platform: 'microsoft',
        request,
        row,
        accountOf: null,
        objects,
      });
      expect(['not_listed', 'manager_call']).toContain(answer.ok ? 'let through' : answer.reason);
    }
  });

  it.each(PLATFORMS)('%s: every object and identity has its kind', (platform) => {
    const every = recorded(platform);
    expect(every.length).toBeGreaterThanOrEqual(LEAST[platform]);
    const all = every.filter((one) => one.file !== REFUSED && !isDiscovery(platform, one));
    expect(all.flatMap((one) => faults(platform, one))).toEqual([]);
  });

  it.each(PLATFORMS)('%s: an id in an input that says another kind is seen', (platform) => {
    const one = recorded(platform).find(
      ({ operation, input }) => operation === 'setStatus' && input.kind === 'campaign',
    ) as Recorded;
    expect(faults(platform, one)).toEqual([]);
    const other = { ...one, input: { ...one.input, id: '999999' } };
    expect(faults(platform, other)).not.toEqual([]);
  });
});

// ---------- every operation ----------

const places = [
  { kind: 'platform', id: 'pl1', label: 'Springfield' },
  { kind: 'radius', latitude: 1, longitude: 2, km: 3 },
];
const excludedPlaces = [{ kind: 'platform', id: 'pl2', label: 'Shelbyville' }];
// A neighbour named `kind` says nothing: this is a target whatever stands beside it.
const targets = [{ facet: 'interest', kind: 'campaign', id: 'tg1', label: 'Roofs' }];
const targeting = { places, excludedPlaces, languages: ['en'], targets };
const TARGETED = ['place pl1', 'place pl2', 'target tg1'];
const adGroup = { campaignId: 'c1', name: 'n', requestId: 'r', targeting };
const ad = {
  ...{ campaignId: 'c1', adGroupId: 'g1', leadFormId: 'f1', productIds: [], requestId: 'r' },
  images: [{ platformId: 'i1' }, { platformId: 'i2' }],
  logos: [{ platformId: 'i2' }],
  videos: [{ platformId: 'v1' }],
};
const AD = ['campaign c1', 'ad_group g1', 'lead_form f1', 'image i1', 'image i2', 'video v1'];
const page = { cursor: 'id:12345' };
const day = { from: '2027-01-01', to: '2027-01-02' };
const result = {
  key: 'k',
  kind: 'won',
  platformLeadId: 'l1',
  clickIds: { gclid: 'x', li_fat_id: 'y' },
};

/** An input of each operation of the contract and what it names, as `<kind> <id>`. */
const EXAMPLES: Readonly<Record<string, readonly [unknown, readonly string[]]>> = {
  listAccounts: [page, []],
  getAccount: [{}, []],
  listIdentities: [page, []],
  listObjects: [{ ...page, kind: 'ad', parentId: 'g1' }, ['ad_group g1']],
  getObject: [{ kind: 'keyword', id: 'w1', parentId: 'g1' }, ['keyword w1', 'ad_group g1']],
  findByMarker: [{ ...page, kind: 'ad_group', parentId: 'c1', marker: 'm' }, ['campaign c1']],
  findTargets: [{ query: 'q', kind: 'place', country: 'US' }, []],
  readFigures: [{ ...page, ...day, level: 'ad' }, []],
  submitReport: [{ ...day, level: 'ad' }, []],
  pollReport: [{ reportId: 'r1' }, ['report r1']],
  downloadReport: [{ ...day, level: 'ad', downloadUrl: 'https://x.example/12345' }, []],
  readSearchTerms: [{ ...page, ...day }, []],
  createCampaign: [{ name: 'n', requestId: 'r', targeting }, TARGETED],
  createAdGroup: [adGroup, ['campaign c1', ...TARGETED]],
  createAd: [ad, AD],
  createKeywords: [
    { campaignId: 'c1', adGroupId: 'g1', keywords: [{ text: 't', match: 'exact' }] },
    ['campaign c1', 'ad_group g1'],
  ],
  addNegativeKeywords: [{ campaignId: 'c1', texts: ['id'] }, ['campaign c1']],
  setStatus: [{ kind: 'ad', id: 'a1', parentId: 'g1', status: 'active' }, ['ad a1', 'ad_group g1']],
  setBudget: [{ kind: 'campaign', id: 'c1', dailyMinor: 1 }, ['campaign c1']],
  setEndDay: [
    { campaignId: 'c1', adGroupIds: ['g1', 'g2'], endDay: '2027-01-02' },
    ['campaign c1', 'ad_group g1', 'ad_group g2'],
  ],
  setBid: [{ kind: 'ad_group', id: 'g1', bid: { strategy: 'max_clicks' } }, ['ad_group g1']],
  setAccountCap: [{ moreMinor: 1, spentMinor: 0 }, []],
  uploadImage: [{ name: 'n', bytes: new Uint8Array(3), url: null, uploadUrl: null }, []],
  startImageUpload: [{ name: 'n' }, []],
  uploadVideo: [{ name: 'n', url: 'https://x.example' }, []],
  videoState: [{ id: 'v1' }, ['video v1']],
  listLeadForms: [page, []],
  createLeadForm: [{ name: 'n', fields: ['email'], notify: { url: 'u', key: 'k' } }, []],
  subscribeLeads: [{ identityId: 'p1' }, ['identity p1']],
  listLeads: [{ ...page, formId: 'f1', from: day.from }, ['lead_form f1']],
  getLead: [{ id: 'l1' }, ['lead l1']],
  listConversions: [page, []],
  createConversion: [{ name: 'n', kind: 'won' }, []],
  sendResults: [{ conversionId: 'v1', results: [result] }, ['conversion v1', 'lead l1']],
};

/** What the wires have beside the contract. */
const EXTRAS: typeof EXAMPLES = {
  tieConversion: [{ adGroupId: 'g1', conversionId: 'v1' }, ['ad_group g1', 'conversion v1']],
  createAssetGroup: [
    { group: adGroup, ad: { ...ad, adGroupId: '' } },
    ['campaign c1', ...TARGETED, 'lead_form f1', 'image i1', 'image i2', 'video v1'],
  ],
  linkCampaignAssets: [{ campaignId: 'c1', leadFormId: 'f1' }, ['campaign c1', 'lead_form f1']],
  accountCapFor: [
    { ids: { billingSetupId: 'b1', accountBudgetId: 'o1' }, value: { moreMinor: 1 } },
    ['billing_setup b1', 'account_budget o1'],
  ],
  readAccountBudget: [{}, []],
  setTargets: [{ campaignId: 'c1', targeting, hasPlace: false }, ['campaign c1', ...TARGETED]],
  readTargets: [{ campaignId: 'c1', type: 'Radius' }, ['campaign c1']],
  setIntent: [{ campaignId: 'c1', criterionId: 't1' }, ['campaign c1', 'target t1']],
  placesFileUrl: [{ language: 'en' }, []],
  placesFile: [{ url: 'u', country: null, text: null }, []],
  createPhone: [{ country: 'US', phone: '+12025550155' }, []],
  attachPhone: [{ campaignId: 'c1', extensionId: 'e1' }, ['campaign c1', 'extension e1']],
  readState: [{ kind: 'campaign', id: 'c1' }, ['campaign c1']],
  imageState: [{ imageId: 'i1' }, ['image i1']],
  pageNames: [{ ids: ['p1', 'p2'] }, ['identity p1', 'identity p2']],
  setRun: [{ adGroupId: 'g1', startAt: 1 }, ['ad_group g1']],
  setGroupTotal: [{ campaignId: 'c1', totalMinor: 1 }, ['campaign c1']],
  deleteDraft: [{ kind: 'ad', id: 'a1' }, ['ad a1']],
};
const ALL = { ...EXAMPLES, ...EXTRAS };
const texts = (ids: readonly ObjectId[]) => ids.map(({ kind, id }) => `${kind} ${id}`).sort();

/** The operations of an interface of the contract, read as text. */
const operationsOf = (name: string): string[] => {
  const source = read('server/src/advertising/wire.ts');
  const [, rest = ''] = source.split(`\nexport interface ${name} {\n`);
  const [body = ''] = rest.split('\n}');
  return [...body.matchAll(/^ {2}(\w+)\??: WireOperation</gm)].map((hit) => hit[1] as string);
};

describe('every operation', () => {
  it('of the contract has a line and an example', () => {
    const names = operationsOf('WireOperations');
    expect(names.length).toBeGreaterThan(30);
    expect(Object.keys(EXAMPLES).sort()).toEqual(names.sort());
  });

  it.each(Object.entries(ALL))('%s', (operation, [input, ids]) => {
    expect(texts(idsOfInput(operation, input))).toEqual([...ids].sort());
    const listed = idsOfInput(operation, input);
    expect(unlistedId(operation, input, [...listed, { kind: 'identity', id: 'more' }])).toBeNull();
    // Each of them is asked for, and as its kind.
    for (const one of listed) {
      const others = listed.filter((other) => other !== one);
      expect(unlistedId(operation, input, others)).toEqual(one);
      const kind = one.kind === 'dataset' ? 'lead' : 'dataset';
      expect(unlistedId(operation, input, [...others, { ...one, kind }])).toEqual(one);
    }
  });

  it('that LinkedIn says what it raises of has a line', () => {
    for (const operation of Object.keys(raising)) expect(Object.keys(ALL)).toContain(operation);
  });

  it('of our manager has none, and neither has a name nobody knows', () => {
    const managers = operationsOf('WireManager');
    expect(managers.length).toBeGreaterThan(5);
    for (const operation of [...managers, 'nobody', 'constructor', '__proto__', '']) {
      expect(() => idsOfInput(operation, {})).toThrow(`ids of ${operation}: no line`);
    }
  });
});

describe('an input that hides an id', () => {
  const at = (member: string, value: unknown) => ({
    campaignId: 'c1',
    a: [{ b: { [member]: value } }],
  });

  it(attackCase('A2-36').title, () => {
    for (const member of [
      'id',
      'ids',
      'fooId',
      'fooIds',
      'foo_id',
      'foo_ids',
      'ID',
      'fooID',
      'Id',
    ]) {
      for (const value of ['secret', ['secret'], null, 7, { x: 'secret' }]) {
        for (const operation of ['readTargets', 'setGroupTotal', 'addNegativeKeywords']) {
          expect(() => idsOfInput(operation, at(member, value))).toThrow(
            new TypeError(`ids of ${operation}: a[].b.${member} has no line`),
          );
        }
      }
    }
    expect(() => idsOfInput('anExtra', at('id', 'secret'))).toThrow('ids of anExtra: no line');
    // Words that only end like one.
    for (const member of ['bid', 'valid', 'paid', 'idea', 'grid', 'identity']) {
      expect(texts(idsOfInput('readTargets', at(member, 'x')))).toEqual(['campaign c1']);
    }
  });

  it.each<[string, string, unknown, string]>([
    ['a member that is missing', 'setGroupTotal', { campaingn: 'c1' }, 'campaignId is missing'],
    ['ids held by the operation', 'accountCapFor', { moreMinor: 1 }, 'ids is missing'],
    ['a number', 'videoState', { id: 7 }, 'id is no id'],
    ['an object', 'videoState', { id: { id: 'v1' } }, 'id is no id'],
    ['a list in a list', 'pageNames', { ids: [['p1']] }, 'ids is no id'],
    ['a kind nobody knows', 'setBudget', { kind: 'constructor', id: 'c1' }, 'id has no kind'],
    ['no kind', 'setBudget', { id: 'c1' }, 'id has no kind'],
    [
      'a campaign with a parent',
      'getObject',
      { kind: 'campaign', id: 'c1', parentId: 'c2' },
      'parentId hangs under nothing',
    ],
    [
      'an ad group beside the one that is made',
      'createAssetGroup',
      { group: adGroup, ad },
      'ad.adGroupId may name nothing',
    ],
  ])('%s is refused', (_what, operation, input, message) => {
    expect(() => idsOfInput(operation, input)).toThrow(`ids of ${operation}: ${message}`);
  });

  it('a part whose members cannot all be seen is refused', () => {
    class Step {
      campaignId = 'c1';
      get criterionId() {
        return 'secret';
      }
    }
    const inherited = Object.assign(Object.create({ criterionId: 'secret' }), { campaignId: 'c1' });
    const uncounted = Object.defineProperty({ campaignId: 'c1' }, 'criterionId', {
      value: 'secret',
    });
    const byMark = { campaignId: 'c1', [Symbol('criterionId')]: 'secret' };
    const hidden = [new Step(), inherited, uncounted, byMark, new Map([['id', 'secret']])];
    for (const part of hidden) {
      expect(() => idsOfInput('readTargets', part)).toThrow(
        new TypeError('ids of readTargets: the input hides members'),
      );
      expect(() => idsOfInput('readTargets', { campaignId: 'c1', a: [{ b: part }] })).toThrow(
        new TypeError('ids of readTargets: a[].b hides members'),
      );
    }
    // What a reader of JSON gives, and an object without a prototype, are read as before.
    const plain = Object.assign(Object.create(null), { campaignId: 'c1', a: [new Date(0)] });
    expect(() => idsOfInput('readTargets', plain)).toThrow('a[] hides members');
    expect(texts(idsOfInput('readTargets', { ...plain, a: JSON.parse('[{"b":{}}]') }))).toEqual([
      'campaign c1',
    ]);
  });

  it('names nothing with null', () => {
    const input = { ...ad, leadFormId: null, images: [], logos: [], videos: [] };
    expect(texts(idsOfInput('createAd', input))).toEqual(['ad_group g1', 'campaign c1']);
    expect(idsOfInput('listLeads', { formId: null, cursor: null })).toEqual([]);
    expect(idsOfInput('listObjects', { kind: 'campaign', parentId: null })).toEqual([]);
  });

  it('does not look into the bytes of a picture', () => {
    const bytes = new Uint8Array(6_000_000);
    const entries = vi.spyOn(Object, 'entries');
    idsOfInput('uploadImage', { name: 'n', bytes, url: null, uploadUrl: null });
    expect(entries.mock.calls.some(([value]) => value === (bytes as unknown))).toBe(false);
    entries.mockRestore();
  });
});
