// Lead forms of a Page and the leads people send with them. Written from
// docs/research/advertising-wire-meta.md, sections `listLeadForms`, `listLeads`, `getLead`,
// `createLeadForm` and `subscribeLeads`, and from the four pages of Meta about the apps of a Page, opened on
// 25 December 2026: the reference of `/{page}/subscribed_apps` and the guides on webhooks for Pages, for
// Messenger and for Instagram. Whose token a request carries is judged by `refusalOf`.
import type { MetaPageFields, WireLead, WireLeadForm } from '@erp/ads-wire-meta';
import { cannotSay, jsonAnswer, onePage, pageAnswer } from './answer.ts';
import { made } from './creates.ts';
import { errorAnswer } from './errors.ts';
import type { Look, Sayer, Understood } from './look.ts';
import { checkFields, cursorOf, fieldsOf, understood } from './reads.ts';
import {
  entriesOf,
  idOf,
  meaningOf,
  members,
  objectOf,
  type Parts,
  refuse,
  sameNames,
  textOf,
} from './request.ts';
import type { Json } from './types.ts';

const LEAD_FIELDS =
  'id created_time ad_id adset_id campaign_id form_id field_data is_organic'.split(' ');
/** What people read at the open question; by it the question is told. */
const OPEN_LABEL = 'Message';
const QUESTIONS = {
  FULL_NAME: 'full_name',
  EMAIL: 'email',
  PHONE: 'phone',
  POST_CODE: 'postal_code',
  ZIP: 'postal_code',
  CITY: 'city',
  CUSTOM: 'message',
} as const;

function questionHeard(entry: Json): string {
  const custom = (entry as { type?: Json } | null)?.type === 'CUSTOM';
  const question = objectOf('a question', entry, {
    required: ['type', 'key', ...(custom ? ['label'] : [])],
  });
  const field = meaningOf('the type of a question', question.type, QUESTIONS);
  if (custom && question.label !== OPEN_LABEL) refuse(`the question "${question.label}"`);
  if (question.key !== field) refuse(`the key ${question.key} of the question for ${field}`);
  return field;
}

function addressOf(name: string, value: Json | undefined): string {
  const address = textOf(name, value);
  return /^https:\/\/[^\s/]+[^\s]*$/.test(address) ? address : refuse(`${name} is ${address}`);
}

function formHeard(body: Readonly<Record<string, Json>>): Json {
  members(Object.keys(body), {
    required: ['name', 'questions', 'privacy_policy', 'context_card', 'thank_you_page'],
  });
  const name = textOf('name', body.name);
  const [, marker] = / \[(\w+)\]$/.exec(name) ?? [];
  if (marker === undefined) refuse(`the name "${name}" does not end with a marker`);
  const fields = entriesOf('questions', body.questions).map(questionHeard);
  if (new Set(fields).size !== fields.length) refuse('a question is asked twice');
  const privacy = objectOf('privacy_policy', body.privacy_policy, { required: ['url'] });
  const card = objectOf('context_card', body.context_card, {
    required: ['title', 'style', 'content'],
  });
  if (card.style !== 'PARAGRAPH_STYLE') refuse(`the style ${card.style}`);
  const [description, ...more] = entriesOf('content', card.content);
  if (more.length > 0) refuse('several paragraphs');
  const thanks = objectOf('thank_you_page', body.thank_you_page, {
    required: ['title', 'button_type', 'website_url'],
  });
  if (thanks.button_type !== 'VIEW_WEBSITE') refuse(`the button ${thanks.button_type}`);
  const headline = textOf('title', card.title);
  if (thanks.title !== headline) refuse('the last page has another title than the first');
  return {
    name,
    marker: marker as string,
    headline,
    description: textOf('content', description),
    privacyUrl: addressOf('url', privacy.url),
    thankYouUrl: addressOf('website_url', thanks.website_url),
    fields,
  };
}

