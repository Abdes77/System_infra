// The part of the stand-in for what makes and changes: campaigns, ad groups, ads, status, budget,
// end day and bid (Q41.1504, Q41.1577). Written from the requests of the fixtures and TikTok's
// pages named there. A create and an update give back the whole object, from the request and the id.
import type {
  WireBid,
  WireObjectKind,
  WireStatus,
  WireTargeting,
} from '../../../../../ads-wire-tiktok/src/wire.ts';
import type { Asked, SpeakerPart, SpeakerWorld } from './speaker.ts';
import { mediaPart } from './speaker-media.ts';
import { dayIn, endOfDay, fail, may, need, type PathRule, type Type } from './speaker-request.ts';
import type { Heard, Json } from './speaker-types.ts';

/** Changes what is said, never what is heard. All off by default. */
export interface Traits {
  /** A create comes back `ENABLE`. */
  madeRunning?: boolean;
  /** The member of this name comes back different in the answer to a create or an update. */
  otherAnswer?: string;
  /** A stop is answered with code 0 and our id is not named. */
  stopsNothing?: boolean;
  /** A status change, and the budget of an ad group, is answered with an error_list. */
  errorList?: boolean;
  /** File names that are used already: 40911. */
  nameTaken?: readonly string[];
  /** So many times a video is still running when asked. */
  videoRuns?: number;
  videoFails?: boolean;
}

type Fields = Readonly<Record<string, Json>>;
type Row = Record<string, Json>;

const advertiser = { advertiser_id: need('id') };
const operationStatus = need({ one: ['ENABLE', 'DISABLE'] });
const change = need({ one: ['ENABLE', 'DISABLE', 'DELETE'] });
const objectIds: Type = { list: 'id', max: 20 };
const ages = ['AGE_18_24', 'AGE_25_34', 'AGE_35_44', 'AGE_45_54', 'AGE_55_100'] as const;
/** The first and the last year of each group; the last one has no end. */
const AGES: readonly (readonly [number, number | null])[] = [
  [18, 24],
  [25, 34],
  [35, 44],
  [45, 54],
  [55, null],
];
const CALLS = [
  'APPLY_NOW',
  'BOOK_NOW',
  'CALL_NOW',
  'CHECK_AVAILABILITY',
  'CONTACT_US',
  'DOWNLOAD_NOW',
  'EXPERIENCE_NOW',
  'GET_QUOTE',
  'GET_SHOWTIMES',
  'GET_TICKETS_NOW',
  'INSTALL_NOW',
  'INTERESTED',
  'LEARN_MORE',
  'LISTEN_NOW',
  'ORDER_NOW',
  'PLAY_GAME',
  'PREORDER_NOW',
  'READ_MORE',
  'SEND_MESSAGE',
  'SHOP_NOW',
  'SIGN_UP',
  'SUBSCRIBE',
  'VIEW_NOW',
  'VISIT_STORE',
  'WATCH_NOW',
];
/** The codes of TikTok's page 1737174886619138. */
const LANGUAGES = [
  ...['ar', 'as', 'bgc', 'bh', 'bn', 'cs', 'de', 'el', 'en', 'es', 'fi', 'fr', 'gu', 'he'],
  ...['hi', 'hu', 'id', 'it', 'ja', 'kn', 'ko', 'ml', 'mr', 'ms', 'nl', 'or', 'pa', 'pl'],
  ...['pt', 'raj', 'ro', 'ru', 'sv', 'ta', 'te', 'th', 'tr', 'uk', 'vi', 'zh', 'zh-Hant'],
];
const identityMembers: PathRule = {
  identity_id: may('id'),
  identity_authorized_bc_id: may('id'),
};
const creative: Type = {
  object: {
    creative_info: need({
      object: {
        ad_format: need({ one: ['SINGLE_VIDEO'] }),
        video_info: need({ object: { video_id: need('text') } }),
        image_info: need({ list: { object: { web_uri: need('text') } }, max: 1 }),
        identity_type: may({ one: ['TT_USER', 'BC_AUTH_TT', 'AUTH_CODE'] }),
        ...identityMembers,
      },
    }),
  },
};

