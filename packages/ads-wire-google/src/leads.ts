// Lead forms and the leads they bring (Q41.620, Q41.621, and `listLeadForms`, `createLeadForm`,
// `listLeads` and OP16 in docs/research/advertising-wire-google.md). Google keeps a lead for 60 days,
// so a lead that cannot be read makes the page unreadable: one left out without a word is lost.
import { madeIn } from './create/links.ts';
import { readCursor, writeCursor } from './cursor.ts';
import { CAMPAIGN_FIELDS, idOfCampaign } from './figures.ts';
import { dayText, quoted, select } from './gaql.ts';
import { adGroupId, checkNamed, digits, lastId, readAdId, resource } from './ids.ts';
import { operation } from './operation.ts';
import {
  digitsAt,
  type JsonObject,
  listAt,
  objectAt,
  optObject,
  optText,
  textAt,
  Unreadable,
} from './read.ts';
import { refusal } from './refuse.ts';
import { adsPost, BIG_ANSWER_BYTES, search } from './request.ts';
import { localText, utcOf } from './time.ts';
import type { CreateLeadFormInput, WireContext, WireLead, WireOperations } from './wire.ts';

// ---------- the forms ----------

const FORM_ROWS = 500;
const FORM_STAGE = 'lead_form';

/** The last id given, `0` at the start. The cursor is not signed: its id is checked again. */
const formsAfter = (cursor: string | null): string =>
  cursor === null ? '0' : digits(readCursor(cursor, [FORM_STAGE]).token, 'cursor');

/** The name is optional at Google, the headline is not. */
function nameOfForm(asset: JsonObject): string {
  const form = optObject(asset, 'leadFormAsset') ?? {};
  return optText(asset, 'name') || optText(form, 'headline') || '';
}

export const listLeadForms: NonNullable<WireOperations['listLeadForms']> = operation({
  effect: 'read',
  build(ctx, { cursor }) {
    const query = select({
      fields: ['asset.id', 'asset.name', 'asset.lead_form_asset.headline'],
      from: 'asset',
      where: [`asset.type = ${quoted('LEAD_FORM')}`, `asset.id > ${formsAfter(cursor)}`],
      orderBy: 'asset.id',
      limit: FORM_ROWS,
    });
    return search(ctx, query);
  },
  read(_ctx, { cursor }, json) {
    let last = formsAfter(cursor);
    const items = (listAt(json, 'results') as JsonObject[]).map((row) => {
      const asset = objectAt(row, 'asset');
      const id = digitsAt(asset, 'id');
      // The ids must rise, else a page could come back for ever or leave a form out.
      if (BigInt(id) <= BigInt(last)) throw new Unreadable('results is out of order');
      last = id;
      // An asset has no status and cannot be removed.
      return { id, name: nameOfForm(asset), active: true };
    });
    const nextCursor = items.length >= FORM_ROWS ? writeCursor(FORM_STAGE, last) : null;
    return { ok: true, value: { items, nextCursor } };
  },
});

// ---------- a new form ----------

/** Google's question for each of ours; null: it has none. */
const QUESTIONS: Readonly<Record<CreateLeadFormInput['fields'][number], string | null>> = {
  full_name: 'FULL_NAME',
  email: 'EMAIL',
  phone: 'PHONE_NUMBER',
  postal_code: 'POSTAL_CODE',
  city: 'CITY',
  message: null,
};

const BUSINESS_NAME = 25;
const CALL_LINE = 30;

/** At most `most` characters, cut after a word; a first word that is longer is cut hard. */
function cutAtWord(text: string, most: number): string {
  const trimmed = text.trim();
  const words = new RegExp(`^.{0,${most - 1}}\\S(?=\\s|$)`, 'su').exec(trimmed);
  // By code points, so that no character pair is cut in half.
  return words?.[0] ?? [...trimmed].slice(0, most).join('');
}