function hearPost(parts: Parts): Understood | null {
  const [on = '', edge, ...more] = parts.path;
  const { body, query } = parts;
  if (more.length > 0 || body === null) return null;
  if (edge !== 'leadgen_forms' && edge !== 'subscribed_apps') return null;
  members(query.keys(), {});
  members(parts.headers.keys(), {});
  const page = idOf(on);
  if (edge === 'leadgen_forms') {
    return understood('createLeadForm', formHeard(body), { objectIds: [page] });
  }
  members(Object.keys(body), { required: ['subscribed_fields'] });
  const fields = fieldsHeard(body.subscribed_fields);
  const operation = fields.includes('leadgen') ? 'subscribeLeads' : 'removeLeadField';
  return understood(operation, { identityId: page, fields }, { objectIds: [page] });
}

/** Every field, in its order: whoever has fewer afterwards than before was cut off. Meta requires one,
 *  and shows several as text with commas; its reference calls them a list. */
function fieldsHeard(value: Json | undefined): string[] {
  const fields = typeof value === 'string' ? value.split(',') : value;
  const isWord = (one: Json) => typeof one === 'string' && /^[a-z][a-z0-9_]*$/.test(one);
  if (!Array.isArray(fields) || fields.length === 0 || !fields.every(isWord)) {
    return refuse(`subscribed_fields is ${JSON.stringify(value)}`);
  }
  if (new Set(fields).size !== fields.length) refuse('subscribed_fields names a field twice');
  return fields;
}

/** The second a list of leads begins with. Without it, or with another test, more or fewer come. */
function sinceHeard(text: string): string {
  let filters: Json;
  try {
    filters = JSON.parse(text) as Json;
  } catch {
    return refuse('filtering is no JSON');
  }
  const [first, ...more] = entriesOf('filtering', filters);
  if (more.length > 0) refuse('filtering has several tests');
  const { field, operator, value } = objectOf('filtering', first, {
    required: ['field', 'operator', 'value'],
  });
  if (field !== 'time_created' || operator !== 'GREATER_THAN_OR_EQUAL') {
    refuse(`the filter ${field} ${operator}`);
  }
  if (typeof value !== 'number' || !Number.isSafeInteger(value) || value <= 0) {
    refuse(`the time ${JSON.stringify(value)}`);
  }
  return new Date((value as number) * 1000).toISOString();
}

function hearGet(parts: Parts): Understood | null {
  const [on = '', edge, ...more] = parts.path;
  if (more.length > 0) return null;
  if (edge === 'leadgen_forms') {
    members(parts.headers.keys(), {});
    const cursor = cursorOf(parts, ['fields']);
    checkFields(parts, ['id', 'name', 'status']);
    return understood('listLeadForms', { cursor }, { objectIds: [idOf(on)] });
  }
  if (edge === 'subscribed_apps') {
    members(parts.headers.keys(), {});
    // `after` and `fields` stand on no page of this edge.
    if (cursorOf(parts, []) !== null) refuse('after is not known here');
    const page = idOf(on);
    return understood('readPageFields', { identityId: page }, { objectIds: [page] });
  }
  if (edge === 'leads') {
    members(parts.headers.keys(), {});
    const cursor = cursorOf(parts, ['fields', 'filtering']);
    checkFields(parts, LEAD_FIELDS);
    const formId = idOf(on);
    const from = sinceHeard(parts.query.get('filtering') ?? '');
    return understood('listLeads', { formId, from, cursor }, { objectIds: [formId] });
  }
  if (edge !== undefined || !sameNames(fieldsOf(parts), LEAD_FIELDS)) return null;
  members(parts.headers.keys(), {});
  members(parts.query.keys(), { required: ['fields'] });
  const id = idOf(on);
  return understood('getLead', { id }, { objectIds: [id] });
}

export function hearLeads(parts: Parts): Understood | null {
  return parts.method === 'GET' ? hearGet(parts) : hearPost(parts);
}

