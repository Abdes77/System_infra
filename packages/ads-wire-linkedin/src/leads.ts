// Q41.1023: lead forms, and the leads people sent with them. A lead is personal data: its values go
// into the answer's fields and nowhere else, above all not into an error.
import { webAddress } from './ads.ts';
import { dayOf, instantOf } from './days.ts';
import { createdId, MAX_CODE, MAX_TEXT, parsing, unreadable } from './errors.ts';
import { bareId, idOf, idOrUrn, urn, versionedFormIdOf } from './ids.ts';
import { elementsOf, isObject, nextStart, readJson, startOf } from './json.ts';
import { fitName } from './names.ts';
import { MAX_RESPONSE, restRequest } from './request.ts';
import { record, value, type Written } from './restli.ts';
import labels from './vendor/form-labels.json' with { type: 'json' };
import type {
  CreateLeadFormInput,
  WireContext,
  WireError,
  WireLead,
  WireLeadForm,
  WireOperations,
} from './wire.ts';

const COUNT = 100;
const MAX_MESSAGE = 300;

/** The names of our questions, by which a lead is read back, and LinkedIn's word for each. */
const PREDEFINED = {
  first_name: 'FIRST_NAME',
  last_name: 'LAST_NAME',
  email: 'EMAIL',
  phone: 'PHONE_NUMBER',
  postal_code: 'ZIP_CODE',
  city: 'CITY',
  message: null,
} as const;
type Name = keyof typeof PREDEFINED;

const QUESTIONS: Readonly<Record<CreateLeadFormInput['fields'][number], readonly Name[]>> = {
  full_name: ['first_name', 'last_name'],
  email: ['email'],
  phone: ['phone'],
  postal_code: ['postal_code'],
  city: ['city'],
  message: ['message'],
};

const ownerOf = (ctx: WireContext): Written =>
  record([['sponsoredAccount', value(urn('sponsoredAccount', ctx.accountId))]]);

/** The page of a list; both lists have the old paging. */
const pageOf = (cursor: string | null) =>
  [
    ['count', value(`${COUNT}`)],
    ['start', value(`${startOf(cursor)}`)],
  ] as const;

// ---------- the forms ----------

export const listLeadForms: NonNullable<WireOperations['listLeadForms']> = {
  effect: 'read',
  build: (ctx, { cursor }) =>
    restRequest({
      method: 'GET',
      path: ['leadForms'],
      query: [['q', value('owner')], ['owner', ownerOf(ctx)], ...pageOf(cursor)],
      maxResponseBytes: MAX_RESPONSE,
    }),
  parse: parsing([200], (_ctx, { cursor }, { body }) => {
    const json = readJson(body);
    if (!json.ok) return unreadable('The answer with the lead forms is not JSON');
    const items: WireLeadForm[] = [];
    for (const form of elementsOf(json.value)) {
      const { id: number, name, state } = isObject(form) ? form : {};
      // `readJson` gives a number over the safe range as its text.
      const id = idOrUrn(typeof number === 'number' ? `${number}` : number, 'leadGenForm');
      if (id === null || typeof name !== 'string') {
        return unreadable('A lead form has no id or name');
      }
      items.push({ id, name, active: state === 'PUBLISHED' });
    }
    const nextCursor = nextStart(json.value, startOf(cursor), COUNT);
    return { ok: true, value: { items, nextCursor } };
  }),
};

const english = (text: string) => ({ localized: { en_US: text } });

function shown(text: string, what: string) {
  if (typeof text !== 'string' || text.trim() === '') {
    throw new TypeError(`A lead form needs ${what}`);
  }
  return english(text);
}

