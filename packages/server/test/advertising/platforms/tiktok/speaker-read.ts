// The first part of the stand-in: everything that is read. Accounts, identities, objects, places
// and interests, figures.
import type {
  WireAccount,
  WireFigure,
  WireIdentity,
  WireObject,
  WireObjectKind,
  WireReview,
} from '../../../../../ads-wire-tiktok/src/wire.ts';
import type { Asked, SpeakerPart, SpeakerWorld } from './speaker.ts';
import { endOfDay, fail, may, need, type PathRule, pageOf, type Type } from './speaker-request.ts';
import type { Heard, Json } from './speaker-types.ts';

/** What `say` needs from the request; never a member of the Heard itself. */
interface Note {
  path: string;
  page: number;
  size: number;
  fields: Readonly<Record<string, Json>>;
}
const notes = new WeakMap<Heard, Note>();
const noteOf = (heard: Heard): Note => notes.get(heard) ?? fail(heard.operation, 'not heard here');

const paging = (most: number) => ({
  page: may({ int: [1, 1_000_000] }),
  page_size: may({ int: [1, most] }),
});
const advertiser = { advertiser_id: need('id') };
const ids: Type = { list: 'id', max: 100 };
/** Which objects a `primary_status` shows; TikTok's other words are not asked for here. */
const SHOWN: Readonly<Record<string, (object: WireObject) => boolean>> = {
  STATUS_ALL: () => true,
  STATUS_NOT_DELETE: (object) => object.status !== 'removed',
  STATUS_DELETE: (object) => object.status === 'removed',
};
const status: Type = { one: Object.keys(SHOWN) };

/** An object list: `primary_status` is required, as without it TikTok leaves removed objects out. */
function objectList(most: number, filters: PathRule): PathRule {
  const filtering = need({
    object: { primary_status: need(status), ...filters },
  });
  return { ...advertiser, filtering, ...paging(most) };
}

const INFO_FIELDS = [
  'advertiser_id',
  'name',
  'currency',
  'timezone',
  'status',
  'owner_bc_id',
  'company',
  'country',
  'role',
  'balance',
];
const METRICS = [
  'spend',
  'impressions',
  'clicks',
  'onsite_form',
  'form',
  'total_complete_payment_rate',
];
const LEVELS = {
  AUCTION_ADVERTISER: ['account', 'advertiser_id'],
  AUCTION_CAMPAIGN: ['campaign', 'campaign_id'],
  AUCTION_ADGROUP: ['ad_group', 'adgroup_id'],
  AUCTION_AD: ['ad', 'ad_id_v2'],
} as const;
const STATUS_FILTER: Readonly<Record<string, string>> = {
  campaign: 'campaign_status',
  ad_group: 'adgroup_status',
  ad: 'ad_status',
};
const NO_PROMOTION = ['REACH', 'VIDEO_VIEWS', 'ENGAGEMENT'];