const paths: Record<string, PathRule> = {
  'POST /smart_plus/campaign/create/': {
    ...advertiser,
    request_id: need('id'),
    operation_status: operationStatus,
    objective_type: need({ one: ['LEAD_GENERATION', 'WEB_CONVERSIONS'] }),
    sales_destination: may({ one: ['WEBSITE'] }),
    campaign_name: need('text'),
    budget_optimize_on: need('bool'),
    budget_mode: need({ one: ['BUDGET_MODE_DYNAMIC_DAILY_BUDGET'] }),
    budget: need('number'),
    // Without it TikTok may raise the budget by itself, which no Heard can say.
    budget_auto_adjust_strategy: need({ one: ['UNSET'] }),
    special_industries: may({ list: { one: ['HOUSING', 'EMPLOYMENT', 'CREDIT'] }, max: 3 }),
  },
  'POST /smart_plus/adgroup/create/': {
    ...advertiser,
    campaign_id: need('id'),
    request_id: need('id'),
    adgroup_name: need('text'),
    operation_status: operationStatus,
    promotion_type: need({ one: ['LEAD_GENERATION', 'WEBSITE'] }),
    promotion_target_type: may({ one: ['INSTANT_PAGE'] }),
    optimization_goal: need({ one: ['CLICK', 'TRAFFIC_LANDING_PAGE_VIEW', 'LEAD_GENERATION'] }),
    billing_event: need({ one: ['OCPM', 'CPC'] }),
    bid_type: need({ one: ['BID_TYPE_NO_BID', 'BID_TYPE_CUSTOM'] }),
    bid_price: may('number'),
    conversion_bid_price: may('number'),
    schedule_type: need({ one: ['SCHEDULE_START_END'] }),
    schedule_start_time: need('text'),
    schedule_end_time: need('text'),
    placement_type: need({ one: ['PLACEMENT_TYPE_NORMAL'] }),
    placements: need({ list: { one: ['PLACEMENT_TIKTOK'] }, max: 1 }),
    targeting_optimization_mode: need({ one: ['AUTOMATIC', 'MANUAL'] }),
    suggestion_audience_enabled: may('bool'),
    targeting_spec: need({
      object: {
        location_ids: need({ list: 'id' }),
        languages: may({ list: { one: LANGUAGES } }),
        spc_audience_age: may({ one: ['OVER_EIGHTEEN', 'OVER_TWENTY_FIVE'] }),
        age_groups: may({ list: { one: ages }, max: 5 }),
        gender: may({ one: ['GENDER_MALE', 'GENDER_FEMALE', 'GENDER_UNLIMITED'] }),
        interest_category_ids: may({ list: 'id' }),
        smart_interest_behavior_enabled: may('bool'),
        audience_ids: may({ list: 'id' }),
        smart_audience_enabled: may('bool'),
      },
    }),
  },
  'POST /smart_plus/ad/create/': {
    ...advertiser,
    adgroup_id: need('id'),
    ad_name: need('text'),
    operation_status: operationStatus,
    creative_list: need({ list: creative, max: 50 }),
    ad_text_list: need({ list: { object: { ad_text: need('text') } }, max: 5 }),
    call_to_action_list: need({
      list: { object: { call_to_action: need({ one: CALLS }) } },
      max: 1,
    }),
    landing_page_url_list: may({ list: { object: { landing_page_url: need('text') } }, max: 1 }),
    page_list: may({ list: { object: { page_id: need('id') } }, max: 1 }),
    ad_configuration: need({
      object: {
        creative_auto_add_toggle: need('bool'),
        creative_auto_enhancement_strategy_list: need({ list: 'text', min: 0 }),
        dark_post_status: may({ one: ['ON'] }),
        identity_type: may({ one: ['CUSTOMIZED_USER'] }),
        ...identityMembers,
      },
    }),
  },
  'POST /smart_plus/campaign/status/update/': {
    ...advertiser,
    campaign_ids: need(objectIds),
    operation_status: change,
  },
  'POST /smart_plus/adgroup/status/update/': {
    ...advertiser,
    adgroup_ids: need(objectIds),
    operation_status: change,
  },
  'POST /smart_plus/ad/status/update/': {
    ...advertiser,
    smart_plus_ad_ids: need(objectIds),
    operation_status: change,
  },
  'POST /smart_plus/campaign/update/': {
    ...advertiser,
    campaign_id: need('id'),
    budget: need('number'),
  },
  'POST /smart_plus/adgroup/budget/update/': {
    ...advertiser,
    budget: need({ list: { object: { adgroup_id: need('id'), budget: need('number') } }, max: 1 }),
  },
  'POST /smart_plus/adgroup/update/': {
    ...advertiser,
    adgroup_id: need('id'),
    schedule_end_time: may('text'),
    bid_price: may('number'),
    conversion_bid_price: may('number'),
  },
};

