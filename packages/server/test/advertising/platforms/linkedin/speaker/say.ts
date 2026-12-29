// LinkedIn's side of the line, for tests: a value of ours as the answer LinkedIn gives (Q41.1503,
// Q41.1504). Names and types are those of the recorded fixtures. It throws for a value LinkedIn has no
// words for; what LinkedIn's answer merely leaves out stands in `lost.json`.
import type { WireResponse } from '@erp/ads-wire-linkedin';
import { currencyDigits, isCurrency } from '@erp/money';
import type { Heard } from '../speaker-types.ts';
import {
  bareAnswer,
  dayOf,
  idIn,
  instantIn,
  isObject,
  isoOf,
  jsonAnswer,
  listIn,
  longOf,
  type Members,
  members,
  refuse,
  textIn,
  urnOf,
} from './restli.ts';

/** What a test switches on. LinkedIn's pages do not say that it does any of it, nor that it does not. */
export interface Traits {
  /** The upload is answered with 302 to another host. */
  uploadRedirect?: boolean;
  /** A refused batch does not say which entry was wrong. */
  batchNamesNothing?: boolean;
  /** A result that is sent again counts again (`counted` of the speaker). */
  repeatCountsTwice?: boolean;
  /** The currency of an account, which stands in no `Heard` and no `WireObject`. Default: USD. */
  currencyOf?: (accountId: string | null) => string;
}

interface Said {
  heard: Heard;
  input: Members;
  value: unknown;
  traits: Traits;
}

function cannot(what: string): never {
  throw new TypeError(`LinkedIn cannot say ${what}`);
}

const DAY = 86_400_000;
const flagIn = (x: unknown, what: string): boolean =>
  typeof x === 'boolean' ? x : refuse(`${what} is neither true nor false`);
/** What is there under its name, and nothing when it is null. */
const unlessNull = (name: string, x: unknown, write: (x: unknown) => unknown): Members =>
  x === null ? {} : { [name]: write(x) };

// ---------- money and time ----------

/** `18.00`: a text with the decimals of the currency. */
function decimal(minor: unknown, currency: string, what: string): string {
  if (!isCurrency(currency)) refuse(`${currency} is no currency`);
  if (!Number.isSafeInteger(minor) || Number(minor) < 0) {
    refuse(`${what} is no whole number of minor units`);
  }
  const digits = currencyDigits(currency);
  const text = String(minor).padStart(digits + 1, '0');
  return digits === 0 ? text : `${text.slice(0, -digits)}.${text.slice(-digits)}`;
}
const currencyOf = ({ heard, traits }: Said) => traits.currencyOf?.(heard.accountId) ?? 'USD';
const moneyOf = (said: Said, what: string) => (minor: unknown) => ({
  amount: decimal(minor, currencyOf(said), what),
  currencyCode: currencyOf(said),
});

/** The first instant of a day. */
function startOf(day: unknown, what: string): number {
  const ms = Date.parse(`${textIn(day, what)}T00:00:00Z`);
  return !Number.isNaN(ms) && dayOf(ms) === day ? ms : refuse(`${what} is no day`);
}
function dayRecord(day: unknown): object {
  const at = new Date(startOf(day, 'The day'));
  return { year: at.getUTCFullYear(), month: at.getUTCMonth() + 1, day: at.getUTCDate() };
}

// ---------- pages of a list ----------

/** `{ items, nextCursor }` */
function pageOf({ value }: Said): { items: unknown[]; next: string | null } {
  const { items, nextCursor } = members(value, 'The page', ['items', 'nextCursor']);
  const next = nextCursor === null ? null : textIn(nextCursor, 'nextCursor');
  return { items: listIn(items, 'items'), next };
}

/** The end of the newer lists: some say null, some leave the token out. */
const newPage = (elements: object[], next: string | null, end: object = {}) =>
  jsonAnswer(200, { elements, metadata: next === null ? end : { nextPageToken: next } });

/**
 * The older lists count rows: a page has no other name than the number of the rows before it. LinkedIn
 * has three ways to say that there is more: a link, a total, and as many rows as it gives at most.
 */