const paths: Record<string, PathRule> = {
  'GET /bc/get/': paging(50),
  'GET /bc/asset/get/': {
    bc_id: need('id'),
    asset_type: need({ one: ['ADVERTISER'] }),
    ...paging(50),
  },
  'GET /advertiser/info/': {
    advertiser_ids: need({ list: 'id', max: 100 }),
    fields: need({ list: { one: INFO_FIELDS } }),
  },
  'GET /advertiser/balance/get/': { bc_id: need('id'), ...paging(50) },
  'GET /identity/get/': {
    ...advertiser,
    identity_type: need({
      one: ['TT_USER', 'BC_AUTH_TT', 'CUSTOMIZED_USER', 'AUTH_CODE'],
    }),
    identity_authorized_bc_id: may('id'),
    ...paging(100),
  },
  'GET /smart_plus/campaign/get/': objectList(1000, {
    campaign_ids: may(ids),
    campaign_name: may('text'),
  }),
  'GET /smart_plus/adgroup/get/': objectList(1000, {
    campaign_ids: may(ids),
    adgroup_ids: may(ids),
  }),
  'GET /smart_plus/ad/get/': objectList(100, {
    adgroup_ids: may(ids),
    smart_plus_ad_ids: may(ids),
  }),
  'GET /campaign/get/': objectList(1000, {}),
  'GET /adgroup/get/': objectList(1000, { campaign_ids: may(ids) }),
  'GET /ad/get/': objectList(1000, { adgroup_ids: may(ids) }),
  'GET /targeting/search/': {
    ...advertiser,
    targeting_type: need({ one: ['INTEREST_AND_BEHAVIOR'] }),
    sub_targeting_types: need({ list: { one: ['GENERAL_INTEREST'] }, max: 1 }),
    search_keywords: need({ list: 'text', max: 1 }),
  },
  'POST /tool/targeting/search/': {
    ...advertiser,
    objective_type: need({
      one: [
        ...NO_PROMOTION,
        'TRAFFIC',
        'LEAD_GENERATION',
        'APP_PROMOTION',
        'WEB_CONVERSIONS',
        'PRODUCT_SALES',
      ],
    }),
    promotion_type: may('text'),
    placements: need({
      list: {
        one: ['PLACEMENT_TIKTOK', 'PLACEMENT_PANGLE', 'PLACEMENT_GLOBAL_APP_BUNDLE'],
      },
    }),
    search_type: need({ one: ['FUZZY_SEARCH'] }),
    keywords: need({ list: 'text', max: 1 }),
    geo_types: may({
      list: {
        one: ['COUNTRY', 'PROVINCE', 'CITY', 'DISTRICT', 'DMA', 'ZIP_CODE'],
      },
    }),
    region_codes: may({ list: 'text', max: 1 }),
  },
  'GET /report/integrated/get/': {
    ...advertiser,
    service_type: need({ one: ['AUCTION'] }),
    report_type: need({ one: ['BASIC'] }),
    data_level: need({ one: Object.keys(LEVELS) }),
    dimensions: need({ list: 'text', max: 2 }),
    metrics: need({ list: { one: METRICS } }),
    filtering: may({
      list: {
        object: {
          field_name: need({ one: Object.values(STATUS_FILTER) }),
          filter_type: need({ one: ['IN'] }),
          filter_value: need('text'),
        },
      },
      max: 1,
    }),
    start_date: need('day'),
    end_date: need('day'),
    ...paging(1000),
  },
};

const OBJECT_PATH = /^(\/smart_plus)?\/(campaign|adgroup|ad)\/get\/$/;

function hears(asked: Asked): Heard | null {
  const { path, fields } = asked;
  const page = (fields.page as number | undefined) ?? 1;
  const cursor = page === 1 ? null : String(page);
  const account = (fields.advertiser_id as string | undefined) ?? null;
  const center = (fields.bc_id as string | undefined) ?? null;
  const heard = (
    operation: string,
    accountId: string | null,
    managerId: string | null,
    input: Json,
    objectIds: readonly string[] = [],
  ): Heard => {
    const one = {
      operation,
      accountId,
      managerId,
      asPage: null,
      objectIds,
      input,
    };
    const usual = path === '/identity/get/' ? 20 : 10;
    const size = (fields.page_size as number | undefined) ?? usual;
    notes.set(one, { path, page, size, fields });
    return one;
  };

  if (path === '/bc/get/') return heard('listAccounts', null, null, { cursor });
  if (path === '/bc/asset/get/' || path === '/advertiser/balance/get/') {
    return heard('listAccounts', center, center, { cursor });
  }
  if (path === '/advertiser/info/') {
    const [id, ...more] = fields.advertiser_ids as string[];
    return more.length ? null : heard('getAccount', id!, null, {});
  }
  if (path === '/identity/get/') {
    const bc = (fields.identity_authorized_bc_id as string | undefined) ?? null;
    if ((fields.identity_type === 'BC_AUTH_TT') !== (bc !== null)) {
      fail(path, 'identity_authorized_bc_id stands with BC_AUTH_TT, and only there');
    }
    return heard('listIdentities', account, bc, { cursor });
  }
  if (OBJECT_PATH.test(path)) return hearObjects(asked, cursor, account!, heard);
  if (path === '/targeting/search/') {
    const [query] = fields.search_keywords as string[];
    if (query!.length > 100) fail(path, 'a keyword of more than 100 characters');
    return heard('findTargets', account, null, {
      query: query!,
      kind: 'interest',
      country: null,
    });
  }
  if (path === '/tool/targeting/search/') {
    const needed = !NO_PROMOTION.includes(fields.objective_type as string);
    if (needed && fields.promotion_type === undefined) fail(path, 'promotion_type is missing');
    const [query] = fields.keywords as string[];
    const [country = null] = (fields.region_codes as string[] | undefined) ?? [];
    if (country !== null && !/^[A-Z]{2}$/.test(country)) fail(path, 'region_codes: no country');
    return heard('findTargets', account, null, {
      query: query!,
      kind: 'place',
      country,
    });
  }
  return hearReport(asked, cursor, account!, heard);
}