/** What `say` needs from the request; never a member of the Heard itself. */
const notes = new WeakMap<Heard, Fields>();
const noteOf = (heard: Heard): Fields =>
  notes.get(heard) ?? fail(heard.operation, 'not heard here');

function accountOf(world: SpeakerWorld, id: string) {
  return world.account(id) ?? fail(`account ${id}`, 'does not exist');
}

/** An amount of the account's currency in minor units; no more decimals than the currency has. */
function minorOf(world: SpeakerWorld, account: string, amount: Json, where: string): number {
  const units = (amount as number) * 10 ** accountOf(world, account).digits;
  const minor = Math.round(units);
  if (minor <= 0 || Math.abs(units - minor) > 1e-6) fail(where, `${amount} is no amount`);
  return minor;
}

/** TikTok's instant, `YYYY-MM-DD HH:MM:SS` in UTC, in ms. */
function instantOf(text: string, where: string): number {
  const time = Date.parse(`${text.replace(' ', 'T')}Z`);
  const same = !Number.isNaN(time) && new Date(time).toISOString().replace('T', ' ');
  if (!same || same.slice(0, 19) !== text) fail(where, `${text} is no time`);
  if (time > Date.parse('2038-01-01T00:00:00Z')) fail(where, 'later than 2038');
  return time;
}

/** An end is the last second of a day of the account's zone: another instant has no day to say. */
function endDayOf(world: SpeakerWorld, account: string, text: string, where: string): string {
  const { timeZone } = accountOf(world, account);
  const day = dayIn(instantOf(text, where), timeZone);
  if (endOfDay(day, timeZone) !== text) fail(where, `${text} is not the end of a day`);
  return day;
}

/** Flags and keycaps too; the signs of ordinary names (©, ®, ™) are letters unless drawn as emoji. */
const EMOJI = /\p{Emoji_Presentation}|\u{FE0F}|(?![©®™])\p{Extended_Pictographic}/u;

/** A name of an object and the marker at its end. Chinese and Japanese letters count twice. */
function nameOf(text: string, where: string): { name: string; marker: string } {
  const wide = text.match(/[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}]/gu) ?? [];
  if (text.length + wide.length > 512) fail(where, 'a name of more than 512 characters');
  if (EMOJI.test(text)) fail(where, 'an emoji in a name');
  return { name: text, marker: / \[([^[\]]+)\]$/.exec(text)?.[1] ?? '' };
}

function requestIdOf(fields: Fields, where: string): string {
  const id = fields.request_id as string;
  if (BigInt(id) >= 2n ** 63n) fail(where, 'request_id is no 64-bit integer');
  return id;
}

const statusOf = (word: Json): WireStatus =>
  word === 'ENABLE' ? 'active' : word === 'DISABLE' ? 'paused' : 'removed';

function heardAs(
  operation: string,
  accountId: string,
  input: Json,
  ids: readonly string[],
  managerId: string | null = null,
): Heard {
  return { operation, accountId, managerId, asPage: null, objectIds: ids, input };
}

// ---------- creates ----------

function hearCampaign(asked: Asked, world: SpeakerWorld, account: string): Heard {
  const { path, fields } = asked;
  const leads = fields.objective_type === 'LEAD_GENERATION';
  if (leads === (fields.sales_destination !== undefined)) {
    fail(path, 'sales_destination stands with WEB_CONVERSIONS, and only there');
  }
  if (fields.budget_optimize_on !== true) fail(path, 'a campaign budget needs budget_optimize_on');
  const industries = (fields.special_industries as string[] | undefined) ?? [];
  const input = {
    ...nameOf(fields.campaign_name as string, path),
    kind: 'feed',
    goal: leads ? 'leads' : null,
    status: statusOf(fields.operation_status!),
    dailyMinor: minorOf(world, account, fields.budget!, `${path} budget`),
    startDay: null,
    endDay: null,
    bid: null,
    targeting: null,
    categories: industries.map((word) => word.toLowerCase()),
    negativeKeywords: [],
    localServices: false,
    requestId: requestIdOf(fields, path),
  };
  return heardAs('createCampaign', account, input, []);
}

