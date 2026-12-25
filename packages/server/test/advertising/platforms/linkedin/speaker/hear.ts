// LinkedIn's side of the line, for tests: what a request asks for, read back from the request alone
// (Q41.1503, Q41.1504). It throws for what LinkedIn refuses as malformed, and for what LinkedIn would
// take but no input of ours says: both are mistakes of the wire. Of the wire only types are used here.
import { isDeepStrictEqual } from 'node:util';
import type { WireRequest } from '@erp/ads-wire-linkedin';
import type { Json } from '@erp/db';
import type { Heard, Speaker } from '../speaker-types.ts';
import {
  budgetIn,
  dayIn,
  dayOf,
  idIn,
  instantIn,
  isObject,
  isoOf,
  lastDayOf,
  listIn,
  type Members,
  members,
  moneyIn,
  noneTwice,
  numberId,
  type RestValue,
  rangeIn,
  readAddress,
  refuse,
  textIn,
  unasked,
  wordIn,
} from './restli.ts';

/** Requests that are the same bytes: the first is heard as the second. */
export const SAME_REQUEST: Readonly<Record<string, string>> = Object.freeze({
  readState: 'getObject',
  'manager.findAccounts': 'listAccounts',
});

interface Asked {
  path: RestValue[];
  query: { [name: string]: RestValue };
  /** The JSON of the body; undefined without one. */
  body: unknown;
}
/** `accountId`, `managerId` and `objectIds` are left out when the request names none. */
type Found = Pick<Heard, 'operation' | 'input'> & Partial<Heard>;

interface Route {
  /** The method of Rest.li that the request is. */
  rest: string;
  /** LinkedIn's page asks for `X-RestLi-Method` here. Elsewhere it may stand there, if it is right. */
  must?: true;
  hear(asked: Asked): Found;
}

/** Members with one value that no input chooses. Another value is a mistake. */
function fixed(x: Members, values: Members, what: string): void {
  for (const [name, value] of Object.entries(values)) {
    if (typeof x[name] !== typeof value) refuse(`${what}, ${name} has the wrong type`);
    if (!isDeepStrictEqual(x[name], value))
      unasked(`${what}, ${name} is ${JSON.stringify(x[name])}`);
  }
}
const sameWords = (x: unknown, words: readonly string[]) =>
  Array.isArray(x) && isDeepStrictEqual([...x].sort(), [...words].sort());

const accountIn = ({ path }: Asked) => numberId(path[1], 'The account');

// ---------- pages of a list ----------

function pageIn({ query }: Asked, most: number): string | null {
  const size = Number(numberId(query.pageSize, 'pageSize'));
  if (size > most) refuse(`pageSize is over ${most}`);
  return query.pageToken === undefined ? null : textIn(query.pageToken, 'pageToken');
}
function startIn({ query }: Asked): string | null {
  numberId(query.count, 'count');
  return query.start === '0' ? null : numberId(query.start, 'start');
}

// ---------- names ----------

const BYTES = new TextEncoder();

/** The name of what is created, and the marker at its end. */
function namedIn(x: unknown): { name: string; marker: string } {
  const name = textIn(x, 'The name');
  if (BYTES.encode(name).length > 200) refuse('The name is over 200 bytes');
  const marker = / \[([^[\]\s]+)\]$/.exec(name)?.[1];
  return marker === undefined ? unasked('a name without its marker') : { name, marker };
}
/** `new URL` in a try: in our Node `URL.canParse` goes wrong after some thousand calls (board order 679). */
function isUrl(text: string): boolean {
  try {
    return Boolean(new URL(text));
  } catch {
    return false;
  }
}
function webAddress(x: unknown, what: string): string {
  const address = textIn(x, what);
  const good = /^https?:\/\/[^\s/\\][^\s\\]*$/i.test(address) && isUrl(address);
  return good ? address : refuse(`${what} is no http or https address`);
}

// ---------- the three kinds of object ----------

const KINDS = {
  adCampaignGroups: {
    kind: 'campaign',
    urn: 'sponsoredCampaignGroup',
    words: ['ACTIVE', 'PAUSED', 'ARCHIVED', 'CANCELED', 'DRAFT', 'PENDING_DELETION'],
  },
  adCampaigns: {
    kind: 'ad_group',
    urn: 'sponsoredCampaign',
    words: ['ACTIVE', 'PAUSED', 'ARCHIVED', 'COMPLETED', 'CANCELED', 'DRAFT', 'PENDING_DELETION'],
  },
  creatives: {
    kind: 'ad',
    urn: 'sponsoredCreative',
    words: ['ACTIVE', 'PAUSED', 'DRAFT', 'ARCHIVED', 'CANCELED', 'PENDING_DELETION'],
  },
} as const;
type Collection = keyof typeof KINDS;

/** Only a creative is named by its URN. */
const objectIn = ({ path }: Asked, collection: Collection) =>
  collection === 'creatives'
    ? idIn(path[3], 'sponsoredCreative', 'The creative')
    : numberId(path[3], 'The object');

/** `(values:List(a,b))` */
const valuesIn = (x: unknown, what: string) =>
  listIn(members(x, what, ['values']).values, `${what}, values`);

/** One of the lists, by the parent when it is named. A status left out would hide objects. */
function listed(asked: Asked, collection: Collection): Found {
  const { query } = asked;
  const { kind, words } = KINDS[collection];
  const creatives = collection === 'creatives';
  const more = ['sortOrder', 'pageToken'];
  let parents: unknown[] | undefined;
  let statuses: unknown;
  if (creatives) {
    members(query, 'The query', ['q', 'intendedStatuses', 'pageSize'], ['campaigns', ...more]);
    parents = query.campaigns === undefined ? undefined : listIn(query.campaigns, 'campaigns');
    statuses = query.intendedStatuses;
  } else {
    members(query, 'The query', ['q', 'search', 'pageSize'], more);
    const filter = collection === 'adCampaigns' ? ['campaignGroup'] : [];
    const { campaignGroup, status } = members(query.search, 'The search', ['status'], filter);
    parents = campaignGroup === undefined ? undefined : valuesIn(campaignGroup, 'campaignGroup');
    statuses = valuesIn(status, 'status');
  }
  if (query.q !== (creatives ? 'criteria' : 'search')) refuse('There is no such finder');
  if (!sameWords(statuses, words)) unasked('a list without every status, or with one more');
  if (parents !== undefined && parents.length !== 1) unasked('a list by several parents, or none');
  const parentKind = creatives ? 'sponsoredCampaign' : 'sponsoredCampaignGroup';
  const parentId = parents === undefined ? null : idIn(parents[0], parentKind, 'The parent');
  if (query.sortOrder !== undefined && query.sortOrder !== 'DESCENDING') unasked('another order');
  return {
    operation: query.sortOrder === undefined ? 'listObjects' : 'findByMarker',
    accountId: accountIn(asked),
    objectIds: parentId === null ? [] : [parentId],
    input: { kind, parentId, cursor: pageIn(asked, creatives ? 100 : 1000) },
  };
}

