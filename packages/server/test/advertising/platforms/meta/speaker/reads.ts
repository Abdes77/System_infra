// The seven reads of accounts and objects. Written from docs/research/advertising-wire-meta.md, sections
// `listAccounts` to `findTargets`.
//
// `Heard` has no place for the members a request asks for (`fields`), nor for the states a list is
// narrowed to. Meta answers only those, so a request that asks for other ones than this speaker answers
// is refused: a member that was not asked for would never come back.
import type { WireAccount, WireIdentity, WireObject } from '@erp/ads-wire-meta';
import { amount, cannotSay, jsonAnswer, lastSecond, pageAnswer } from './answer.ts';
import { errorAnswer } from './errors.ts';
import type { Look, Money, Sayer, Understood } from './look.ts';
import {
  accountOf,
  idOf,
  isId,
  listOf,
  members,
  type Parts,
  refuse,
  sameNames,
} from './request.ts';
import type { Heard, Json } from './types.ts';

const words = (text: string) => text.split(' ');

export const ACCOUNT_FIELDS = words(
  'account_id name currency timezone_name account_status business funding_source spend_cap amount_spent user_tasks',
);
const PAGE_FIELDS = words('id name tasks');

type Kind = 'campaign' | 'ad_group' | 'ad';
const KINDS: Readonly<Record<Kind, { edge: string; fields: readonly string[] }>> = {
  campaign: {
    edge: 'campaigns',
    fields: words(
      'id name status effective_status daily_budget lifetime_budget stop_time issues_info',
    ),
  },
  ad_group: {
    edge: 'adsets',
    fields: words(
      'id name campaign_id status effective_status daily_budget lifetime_budget end_time issues_info',
    ),
  },
  ad: {
    edge: 'ads',
    fields: words(
      'id name adset_id status effective_status ad_review_feedback issues_info creative{object_story_spec}',
    ),
  },
};
const kinds = Object.keys(KINDS) as Kind[];

/** Every state but `DELETED`, which Meta refuses in this filter. */
const STATES = words(
  'ACTIVE PAUSED PENDING_REVIEW DISAPPROVED PREAPPROVED PENDING_BILLING_INFO CAMPAIGN_PAUSED ADSET_PAUSED IN_PROCESS WITH_ISSUES ARCHIVED',
);

// Hearing

export const fieldsOf = ({ query }: Parts) => (query.get('fields') ?? '').split(',');

export function checkFields(parts: Parts, wanted: readonly string[]): void {
  if (!sameNames(fieldsOf(parts), wanted)) {
    refuse(`fields is "${query(parts, 'fields')}" and not "${wanted.join()}"`);
  }
}
const query = (parts: Parts, name: string): string => parts.query.get(name) ?? '';

/** `limit` and `after`; how many are asked for is not heard, because `Heard` has no place for it. */
export function cursorOf(parts: Parts, required: string[], optional: string[] = []): string | null {
  members(parts.query.keys(), { required, optional: ['limit', 'after', ...optional] });
  checkLimit(parts);
  return parts.query.get('after') ?? null;
}
function checkLimit({ query }: Parts): void {
  if (!/^[1-9]\d{0,4}$/.test(query.get('limit') ?? '1')) refuse('limit is no whole number');
}

export const understood = (operation: string, input: Json, more: Partial<Understood> = {}) => ({
  operation,
  accountId: null,
  managerId: null,
  objectIds: [],
  input,
  ...more,
});

function hearList(parts: Parts, on: string, kind: Kind, look: Look): Understood {
  const accountId = accountOf(on);
  const parentId = accountId === null ? idOf(on) : null;
  if (parentId !== null && kind === 'campaign') refuse('no object has campaigns below it');
  const cursor = cursorOf(parts, ['fields'], ['effective_status']);
  checkFields(parts, KINDS[kind].fields);
  const states = parts.query.get('effective_status');
  if (states !== undefined && !sameNames(listOf('effective_status', states), STATES)) {
    refuse('effective_status is not every state but DELETED');
  }
  return understood(
    states === undefined ? 'listObjects' : 'findByMarker',
    { kind, parentId, cursor },
    {
      accountId: accountId ?? look.owner(on)?.accountId ?? null,
      objectIds: parentId === null ? [] : [parentId],
    },
  );
}