function bidOf(fields: Fields, world: SpeakerWorld, account: string, path: string): WireBid {
  const click = fields.optimization_goal === 'CLICK';
  const custom = fields.bid_type === 'BID_TYPE_CUSTOM';
  if ((fields.billing_event === 'CPC') !== click) fail(path, 'billing_event does not fit the goal');
  if ((fields.bid_price !== undefined) !== (custom && click)) fail(path, 'bid_price');
  if ((fields.conversion_bid_price !== undefined) !== (custom && !click)) {
    fail(path, 'conversion_bid_price');
  }
  const amount = (name: string) =>
    fields[name] === undefined ? null : minorOf(world, account, fields[name], `${path} ${name}`);
  const targetMinor = amount('conversion_bid_price');
  const strategy = click ? 'max_clicks' : targetMinor === null ? 'max_conversions' : 'target_cost';
  return { strategy, targetMinor, maxClickMinor: amount('bid_price') };
}

function agesOf(groups: readonly string[], path: string) {
  const at = groups.map((group) => ages.indexOf(group as (typeof ages)[number]));
  if (at.some((index, i) => i > 0 && index !== at[i - 1]! + 1)) fail(path, 'age_groups with a gap');
  const [from] = AGES[at[0]!]!;
  const [, to] = AGES[at.at(-1)!]!;
  return { ageMin: from === 18 ? null : from, ageMax: to };
}

function targetingOf(fields: Fields, path: string): WireTargeting {
  const spec = fields.targeting_spec as Row;
  const automatic = fields.targeting_optimization_mode === 'AUTOMATIC';
  const manualOnly = ['age_groups', 'gender', 'interest_category_ids', 'audience_ids'];
  const wrong = automatic ? manualOnly : ['spc_audience_age'];
  for (const name of wrong) {
    if (spec[name] !== undefined) {
      fail(path, `${name} with ${fields.targeting_optimization_mode as string}`);
    }
  }
  if (automatic && (spec.spc_audience_age === undefined || fields.suggestion_audience_enabled)) {
    fail(path, 'automatic targeting with an age floor and no suggestions is asked here');
  }
  if (!automatic && fields.suggestion_audience_enabled !== undefined) {
    fail(path, 'suggestion_audience_enabled with MANUAL');
  }
  // Without them TikTok promises adults for some ad groups only (page 1788755983247362).
  if (!automatic && spec.age_groups === undefined)
    fail(path, 'custom targeting without age_groups');
  // Both are on by TikTok's choice unless said; they widen what was asked for.
  for (const [ids, flag] of [
    ['interest_category_ids', 'smart_interest_behavior_enabled'],
    ['audience_ids', 'smart_audience_enabled'],
  ] as const) {
    if (spec[flag] !== (spec[ids] === undefined ? undefined : false)) fail(path, flag);
  }
  const languages = (spec.languages as string[] | undefined) ?? [];
  const age = automatic
    ? { ageMin: spec.spc_audience_age === 'OVER_TWENTY_FIVE' ? 25 : null, ageMax: null }
    : agesOf(spec.age_groups as string[], path);
  const targets = (name: string, facet: 'interest' | 'audience') =>
    ((spec[name] as string[] | undefined) ?? []).map((id) => ({ facet, id, label: '' }));
  return {
    places: (spec.location_ids as string[]).map((id) => ({ kind: 'platform', id, label: '' })),
    excludedPlaces: [],
    languages,
    ...age,
    gender:
      spec.gender === 'GENDER_MALE' ? 'male' : spec.gender === 'GENDER_FEMALE' ? 'female' : 'all',
    targets: [
      ...targets('interest_category_ids', 'interest'),
      ...targets('audience_ids', 'audience'),
    ],
  };
}

function hearAdGroup(asked: Asked, world: SpeakerWorld, account: string): Heard {
  const { path, fields } = asked;
  const goal = fields.optimization_goal;
  const leads = fields.promotion_type === 'LEAD_GENERATION';
  if (leads !== (goal === 'LEAD_GENERATION')) fail(path, 'optimization_goal and promotion_type');
  if (leads !== (fields.promotion_target_type !== undefined)) fail(path, 'promotion_target_type');
  const start = instantOf(fields.schedule_start_time as string, path);
  const endDay = endDayOf(world, account, fields.schedule_end_time as string, path);
  if (start < Date.parse(world.now()) - 12 * 3_600_000) fail(path, 'a start long past');
  if (start > Date.parse('2028-01-01T00:00:00Z')) fail(path, 'a start later than 2028');
  if (start >= instantOf(fields.schedule_end_time as string, path)) fail(path, 'ends before start');
  const campaignId = fields.campaign_id as string;
  const { name, marker } = nameOf(fields.adgroup_name as string, path);
  const input = {
    campaignId,
    name,
    marker,
    status: statusOf(fields.operation_status!),
    campaignKind: 'feed',
    goal: leads ? 'leads' : null,
    dailyMinor: null,
    startDay: dayIn(start, accountOf(world, account).timeZone),
    endDay,
    bid: bidOf(fields, world, account, path),
    targeting: targetingOf(fields, path),
    categories: [],
    requestId: requestIdOf(fields, path),
  };
  return heardAs('createAdGroup', account, input as unknown as Json, [campaignId]);
}