/** A lead as Meta writes it. What it does not know of the ad is left out, never said as null. */
function leadSaid(lead: WireLead): Json {
  const { id, formId, at, campaignId, adGroupId, adId, fields, clickId, test } = lead;
  if (clickId !== null || test) cannotSay(`a click id or the mark of a test on the lead ${id}`);
  if (!at.endsWith('.000Z')) cannotSay(`the time ${at}`);
  return {
    created_time: at.replace('.000Z', '+0000'),
    id,
    ...(campaignId === null ? {} : { campaign_id: campaignId }),
    ...(adGroupId === null ? {} : { adset_id: adGroupId }),
    ...(adId === null ? {} : { ad_id: adId }),
    form_id: formId,
    field_data: fields.map(({ name, value }) => ({ name, values: [value] })),
  };
}

/** An app of a Page as the guides show it. */
const app = (name: string, more: Readonly<Record<string, Json>>): Json => ({
  ...{ category: 'Business', link: 'https://my-clever-domain-name.com/app', name },
  ...more,
});
/** The apps of a Page after which the wire reads `value`, in each form that Meta's pages allow. */
function appsSaid(page: string, value: MetaPageFields, look: Look): Readonly<Record<string, Json>> {
  const { identityId, appId } = value;
  if (identityId !== page) cannotSay(`the apps of ${identityId} where ${page} is asked for`);
  const others = ['990001', '990002', '990003'].filter((id) => id !== appId && id !== page);
  const [one = '', another = ''] = others;
  // Another app that does not say its fields beside one that does: neither is ours to know.
  const strangers = [
    app('Another App', { id: one, subscribed_fields: ['feed', 'leadgen'] }),
    app('A Third App', { id: another }),
  ];
  const all = (...data: Json[]) => onePage(`${page}/subscribed_apps`, data, null);
  if (!value.known) {
    const { why } = value;
    if (why === 'further_page') return onePage(`${page}/subscribed_apps`, strangers, 'Qg');
    if (why === 'own_entry_says_none') return all(...strangers, app('Our App', { id: appId }));
    if (why === 'entry_without_id') return all(app('An App', { subscribed_fields: ['messages'] }));
    // The sample of Meta's guide for Pages.
    return all(app('My Sample App', { id: page }));
  }
  const subscribed_fields = [...value.fields];
  const as = look.subscribedAs?.(page) ?? 'app';
  if (as === 'app') return all(...strangers, app('Our App', { id: appId, subscribed_fields }));
  if (as === 'page') {
    if (subscribed_fields.length === 0) cannotSay('no fields under the id of the Page');
    return all(app('My Sample App', { id: page, subscribed_fields }));
  }
  if (subscribed_fields.length > 0) cannotSay('the fields of an app that is not there');
  return as === 'no_app' ? all() : all(...strangers);
}

interface PageOf<T> {
  items: readonly T[];
  nextCursor: string | null;
}

export const leadAnswers: Readonly<Record<string, Sayer>> = {
  listLeadForms({ objectIds: [page = ''] }, value) {
    const { items, nextCursor } = value as unknown as PageOf<WireLeadForm>;
    // The two states the guide names.
    const data = items.map(({ id, name, active }) => ({
      id,
      name,
      status: active ? 'ACTIVE' : 'ARCHIVED',
    }));
    return pageAnswer(`${page}/leadgen_forms`, data, nextCursor);
  },
  createLeadForm: made,
  subscribeLeads: () => jsonAnswer({ success: true }),
  removeLeadField: () => jsonAnswer({ success: true }),
  readPageFields: ({ objectIds: [page = ''] }, value, look) =>
    jsonAnswer(appsSaid(page, value as unknown as MetaPageFields, look)),
  listLeads({ objectIds: [form = ''] }, value) {
    const { items, nextCursor } = value as unknown as PageOf<WireLead>;
    if (items.some(({ formId }) => formId !== form)) cannotSay(`a lead of another form`);
    return pageAnswer(`${form}/leads`, items.map(leadSaid), nextCursor);
  },
  getLead(heard, value) {
    const lead = value as unknown as WireLead | null;
    if (lead === null) return errorAnswer('803', heard);
    if (lead.id !== heard.objectIds[0]) cannotSay('another lead than the one asked for');
    return jsonAnswer(leadSaid(lead));
  },
};