const FIELDS = 'id,name,campaign,intendedStatus,review,servingHoldReasons,metadata'.split(',');

function gotOne(asked: Asked, collection: Collection): Found {
  const creatives = collection === 'creatives';
  const { fields } = members(asked.query, 'The query', creatives ? ['fields'] : []);
  // Without `metadata` the answer has no landing address, and says nothing of it.
  if (creatives && !sameWords(fields, FIELDS)) unasked('a creative with other fields');
  const id = objectIn(asked, collection);
  return {
    operation: 'getObject',
    accountId: accountIn(asked),
    objectIds: [id],
    input: { kind: KINDS[collection].kind, id },
  };
}

function deleted(asked: Asked, collection: Collection): Found {
  const id = objectIn(asked, collection);
  members(asked.query, 'The query', []);
  return {
    operation: 'deleteDraft',
    accountId: accountIn(asked),
    objectIds: [id],
    input: { kind: KINDS[collection].kind, id },
  };
}

// ---------- creating ----------

/** The account of the body is the one of the path. */
function ownAccount(asked: Asked, body: Members): string {
  const accountId = accountIn(asked);
  const named = idIn(body.account, 'sponsoredAccount', 'The account of the body');
  return named === accountId ? accountId : refuse('The body names another account than the path');
}

function groupCreated(asked: Asked): Found {
  members(asked.query, 'The query', []);
  const body = members(asked.body, 'The group', ['account', 'name', 'runSchedule', 'status']);
  // An end is taken only together with a total budget.
  const { start } = members(body.runSchedule, 'The schedule of a group', ['start']);
  return {
    operation: 'createCampaign',
    accountId: ownAccount(asked, body),
    input: {
      ...namedIn(body.name),
      status: wordIn(body.status, { DRAFT: 'paused' }, 'The status of a new group'),
      dailyMinor: null,
      startDay: dayOf(instantIn(start, 'The start')),
    },
  };
}

/** What the three fields mean together. Every other combination is a 400. */
function bidIn(x: Members, goal: 'leads' | 'visits' | null): { [name: string]: Json } {
  const { minor } = moneyIn(x.unitCost, 'unitCost');
  const pair = `${textIn(x.optimizationTargetType, 'optimizationTargetType')} ${textIn(x.costType, 'costType')}`;
  const automatic = (strategy: string) =>
    minor === 0
      ? { strategy, targetMinor: null, maxClickMinor: null }
      : refuse('An automatic bid has a cost of 0');
  // With 0 "the campaign does not deliver".
  const above = () => (minor > 0 ? minor : refuse('A bid of 0'));
  if (pair === 'NONE CPC')
    return { strategy: 'max_clicks', targetMinor: null, maxClickMinor: above() };
  if (pair === 'MAX_CLICK CPM' && goal !== 'leads') return automatic('max_clicks');
  // A new campaign for leads says by its objective what `max_conversions` would say again.
  if (pair === 'MAX_LEAD CPM' && goal !== 'visits') {
    return automatic(goal === null ? 'max_conversions' : 'max_clicks');
  }
  if (
    (pair === 'TARGET_COST_PER_CLICK CPC' && goal !== 'leads') ||
    (pair === 'CAP_COST_AND_MAXIMIZE_LEADS CPM' && goal !== 'visits')
  ) {
    return { strategy: 'target_cost', targetMinor: above(), maxClickMinor: null };
  }
  return refuse(`INVALID_CAMPAIGN_CONFIGURATION, ${pair}`);
}

/** The languages LinkedIn's interface has, each by its shortest tag. */
const LANGUAGES: Readonly<Record<string, string>> = {
  ...Object.fromEntries(
    'ar_AE cs_CZ da_DK de_DE en_US es_ES fi_FI fr_FR it_IT ja_JP ko_KR ms_MY nl_NL no_NO pl_PL pt_BR ro_RO ru_RU sv_SE th_TH tr_TR zh_CN'
      .split(' ')
      .map((word) => [word, word.slice(0, 2)]),
  ),
  in_ID: 'id',
  tl_PH: 'fil',
  zh_TW: 'zh-Hant',
};
const localeIn = (x: unknown) => wordIn(x, LANGUAGES, 'The locale');

const TARGETS: Readonly<Record<string, { facet: string; urn: RegExp }>> = {
  interests: { facet: 'interest', urn: /^urn:li:interest:[1-9][0-9]*$/ },
  industries: { facet: 'industry', urn: /^urn:li:industry:[1-9][0-9]*$/ },
  jobFunctions: { facet: 'job_function', urn: /^urn:li:function:[1-9][0-9]*$/ },
  seniorities: { facet: 'seniority', urn: /^urn:li:seniority:[1-9][0-9]*$/ },
  staffCountRanges: {
    facet: 'firm_size',
    urn: /^urn:li:staffCountRange:\([1-9][0-9]*,[1-9][0-9]*\)$/,
  },
  audienceMatchingSegments: { facet: 'audience', urn: /^urn:li:adSegment:[1-9][0-9]*$/ },
};
const AGES = ['(18,24)', '(25,34)', '(35,54)', '(55,2147483647)'];
const FACET = 'urn:li:adTargetingFacet:';

/** `{ or: { "urn:li:adTargetingFacet:<name>": [URNs] } }` */
function facetIn(x: unknown): { name: string; urns: readonly string[] } {
  const { or } = members(x, 'A part of the targeting', ['or']);
  const [entry, ...more] = isObject(or) ? Object.entries(or) : [];
  if (entry === undefined) return refuse('A part of the targeting names no facet');
  if (more.length > 0) unasked('two facets of which one is enough');
  const [facet, list] = entry;
  if (!facet.startsWith(FACET)) refuse(`${facet} is no facet`);
  const urns = listIn(list, facet).map((urn) => textIn(urn, facet));
  if (urns.length === 0) refuse(`${facet} has no value`);
  return { name: facet.slice(FACET.length), urns: noneTwice(urns, facet) };
}