/** One identity for the whole ad: in each creative, or once in `ad_configuration`. */
function identityOf(fields: Fields, path: string): { businessCenter: string | null } {
  const config = fields.ad_configuration as Row;
  const inConfig = config.identity_type !== undefined;
  const holders = inConfig
    ? [config]
    : (fields.creative_list as Row[]).map((entry) => entry.creative_info as Row);
  const all = holders.map((holder) =>
    [holder.identity_type, holder.identity_id, holder.identity_authorized_bc_id].join(),
  );
  const [first] = holders;
  if (first!.identity_type === undefined || first!.identity_id === undefined) {
    fail(path, 'an ad needs an identity');
  }
  if (new Set(all).size !== 1) fail(path, 'two identities in one ad');
  const own = inConfig
    ? (fields.creative_list as Row[]).map((entry) => entry.creative_info as Row)
    : [config];
  const members = ['identity_type', ...Object.keys(identityMembers)];
  if (own.some((holder) => members.some((name) => holder[name] !== undefined))) {
    fail(path, 'the identity stands twice');
  }
  const bc = (first!.identity_authorized_bc_id as string | undefined) ?? null;
  if ((first!.identity_type === 'BC_AUTH_TT') !== (bc !== null)) {
    fail(path, 'identity_authorized_bc_id stands with BC_AUTH_TT, and only there');
  }
  if (inConfig && config.dark_post_status !== undefined) fail(path, 'dark_post_status');
  return { businessCenter: bc };
}

function hearAd(asked: Asked, account: string): Heard {
  const { path, fields } = asked;
  const config = fields.ad_configuration as Row;
  if (config.creative_auto_add_toggle !== false) fail(path, 'TikTok would add its own creatives');
  if ((config.creative_auto_enhancement_strategy_list as Json[]).length > 0) {
    fail(path, 'TikTok would change the creatives');
  }
  const [page] = (fields.page_list as Row[] | undefined) ?? [];
  const [landing] = (fields.landing_page_url_list as Row[] | undefined) ?? [];
  if ((page === undefined) === (landing === undefined)) {
    fail(path, 'either a page or a landing address');
  }
  const url = (landing?.landing_page_url as string | undefined) ?? null;
  if (url !== null && !/^https?:\/\/\S+$/.test(url)) fail(path, 'no address');
  const creatives = (fields.creative_list as Row[]).map((entry) => entry.creative_info as Row);
  const media = (ids: Json[]) => [...new Set(ids)].map((platformId) => ({ platformId, ratio: '' }));
  const adGroupId = fields.adgroup_id as string;
  const { name, marker } = nameOf(fields.ad_name as string, path);
  const [call] = fields.call_to_action_list as Row[];
  const input = {
    campaignId: null,
    adGroupId,
    name,
    marker,
    status: statusOf(fields.operation_status!),
    campaignKind: 'feed',
    finalUrl: url,
    businessName: null,
    headlines: [],
    longHeadlines: [],
    descriptions: [],
    primaryTexts: (fields.ad_text_list as Row[]).map((entry) => entry.ad_text!),
    paths: [],
    callToAction: (call!.call_to_action as string).toLowerCase(),
    images: media(creatives.map((c) => (c.image_info as Row[])[0]!.web_uri!)),
    logos: [],
    videos: media(creatives.map((c) => (c.video_info as Row).video_id!)),
    leadFormId: (page?.page_id as string | undefined) ?? null,
    phone: null,
    productIds: [],
    requestId: null,
  };
  const { businessCenter } = identityOf(fields, path);
  return heardAs('createAd', account, input, [adGroupId], businessCenter);
}

// ---------- changes ----------

const STATUS_PATH = /^\/smart_plus\/(campaign|adgroup|ad)\/status\/update\/$/;