type Make = (
  operation: string,
  accountId: string | null,
  managerId: string | null,
  input: Json,
  objectIds?: readonly string[],
) => Heard;

function hearObjects(asked: Asked, cursor: string | null, account: string, heard: Make): Heard {
  const { path, fields } = asked;
  const [, smart, word] = OBJECT_PATH.exec(path)!;
  const kind: WireObjectKind = word === 'adgroup' ? 'ad_group' : (word as 'campaign' | 'ad');
  const filtering = fields.filtering as Record<string, Json>;
  const own = {
    campaign: 'campaign_ids',
    ad_group: 'adgroup_ids',
    ad: 'smart_plus_ad_ids',
  }[kind as 'ad'];
  const above = { campaign: null, ad_group: 'campaign_ids', ad: 'adgroup_ids' }[kind as 'ad'];
  const one = (name: string | null) => {
    const list = name === null ? undefined : (filtering[name] as string[] | undefined);
    if (list && list.length !== 1) fail(path, `${name} with several ids is not asked here`);
    return list?.[0] ?? null;
  };
  const paged = fields.page !== undefined || fields.page_size !== undefined;
  const id = smart ? one(own) : null;
  if (id !== null) {
    if (paged || Object.keys(filtering).length !== 2)
      fail(path, 'one object is asked by its id alone');
    return heard('getObject', account, null, { kind, id, parentId: null }, [id]);
  }
  if (!paged) fail(path, 'a list is asked page by page');
  const parentId = one(above);
  const parents = parentId === null ? [] : [parentId];
  const marker = filtering.campaign_name as string | undefined;
  if (marker !== undefined) {
    return heard('findByMarker', account, null, {
      kind,
      parentId,
      marker,
      cursor,
    });
  }
  return heard('listObjects', account, null, { kind, parentId, cursor }, parents);
}

function hearReport(asked: Asked, cursor: string | null, account: string, heard: Make): Heard {
  const { path, fields } = asked;
  const [level, key] = LEVELS[fields.data_level as keyof typeof LEVELS];
  const dimensions = fields.dimensions as string[];
  if (dimensions.join() !== `${key},stat_time_day`) fail(path, `dimensions of ${level}`);
  const from = fields.start_date as string;
  const to = fields.end_date as string;
  const days = (Date.parse(to) - Date.parse(from)) / 86_400_000 + 1;
  if (days < 1 || days > 30) fail(path, 'a report by day covers 1 to 30 days');
  const [filter] = (fields.filtering as Record<string, string>[] | undefined) ?? [];
  if (level === 'account' ? filter !== undefined : filter?.field_name !== STATUS_FILTER[level]) {
    fail(path, `filtering of the level ${level}`);
  }
  if (filter && filter.filter_value !== '["STATUS_ALL"]') fail(path, 'filter_value');
  return heard('readFigures', account, null, { level, from, to, cursor });
}

// ---------- saying ----------