function placesIn(urns: readonly string[]): Json[] {
  // Since 31 August 2026 countries, states and regions are refused.
  return urns.map((id) =>
    /^urn:li:geo:[1-9][0-9]*$/.test(id) ? { kind: 'platform', id } : refuse(`${id} is no place`),
  );
}

function agesIn(urns: readonly string[]): { ageMin: number; ageMax: number | null } {
  const at = urns.map((urn) => AGES.findIndex((ages) => urn === `urn:li:ageRange:${ages}`));
  const [first, last] = [Math.min(...at), Math.max(...at)];
  if (first < 0) refuse('An age range that does not exist');
  if (last - first !== at.length - 1) unasked('ages with a gap');
  return { ageMin: [18, 25, 35, 55][first] ?? 0, ageMax: [24, 34, 54, null][last] ?? null };
}

function targetingIn(x: unknown, locale: string): Json {
  const criteria = members(x, 'The targeting', ['include'], ['exclude']);
  const { and } = members(criteria.include, 'The include', ['and']);
  const parts = listIn(and, 'The include').map(facetIn);
  noneTwice(
    parts.map(({ name }) => name),
    'The targeting',
  );
  const take = (facet: string) => parts.find(({ name }) => name === facet)?.urns;
  const spoken = (take('interfaceLocales') ?? refuse('The targeting lacks interfaceLocales')).map(
    (urn) => localeIn(/^urn:li:locale:(.+)$/.exec(urn)?.[1] ?? refuse(`${urn} is no locale`)),
  );
  if (!spoken.includes(locale)) unasked('a campaign in a language it does not reach');
  const genders = take('genders') ?? [];
  if (genders.length > 1) unasked('several genders');
  const gender =
    genders[0] === undefined
      ? 'all'
      : wordIn(
          genders[0],
          { 'urn:li:gender:FEMALE': 'female', 'urn:li:gender:MALE': 'male' },
          'The gender',
        );
  const ages = take('ageRanges');
  const own = ['locations', 'interfaceLocales', 'genders', 'ageRanges'];
  const targets = parts
    .filter(({ name }) => !own.includes(name))
    .flatMap(({ name, urns }) => {
      const target = Object.hasOwn(TARGETS, name) ? TARGETS[name] : undefined;
      const { facet, urn } = target ?? unasked(`the facet ${name}`);
      return urns.map((id) =>
        urn.test(id) ? { facet, id } : refuse(`${id} is no value of the facet ${name}`),
      );
    });
  const not = criteria.exclude === undefined ? null : facetIn(criteria.exclude);
  if (not !== null && not.name !== 'locations') unasked('to leave out more than places');
  return {
    places: placesIn(take('locations') ?? refuse('The targeting lacks locations')),
    excludedPlaces: placesIn(not?.urns ?? []),
    // The language of the campaign first: it is the first one that was asked for.
    languages: [locale, ...spoken.filter((language) => language !== locale)],
    ...(ages === undefined ? { ageMin: null, ageMax: null } : agesIn(ages)),
    gender,
    targets,
  };
}

const CAMPAIGN = {
  type: 'SPONSORED_UPDATES',
  format: 'STANDARD_UPDATE',
  creativeSelection: 'OPTIMIZED',
  offsiteDeliveryEnabled: false,
  audienceExpansionEnabled: false,
  connectedTelevisionOnly: false,
};
const CAMPAIGN_MEMBERS =
  'account campaignGroup associatedEntity name objectiveType status politicalIntent locale dailyBudget runSchedule optimizationTargetType costType unitCost targetingCriteria'.split(
    ' ',
  );

function campaignCreated(asked: Asked): Found {
  members(asked.query, 'The query', []);
  const names = [...CAMPAIGN_MEMBERS, ...Object.keys(CAMPAIGN)];
  const body = members(asked.body, 'The campaign', names);
  fixed(body, CAMPAIGN, 'The campaign');
  const goals = { LEAD_GENERATION: 'leads', WEBSITE_VISIT: 'visits' } as const;
  const goal = wordIn<'leads' | 'visits'>(body.objectiveType, goals, 'The objective');
  const daily = moneyIn(body.dailyBudget, 'dailyBudget');
  if (daily.currency !== moneyIn(body.unitCost, 'unitCost').currency) refuse('CURRENCY_MISMATCH');
  const { start, end } = rangeIn(body.runSchedule, 'The schedule');
  const { country, language } = members(body.locale, 'The locale', ['country', 'language']);
  const locale = localeIn(`${textIn(language, 'The language')}_${textIn(country, 'The country')}`);
  const campaignId = idIn(body.campaignGroup, 'sponsoredCampaignGroup', 'The group');
  const political = { POLITICAL: ['political'], NOT_POLITICAL: [] };
  return {
    operation: 'createAdGroup',
    accountId: ownAccount(asked, body),
    objectIds: [campaignId, idIn(body.associatedEntity, 'organization', 'The Page')],
    input: {
      campaignId,
      ...namedIn(body.name),
      // `PAUSED` is refused in a group that is a draft.
      status: wordIn(body.status, { ACTIVE: 'active', DRAFT: 'paused' }, 'The status'),
      campaignKind: 'feed',
      goal,
      dailyMinor: budgetIn(body.dailyBudget, 'dailyBudget'),
      startDay: dayOf(start),
      endDay: lastDayOf(end),
      bid: bidIn(body, goal),
      targeting: targetingIn(body.targetingCriteria, locale),
      categories: wordIn<string[]>(body.politicalIntent, political, 'politicalIntent'),
    },
  };
}