function hearStatus(asked: Asked, account: string, word: string): Heard {
  const { path, fields } = asked;
  const kind: WireObjectKind = word === 'adgroup' ? 'ad_group' : (word as 'campaign' | 'ad');
  const name = { campaign: 'campaign_ids', adgroup: 'adgroup_ids', ad: 'smart_plus_ad_ids' };
  const [id, ...more] = fields[name[word as 'ad']] as string[];
  if (more.length) fail(path, 'one object at a time is changed here');
  const input = { kind, id: id!, parentId: null, status: statusOf(fields.operation_status!) };
  return heardAs('setStatus', account, input, [id!]);
}

function hearUpdate(asked: Asked, world: SpeakerWorld, account: string): Heard | null {
  const { path, fields } = asked;
  const id = fields.adgroup_id as string;
  const { schedule_end_time: end, bid_price: click, conversion_bid_price: target } = fields;
  const given = [end, click, target].filter((value) => value !== undefined).length;
  if (given === 0) return null;
  if (given > 1) fail(path, 'the end and one price are not changed in one request here');
  if (end !== undefined) {
    const endDay = endDayOf(world, account, end as string, path);
    const input = { campaignId: null, adGroupIds: [id], endDay };
    return heardAs('setEndDay', account, input, [id]);
  }
  const minor = minorOf(world, account, (click ?? target)!, `${path} price`);
  const bid: WireBid =
    click === undefined
      ? { strategy: 'target_cost', targetMinor: minor, maxClickMinor: null }
      : { strategy: 'max_clicks', targetMinor: null, maxClickMinor: minor };
  return heardAs('setBid', account, { kind: 'ad_group', id, bid } as unknown as Json, [id]);
}

function hears(asked: Asked, world: SpeakerWorld): Heard | null {
  const { path, fields } = asked;
  const account = fields.advertiser_id as string;
  accountOf(world, account);
  const status = STATUS_PATH.exec(path)?.[1];
  let heard: Heard | null;
  if (status) heard = hearStatus(asked, account, status);
  else if (path === '/smart_plus/campaign/create/') heard = hearCampaign(asked, world, account);
  else if (path === '/smart_plus/adgroup/create/') heard = hearAdGroup(asked, world, account);
  else if (path === '/smart_plus/ad/create/') heard = hearAd(asked, account);
  else if (path === '/smart_plus/campaign/update/') {
    const id = fields.campaign_id as string;
    const dailyMinor = minorOf(world, account, fields.budget!, `${path} budget`);
    heard = heardAs('setBudget', account, { kind: 'campaign', id, dailyMinor }, [id]);
  } else if (path === '/smart_plus/adgroup/budget/update/') {
    const [entry] = fields.budget as Row[];
    const id = entry!.adgroup_id as string;
    const dailyMinor = minorOf(world, account, entry!.budget!, `${path} budget`);
    heard = heardAs('setBudget', account, { kind: 'ad_group', id, dailyMinor }, [id]);
  } else heard = hearUpdate(asked, world, account);
  if (heard) notes.set(heard, fields);
  return heard;
}

// ---------- saying ----------

const idOf = (value: Json) => (value as { id: string }).id;

function stamps(world: SpeakerWorld): Row {
  const now = world.now().replace('T', ' ').slice(0, 19);
  return { create_time: now, modify_time: now };
}

/** The first member of that name, wherever it stands, changed. */
function changed(value: Json, name: string): { value: Json; found: boolean } {
  let found = false;
  const walk = (one: Json): Json => {
    if (Array.isArray(one)) return one.map((entry) => walk(entry as Json));
    if (one === null || typeof one !== 'object') return one;
    return Object.fromEntries(
      Object.entries(one as Row).map(([key, entry]) => {
        if (key !== name || found) return [key, walk(entry)];
        found = true;
        if (typeof entry === 'number') return [key, entry + 1];
        if (typeof entry === 'boolean') return [key, !entry];
        return [key, typeof entry === 'string' ? `${entry}1` : null];
      }),
    );
  };
  return { value: walk(value), found };
}

/** The answer to a create or an update, with what the traits change. */
function answer(data: Row, traits: Traits, create = false): { data: Json } {
  const out: Row = { ...data };
  if (create && traits.madeRunning) out.operation_status = 'ENABLE';
  if (traits.otherAnswer === undefined) return { data: out };
  const other = changed(out, traits.otherAnswer);
  if (!other.found) throw new Error(`the answer has no member ${traits.otherAnswer}`);
  return { data: other.value };
}

/** The request without the key against repeats. */
function echoed(heard: Heard): Row {
  const { request_id: _, ...rest } = noteOf(heard);
  return rest;
}