function oldPage(
  { input }: Said,
  elements: object[],
  next: string | null,
  way: { link: string } | 'total' | 'count',
): WireResponse {
  const start = Number(input.cursor ?? 0);
  const after = start + elements.length;
  if (next !== null && (elements.length === 0 || next !== `${after}`)) {
    cannot(`${next} for the next page: it begins at ${after}, after the rows of this one`);
  }
  const more = next !== null;
  const link = typeof way === 'object' && more;
  const href = link ? `/rest/${way.link}&count=${elements.length}&start=${next}` : '';
  const paging = {
    start,
    count: more && way !== 'total' ? elements.length : 100,
    links: link ? [{ type: 'application/json', rel: 'next', href }] : [],
    ...(way === 'total' ? { total: more ? after + 1 : after } : {}),
  };
  return jsonAnswer(200, { elements, paging });
}

// ---------- accounts ----------

const ACCOUNT = 'accountId managerId name currency timeZone usable payable cap'.split(' ');

function accountOf(x: unknown): object {
  const account = members(x, 'An account', ACCOUNT);
  const usable = flagIn(account.usable, 'usable');
  const payable = account.payable === null ? null : flagIn(account.payable, 'payable');
  if (payable && !usable) cannot('that a closed account can be paid from');
  const currency = textIn(account.currency, 'The currency');
  return {
    id: longOf(account.accountId, 'The account'),
    name: textIn(account.name, 'The name'),
    currency: isCurrency(currency) ? currency : refuse(`${currency} is no currency`),
    type: 'BUSINESS',
    status: usable ? 'ACTIVE' : 'CANCELED',
    servingStatuses: [
      ...(payable ? ['RUNNABLE'] : []),
      ...(usable ? [] : ['STOPPED']),
      ...(payable === false ? ['BILLING_HOLD'] : []),
    ],
    test: false,
  };
}
function accounts(said: Said): WireResponse {
  const { items, next } = pageOf(said);
  return newPage(items.map(accountOf), next);
}

// ---------- groups, LinkedIn campaigns and creatives ----------

const OBJECT =
  'kind id parentId name status review reviewReasons dailyMinor lifetimeMinor sharedBudgetId endDay finalUrl'.split(
    ' ',
  );
const WORDS: Readonly<Record<string, string>> = {
  active: 'ACTIVE',
  paused: 'PAUSED',
  removed: 'PENDING_DELETION',
};
/** 1 December 2026, for an object whose start nobody said. */
const START = 1_796_083_200_000;

interface State {
  word: string;
  schedule: { start?: number; end?: number };
}
/** LinkedIn's own word and schedule: `{ word, startAt, endAt }`. */
function ownState(x: unknown): State {
  const { word, startAt, endAt } = members(x, 'linkedin', ['word', 'startAt', 'endAt']);
  if (typeof word !== 'string' || !/^[A-Z][A-Z_]*$/.test(word)) refuse('The word is no status');
  return {
    word: String(word),
    schedule: {
      ...unlessNull('start', startAt, (at) => instantIn(at, 'startAt')),
      ...unlessNull('end', endAt, (at) => instantIn(at, 'endAt')),
    },
  };
}
function stateOf({ linkedin, status, endDay }: Members): State {
  if (linkedin !== undefined) return ownState(linkedin);
  const word = WORDS[String(status)] ?? refuse(`${String(status)} is no status`);
  if (endDay === null) return { word, schedule: { start: START } };
  // LinkedIn's end is the first instant that does not run any more.
  const last = startOf(endDay, 'endDay');
  return { word, schedule: { start: Math.min(START, last), end: last + DAY } };
}

