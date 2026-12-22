// Lead forms and the leads people send with them (Q41.725). The three operations on a Page need the
// Page's own token, under the same two names. No text of a lead ever stands in an error.
import {
  isObject,
  nullWhenAbsent,
  pageQuery,
  part,
  plainText,
  readId,
  readPage,
  readText,
} from './answers.ts';
import { checkName, parseCreated } from './create.ts';
import { member, needSuccess, readAnswer } from './errors.ts';
import { digits, getRequest, postRequest } from './request.ts';
import { dayStart, readInstant } from './time.ts';
import type { CreateLeadFormInput, WireContext, WireLead, WireOperations } from './wire.ts';

/** What people read at the open question: the contract has no field for it. */
export const OPEN_QUESTION_LABEL = 'Message';

/** Forms and leads are small: 200 stay under 1 MiB. */
const LIMIT = 200;

type Field = CreateLeadFormInput['fields'][number];

const QUESTIONS: ReadonlyMap<Field, object> = new Map<Field, object>([
  ['full_name', { type: 'FULL_NAME' }],
  ['email', { type: 'EMAIL' }],
  ['phone', { type: 'PHONE' }],
  ['postal_code', { type: 'POST_CODE' }],
  ['city', { type: 'CITY' }],
  ['message', { type: 'CUSTOM', label: OPEN_QUESTION_LABEL }],
]);

const LEAD_FIELDS = 'id,created_time,ad_id,adset_id,campaign_id,form_id,field_data,is_organic';

function formsPath({ identityId }: WireContext): string {
  if (identityId === null) throw new TypeError('lead forms need the Page');
  return `/${digits(identityId)}/leadgen_forms`;
}

function questionsOf(fields: readonly Field[]): object[] {
  if (fields.length === 0) throw new TypeError('a lead form needs a question');
  if (new Set(fields).size < fields.length) {
    throw new TypeError('a lead form asks each question once');
  }
  return fields.map((key) => {
    const question = QUESTIONS.get(key);
    if (!question) throw new TypeError('a lead form has no such question');
    return { key, ...question };
  });
}

/** An address people open from the form, right beside their own data. */
function safeAddress(address: string): string {
  // A name before the host (`@`) makes the address look like another one.
  const plain = /^https:\/\/[^\s\p{Cc}\\@/?#]+(?:[/?#][^\s\p{Cc}\\]*)?$/u;
  if (typeof address !== 'string' || !plain.test(address) || !URL.canParse(address)) {
    throw new TypeError('an address in a lead form must be a plain https address');
  }
  return address;
}

function filled(text: string, what: string): string {
  if (typeof text !== 'string' || text.trim() === '') {
    throw new TypeError(`a lead form needs a ${what}`);
  }
  return text;
}

export const listLeadForms: NonNullable<WireOperations['listLeadForms']> = {
  effect: 'read',
  build: (ctx, input) =>
    getRequest(formsPath(ctx), { fields: 'id,name,status', ...pageQuery(input, LIMIT) }),
  parse: (_ctx, _input, response) =>
    readAnswer(response, (json) => {
      const { items, nextCursor } = readPage(json);
      return {
        items: items.map((form) => ({
          id: readId(form, 'id'),
          name: readText(form, 'name'),
          // No page of Meta promises `status` here, so its absence is not taken for a yes.
          active: part(form, 'status') === 'ACTIVE',
        })),
        nextCursor,
      };
    }),
};

export const createLeadForm: NonNullable<WireOperations['createLeadForm']> = {
  effect: 'change',
  build: (ctx, input) => {
    checkName(input.name, input.marker);
    if (input.notify !== null) throw new TypeError('at Meta a form does not name who is notified');
    const title = filled(input.headline, 'headline');
    return postRequest(
      formsPath(ctx),
      {},
      {
        name: input.name,
        questions: questionsOf(input.fields),
        privacy_policy: { url: safeAddress(input.privacyUrl) },
        context_card: {
          title,
          style: 'PARAGRAPH_STYLE',
          content: [filled(input.description, 'description')],
        },
        // Meta requires a title here too, and the contract has no other text for it.
        thank_you_page: {
          title,
          button_type: 'VIEW_WEBSITE',
          website_url: safeAddress(input.thankYouUrl),
        },
      },
    );
  },
  parse: parseCreated,
};

export const subscribeLeads: NonNullable<WireOperations['subscribeLeads']> = {
  effect: 'change',
  build: (_ctx, { identityId }) =>
    postRequest(`/${digits(identityId)}/subscribed_apps`, {}, { subscribed_fields: 'leadgen' }),
  parse: (_ctx, _input, response) =>
    readAnswer(response, (json) => {
      needSuccess(json);
      return { ok: true };
    }),
};

/** Whole seconds, as Meta compares them; a day starts when it does in the account's zone. */
function secondsOf(from: string, zone: string): number {
  const isDay = /^\d{4}-\d\d-\d\d$/.test(from);
  // Rounded down: a lead read twice does no harm, one left out is lost.
  return Math.floor(readInstant(isDay ? dayStart(from, zone) : from) / 1000);
}

/** The answers to one question; Meta sends a list, and an unanswered one may be empty or absent. */
function answerOf(entry: unknown): string {
  const values = part(entry, 'values') ?? [];
  if (!Array.isArray(values) || values.some((value) => isObject(value) || Array.isArray(value))) {
    throw new Error('values is no list of texts');
  }
  return plainText(values.join(', '));
}

function readLead(json: unknown): WireLead {
  /** Which ad a lead came from only adds to it: a broken id must not cost the lead. */
  const idOrNull = (name: string): string | null => {
    const id = part(json, name);
    // Not `String` of an object: that can throw, or make an id of a list.
    const text = typeof id === 'number' ? String(id) : id;
    return typeof text === 'string' && /^\d+$/.test(text) ? text : null;
  };
  const answers = member(json, 'field_data');
  if (!Array.isArray(answers)) throw new Error('field_data is no list');
  return {
    id: readId(json, 'id'),
    formId: readId(json, 'form_id'),
    at: new Date(readInstant(readText(json, 'created_time'))).toISOString(),
    campaignId: idOrNull('campaign_id'),
    adGroupId: idOrNull('adset_id'),
    adId: idOrNull('ad_id'),
    fields: answers.map((entry) => ({ name: readText(entry, 'name'), value: answerOf(entry) })),
    // Meta sends no click id.
    clickId: null,
    // No field marks a test lead, and an organic lead has no ad either.
    test: false,
  };
}

export const listLeads: NonNullable<WireOperations['listLeads']> = {
  effect: 'read',
  build: (ctx, input) => {
    if (input.formId === null) throw new TypeError('Meta lists the leads of one form only');
    return getRequest(`/${digits(input.formId)}/leads`, {
      fields: LEAD_FIELDS,
      filtering: [
        {
          field: 'time_created',
          operator: 'GREATER_THAN_OR_EQUAL',
          value: secondsOf(input.from, ctx.timeZone),
        },
      ],
      ...pageQuery(input, LIMIT),
    });
  },
  parse: (_ctx, _input, response) =>
    readAnswer(response, (json) => {
      const { items, nextCursor } = readPage(json);
      return { items: items.map(readLead), nextCursor };
    }),
};

export const getLead: NonNullable<WireOperations['getLead']> = {
  effect: 'read',
  build: (_ctx, { id }) => getRequest(`/${digits(id)}`, { fields: LEAD_FIELDS }),
  parse: (_ctx, _input, response) => nullWhenAbsent(readAnswer(response, readLead)),
};