const campaignRow = (operationStatus: Json): Row => ({
  campaign_type: 'REGULAR_CAMPAIGN',
  operation_status: operationStatus,
  secondary_status: `CAMPAIGN_STATUS_${operationStatus === 'ENABLE' ? 'ENABLE' : 'DISABLE'}`,
  smart_plus_adgroup_mode: 'MULTIPLE',
});

function sayCampaign(traits: Traits): SpeakerPart['says'][string] {
  return (heard, value, world) => {
    const made = echoed(heard);
    const row = campaignRow(traits.madeRunning ? 'ENABLE' : made.operation_status!);
    return answer({ ...made, ...row, ...stamps(world), campaign_id: idOf(value) }, traits, true);
  };
}

function sayAdGroup(traits: Traits): SpeakerPart['says'][string] {
  return (heard, value, world) => {
    const made = echoed(heard);
    const spec = made.targeting_spec as Row;
    const automatic = made.targeting_optimization_mode === 'AUTOMATIC';
    // TikTok writes its defaults into the targeting it chose itself.
    const defaults: Row = automatic
      ? {
          age_groups: [...ages],
          brand_safety_type: 'EXPANDED_INVENTORY',
          gender: 'GENDER_UNLIMITED',
          spending_power: 'ALL',
        }
      : {};
    const row: Row = {
      // Said for custom targeting too, where it cannot be sent.
      ...(automatic ? {} : { suggestion_audience_enabled: false }),
      ...made,
      ...stamps(world),
      adgroup_id: idOf(value),
      targeting_spec: { ...defaults, ...spec },
      dayparting: '1'.repeat(336),
      pacing: 'PACING_MODE_SMOOTH',
      secondary_status: 'ADGROUP_STATUS_CREATE',
      search_result_enabled: true,
      skip_learning_phase: true,
      comment_disabled: false,
      budget: 0,
      budget_mode: 'BUDGET_MODE_INFINITE',
      min_budget: 0,
    };
    return answer(row, traits, true);
  };
}

function sayAd(traits: Traits): SpeakerPart['says'][string] {
  return (heard, value, world) => {
    const made = echoed(heard);
    const creatives = (made.creative_list as Row[]).map((entry, i): Row => {
      const info = entry.creative_info as Row;
      const business: Row =
        info.identity_type === undefined
          ? {}
          : { identity_authorized_bc_id: info.identity_authorized_bc_id ?? '0' };
      return {
        creative_info: {
          ...info,
          ...business,
          video_info: { ...(info.video_info as Row), file_name: '' },
          material_name: '',
        },
        ad_material_id: String(BigInt(idOf(value)) + BigInt(i + 1)),
        material_operation_status: 'ENABLE',
      };
    });
    const row: Row = {
      ...made,
      ...stamps(world),
      creative_list: creatives,
      ad_configuration: { ...(made.ad_configuration as Row), tracking_info: {} },
      deeplink_list: [],
      interactive_add_on_list: [],
      page_list: made.page_list ?? [],
      landing_page_url_list: made.landing_page_url_list ?? [],
      secondary_status: 'AD_STATUS_AUDIT',
      smart_plus_ad_id: idOf(value),
    };
    return answer(row, traits, true);
  };
}

function sayStatus(traits: Traits): SpeakerPart['says'][string] {
  return (heard) => {
    const fields = noteOf(heard);
    const { kind, id } = heard.input as { kind: WireObjectKind; id: string };
    const word = fields.operation_status!;
    const stopped = traits.stopsNothing === true && word !== 'ENABLE';
    const failed = traits.errorList === true;
    const done = !stopped && !failed;
    const name = { campaign: 'campaign', ad_group: 'adgroup', ad: 'smart_plus_ad' }[kind as 'ad'];
    const errors = failed
      ? [{ [`${name}_id`]: id, error_message: 'The object cannot be changed' }]
      : [];
    if (kind === 'ad') {
      // The ad's path lists bare ids.
      const data: Row = { smart_plus_ad_ids: done ? [id] : [], status: word };
      return { data: failed ? { ...data, error_list: errors } : data };
    }
    const list = done ? [{ [`${name}_id`]: id, status: word }] : [];
    return { data: { [`${name}_list`]: list, error_list: errors } };
  };
}