/** `one`: read alone by its id, which gives more members than a list. */
function objectOf(said: Said, x: unknown, one: boolean): object {
  const object = members(x, 'An object', OBJECT, ['linkedin']);
  const { kind, parentId, review } = object;
  if (kind !== said.input.kind) refuse(`${String(kind)} was not asked for`);
  if (object.sharedBudgetId !== null) cannot('that a budget is shared');
  const reasons = listIn(object.reviewReasons, 'reviewReasons').map((x) => textIn(x, 'A reason'));
  const name = object.name === '' ? {} : { name: textIn(object.name, 'The name') };
  const account = urnOf('sponsoredAccount', said.heard.accountId, 'The account');
  const { word, schedule } = stateOf(object);
  if (kind === 'ad') {
    if (object.dailyMinor !== null || object.lifetimeMinor !== null || object.endDay !== null) {
      cannot('a budget or an end of a creative');
    }
    if (Object.keys(schedule).length > 0 && object.linkedin !== undefined) {
      cannot('a schedule of a creative');
    }
    const campaign = urnOf('sponsoredCampaign', parentId, 'The parent');
    const shared = {
      id: urnOf('sponsoredCreative', object.id, 'The creative'),
      ...name,
      campaign,
      intendedStatus: word,
      ...reviewOf(review, reasons),
      servingHoldReasons: [
        HOLDS[String(review)] ?? (word === 'ACTIVE' ? 'CAMPAIGN_STOPPED' : 'STOPPED'),
      ],
    };
    // Only an ad that is read alone says where it leads to.
    const page = unlessNull('landingPage', object.finalUrl, (url) => textIn(url, 'finalUrl'));
    return one
      ? { ...shared, metadata: { adFormat: 'TEXT_AD', ...page } }
      : {
          ...shared,
          account,
          isServing: false,
          content: { reference: 'urn:li:share:6778045555198214144' },
        };
  }
  if (review !== 'unknown') cannot(`a review of what is no creative: ${String(review)}`);
  if (object.finalUrl !== null) cannot('an address of what is no creative');
  if (reasons.includes('RUNNABLE')) cannot('RUNNABLE as a reason not to run');
  const shared = {
    id: longOf(object.id, 'The object'),
    ...name,
    account,
    status: word,
    runSchedule: schedule,
    servingStatuses: reasons.length > 0 ? reasons : ['RUNNABLE'],
    ...unlessNull('totalBudget', object.lifetimeMinor, moneyOf(said, 'lifetimeMinor')),
  };
  if (kind === 'campaign') {
    if (parentId !== null) cannot('a parent of a group');
    if (object.dailyMinor !== null) cannot('a daily budget of a group that shares none');
    if (object.lifetimeMinor !== null && schedule.end === undefined) {
      cannot('a total budget of a group without an end');
    }
    return one ? { ...shared, test: false, backfilled: false } : shared;
  }
  const campaign = {
    ...shared,
    campaignGroup: urnOf('sponsoredCampaignGroup', parentId, 'The parent'),
    type: 'SPONSORED_UPDATES',
    ...unlessNull('dailyBudget', object.dailyMinor, moneyOf(said, 'dailyMinor')),
  };
  if (!one) return campaign;
  return {
    ...campaign,
    associatedEntity: PAGE,
    costType: 'CPM',
    unitCost: moneyOf(said, 'unitCost')(0),
    test: false,
    version: { versionTag: '1' },
  };
}

/** Who no input and no value names: LinkedIn says it, and nobody reads it. */
const PAGE = 'urn:li:organization:2414183';
const MEMBER = 'urn:li:person:aBcD_12';

const HOLDS: Readonly<Record<string, string>> = { pending: 'UNDER_REVIEW', rejected: 'REJECTED' };
const REVIEWS: Readonly<Record<string, string>> = {
  pending: 'PENDING',
  approved: 'APPROVED',
  rejected: 'REJECTED',
};
/** Absent while nothing was reviewed. */
function reviewOf(review: unknown, reasons: readonly string[]): object {
  if (reasons.length > 0 && review !== 'rejected') cannot('reasons without a rejection');
  if (review === 'unknown') return {};
  const status = REVIEWS[String(review)] ?? cannot(`the review ${String(review)}`);
  return { review: { status, ...(reasons.length > 0 ? { rejectionReasons: reasons } : {}) } };
}

function objects(said: Said): WireResponse {
  const { items, next } = pageOf(said);
  const end = said.input.kind === 'ad' ? {} : { nextPageToken: null };
  return newPage(
    items.map((x) => objectOf(said, x, false)),
    next,
    end,
  );
}

function oneObject(said: Said): WireResponse {
  if (said.value === null) {
    // LinkedIn's errors have a code for groups and LinkedIn campaigns, and not yet for creatives.
    const code = said.input.kind === 'ad' ? {} : { code: 'NOT_FOUND' };
    return jsonAnswer(404, { message: 'Not Found', status: 404, ...code });
  }
  return jsonAnswer(200, objectOf(said, said.value, true));
}

/** The request is the one of `getObject`, so the answer is too. The value has only the state. */
function oneState(said: Said): WireResponse {
  if (said.value === null) return oneObject(said);
  const { id, ...linkedin } = members(said.value, 'The state', ['id', 'word', 'startAt', 'endAt']);
  const { kind } = said.input;
  const none = ['dailyMinor', 'lifetimeMinor', 'sharedBudgetId', 'endDay', 'finalUrl'];
  const value = {
    ...Object.fromEntries(none.map((name) => [name, null])),
    ...{ kind, id, parentId: kind === 'campaign' ? null : '610000001', name: 'Read by its state' },
    ...{ status: 'active', review: 'unknown', reviewReasons: [], linkedin },
  };
  return oneObject({ ...said, value });
}