function accountOf(world: SpeakerWorld, id: string | null) {
  return world.account(id ?? '') ?? fail(`account ${id}`, 'does not exist');
}

const next = (value: Json) => (value as { nextCursor: string | null }).nextCursor !== null;
const items = <T>(value: Json) => (value as unknown as { items: T[] }).items;

function accountRow(account: WireAccount, fields: readonly string[]): Json {
  const all: Record<string, Json> = {
    advertiser_id: account.accountId,
    name: account.name,
    currency: account.currency,
    timezone: account.timeZone,
    status: account.usable ? 'STATUS_ENABLE' : 'STATUS_LIMIT',
    ...(account.managerId === null ? {} : { owner_bc_id: account.managerId }),
  };
  return Object.fromEntries(Object.entries(all).filter(([name]) => fields.includes(name)));
}

function sayAccounts(heard: Heard, value: Json, world: SpeakerWorld): { data: Json } {
  const note = noteOf(heard);
  const accounts = items<WireAccount>(value);
  const list = (key: string, rows: Json[]) => ({
    data: pageOf(key, rows, note, next(value), world.shortPages),
  });
  if (note.path === '/bc/get/') {
    const centers = [...new Set(accounts.flatMap((a) => a.managerId ?? []))];
    const rows = centers.map((id) => ({
      bc_info: { bc_id: id, name: id },
      user_role: 'ADMIN',
    }));
    return list('list', rows);
  }
  if (note.path === '/bc/asset/get/') {
    const own = accounts.filter((a) => a.managerId === heard.managerId);
    const rows = own.map((a) => ({
      asset_id: a.accountId,
      asset_name: a.name,
      asset_type: 'ADVERTISER',
      advertiser_role: a.usable ? 'ADMIN' : 'ANALYST',
    }));
    return list('list', rows);
  }
  const rows = accounts.map((a) => ({
    advertiser_id: a.accountId,
    advertiser_name: a.name,
    currency: a.currency,
    timezone: a.timeZone,
    advertiser_status: a.usable ? 'SHOW_ACCOUNT_STATUS_APPROVED' : 'SHOW_ACCOUNT_STATUS_IN_REVIEW',
  }));
  return list('advertiser_account_list', rows);
}

/** The wire's ids of identities are `<identity_type>:<identity_id>[:<Business Center>]`. */
function sayIdentities(heard: Heard, value: Json, world: SpeakerWorld): { data: Json } {
  const note = noteOf(heard);
  const rows = items<WireIdentity>(value).flatMap((identity) => {
    const [type, id, bc] = identity.id.split(':');
    if (type !== note.fields.identity_type) return [];
    if (bc !== (note.fields.identity_authorized_bc_id as string | undefined)) return [];
    const row: Record<string, Json> = {
      identity_type: type!,
      identity_id: id!,
      display_name: identity.name,
      available_status: 'AVAILABLE',
      can_push_video: true,
      is_gpppa: false,
    };
    if (bc !== undefined) row.identity_authorized_bc_id = bc;
    return [row];
  });
  return {
    data: pageOf('identity_list', rows, note, next(value), world.shortPages),
  };
}

const PREFIX = { campaign: 'CAMPAIGN', ad_group: 'ADGROUP', ad: 'AD', keyword: '' } as const;
const OF_GROUP_OR_AD = {
  pending: 'AUDIT',
  limited: 'REVIEW_PARTIALLY_APPROVED',
  rejected: 'AUDIT_DENY',
  approved: 'DELIVERY_OK',
} as const;
/** The words of page 1737174886619138 for each kind. `unknown`: one that tells of no review. */
const REVIEW: Readonly<Record<WireObjectKind, Partial<Record<WireReview, string>>>> = {
  campaign: {
    pending: 'ADVERTISER_AUDIT',
    rejected: 'REVIEW_DISAPPROVED',
    approved: 'ENABLE',
    unknown: 'BUDGET_EXCEED',
  },
  ad_group: { ...OF_GROUP_OR_AD, unknown: 'CREATE' },
  ad: { ...OF_GROUP_OR_AD, unknown: 'NOT_START' },
  keyword: {},
};