function checkHttps(address: string, what: string): void {
  // `URL` would silently cut out spaces and line ends, so they are refused here.
  const isHttps = typeof address === 'string' && /^https:\/\/[^\s/?#]\S*$/i.test(address);
  if (!isHttps || !URL.canParse(address)) throw new TypeError(`${what} is not an https address`);
}

export const createLeadForm: NonNullable<WireOperations['createLeadForm']> = operation({
  effect: 'change',
  check(_ctx, { name, marker, privacyUrl, thankYouUrl, fields, notify }) {
    checkNamed(name, marker);
    checkHttps(privacyUrl, 'privacyUrl');
    checkHttps(thankYouUrl, 'thankYouUrl');
    if (fields.length === 0) throw new TypeError('fields is empty: Google wants a question');
    if (!fields.every((field) => Object.hasOwn(QUESTIONS, field))) {
      throw new TypeError('fields holds a question that is not known');
    }
    if (notify === null) return;
    checkHttps(notify.url, 'notify.url');
    // `leadHook` never takes an empty key, so every notification of the form would be refused.
    if (typeof notify.key !== 'string' || notify.key === '') {
      throw new TypeError('notify.key is empty');
    }
  },
  refuse(_ctx, { fields }) {
    if (fields.every((field) => QUESTIONS[field] !== null)) return null;
    return refusal('field_not_supported', 'fields', 'Google has no fixed question for a message.');
  },
  build(ctx, input) {
    const { name, marker, headline, description, privacyUrl, thankYouUrl, fields, notify } = input;
    const leadFormAsset: JsonObject = {
      businessName: cutAtWord(name.slice(0, -` [${marker}]`.length), BUSINESS_NAME),
      callToActionType: 'LEARN_MORE',
      callToActionDescription: cutAtWord(headline, CALL_LINE),
      headline,
      description,
      privacyPolicyUrl: privacyUrl,
      fields: fields.map((field) => ({ inputType: QUESTIONS[field] })),
      postSubmitCallToActionType: 'VISIT_SITE',
    };
    if (notify !== null) {
      const webhook = { advertiserWebhookUrl: notify.url, googleSecret: notify.key };
      leadFormAsset.deliveryMethods = [{ webhook }];
    }
    const create = { name, finalUrls: [thankYouUrl], leadFormAsset };
    return adsPost(ctx, '/assets:mutate', { operations: [{ create }] });
  },
  read(ctx, _input, json) {
    const [first] = listAt(json, 'results');
    return { ok: true, value: { id: digits(madeIn(ctx, first as JsonObject, 'assets'), 'asset') } };
  },
});

// ---------- the leads ----------

const LEAD_STAGE = 'lead';
const KEPT_MS = 60 * 86_400_000;
const LEAD = 'lead_form_submission_data';

/**
 * The day on which `from` falls in the account's zone, at most 60 days back. Google's times take a
 * plain day (OP16), so some leads from before `from` can come too, never too few.
 */
function firstDay({ now, timeZone }: WireContext, from: string): string {
  // Both are checked before anything counts with them.
  const asked = localText(from, timeZone);
  localText(now, timeZone);
  const oldest = Date.parse(now) - KEPT_MS;
  const start =
    Date.parse(from) < oldest ? localText(new Date(oldest).toISOString(), timeZone) : asked;
  return start.slice(0, 10);
}

/** Google's page token; null for the first page. */
function leadPage(cursor: string | null): string | null {
  if (cursor === null) return null;
  const { token } = readCursor(cursor, [LEAD_STAGE]);
  if (token === '') throw new TypeError('cursor holds no page token');
  return token;
}

/** The number at the end of a resource name. */
const numberOf = (data: JsonObject, key: string): string =>
  digitsAt({ [key]: lastId(textAt(data, key)) }, key);

/** `customers/<account>/adGroupAds/<ad group>~<ad>`: the last part is our id of the ad. */
function adOf(data: JsonObject): string {
  const id = lastId(textAt(data, 'adGroupAd'));
  try {
    if (readAdId(id).kind === 'ad') return id;
  } catch {
    // The same as an id of another kind.
  }
  throw new Unreadable('adGroupAd is not an ad');
}

/** Without an offset the time is one of the account's zone. */
function timeOf(data: JsonObject, timeZone: string): string {
  const text = textAt(data, 'submissionDateTime');
  try {
    return utcOf(text, timeZone);
  } catch {
    throw new Unreadable('submissionDateTime is not a time');
  }
}

/** Google's own questions by their names in lower case, then the advertiser's by their text. */
function answersOf(data: JsonObject): WireLead['fields'] {
  // An answer that is empty is left out by Google.
  const typedIn = (field: JsonObject): string => optText(field, 'fieldValue') ?? '';
  return [
    ...(listAt(data, 'leadFormSubmissionFields') as JsonObject[]).map((field) => ({
      name: textAt(field, 'fieldType').toLowerCase(),
      value: typedIn(field),
    })),
    ...(listAt(data, 'customLeadFormSubmissionFields') as JsonObject[]).map((field) => ({
      name: textAt(field, 'questionText'),
      value: typedIn(field),
    })),
  ];
}

function leadOf({ timeZone }: WireContext, row: JsonObject): WireLead {
  const data = objectAt(row, 'leadFormSubmissionData');
  const id = textAt(data, 'id');
  if (id === '') throw new Unreadable('id is empty');
  return {
    id,
    formId: numberOf(data, 'asset'),
    at: timeOf(data, timeZone),
    campaignId: optObject(row, 'campaign') === null ? null : idOfCampaign(row),
    // Google leaves these three out, or empty, when it has none.
    adGroupId: optText(data, 'adGroup') ? adGroupId(numberOf(data, 'adGroup')) : null,
    adId: optText(data, 'adGroupAd') ? adOf(data) : null,
    fields: answersOf(data),
    clickId: optText(data, 'gclid') || null,
    // Test leads come only as notifications.
    test: false,
  };
}

export const listLeads: NonNullable<WireOperations['listLeads']> = operation({
  effect: 'read',
  build(ctx, { formId, from, cursor }) {
    const where = [`${LEAD}.submission_date_time >= ${dayText(firstDay(ctx, from))}`];
    if (formId !== null) {
      const asset = resource(ctx, 'assets', digits(formId, 'formId'));
      where.push(`${LEAD}.asset = ${quoted(asset)}`);
    }
    const fields = [
      `${LEAD}.id`,
      `${LEAD}.asset`,
      `${LEAD}.ad_group`,
      `${LEAD}.ad_group_ad`,
      `${LEAD}.gclid`,
      `${LEAD}.submission_date_time`,
      `${LEAD}.lead_form_submission_fields`,
      `${LEAD}.custom_lead_form_submission_fields`,
      ...CAMPAIGN_FIELDS,
    ];
    const pageToken = leadPage(cursor);
    return search(ctx, select({ fields, from: LEAD, where }), {
      maxResponseBytes: BIG_ANSWER_BYTES,
      ...(pageToken === null ? {} : { pageToken }),
    });
  },
  read(ctx, { cursor }, json) {
    const sent = leadPage(cursor);
    const items = (listAt(json, 'results') as JsonObject[]).map((row) => leadOf(ctx, row));
    const token = optText(json, 'nextPageToken');
    // The same page again would never end, and the leads after it would never come.
    if (token && token === sent) throw new Unreadable('nextPageToken is the one that was sent');
    return {
      ok: true,
      value: { items, nextCursor: token ? writeCursor(LEAD_STAGE, token) : null },
    };
  },
});