// ---------- Pages ----------

const roleOf = (role: string, page: unknown, member: string, state: string) => ({
  role,
  organization: urnOf('organization', page, 'The Page'),
  roleAssignee: member,
  state,
});

function identities(said: Said): WireResponse {
  const { items, next } = pageOf(said);
  const rows = items.map((x) => {
    const { id, name, kind } = members(x, 'A Page', ['id', 'name', 'kind']);
    textIn(name, 'The name');
    if (kind !== 'organization') cannot(`the kind ${String(kind)}`);
    return roleOf('ADMINISTRATOR', id, MEMBER, 'APPROVED');
  });
  return oldPage(said, rows, next, { link: 'organizationAcls?q=roleAssignee&state=APPROVED' });
}

/**
 * The request names neither the Page nor the member, and the answer names both: a value that is not
 * `none` says them in `linkedin: { identityId, memberId }`.
 */
function identityState({ value }: Said): WireResponse {
  const { state, linkedin } = members(value, 'The value', ['state'], ['linkedin']);
  const words: Record<string, string> = { granted: 'APPROVED', pending: 'REQUESTED' };
  const rows = [];
  if (state !== 'none') {
    const word = words[String(state)] ?? refuse(`${String(state)} is no state`);
    const { identityId, memberId } = members(linkedin, 'linkedin', ['identityId', 'memberId']);
    const member = urnOf('person', memberId, 'The member');
    rows.push(roleOf('DIRECT_SPONSORED_CONTENT_POSTER', identityId, member, word));
  }
  return jsonAnswer(200, { elements: rows, paging: { start: 0, count: 500, links: [] } });
}

function names({ input, value }: Said): WireResponse {
  const pages = listIn(value, 'The value').map((x) => {
    const { id, name } = members(x, 'A Page', ['id', 'name']);
    return [String(id), textIn(name, 'The name')] as const;
  });
  const missing = listIn(input.ids, 'ids')
    .map(String)
    .filter((id) => !pages.some(([one]) => one === id));
  const results = pages.map(([id, name]) => [
    id,
    {
      vanityName: `page-${id}`,
      localizedName: name,
      name: {
        localized: { en_US: name },
        preferredLocale: { country: 'US', language: 'en' },
      },
      primaryOrganizationType: 'NONE',
      locations: [],
      id: longOf(id, 'The Page'),
    },
  ]);
  const inactive = (id: string) => ({ message: `Organization ${id} is inactive`, status: 404 });
  return jsonAnswer(200, {
    results: Object.fromEntries(results),
    statuses: Object.fromEntries([
      ...pages.map(([id]) => [id, 200]),
      ...missing.map((id) => [id, 404]),
    ]),
    errors: Object.fromEntries(missing.map((id) => [id, inactive(id)])),
  });
}

// ---------- targets and figures ----------

const FACETS: Readonly<Record<string, string>> = {
  place: 'locations',
  interest: 'interests',
  industry: 'industries',
  job_function: 'jobFunctions',
  seniority: 'seniorities',
  firm_size: 'staffCountRanges',
  audience: 'audienceMatchingSegments',
};

function targets({ input, value }: Said): WireResponse {
  const facet = FACETS[String(input.kind)] ?? refuse('There is no such facet');
  const elements = listIn(value, 'The value').map((x) => {
    const { id, label } = members(x, 'A target', ['id', 'label']);
    const urn = textIn(id, 'The id');
    if (!/^urn:li:[A-Za-z]+:./.test(urn)) refuse(`${urn} is no URN`);
    return { urn, facetUrn: `urn:li:adTargetingFacet:${facet}`, name: textIn(label, 'The label') };
  });
  // The samples of a whole facet have a `paging`, the sample of a search has none.
  const whole = input.query === '';
  const paging = { count: 2_147_483_647, start: 0, links: [] };
  return jsonAnswer(200, { elements, ...(whole ? { paging } : {}) });
}