function hearSearch(parts: Parts): Understood {
  const type = query(parts, 'type');
  const places = type === 'adgeolocation';
  if (!places && type !== 'adinterest') refuse(`a search with the type "${type}"`);
  const required = ['type', 'q', ...(places ? ['location_types'] : [])];
  members(parts.query.keys(), {
    required,
    optional: ['limit', ...(places ? ['country_code'] : [])],
  });
  checkLimit(parts);
  if (places) {
    const types = listOf('location_types', query(parts, 'location_types'));
    if (!sameNames(types, words('country region city zip'))) refuse('location_types');
  }
  const country = parts.query.get('country_code') ?? null;
  if (country !== null && !/^[A-Z]{2}$/.test(country)) refuse('country_code is no two letters');
  const kind = places ? 'place' : 'interest';
  return understood('findTargets', { query: query(parts, 'q'), kind, country });
}

export function hearRead(parts: Parts, look: Look): Understood | null {
  const [on = '', edge, ...more] = parts.path;
  if (parts.method !== 'GET' || more.length > 0) return null;
  const heard = hearGet(parts, on, edge, look);
  if (heard) members(parts.headers.keys(), {});
  return heard;
}

function hearGet(parts: Parts, on: string, edge: string | undefined, look: Look) {
  if (on === 'me' && edge === 'adaccounts') {
    const cursor = cursorOf(parts, ['fields']);
    checkFields(parts, ACCOUNT_FIELDS);
    return understood('listAccounts', { cursor });
  }
  if (on === 'me' && edge === 'accounts') {
    const cursor = cursorOf(parts, ['fields']);
    checkFields(parts, PAGE_FIELDS);
    return understood('listIdentities', { cursor });
  }
  if (on === 'search' && edge === undefined) return hearSearch(parts);
  if (edge !== undefined) {
    const kind = kinds.find((one) => KINDS[one].edge === edge);
    return kind ? hearList(parts, on, kind, look) : null;
  }
  // Read by its id alone: only the members asked for tell what it is taken for.
  const accountId = accountOf(on);
  if (accountId !== null) {
    if (!sameNames(fieldsOf(parts), ACCOUNT_FIELDS)) return null;
    members(parts.query.keys(), { required: ['fields'] });
    return understood('getAccount', {}, { accountId });
  }
  const kind = kinds.find((one) => sameNames(fieldsOf(parts), KINDS[one].fields));
  if (!kind) return null;
  members(parts.query.keys(), { required: ['fields'] });
  const id = idOf(on);
  const owner = look.owner(id)?.accountId ?? null;
  return understood('getObject', { kind, id }, { accountId: owner, objectIds: [id] });
}

// Saying

interface PageOf<T> {
  items: readonly T[];
  nextCursor: string | null;
}
/** A value of an operation, which `Speaker` knows as JSON only. */
const typed = <T>(value: Json) => value as unknown as T;

export function accountSaid(account: WireAccount, look: Look): Json {
  const { accountId, managerId, name, currency, timeZone, usable, payable, cap } = account;
  if (!isId(accountId)) cannotSay(`the account ${accountId}`);
  const money = look.account(accountId);
  if (cap && !money) cannotSay(`the limit of the account ${accountId}, which nobody knows`);
  const said = (minor: number) => (money ? amount(minor, { ...money, currency }) : '0');
  // 1 ACTIVE, 2 DISABLED, 3 UNSETTLED. A disabled account names no payment method.
  const disabled = !usable && payable === null;
  return {
    id: `act_${accountId}`,
    account_id: accountId,
    name,
    currency,
    timezone_name: timeZone,
    account_status: disabled ? 2 : payable === false ? 3 : 1,
    ...(managerId === null ? {} : { business: { id: managerId, name: `Business ${managerId}` } }),
    ...(payable === null ? {} : { funding_source: `99${accountId}` }),
    spend_cap: cap ? said(cap.amountMinor) : '0',
    // `WireAccount` says what is spent only together with a cap.
    amount_spent: cap ? said(cap.spentMinor) : '0',
    // In order, but not ours to change.
    ...(usable || disabled ? {} : { user_tasks: ['ANALYZE'] }),
  };
}