/** Little text: every sign of `\|{}@[]()<>#*_~` stands behind a backslash, and nothing else does. */
function plainText(x: unknown): string {
  const text = textIn(x, 'The commentary');
  const left = text.replace(/\\[\\|{}@[\]()<>#*_~]/g, '');
  if (/[\\|{}@[\]()<>#*_~]/.test(left)) refuse('A sign of the commentary is not escaped');
  return text.replace(/\\(.)/g, '$1');
}

const LABELS = {
  LEARN_MORE: 'learn_more',
  VIEW_QUOTE: 'get_quote',
  SHOP_NOW: 'shop_now',
  SIGN_UP: 'sign_up',
};
const POST = {
  visibility: 'PUBLIC',
  // Any other word shows the ad on the customer's Page.
  distribution: { feedDistribution: 'NONE', thirdPartyDistributionChannels: [] },
  lifecycleState: 'PUBLISHED',
  isReshareDisabledByAuthor: false,
};

function creativeCreated(asked: Asked): Found {
  if (members(asked.query, 'The query', ['action']).action !== 'createInline') {
    refuse('There is no such action');
  }
  const creative = members(
    members(asked.body, 'The body', ['creative']).creative,
    'The creative',
    ['inlineContent', 'campaign', 'intendedStatus', 'name'],
    ['leadgenCallToAction'],
  );
  const { post: posted } = members(creative.inlineContent, 'inlineContent', ['post']);
  const names =
    'adContext author commentary contentCallToActionLabel contentLandingPage content'.split(' ');
  const post = members(posted, 'The post', [...names, ...Object.keys(POST)]);
  fixed(post, POST, 'The post');
  const context = members(post.adContext, 'adContext', ['dscAdAccount', 'dscStatus']);
  fixed(context, { dscStatus: 'ACTIVE' }, 'adContext');
  const { media } = members(post.content, 'The content', ['media']);
  const { title, id } = members(media, 'The media', ['title', 'id']);
  const finalUrl = webAddress(post.contentLandingPage, 'contentLandingPage');
  if (finalUrl.length > 500) refuse('FIELD_VALUE_TOO_LONG, contentLandingPage');
  const label = post.contentCallToActionLabel;
  let leadFormId: string | null = null;
  if (creative.leadgenCallToAction !== undefined) {
    const button = members(creative.leadgenCallToAction, 'The button of the form', [
      'destination',
      'label',
    ]);
    leadFormId = idIn(button.destination, 'adForm', 'The form');
    if (button.label !== label) unasked('two buttons with different words');
  }
  const accountId = ownAccount(asked, { account: context.dscAdAccount });
  const adGroupId = idIn(creative.campaign, 'sponsoredCampaign', 'The campaign');
  const image = idIn(id, 'image', 'The image');
  const page = idIn(post.author, 'organization', 'The author');
  const statuses = { ACTIVE: 'active', PAUSED: 'paused' };
  return {
    operation: 'createAd',
    accountId,
    objectIds: [adGroupId, page, image, ...(leadFormId === null ? [] : [leadFormId])],
    input: {
      adGroupId,
      ...namedIn(creative.name),
      status: wordIn(creative.intendedStatus, statuses, 'intendedStatus'),
      finalUrl,
      headlines: [textIn(title, 'The title')],
      primaryTexts: [plainText(post.commentary)],
      callToAction: wordIn(label, LABELS, 'contentCallToActionLabel'),
      images: [{ platformId: image }],
      videos: [],
      leadFormId,
    },
  };
}

// ---------- changing ----------

const STATUSES = { ACTIVE: 'active', PAUSED: 'paused', PENDING_DELETION: 'removed' };

/** `{ patch: { runSchedule: { $set: { end } } } }`: the last day it moves to. */
function endDayIn(x: unknown): string {
  const { patch } = members(x, 'The entry', ['patch']);
  const { runSchedule } = members(patch, 'The patch', ['runSchedule']);
  const { $set } = members(runSchedule, 'The schedule', ['$set']);
  return lastDayOf(instantIn(members($set, '$set', ['end']).end, 'The end'));
}

function changed(asked: Asked, collection: Collection): Found {
  members(asked.query, 'The query', []);
  const id = objectIn(asked, collection);
  const { kind } = KINDS[collection];
  const found = (operation: string, input: { [name: string]: Json }) => ({
    operation,
    accountId: accountIn(asked),
    objectIds: [id],
    input,
  });
  const { patch } = members(asked.body, 'The body', ['patch']);
  if (collection === 'adCampaigns' && isObject(patch) && !Object.hasOwn(patch, '$set')) {
    return found('setEndDay', { adGroupIds: [id], endDay: endDayIn(asked.body) });
  }
  const { $set } = members(patch, 'The patch', ['$set']);
  const set = isObject($set) ? $set : refuse('$set is no object');
  const names = Object.keys(set).sort().join(' ');
  if (names === (kind === 'ad' ? 'intendedStatus' : 'status')) {
    return found('setStatus', { kind, id, status: wordIn(set[names], STATUSES, names) });
  }
  const schedule = () => {
    const { start, end } = rangeIn(set.runSchedule, 'The schedule');
    return { startAt: start, endDay: lastDayOf(end) };
  };
  switch (`${kind}: ${names}`) {
    case 'campaign: runSchedule totalBudget':
      return found('setGroupTotal', {
        campaignId: id,
        ...schedule(),
        totalMinor: budgetIn(set.totalBudget, 'totalBudget'),
      });
    case 'ad_group: dailyBudget':
      return found('setBudget', { kind, id, dailyMinor: budgetIn(set.dailyBudget, 'dailyBudget') });
    case 'ad_group: costType optimizationTargetType unitCost':
      return found('setBid', { kind, id, bid: bidIn(set, null) });
    case 'ad_group: runSchedule':
      return found('setRun', { adGroupId: id, ...schedule(), startAgain: false });
    case 'ad_group: runSchedule status':
      return found('setRun', {
        adGroupId: id,
        ...schedule(),
        startAgain: wordIn(set.status, { ACTIVE: true }, 'The status beside a schedule'),
      });
    default:
      return refuse(`These members cannot be set together here: ${names}`);
  }
}

function endsChanged(asked: Asked): Found {
  const { ids } = members(asked.query, 'The query', ['ids']);
  const named = listIn(ids, 'ids').map((id) => numberId(id, 'An id'));
  if (named.length === 0) refuse('ids is empty');
  const { entities } = members(asked.body, 'The body', ['entities']);
  // The ids of the address and of the body are the same ones.
  const entries = members(entities, 'The entities', noneTwice(named, 'ids'));
  const [endDay = '', ...others] = new Set(named.map((id) => endDayIn(entries[id])));
  if (others.length > 0) unasked('ends that differ');
  return {
    operation: 'setEndDay',
    accountId: accountIn(asked),
    objectIds: named,
    input: { adGroupIds: named, endDay },
  };
}

// ---------- accounts and Pages ----------

const CURRENCIES =
  'AED ARS AUD BRL CAD CHF CLP CNY COP DKK EGP EUR GBP HKD IDR INR JPY KRW MXN MYR NOK NZD PEN PLN SAR SEK SGD THB TRY USD ZAR'.split(
    ' ',
  );

function accountCreated({ query, body }: Asked): Found {
  members(query, 'The query', []);
  const account = members(body, 'The account', ['name', 'currency', 'type'], ['reference']);
  fixed(account, { type: 'BUSINESS' }, 'The account');
  const currency = textIn(account.currency, 'The currency');
  if (!CURRENCIES.includes(currency)) refuse(`CURRENCY_NOT_SUPPORTED, ${currency}`);
  const { reference } = account;
  const identityId = reference === undefined ? null : idIn(reference, 'organization', 'reference');
  return {
    operation: 'manager.createAccount',
    objectIds: identityId === null ? [] : [identityId],
    input: { ...namedIn(account.name), currency, identityId },
  };
}

function accountsListed(asked: Asked): Found {
  members(asked.query, 'The query', ['q', 'search', 'pageSize'], ['pageToken']);
  if (asked.query.q !== 'search') refuse('There is no such finder');
  const { type, status } = members(asked.query.search, 'The search', ['type', 'status']);
  const right =
    sameWords(valuesIn(type, 'type'), ['BUSINESS']) &&
    sameWords(valuesIn(status, 'status'), ['ACTIVE', 'CANCELED']);
  if (!right) unasked('other accounts');
  return { operation: 'listAccounts', input: { cursor: pageIn(asked, 1000) } };
}

function accountClosed(asked: Asked): Found {
  members(asked.query, 'The query', []);
  const { patch } = members(asked.body, 'The body', ['patch']);
  const { $set } = members(patch, 'The patch', ['$set']);
  fixed(members($set, '$set', ['status']), { status: 'PENDING_DELETION' }, 'The account');
  const accountId = accountIn(asked);
  return { operation: 'manager.closeAccount', accountId, input: { accountId } };
}

const POSTER = 'DIRECT_SPONSORED_CONTENT_POSTER';

function rolesListed(asked: Asked): Found {
  const { query } = asked;
  members(query, 'The query', ['q', 'count', 'start'], ['role', 'state']);
  if (query.q !== 'roleAssignee') refuse('There is no such finder');
  const cursor = startIn(asked);
  if (query.state === 'APPROVED' && query.role === undefined) {
    return { operation: 'listIdentities', input: { cursor } };
  }
  const right = query.role === POSTER && query.state === undefined && cursor === null;
  // Which Page is meant stands nowhere in the request.
  return right ? { operation: 'manager.identityState', input: {} } : unasked('these roles');
}

/** The key of the path and the body name the same. LinkedIn answers anything else with an error. */
function keyed({ path, query, body }: Asked, names: readonly string[], more: Members): Members {
  members(query, 'The query', []);
  const key = members(path[1], 'The key', names);
  const whole = members(body, 'The body', [...names, ...Object.keys(more)]);
  fixed(whole, more, 'The body');
  for (const name of names) {
    if (key[name] !== whole[name]) refuse(`The key and the body name another ${name}`);
  }
  return key;
}

function roleRequested(asked: Asked): Found {
  const names = ['organization', 'role', 'roleAssignee'];
  const key = keyed(asked, names, { state: 'REQUESTED' });
  fixed(key, { role: POSTER }, 'The key');
  const identityId = idIn(key.organization, 'organization', 'The Page');
  return {
    operation: 'manager.requestIdentity',
    managerId: idIn(key.roleAssignee, 'person', 'The member'),
    objectIds: [identityId],
    input: { identityId },
  };
}

function pagesNamed({ query }: Asked): Found {
  const { ids } = members(query, 'The query', ['ids']);
  const pages = listIn(ids, 'ids').map((id) => numberId(id, 'A Page'));
  if (pages.length === 0) refuse('ids is empty');
  noneTwice(pages, 'ids');
  return { operation: 'pageNames', objectIds: pages, input: { ids: pages } };
}

// ---------- targets and figures ----------

/** Whether LinkedIn can search in the facet, or only give all of it (its table of finders). */
const FINDERS: Readonly<Record<string, { kind: string; search: boolean; all: boolean }>> = {
  locations: { kind: 'place', search: true, all: false },
  interests: { kind: 'interest', search: true, all: true },
  industries: { kind: 'industry', search: true, all: true },
  jobFunctions: { kind: 'job_function', search: false, all: true },
  seniorities: { kind: 'seniority', search: false, all: true },
  staffCountRanges: { kind: 'firm_size', search: false, all: true },
  // LinkedIn's table says "N/A" for both. The wire searches (its note is `confirmed: false`).
  audienceMatchingSegments: { kind: 'audience', search: true, all: false },
};

function targetsFound({ query }: Asked): Found {
  const search = query.q === 'typeahead';
  const names = ['q', 'queryVersion', 'facet', 'locale', ...(search ? ['query'] : [])];
  members(query, 'The query', names);
  if (!search && query.q !== 'adTargetingFacet') refuse('There is no such finder');
  const same = { queryVersion: 'QUERY_USES_URNS', locale: { language: 'en', country: 'US' } };
  fixed(query, same, 'The query');
  const facet = textIn(query.facet, 'facet');
  const name = facet.startsWith(FACET) ? facet.slice(FACET.length) : refuse(`${facet} is no facet`);
  const finder = Object.hasOwn(FINDERS, name) ? FINDERS[name] : undefined;
  if (finder === undefined) return unasked(`the facet ${name}`);
  if (!(search ? finder.search : finder.all))
    refuse(`${name} does not have the finder ${String(query.q)}`);
  const typed = search ? textIn(query.query, 'query') : '';
  return { operation: 'findTargets', input: { query: typed, kind: finder.kind } };
}

const PIVOTS = {
  ACCOUNT: 'account',
  CAMPAIGN_GROUP: 'campaign',
  CAMPAIGN: 'ad_group',
  CREATIVE: 'ad',
};
const FIGURES =
  'dateRange,pivotValues,costInLocalCurrency,impressions,clicks,oneClickLeads,conversionValueInLocalCurrency'.split(
    ',',
  );

function figuresRead({ query }: Asked): Found {
  members(query, 'The query', ['q', 'pivot', 'timeGranularity', 'dateRange', 'accounts', 'fields']);
  if (query.q !== 'analytics') refuse('There is no such finder');
  if (query.timeGranularity !== 'DAILY') unasked('figures that are not by day');
  // A figure left out would be read as 0.
  if (!sameWords(query.fields, FIGURES)) unasked('other figures');
  const range = members(query.dateRange, 'dateRange', ['start', 'end']);
  const [from, to] = [dayIn(range.start, 'The first day'), dayIn(range.end, 'The last day')];
  if (to < from) refuse('START_DATE_AFTER_END_DATE');
  const accounts = listIn(query.accounts, 'accounts');
  if (accounts.length !== 1) unasked('figures of several accounts, or of none');
  return {
    operation: 'readFigures',
    accountId: idIn(accounts[0], 'sponsoredAccount', 'The account'),
    // One window. How the wire came to it stands nowhere.
    input: { cursor: null, level: wordIn(query.pivot, PIVOTS, 'pivot'), from, to },
  };
}

// ---------- pictures ----------

function imageAsked({ query, body }: Asked): Found {
  if (members(query, 'The query', ['action']).action !== 'initializeUpload') {
    refuse('There is no such action');
  }
  const { initializeUploadRequest: x } = members(body, 'The body', ['initializeUploadRequest']);
  const { owner, mediaLibraryMetadata } = members(x, 'The upload', [
    'owner',
    'mediaLibraryMetadata',
  ]);
  const library = members(mediaLibraryMetadata, 'The library', ['associatedAccount', 'assetName']);
  return {
    operation: 'startImageUpload',
    accountId: idIn(library.associatedAccount, 'sponsoredAccount', 'The account'),
    objectIds: [idIn(owner, 'organization', 'The owner')],
    input: { name: textIn(library.assetName, 'assetName') },
  };
}

function imageRead({ path, query }: Asked): Found {
  members(query, 'The query', []);
  const imageId = idIn(path[1], 'image', 'The image');
  return { operation: 'imageState', objectIds: [imageId], input: { imageId } };
}

/** The image is the first segment that is no word: `sp/v2/<image>/...` in the answers of today. */
const UPLOADS =
  /^https:\/\/www\.linkedin\.com\/dms-uploads\/(?:sp\/(?:sync\/|v2\/)*)?([A-Z][A-Za-z0-9_-]+)\/[!$-;=?-Z_a-z~]+$/;

/** The address LinkedIn handed out, with the bytes and no header of the versioned API. */
function uploaded(request: WireRequest, headers: Map<string, string>): Found {
  const { url: uploadUrl, body, method } = request;
  const image =
    UPLOADS.exec(uploadUrl)?.[1] ?? refuse('The address of the upload is not one of its own');
  // `URL` resolves dots; the address must be the one that was handed out.
  if (new URL(uploadUrl).href !== uploadUrl) refuse('The address of the upload has dots');
  if (method !== 'PUT') refuse(`405, ${method}`);
  const mime = headers.get('content-type');
  if (mime !== 'image/jpeg' && mime !== 'image/png') return refuse('415, the type of the picture');
  if (headers.size !== 2) refuse('A header that the upload does not have');
  if (!(body instanceof Uint8Array) || body.length === 0) return refuse('The picture has no bytes');
  const bytes = { $base64: Buffer.from(body).toString('base64') };
  return { operation: 'uploadImage', objectIds: [image], input: { mime, bytes, uploadUrl } };
}

// ---------- lead forms and leads ----------

/** `(sponsoredAccount:<urn>)`, in an address and in a body. */
const ownerIn = (x: unknown) =>
  idIn(
    members(x, 'The owner', ['sponsoredAccount']).sponsoredAccount,
    'sponsoredAccount',
    'The account',
  );

function finderByOwner({ query }: Asked, more: readonly string[]): string {
  members(query, 'The query', ['q', 'owner', 'count', 'start', ...more]);
  if (query.q !== 'owner') refuse('There is no such finder');
  return ownerIn(query.owner);
}

const formsListed = (asked: Asked): Found => ({
  operation: 'listLeadForms',
  accountId: finderByOwner(asked, []),
  input: { cursor: startIn(asked) },
});

function leadsListed(asked: Asked): Found {
  const accountId = finderByOwner(asked, ['leadType', 'submittedAtTimeRange']);
  const { leadType, submittedAtTimeRange } = asked.query;
  fixed(members(leadType, 'leadType', ['leadType']), { leadType: 'SPONSORED' }, 'leadType');
  const range = members(submittedAtTimeRange, 'submittedAtTimeRange', ['start', 'end']);
  const numbers = {
    start: Number(numberId(range.start, 'start')),
    end: Number(numberId(range.end, 'end')),
  };
  const { start } = rangeIn(numbers, 'submittedAtTimeRange');
  return {
    operation: 'listLeads',
    accountId,
    input: { cursor: startIn(asked), from: isoOf(start) },
  };
}

/** `{ localized: { en_US: text } }`, the language the form says it is in. */
const english = (x: unknown, what: string) =>
  textIn(members(members(x, what, ['localized']).localized, what, ['en_US']).en_US, what);

/** Our names of the questions, by LinkedIn's word for what it fills in. */
const QUESTIONS: Readonly<Record<string, string>> = {
  FIRST_NAME: 'first_name',
  LAST_NAME: 'last_name',
  EMAIL: 'email',
  PHONE_NUMBER: 'phone',
  ZIP_CODE: 'postal_code',
  CITY: 'city',
};

function questionIn(x: unknown): { name: string; prompt: string } {
  const required = ['name', 'question', 'questionDetails'];
  const { name, question, questionDetails, predefinedField } = members(x, 'A question', required, [
    'predefinedField',
  ]);
  const { textQuestionDetails } = members(questionDetails, 'questionDetails', [
    'textQuestionDetails',
  ]);
  const own = predefinedField === undefined;
  const details = members(textQuestionDetails, 'The details', own ? ['maxResponseLength'] : []);
  if (own) fixed(details, { maxResponseLength: 300 }, 'The details');
  const expected = own ? 'message' : wordIn(predefinedField, QUESTIONS, 'predefinedField');
  // By this name a lead is read back: another would put an answer in the wrong place.
  if (name !== expected) unasked(`a question ${String(name)} for ${expected}`);
  return { name: expected, prompt: english(question, 'A question') };
}

function fieldsIn(x: unknown): string[] {
  const questions = listIn(x, 'The questions').map(questionIn);
  if (questions.length === 0) refuse('The form has no question');
  const texts = questions.map(({ prompt }) => prompt);
  if (new Set(texts).size < texts.length) refuse('409, two equal questions');
  const names = questions.map(({ name }) => name);
  noneTwice(names, 'The form');
  // The one field of ours that is two questions.
  const text = names.join(' ').replace('first_name last_name', 'full_name');
  return /first_name|last_name/.test(text) ? unasked('half a name') : text.split(' ');
}

function formCreated({ query, body }: Asked): Found {
  members(query, 'The query', []);
  const same = {
    state: 'PUBLISHED',
    creationLocale: { country: 'US', language: 'en' },
    hiddenFields: [],
  };
  const form = members(body, 'The form', ['owner', 'name', 'content', ...Object.keys(same)]);
  fixed(form, same, 'The form');
  const content = members(form.content, 'The content', [
    'headline',
    'description',
    'questions',
    'legalInfo',
    'postSubmissionInfo',
  ]);
  const legal = members(content.legalInfo, 'legalInfo', ['privacyPolicyUrl']);
  const after = members(content.postSubmissionInfo, 'What comes after', [
    'message',
    'callToAction',
  ]);
  english(after.message, 'The thanks');
  const names = ['callToActionLabel', 'callToActionTarget'];
  const button = members(after.callToAction, 'The button', names);
  fixed(button, { callToActionLabel: 'VISIT_COMPANY_WEBSITE' }, 'The button');
  const { landingPageUrl } = members(button.callToActionTarget, 'The target', ['landingPageUrl']);
  return {
    operation: 'createLeadForm',
    accountId: ownerIn(form.owner),
    input: {
      ...namedIn(form.name),
      headline: english(content.headline, 'The headline'),
      description: english(content.description, 'The description'),
      privacyUrl: webAddress(legal.privacyPolicyUrl, 'privacyPolicyUrl'),
      thankYouUrl: webAddress(landingPageUrl, 'landingPageUrl'),
      fields: fieldsIn(content.questions),
    },
  };
}

// ---------- conversions ----------

function rulesListed({ query }: Asked): Found {
  const { q, account } = members(query, 'The query', ['q', 'account']);
  if (q !== 'account') refuse('There is no such finder');
  const accountId = idIn(account, 'sponsoredAccount', 'The account');
  return { operation: 'listConversions', accountId, input: { cursor: null } };
}

function ruleCreated({ query, body }: Asked): Found {
  fixed(
    members(query, 'The query', ['autoAssociationType']),
    { autoAssociationType: 'ALL_CAMPAIGNS' },
    'The query',
  );
  const same = {
    conversionMethod: 'CONVERSIONS_API',
    postClickAttributionWindowSize: 90,
    viewThroughAttributionWindowSize: 30,
    attributionType: 'LAST_TOUCH_BY_CAMPAIGN',
  };
  const rule = members(body, 'The rule', ['name', 'account', 'type', ...Object.keys(same)]);
  fixed(rule, same, 'The rule');
  return {
    operation: 'createConversion',
    accountId: idIn(rule.account, 'sponsoredAccount', 'The account'),
    input: {
      name: textIn(rule.name, 'The name'),
      kind: wordIn(rule.type, { QUALIFIED_LEAD: 'qualified', PURCHASE: 'won' }, 'The type'),
    },
  };
}

function ruleTied(asked: Asked): Found {
  const { campaign, conversion } = keyed(asked, ['campaign', 'conversion'], {});
  const adGroupId = idIn(campaign, 'sponsoredCampaign', 'The campaign');
  const conversionId = idIn(conversion, 'llaPartnerConversion', 'The rule');
  return {
    operation: 'tieConversion',
    objectIds: [adGroupId, conversionId],
    input: { adGroupId, conversionId },
  };
}

const HASH = /^[0-9a-f]{64}$/;
const KNOWN_BY: Readonly<Record<string, RegExp>> = {
  SHA256_EMAIL: HASH,
  SHA256_PHONE: HASH,
  LINKEDIN_FIRST_PARTY_ADS_TRACKING_UUID: /^[A-Za-z0-9._:-]{1,100}$/,
};

function resultIn(x: unknown) {
  const required = ['conversion', 'conversionHappenedAt', 'eventId', 'user'];
  const event = members(x, 'An event', required, ['conversionValue']);
  // 422 without `userIds`, also when there is a lead.
  const { userIds, lead } = members(event.user, 'The user', ['userIds'], ['lead']);
  const known: Record<string, string> = {};
  for (const one of listIn(userIds, 'userIds')) {
    const { idType, idValue } = members(one, 'An identifier', ['idType', 'idValue']);
    const type = textIn(idType, 'idType');
    if (!Object.hasOwn(KNOWN_BY, type)) unasked(`the identifier ${type}`);
    if (typeof idValue !== 'string' || !KNOWN_BY[type]?.test(idValue)) {
      refuse(`INVALID_USER_IDENTIFICATION_FIELD_VALUE, ${type}`);
    }
    if (Object.hasOwn(known, type)) unasked(`two identifiers ${type}`);
    known[type] = String(idValue);
  }
  if (Object.keys(known).length === 0 && lead === undefined) refuse('An event of nobody');
  const worth =
    event.conversionValue === undefined ? null : moneyIn(event.conversionValue, 'conversionValue');
  const clickId = known.LINKEDIN_FIRST_PARTY_ADS_TRACKING_UUID;
  const clickIds: Record<string, string> = clickId === undefined ? {} : { li_fat_id: clickId };
  const leadId = lead === undefined ? null : idIn(lead, 'leadGenFormResponse', 'The lead');
  return {
    conversionId: idIn(event.conversion, 'llaPartnerConversion', 'The rule'),
    leadId,
    result: {
      key: textIn(event.eventId, 'eventId'),
      at: isoOf(instantIn(event.conversionHappenedAt, 'conversionHappenedAt')),
      valueMinor: worth?.minor ?? null,
      currency: worth?.currency ?? null,
      clickIds,
      platformLeadId: leadId,
      email: known.SHA256_EMAIL ?? null,
      phone: known.SHA256_PHONE ?? null,
    },
  };
}

function resultsSent({ query, body }: Asked): Found {
  members(query, 'The query', []);
  const { elements } = members(body, 'The body', ['elements']);
  const events = listIn(elements, 'The elements');
  if (events.length > 5_000) refuse('More than 5,000 events');
  const read = events.map(resultIn);
  const [rule = null, ...others] = new Set(read.map(({ conversionId }) => conversionId));
  if (others.length > 0) unasked('results for several rules');
  const leads = read.flatMap(({ leadId }) => leadId ?? []);
  return {
    operation: 'sendResults',
    objectIds: [...new Set([...(rule === null ? [] : [rule]), ...leads])],
    // Without an event no rule is named.
    input: { conversionId: rule, results: read.map(({ result }) => result) },
  };
}

// ---------- the request ----------

const BULK = 'BATCH_PARTIAL_UPDATE';

/** The routes of one kind of object below its account. */
function objectRoutes(collection: Collection): Record<string, Route> {
  const must = collection === 'creatives' ? { must: true as const } : {};
  const one = `adAccounts/*/${collection}/*`;
  return {
    [`GET adAccounts/*/${collection}`]: {
      rest: 'FINDER',
      ...must,
      hear: (asked) => listed(asked, collection),
    },
    [`GET ${one}`]: { rest: 'GET', hear: (asked) => gotOne(asked, collection) },
    [`POST ${one}`]: {
      rest: 'PARTIAL_UPDATE',
      must: true,
      hear: (asked) => changed(asked, collection),
    },
    [`DELETE ${one}`]: { rest: 'DELETE', ...must, hear: (asked) => deleted(asked, collection) },
  };
}

const ROUTES: Readonly<Record<string, Route>> = {
  ...objectRoutes('adCampaignGroups'),
  ...objectRoutes('adCampaigns'),
  ...objectRoutes('creatives'),
  'POST adAccounts/*/adCampaignGroups': { rest: 'CREATE', hear: groupCreated },
  'POST adAccounts/*/adCampaigns': { rest: 'CREATE', hear: campaignCreated },
  'POST adAccounts/*/adCampaigns?ids': { rest: BULK, must: true, hear: endsChanged },
  'POST adAccounts/*/creatives': { rest: 'ACTION', hear: creativeCreated },
  'GET adAccounts': { rest: 'FINDER', hear: accountsListed },
  'POST adAccounts': { rest: 'CREATE', hear: accountCreated },
  'GET adAccounts/*': {
    rest: 'GET',
    hear: (asked) => {
      members(asked.query, 'The query', []);
      return { operation: 'getAccount', accountId: accountIn(asked), input: {} };
    },
  },
  'POST adAccounts/*': { rest: 'PARTIAL_UPDATE', must: true, hear: accountClosed },
  'GET organizationAcls': { rest: 'FINDER', hear: rolesListed },
  'PUT organizationAcls/*': { rest: 'UPDATE', hear: roleRequested },
  'GET organizationsLookup': { rest: 'BATCH_GET', hear: pagesNamed },
  'GET adTargetingEntities': { rest: 'FINDER', hear: targetsFound },
  'GET adAnalytics': { rest: 'FINDER', hear: figuresRead },
  'POST images': { rest: 'ACTION', hear: imageAsked },
  'GET images/*': { rest: 'GET', hear: imageRead },
  'GET leadForms': { rest: 'FINDER', hear: formsListed },
  'POST leadForms': { rest: 'CREATE', hear: formCreated },
  'GET leadFormResponses': { rest: 'FINDER', hear: leadsListed },
  'GET conversions': { rest: 'FINDER', hear: rulesListed },
  'POST conversions': { rest: 'CREATE', hear: ruleCreated },
  'PUT campaignConversions/*': { rest: 'UPDATE', hear: ruleTied },
  'POST conversionEvents': { rest: 'BATCH_CREATE', must: true, hear: resultsSent },
};

/** The headers by their names in lower case. The token stands in one of them, as its placeholder. */
function headersOf({ headers, secrets, url, body }: WireRequest): Map<string, string> {
  const read = new Map(Object.entries(headers).map(([name, x]) => [name.toLowerCase(), x]));
  if (read.size !== Object.keys(headers).length) refuse('A header comes twice');
  if (read.get('authorization') !== 'Bearer {{secret:oauthAccessToken}}') refuse('401, no token');
  if (secrets.length !== 1 || secrets[0] !== 'oauthAccessToken') refuse('401, another credential');
  const text = body instanceof Uint8Array ? Buffer.from(body).toString('latin1') : (body ?? '');
  const others = [...read].filter(([name]) => name !== 'authorization').map(([, x]) => x);
  const token = /\{\{\s*secret:|\bBearer\s+[\w.~+/-]{20,}|access_?token["']?\s*[=:]/i;
  if ([url, text, ...others].some((part) => token.test(part))) {
    refuse('A token stands in the address, the body or another header');
  }
  return read;
}

function bodyOf({ body, method }: WireRequest, headers: Map<string, string>): unknown {
  const type = headers.get('content-type');
  if (method === 'GET' || method === 'DELETE') {
    return body === undefined && type === undefined ? undefined : refuse(`A ${method} with a body`);
  }
  if (type !== 'application/json') refuse('415, the body is not said to be JSON');
  try {
    const text =
      body instanceof Uint8Array ? new TextDecoder('utf-8', { fatal: true }).decode(body) : body;
    return JSON.parse(text ?? '');
  } catch {
    return refuse('The body is not JSON');
  }
}

function heardAt(request: WireRequest): Found {
  const headers = headersOf(request);
  if (!request.url.startsWith('https://api.linkedin.com/')) return uploaded(request, headers);
  const { path, query } = readAddress(request.url);
  const known =
    'authorization linkedin-version x-restli-protocol-version content-type x-restli-method';
  for (const name of headers.keys()) {
    if (!known.split(' ').includes(name)) refuse(`The header ${name}`);
  }
  if (headers.get('linkedin-version') !== '202611') refuse('VERSION_MISSING, or another version');
  if (headers.get('x-restli-protocol-version') !== '2.0.0') refuse('Another protocol of Rest.li');
  const shape = path.map((part, at) => (at % 2 === 1 ? '*' : String(part))).join('/');
  const place = `${request.method} ${shape}`;
  const bulk = `${place}?ids`;
  const name = Object.hasOwn(ROUTES, bulk) && Object.hasOwn(query, 'ids') ? bulk : place;
  const route = Object.hasOwn(ROUTES, name) ? ROUTES[name] : undefined;
  if (route === undefined) return refuse(`404 or 405, ${place}`);
  const method = headers.get('x-restli-method');
  if (method === undefined ? route.must : method !== route.rest) {
    refuse(`X-RestLi-Method is ${method ?? 'missing'} and not ${route.rest}`);
  }
  return route.hear({ path, query, body: bodyOf(request, headers) });
}

/** LinkedIn has no token of a Page, so `asPage` is always null. */
export const hear: Speaker['hear'] = (request) => ({
  accountId: null,
  managerId: null,
  objectIds: [],
  ...heardAt(request),
  asPage: null,
});