const PIVOTS = {
  account: 'sponsoredAccount',
  campaign: 'sponsoredCampaignGroup',
  ad_group: 'sponsoredCampaign',
  ad: 'sponsoredCreative',
} as const;
/** LinkedIn gives no more, and does not say that rows are missing. */
const MOST_ROWS = 15_000;

function countIn(x: unknown, what: string): number {
  return Number.isSafeInteger(x) && Number(x) >= 0 ? Number(x) : refuse(`${what} is no count`);
}
function figures(said: Said): WireResponse {
  const names = 'day level id spendMinor impressions clicks leads valueMinor'.split(' ');
  const currency = currencyOf(said);
  const level = String(said.input.level) as keyof typeof PIVOTS;
  const elements = pageOf(said).items.map((x) => {
    const row = members(x, 'A figure', names);
    if (row.level !== level) refuse(`${String(row.level)} was not asked for`);
    const day = dayRecord(row.day);
    return {
      pivotValues: [urnOf(PIVOTS[level], row.id, 'The object')],
      dateRange: { start: day, end: day },
      costInLocalCurrency: decimal(row.spendMinor, currency, 'spendMinor'),
      impressions: countIn(row.impressions, 'impressions'),
      clicks: countIn(row.clicks, 'clicks'),
      oneClickLeads: countIn(row.leads, 'leads'),
      conversionValueInLocalCurrency: decimal(row.valueMinor, currency, 'valueMinor'),
    };
  });
  const paging = { count: 10, links: [], start: 0 };
  return jsonAnswer(200, { elements: elements.slice(0, MOST_ROWS), paging });
}

// ---------- lead forms and leads ----------

const english = (text: string) => ({ localized: { en_US: text } });
const ownerOf = ({ heard }: Said) => ({
  sponsoredAccount: urnOf('sponsoredAccount', heard.accountId, 'The account'),
});
/** 20 December 2026, for what LinkedIn dates and nobody reads. */
const MADE = 1_797_760_800_000;
const QUESTION = {
  questionId: 10548,
  name: 'firstName',
  question: english('First Name'),
  predefinedField: 'FIRST_NAME',
  responseRequired: true,
  responseEditable: true,
  questionDetails: { textQuestionDetails: { maxResponseLength: 300 } },
};
const FORM = {
  hiddenFields: [],
  versionId: 1,
  creationLocale: { country: 'US', language: 'en' },
  created: MADE,
  lastModified: MADE,
  content: {
    questions: [QUESTION],
    headline: english('Get a free quote'),
    legalInfo: {
      consents: [],
      legalInfoId: 5604,
      privacyPolicyUrl: 'https://example.com/privacy',
    },
  },
};

function forms(said: Said): WireResponse {
  const { items, next } = pageOf(said);
  const elements = items.map((x) => {
    const { id, name, active } = members(x, 'A form', ['id', 'name', 'active']);
    return {
      ...FORM,
      owner: ownerOf(said),
      id: longOf(id, 'The form'),
      name: textIn(name, 'The name'),
      state: flagIn(active, 'active') ? 'PUBLISHED' : 'ARCHIVED',
    };
  });
  return oldPage(said, elements, next, 'count');
}

/** The names our own forms give their questions. */
const NAMES = 'first_name last_name email phone postal_code city message'.split(' ');

/** The answers of a lead. One question of ours for the name is two at LinkedIn. */
function answersOf(fields: unknown): object[] {
  const said = listIn(fields, 'fields').flatMap((x): [name: string, answer: string][] => {
    const { name, value } = members(x, 'A field', ['name', 'value']);
    if (typeof value !== 'string') return refuse('An answer is no text');
    if (name !== 'full_name') return [[String(name), value]];
    const cut = value.indexOf(' ', 1);
    if (cut < 0) return [['first_name', value]];
    return [
      ['first_name', value.slice(0, cut)],
      ['last_name', value.slice(cut + 1)],
    ];
  });
  return said.map(([name, answer], at) => {
    const own = /^question_([1-9][0-9]*)$/.exec(name)?.[1];
    if (own === undefined && !NAMES.includes(name)) cannot(`the question ${name}`);
    return {
      questionId: own === undefined ? 10_548 + at : longOf(own, 'The question'),
      answerDetails: { textQuestionAnswer: { answer } },
      ...(own === undefined ? { name } : {}),
    };
  });
}