function questionsOf(fields: CreateLeadFormInput['fields']): object[] {
  if (fields.length === 0) throw new TypeError('A lead form needs a field');
  if (new Set(fields).size !== fields.length) throw new TypeError('A field comes twice');
  if (!fields.every((field) => Object.hasOwn(QUESTIONS, field))) {
    throw new TypeError('A field of the lead form is not known');
  }
  return fields
    .flatMap((field) => QUESTIONS[field])
    .map((name) => {
      const predefinedField = PREDEFINED[name];
      const question = { name, question: english(labels.questions[name]) };
      return predefinedField === null
        ? {
            ...question,
            questionDetails: { textQuestionDetails: { maxResponseLength: MAX_MESSAGE } },
          }
        : { ...question, predefinedField, questionDetails: { textQuestionDetails: {} } };
    });
}

export const createLeadForm: NonNullable<WireOperations['createLeadForm']> = {
  effect: 'change',
  build: (ctx, input) => {
    if (input.notify !== null) {
      throw new TypeError('LinkedIn takes no address for notifications in a lead form');
    }
    return restRequest({
      method: 'POST',
      path: ['leadForms'],
      body: {
        owner: { sponsoredAccount: urn('sponsoredAccount', ctx.accountId) },
        name: fitName(input.name, input.marker),
        state: 'PUBLISHED',
        // An English form can stand in campaigns of every language.
        creationLocale: { country: 'US', language: 'en' },
        hiddenFields: [],
        content: {
          headline: shown(input.headline, 'a headline'),
          description: shown(input.description, 'a description'),
          questions: questionsOf(input.fields),
          legalInfo: { privacyPolicyUrl: webAddress(input.privacyUrl, 'The privacy policy') },
          postSubmissionInfo: {
            message: english(labels.thankYou),
            callToAction: {
              callToActionLabel: 'VISIT_COMPANY_WEBSITE',
              callToActionTarget: {
                landingPageUrl: webAddress(input.thankYouUrl, 'The page after the form'),
              },
            },
          },
        },
      },
    });
  },
  parse: parsing([201], (_ctx, _input, response) => createdId(response, 'leadGenForm')),
};

// ---------- the leads ----------

const isName = (x: unknown): x is Name => typeof x === 'string' && Object.hasOwn(PREDEFINED, x);

/** A whole number of LinkedIn's as text; `readJson` gives a long one as text already. */
function wholeText(x: unknown): string | null {
  const text = typeof x === 'number' ? `${x}` : x;
  return typeof text === 'string' && /^[0-9]{1,30}$/.test(text) ? text : null;
}

/** The text of an answer, or the ids of the options chosen. Null for a form we do not know. */
function answerText(details: unknown): string | null {
  const { textQuestionAnswer: text, multipleChoiceAnswer: choice } = isObject(details)
    ? details
    : {};
  if (isObject(text)) return typeof text.answer === 'string' ? text.answer : null;
  if (!isObject(choice) || !Array.isArray(choice.options)) return null;
  const ids = choice.options.map(wholeText);
  return ids.includes(null) ? null : ids.join(',');
}

/** Null when one answer cannot be read: a lead is never shown without something the person wrote. */
function fieldsOf(answers: unknown): WireLead['fields'] | null {
  if (!Array.isArray(answers)) return null;
  const read = new Map<string, string>();
  for (const answer of answers as unknown[]) {
    if (!isObject(answer)) return null;
    const text = answerText(answer.answerDetails);
    const question = wholeText(answer.questionId);
    const named = isName(answer.name) && !read.has(answer.name);
    const name = named ? String(answer.name) : question && `question_${question}`;
    if (text === null || name === null || read.has(name)) return null;
    read.set(name, text);
  }
  const names = [read.get('first_name'), read.get('last_name')].filter((part) => part?.trim());
  const whole = { name: 'full_name', value: names.join(' ') };
  const fields = [...read].map(([name, text]) =>
    name === 'first_name' || name === 'last_name' ? whole : { name, value: text },
  );
  // One entry for the two names, where the first of them stood.
  return fields.filter((field, i) => fields.indexOf(field) === i);
}