/** One word for everything: what is removed or paused is not said to be in delivery. */
function secondaryStatus({ kind, id, status, review, reviewReasons }: WireObject): string {
  const start = `${PREFIX[kind]}_STATUS_`;
  if (status === 'removed') return `${start}DELETE`;
  if (status === 'paused' && (review === 'approved' || review === 'unknown')) {
    return `${start}DISABLE`;
  }
  const [reason] = reviewReasons;
  // The account's own troubles stand in the same field: ADVERTISER_ACCOUNT_PUNISH.
  if (reason?.startsWith(start) || reason?.startsWith('ADVERTISER_')) return reason;
  const word = REVIEW[kind][review];
  if (!word) throw new Error(`TikTok has no status for a ${review} ${kind}: ${id}`);
  return start + word;
}

function objectRow(
  object: WireObject,
  byHand: boolean,
  account: string,
  world: SpeakerWorld,
): Json {
  const { kind, id, parentId, name, dailyMinor, lifetimeMinor, endDay, finalUrl } = object;
  const unsayable =
    object.sharedBudgetId !== null ||
    (kind !== 'ad_group' && endDay !== null) ||
    (kind !== 'ad' && finalUrl !== null) ||
    (kind === 'ad' && (dailyMinor !== null || lifetimeMinor !== null)) ||
    kind === 'keyword';
  if (unsayable) throw new Error(`TikTok cannot show this ${kind}: ${id}`);
  const row: Record<string, Json> = {
    advertiser_id: account,
    operation_status: object.status === 'active' ? 'ENABLE' : 'DISABLE',
    secondary_status: secondaryStatus(object),
  };
  if (byHand) row.campaign_automation_type = 'MANUAL';
  if (kind === 'ad') {
    row[byHand ? 'ad_id' : 'smart_plus_ad_id'] = id;
    row.ad_name = name;
    if (parentId !== null) row.adgroup_id = parentId;
    if (finalUrl !== null) {
      if (byHand) row.landing_page_url = finalUrl;
      else row.landing_page_url_list = [{ landing_page_url: finalUrl }];
    }
    return row;
  }
  const { digits, timeZone } = accountOf(world, account);
  const decimal = (minor: number) => minor / 10 ** digits;
  row[kind === 'campaign' ? 'campaign_id' : 'adgroup_id'] = id;
  row[kind === 'campaign' ? 'campaign_name' : 'adgroup_name'] = name;
  const smartCampaign = kind === 'campaign' && !byHand;
  if (!byHand) row.budget_auto_adjust_strategy = 'UNSET';
  if (dailyMinor !== null) {
    row.budget_mode = smartCampaign ? 'BUDGET_MODE_DYNAMIC_DAILY_BUDGET' : 'BUDGET_MODE_DAY';
    row.budget = decimal(dailyMinor);
    if (smartCampaign) row.budget_auto_adjust_strategy = 'UNSET';
  } else if (lifetimeMinor !== null) {
    row.budget_mode = 'BUDGET_MODE_TOTAL';
    row.budget = decimal(lifetimeMinor);
  } else {
    row.budget_mode = 'BUDGET_MODE_INFINITE';
    row.budget = 0;
  }
  if (kind === 'ad_group') {
    if (parentId !== null) row.campaign_id = parentId;
    row.schedule_type = endDay === null ? 'SCHEDULE_FROM_NOW' : 'SCHEDULE_START_END';
    // Without an end TikTok still writes one, ten years on.
    const far = `${Number(world.now().slice(0, 4)) + 10}-12-31`;
    row.schedule_end_time = endOfDay(endDay ?? far, timeZone);
  }
  return row;
}