function leads(said: Said): WireResponse {
  const { items, next } = pageOf(said);
  const names = 'id formId at campaignId adGroupId adId fields clickId test'.split(' ');
  const elements = items.map((x) => {
    const lead = members(x, 'A lead', names);
    const id = textIn(lead.id, 'The lead');
    idIn(`urn:li:leadGenFormResponse:${id}`, 'leadGenFormResponse', 'The lead');
    longOf(lead.formId, 'The form');
    const at = Date.parse(textIn(lead.at, 'at'));
    if (Number.isNaN(at) || isoOf(at) !== lead.at) refuse('at is no instant');
    return {
      owner: ownerOf(said),
      versionedLeadGenFormUrn: `urn:li:versionedLeadGenForm:(urn:li:leadGenForm:${String(lead.formId)},1)`,
      testLead: flagIn(lead.test, 'test'),
      leadType: 'SPONSORED',
      id,
      submittedAt: at,
      formResponse: {
        answers: answersOf(lead.fields),
        consentResponses: [{ accepted: true, consentId: 4 }],
      },
      submitter: MEMBER,
      ...unlessNull('leadMetadata', lead.adGroupId, (one) => ({
        sponsoredLeadMetadata: { campaign: urnOf('sponsoredCampaign', one, 'adGroupId') },
      })),
      ...unlessNull('associatedEntity', lead.adId, (one) => ({
        associatedCreative: urnOf('sponsoredCreative', one, 'adId'),
      })),
    };
  });
  return oldPage(said, elements, next, 'total');
}

// ---------- conversions and results ----------

function rules(said: Said): WireResponse {
  const { items, next } = pageOf(said);
  if (next !== null) cannot('a next page of the conversion rules');
  const elements = items.map((x) => {
    const { id, name } = members(x, 'A rule', ['id', 'name']);
    return {
      postClickAttributionWindowSize: 90,
      viewThroughAttributionWindowSize: 30,
      created: MADE,
      type: 'QUALIFIED_LEAD',
      enabled: true,
      name: textIn(name, 'The name'),
      lastModified: MADE,
      id: longOf(id, 'The rule'),
      attributionType: 'LAST_TOUCH_BY_CAMPAIGN',
      conversionMethod: 'CONVERSIONS_API',
      ownershipType: 'OWNED',
      account: ownerOf(said).sponsoredAccount,
    };
  });
  return jsonAnswer(200, { elements });
}

const ERROR = 'class code message retryAfterMs field outcome'.split(' ');

/**
 * All arrive (201), or one refusal is the refusal of all (400). The value has an entry for each result
 * that was heard; beside a refused one, the others say `batch_rejected`: nothing of them arrived.
 */
function results({ input, value, traits }: Said): WireResponse {
  const entries = listIn(value, 'The value').map((x) => members(x, 'An entry', ['key', 'error']));
  const heard = listIn(input.results, 'The results').map((x) => (isObject(x) ? x.key : null));
  if (JSON.stringify(entries.map(({ key }) => key)) !== JSON.stringify(heard)) {
    refuse('The entries are not those of the results that were sent');
  }
  if (entries.every(({ error }) => error === null)) return bareAnswer(201);
  const named = entries.flatMap(({ error }, batchIndex) => {
    if (error === null) cannot('that one result of a refused batch arrived');
    const refusal = members(error, 'The error', ERROR);
    if (refusal.code === 'batch_rejected') return [];
    if (refusal.class !== 'invalid') cannot(`the class ${String(refusal.class)} of one result`);
    const field = refusal.field === null ? '' : `field=${String(refusal.field)}, `;
    const what = `type=${textIn(refusal.code, 'The code')}, message=${String(refusal.message)}`;
    return [`{${field}batchIndex=${batchIndex}, ${what}}`];
  });
  if (named.length === 0) refuse('No result is the one that was refused');
  const why = traits.batchNamesNothing ? '.' : ` because [${named.join(', ')}]`;
  return jsonAnswer(400, { status: 400, message: `Validation failed${why}` });
}

// ---------- pictures ----------

function imageStarted({ value }: Said): WireResponse {
  const { id, uploadUrl } = members(value, 'The value', ['id', 'uploadUrl']);
  return jsonAnswer(200, {
    value: {
      uploadUrlExpiresAt: 1_797_847_200_000,
      uploadUrl: textIn(uploadUrl, 'uploadUrl'),
      image: urnOf('image', id, 'The image'),
    },
  });
}