function pageSaid({ id, name, kind }: WireIdentity): Json {
  if (kind !== 'page' || !isId(id)) cannotSay(`the ${kind} ${id} among the Pages`);
  return { id, name, tasks: ['ADVERTISE', 'ANALYZE'] };
}

/** `effective_status`: an object takes over the state of what stands above it, then of its own review. */
function stateSaid({ kind, status, review }: WireObject): string {
  if (review === 'limited') return 'WITH_ISSUES';
  if (review === 'pending') return kind === 'ad' ? 'PENDING_REVIEW' : 'IN_PROCESS';
  if (review === 'rejected') {
    return kind === 'ad' ? 'DISAPPROVED' : cannotSay(`a ${kind} rejected in review`);
  }
  if (review === 'approved') return status === 'active' ? 'ACTIVE' : 'PAUSED';
  // Nothing about the review can be told. The last one is on Meta's page of states, in no enum.
  if (kind === 'ad') return 'ADSET_PAUSED';
  return kind === 'ad_group' ? 'CAMPAIGN_PAUSED' : 'PENDING_PROCESS';
}

function reasonsSaid({ kind, review, reviewReasons }: WireObject): Json {
  if (reviewReasons.length === 0) return {};
  if (review === 'rejected') {
    const global = reviewReasons.map((reason) => {
      const [, name = reason, text = reason] = /^(.+?): (.+)$/s.exec(reason) ?? [];
      return [name, text];
    });
    return { ad_review_feedback: { global: Object.fromEntries(global) } };
  }
  const own = { campaign: 'CAMPAIGN', ad_group: 'AD_SET', ad: 'AD', keyword: '' }[kind];
  const issues = reviewReasons.map((reason) => {
    const [, level = own, summary = reason, text = reason] =
      /^([A-Z_]+): (.+?): (.+)$/s.exec(reason) ?? [];
    return {
      error_code: 1815869,
      error_message: text,
      error_summary: summary,
      error_type: 'HARD_ERROR',
      level,
    };
  });
  return { issues_info: issues };
}

/** `removed`: how the state of an object that is gone reads here. */
function objectSaid(
  one: WireObject,
  heard: Heard,
  look: Look,
  removed: 'ARCHIVED' | 'DELETED',
): Json {
  const { kind, id, parentId, name, status, dailyMinor, lifetimeMinor, endDay, finalUrl } = one;
  const asked = (heard.input as { kind: string }).kind;
  if (kind !== asked || !isId(id)) cannotSay(`the ${kind} ${id} where a ${asked} is asked for`);
  if (one.sharedBudgetId !== null) cannotSay('a budget that several campaigns share');
  if (kind === 'ad' ? (dailyMinor ?? lifetimeMinor ?? endDay) !== null : finalUrl !== null) {
    cannotSay(`a budget, an end or a link of the ${kind} ${id}`);
  }
  if ((parentId === null) !== (kind === 'campaign')) cannotSay(`the parent of the ${kind} ${id}`);
  const known = heard.accountId === null ? null : look.account(heard.accountId);
  const money = (): Money =>
    known ?? look.owner(id) ?? cannotSay(`an amount or a day of ${id}, whose account nobody knows`);
  const own = { active: 'ACTIVE', paused: 'PAUSED', removed }[status];
  const state = status === 'removed' ? own : stateSaid(one);
  const said: Record<string, Json> = { id, name, status: own, effective_status: state };
  if (kind === 'ad_group') said.campaign_id = parentId;
  if (kind === 'ad') said.adset_id = parentId;
  if (dailyMinor !== null) said.daily_budget = amount(dailyMinor, money());
  if (lifetimeMinor !== null) said.lifetime_budget = amount(lifetimeMinor, money());
  if (endDay !== null) {
    said[kind === 'campaign' ? 'stop_time' : 'end_time'] = lastSecond(endDay, money().timeZone);
  }
  Object.assign(said, reasonsSaid(one), kind === 'ad' ? creativeSaid(one, heard, look) : {});
  return said;
}