/** Each path shows its own: the ordinary one what was made by hand, the Smart+ one the rest. */
function sayObjects(heard: Heard, value: Json, world: SpeakerWorld): { data: Json } {
  const note = noteOf(heard);
  const ordinary = !note.path.startsWith('/smart_plus/');
  const one = heard.operation === 'getObject';
  const all = one
    ? value === null
      ? []
      : [value as unknown as WireObject]
    : items<WireObject>(value);
  const { primary_status } = note.fields.filtering as { primary_status: string };
  const rows = all
    .filter(SHOWN[primary_status]!)
    .filter((object) => (world.byHand?.(object.kind, object.id) ?? false) === ordinary)
    .map((object) => objectRow(object, ordinary, heard.accountId!, world));
  const more = one ? false : next(value);
  return { data: pageOf('list', rows, note, more, world.shortPages) };
}

function sayTargets(heard: Heard, value: Json): { data: Json } {
  const found = value as unknown as { id: string; label: string }[];
  const { query, kind, country } = heard.input as {
    query: string;
    kind: string;
    country: string | null;
  };
  if (kind === 'interest') {
    const rows = found.map(({ id, label }) => ({
      id,
      name: label,
      sub_targeting_type: 'GENERAL_INTEREST',
    }));
    const result = rows.length ? { [query]: rows } : null;
    return { data: { general_interest: { search_result: result } } };
  }
  const tags = found.map(({ id, label }) => ({
    name: label,
    targeting_type: 'GEO',
    status_info: { status: 'ENABLED' },
    geo: { geo_id: id, geo_type: 'CITY', region_code: country ?? 'US' },
    keyword: query,
  }));
  return { data: { targeting_tag_list: tags, parent_tags: [] } };
}

function sayFigures(heard: Heard, value: Json, world: SpeakerWorld): { data: Json } {
  const note = noteOf(heard);
  const { digits } = accountOf(world, heard.accountId);
  const money = (minor: number) => (minor / 10 ** digits).toFixed(digits);
  const [, key] = LEVELS[note.fields.data_level as keyof typeof LEVELS];
  const wanted = note.fields.metrics as string[];
  const rows = items<WireFigure>(value).map((figure) => {
    const metrics: Record<string, string> = {
      spend: money(figure.spendMinor),
      impressions: String(figure.impressions),
      clicks: String(figure.clicks),
      onsite_form: String(figure.leads),
      form: '0',
      total_complete_payment_rate: money(figure.valueMinor),
    };
    return {
      dimensions: { [key]: figure.id, stat_time_day: `${figure.day} 00:00:00` },
      metrics: Object.fromEntries(wanted.map((name) => [name, metrics[name]!])),
    };
  });
  return { data: pageOf('list', rows, note, next(value), world.shortPages) };
}

const CURSOR = 'the wire keeps its own text there and sends a page number';
const INFO_TWIN = 'getAccount';

export const readPart: SpeakerPart = {
  operations: [
    'listAccounts',
    'getAccount',
    'listIdentities',
    'listObjects',
    'getObject',
    'findByMarker',
    'findTargets',
    'readFigures',
  ],
  paths,
  hears,
  says: {
    listAccounts: sayAccounts,
    getAccount: (heard, value) => ({
      data: {
        list: [
          accountRow(value as unknown as WireAccount, noteOf(heard).fields.fields as string[]),
        ],
      },
    }),
    listIdentities: sayIdentities,
    listObjects: sayObjects,
    getObject: sayObjects,
    findByMarker: sayObjects,
    findTargets: sayTargets,
    readFigures: sayFigures,
  },
  unheard: {
    listAccounts: { cursor: CURSOR },
    listIdentities: { cursor: CURSOR },
    listObjects: { cursor: CURSOR },
    getObject: { parentId: 'TikTok takes the id of the object alone' },
    findByMarker: {
      cursor: CURSOR,
      marker: 'ad groups and ads are listed by their parent and picked by the wire',
    },
    readFigures: { cursor: CURSOR },
  },
  twins: {
    'listAccounts/build-account.json': INFO_TWIN,
    'findByMarker/build-ad-group.json': 'listObjects',
    'findByMarker/build-ad.json': 'listObjects',
  },
};