function imageRead({ value }: Said): WireResponse {
  const { id, state } = members(value, 'The value', ['id', 'state']);
  const words: Record<string, string> = {
    waiting: 'PROCESSING',
    ready: 'AVAILABLE',
    failed: 'PROCESSING_FAILED',
  };
  return jsonAnswer(200, {
    owner: PAGE,
    id: urnOf('image', id, 'The image'),
    status: words[String(state)] ?? refuse(`${String(state)} is no state`),
    downloadUrl: 'https://media.example.invalid/a',
    downloadUrlExpiresAt: MADE,
  });
}

// ---------- answers that say only that it was done ----------

const DONE = 204;

/** The answer names no object, so an id that is not the one of the request would be lost unseen. */
function sameId({ heard, value }: Said): void {
  const { id } = members(value, 'The value', ['id']);
  if (id !== heard.objectIds[0]) cannot(`${String(id)}: the answer names no object`);
}
function changed(said: Said): WireResponse {
  sameId(said);
  return bareAnswer(DONE);
}
function agreed({ value }: Said): WireResponse {
  if (members(value, 'The value', ['ok']).ok !== true) refuse('ok is not true');
  return bareAnswer(DONE);
}
function uploaded(said: Said): WireResponse {
  sameId(said);
  if (said.traits.uploadRedirect) {
    return bareAnswer(302, { location: 'https://upload.example.net/take' });
  }
  return bareAnswer(201, { 'content-length': '0' });
}
/** The id of the value is the group, which stands neither in the request nor in the answer. */
function endsMoved({ input, value }: Said): WireResponse {
  longOf(members(value, 'The value', ['id']).id, 'The group');
  const ids = listIn(input.adGroupIds, 'adGroupIds').map(String);
  if (ids.length === 1) return bareAnswer(DONE);
  const moved = Object.fromEntries(ids.map((id) => [id, { status: DONE }]));
  return jsonAnswer(200, { results: moved, errors: {} });
}

/** The id in `x-restli-id`; a creative's is a whole URN. */
const created =
  (name = 'id', write: (id: unknown) => string = (id) => String(id)) =>
  ({ value }: Said) => {
    const id = members(value, 'The value', [name])[name];
    longOf(id, 'The new id');
    return bareAnswer(201, { 'x-restli-id': write(id) });
  };
function ruleMade(said: Said): WireResponse {
  const { headers } = created()(said);
  const body = { id: longOf(headers['x-restli-id'], 'The rule') };
  // The one answer with a body whose form is not said.
  return { ...jsonAnswer(201, body), headers };
}

// ---------- the answer ----------

const SAYINGS: Readonly<Record<string, (said: Said) => WireResponse>> = {
  listAccounts: accounts,
  'manager.findAccounts': accounts,
  getAccount: ({ value }) => jsonAnswer(200, accountOf(value)),
  listIdentities: identities,
  listObjects: objects,
  findByMarker: objects,
  getObject: oneObject,
  readState: oneState,
  findTargets: targets,
  readFigures: figures,
  createCampaign: created(),
  createAdGroup: created(),
  createAd: created('id', (id) => urnOf('sponsoredCreative', id, 'The new creative')),
  createLeadForm: created(),
  createConversion: ruleMade,
  'manager.createAccount': created('accountId'),
  setStatus: changed,
  setBudget: changed,
  setBid: changed,
  setRun: changed,
  setGroupTotal: changed,
  deleteDraft: changed,
  tieConversion: changed,
  setEndDay: endsMoved,
  startImageUpload: imageStarted,
  uploadImage: uploaded,
  imageState: imageRead,
  listLeadForms: forms,
  listLeads: leads,
  listConversions: rules,
  sendResults: results,
  pageNames: names,
  'manager.requestIdentity': agreed,
  'manager.closeAccount': agreed,
  'manager.identityState': identityState,
};

/** LinkedIn's answer with this value. A value it has no words for throws, with the operation's name. */
export function sayValue(heard: Heard, value: unknown, traits: Traits): WireResponse {
  const { operation, input } = heard;
  const say = Object.hasOwn(SAYINGS, operation) ? SAYINGS[operation] : undefined;
  if (!say || !isObject(input)) throw new TypeError(`LinkedIn does not know ${operation}`);
  try {
    return say({ heard, input, value, traits });
  } catch (error) {
    if (!(error instanceof TypeError)) throw error;
    throw new TypeError(`No answer to ${operation}. ${error.message}`, { cause: error });
  }
}