function sayBudget(traits: Traits): SpeakerPart['says'][string] {
  return (heard, _value, world): { data: Json } => {
    const fields = noteOf(heard);
    const { kind, id } = heard.input as { kind: string; id: string };
    if (kind === 'ad_group') {
      if (!traits.errorList) return { data: {} };
      return { data: { error_list: [{ adgroup_id: id, error_message: 'The budget is refused' }] } };
    }
    const row: Row = {
      ...fields,
      ...stamps(world),
      ...campaignRow('ENABLE'),
      budget_mode: 'BUDGET_MODE_DYNAMIC_DAILY_BUDGET',
      budget_optimize_on: true,
    };
    return answer(row, traits);
  };
}

/** An ad group after a change of its end or its price. */
function adGroupRow(heard: Heard, world: SpeakerWorld): Row {
  const fields = noteOf(heard);
  const click = fields.bid_price !== undefined;
  const custom = click || fields.conversion_bid_price !== undefined;
  return {
    ...fields,
    ...stamps(world),
    bid_type: custom ? 'BID_TYPE_CUSTOM' : 'BID_TYPE_NO_BID',
    billing_event: click ? 'CPC' : 'OCPM',
    optimization_goal: click ? 'CLICK' : 'TRAFFIC_LANDING_PAGE_VIEW',
    budget: 0,
    budget_mode: 'BUDGET_MODE_INFINITE',
    operation_status: 'ENABLE',
    secondary_status: 'ADGROUP_STATUS_DELIVERY_OK',
    ...(fields.schedule_end_time === undefined ? {} : { schedule_type: 'SCHEDULE_START_END' }),
  };
}

const HASH = 'the wire sends a hash of it';
const CAMPAIGN = 'TikTok keeps it on the ad group';
const LABEL = 'TikTok takes the id alone';
const RATIO = 'TikTok reads the ratio from the file';
const GOAL = 'visits and sales are one objective';
const PAGE = 'a lead ad opens the form, not an address';
const REGION = 'TikTok takes the language without a region';
const unheard: SpeakerPart['unheard'] = {
  createCampaign: {
    requestId: HASH,
    startDay: CAMPAIGN,
    endDay: CAMPAIGN,
    bid: CAMPAIGN,
    targeting: CAMPAIGN,
  },
  'createCampaign/build-sales.json': { goal: GOAL },
  'createCampaign/build-visits.json': { goal: GOAL },
  createAdGroup: {
    requestId: HASH,
    'targeting.places.label': LABEL,
    'targeting.excludedPlaces.label': LABEL,
    'targeting.targets.label': LABEL,
  },
  'createAdGroup/build-25-and-older.json': { goal: GOAL },
  'createAdGroup/build-clicks-price.json': { goal: GOAL, startDay: 'a past day is sent as now' },
  'createAdGroup/build-landing-page-views.json': { goal: GOAL, 'targeting.languages': REGION },
  'createAdGroup/build-manual-ages.json': { goal: GOAL },
  'createAdGroup/build-manual-no-age.json': { 'targeting.languages': REGION },
  'createAdGroup/build-restricted.json': { categories: 'they stand on the campaign' },
  createAd: {
    requestId: 'TikTok has no member for it here',
    businessName: 'the identity shows the name',
    campaignId: 'TikTok takes the ad group alone',
    'images.ratio': RATIO,
    'videos.ratio': RATIO,
  },
  'createAd/build-lead-bc-auth-tt.json': { finalUrl: PAGE },
  'createAd/build-lead-customized-user.json': { finalUrl: PAGE },
  'createAd/build-lead-tt-user.json': { finalUrl: PAGE },
  'createAd/build-two-videos.json': { images: 'one cover for each video, the others stay' },
  setStatus: { parentId: 'TikTok takes the id of the object alone' },
  setEndDay: { campaignId: 'TikTok takes the ad group alone' },
};

function changePart(traits: Traits): SpeakerPart {
  return {
    operations: [
      'createCampaign',
      'createAdGroup',
      'createAd',
      'setStatus',
      'setBudget',
      'setEndDay',
      'setBid',
    ],
    paths,
    hears,
    says: {
      createCampaign: sayCampaign(traits),
      createAdGroup: sayAdGroup(traits),
      createAd: sayAd(traits),
      setStatus: sayStatus(traits),
      setBudget: sayBudget(traits),
      setEndDay: (heard, _value, world) => answer(adGroupRow(heard, world), traits),
      setBid: (heard, _value, world) => answer(adGroupRow(heard, world), traits),
    },
    unheard,
  };
}

/** The parts of the stand-in that make and change something. */
export function changeParts(traits: Traits = {}): readonly SpeakerPart[] {
  return [changePart(traits), mediaPart(traits)];
}