function readLead(ctx: WireContext, lead: Record<string, unknown>, formId: string) {
  const { owner, submittedAt, leadMetadata, associatedEntity, formResponse } = lead;
  const id = idOrUrn(lead.id, 'leadGenFormResponse');
  const fields = isObject(formResponse) ? fieldsOf(formResponse.answers) : null;
  if (id === null || fields === null || typeof submittedAt !== 'number') return null;
  // Another customer's lead must never be shown to this one.
  const account = isObject(owner) ? idOf(owner.sponsoredAccount, 'sponsoredAccount') : null;
  if (account !== ctx.accountId) return null;
  dayOf(submittedAt); // Throws for what is no instant up to the year 9999.
  const metadata = isObject(leadMetadata) ? leadMetadata.sponsoredLeadMetadata : null;
  const creative = isObject(associatedEntity) ? associatedEntity.associatedCreative : null;
  return {
    id,
    formId,
    at: new Date(submittedAt).toISOString(),
    campaignId: null,
    adGroupId: isObject(metadata) ? idOf(metadata.campaign, 'sponsoredCampaign') : null,
    adId: idOf(creative, 'sponsoredCreative'),
    fields,
    clickId: null,
    test: lead.testLead === true,
  } satisfies WireLead;
}

const readLeads: NonNullable<WireOperations['listLeads']>['parse'] = parsing(
  [200],
  (ctx, { cursor, formId }, { body }) => {
    const json = readJson(body);
    if (!json.ok) return unreadable('The answer with the leads is not JSON');
    const items: WireLead[] = [];
    for (const element of elementsOf(json.value)) {
      const form = isObject(element) ? versionedFormIdOf(element.versionedLeadGenFormUrn) : null;
      if (!isObject(element) || form === null) return unreadable('A lead names no form');
      if (formId !== null && form !== formId) continue;
      const lead = readLead(ctx, element, form);
      if (lead === null) return unreadable('A lead of the answer cannot be read');
      items.push(lead);
    }
    // Over the raw rows: the leads of other forms count too.
    const nextCursor = nextStart(json.value, startOf(cursor), COUNT);
    return { ok: true, value: { items, nextCursor } };
  },
);

/**
 * LinkedIn's words stay, but for what looks like an e-mail address or a phone number. `errors.ts` cut
 * the text at `max`; the cut may have taken the sign by which one is known, so the last word goes too.
 */
export const masked = (text: string, max: number) =>
  // One less: the first half of a pair is not kept at the cut.
  (text.length < max - 1 ? text : text.replace(/(?:[+(]?[0-9][0-9\s().-]*|\S+)$/, '…'))
    .replace(/\S*(?:@|%40)\S*/gi, '…')
    .replace(/[+(]?[0-9][0-9\s().-]{5,}[0-9]/g, '…');

export const withoutContactData = (error: WireError): WireError => ({
  ...error,
  code: masked(error.code, MAX_CODE),
  message: masked(error.message, MAX_TEXT),
  field: error.field === null ? null : masked(error.field, MAX_TEXT),
});

export const listLeads: NonNullable<WireOperations['listLeads']> = {
  effect: 'read',
  build: (ctx, { cursor, formId, from }) => {
    const [start, end] = [instantOf(from), instantOf(ctx.now)];
    if (start > end) throw new TypeError('The leads are asked for from an instant to come');
    // It is filtered in `parse`: LinkedIn filters only by a form together with its version.
    if (formId !== null) bareId('leadGenForm', formId);
    return restRequest({
      method: 'GET',
      path: ['leadFormResponses'],
      query: [
        ['q', value('owner')],
        ['owner', ownerOf(ctx)],
        ['leadType', record([['leadType', value('SPONSORED')]])],
        [
          'submittedAtTimeRange',
          record([
            ['start', value(`${start}`)],
            ['end', value(`${end}`)],
          ]),
        ],
        ...pageOf(cursor),
      ],
      maxResponseBytes: MAX_RESPONSE,
    });
  },
  parse: (ctx, input, response) => {
    const answer = readLeads(ctx, input, response);
    return answer.ok ? answer : { ok: false, error: withoutContactData(answer.error) };
  },
};