/** An ad without a link of its own has a creative without its text in a list; read alone, the recorded
 *  answer of such an ad has no creative at all. Both forms are Meta's, so both are said. */
function creativeSaid({ id, finalUrl }: WireObject, heard: Heard, look: Look) {
  if (finalUrl === null) {
    return heard.operation === 'getObject' ? {} : { creative: { id: `7${id}` } };
  }
  const page = look.pageOf(id);
  const data: Json = look.isVideo?.(id)
    ? { video_data: { call_to_action: { type: 'LEARN_MORE', value: { link: finalUrl } } } }
    : { link_data: { link: finalUrl } };
  const object_story_spec = page === null ? data : { page_id: page, ...data };
  return { creative: { id: `7${id}`, object_story_spec } };
}

const sayList: Sayer = (heard, value, look) => {
  const { items, nextCursor } = typed<PageOf<WireObject>>(value);
  const { kind, parentId } = heard.input as { kind: Kind; parentId: string | null };
  const marked = heard.operation === 'findByMarker';
  // Without a filter of states Meta leaves out what is archived or deleted.
  const shown = marked ? items : items.filter(({ status }) => status !== 'removed');
  return pageAnswer(
    `${parentId ?? `act_${heard.accountId}`}/${KINDS[kind].edge}`,
    shown.map((one) => objectSaid(one, heard, look, 'ARCHIVED')),
    nextCursor,
  );
};

/** A country from its label; a region and a city also name what they lie in, the last part first. */
function targetSaid({ id, label }: { id: string; label: string }, kind: string): Json {
  if (kind !== 'place') {
    if (!isId(id)) cannotSay(`the interest ${id}`);
    return { id, name: label, path: ['Interests', label] };
  }
  const switches = { supports_region: true, supports_city: true };
  const [, type = '', country = '', rest] =
    /^(country|region|city|zip):([A-Z]{2})(?::([\w -]+))?$/.exec(id) ?? [];
  if (type === '' || (type === 'country') !== (rest === undefined)) cannotSay(`the place ${id}`);
  if (type === 'country') return { key: country, name: label, type, ...switches };
  const parts = label.split(', ');
  const country_name = parts.length > 1 ? parts.pop() : undefined;
  const region = type !== 'region' && parts.length > 1 ? parts.pop() : undefined;
  return {
    // The key of a zip holds its country already.
    key: type === 'zip' ? `${country}:${rest}` : (rest ?? ''),
    name: parts.join(', '),
    type,
    country_code: country,
    ...(country_name ? { country_name } : {}),
    // A bare number on Meta's page. This one is made up: no value of ours holds it.
    ...(region ? { region, region_id: 3000 + region.length } : {}),
    ...switches,
  };
}

export const readAnswers: Readonly<Record<string, Sayer>> = {
  listAccounts(_heard, value, look) {
    const { items, nextCursor } = typed<PageOf<WireAccount>>(value);
    const data = items.map((one) => accountSaid(one, look));
    return pageAnswer('me/adaccounts', data, nextCursor);
  },
  getAccount(heard, value, look) {
    const account = typed<WireAccount>(value);
    if (account.accountId !== heard.accountId) cannotSay('another account than the one asked for');
    return jsonAnswer(accountSaid(account, look));
  },
  listIdentities(_heard, value) {
    const { items, nextCursor } = typed<PageOf<WireIdentity>>(value);
    return pageAnswer('me/accounts', items.map(pageSaid), nextCursor);
  },
  listObjects: sayList,
  findByMarker: sayList,
  getObject(heard, value, look) {
    const [asked = null] = heard.objectIds;
    const one = typed<WireObject | null>(value);
    if (one === null) return errorAnswer('803', heard);
    if (one.id !== asked) cannotSay('another object than the one asked for');
    return jsonAnswer(objectSaid(one, heard, look, 'DELETED'));
  },
  findTargets(heard, value) {
    const { kind } = heard.input as { kind: string };
    const found = typed<{ id: string; label: string }[]>(value);
    return jsonAnswer({ data: found.map((one) => targetSaid(one, kind)) });
  },
};
