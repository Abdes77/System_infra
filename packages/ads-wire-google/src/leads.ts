// Lead forms and the leads they bring (Q41.620, Q41.621, and `listLeadForms`, `createLeadForm`,
// `listLeads` and OP16 in docs/research/advertising-wire-google.md). Google keeps a lead for 60 days,
// so a lead that cannot be read makes the page unreadable: one left out without a word is lost.
import { madeIn } from './create/links.ts';
import { lastIdOf, nextPageToken, readCursor, risen, writeCursor } from './cursor.ts';
import { CAMPAIGN_FIELDS, idOfCampaign } from './figures.ts';
import { dayText, quoted, select } from './gaql.ts';
import { adGroupId, checkNamed, digits, lastId, readAdId, resource } from './ids.ts';
import { operation } from './operation.ts';
import {
  checkOwn,
  digitsAt,
  type JsonObject,
  listAt,
  objectAt,
  onlyAt,
  optObject,
  optText,
  rowsOf,
  textAt,
  Unreadable,
} from './read.ts';
import { refusal } from './refuse.ts';
import { adsPost, BIG_ANSWER_BYTES, search } from './request.ts';
import { localText, utcReader } from './time.ts';
import { isUrl } from './url.ts';
import type {
  CreateLeadFormInput,
  WireContext,
  WireError,
  WireLead,
  WireOperations,
} from './wire.ts';

// ---------- the forms ----------

const FORM_ROWS = 500;
const FORM_STAGE = 'lead_form';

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
      where: [`asset.type = ${quoted('LEAD_FORM')}`, `asset.id > ${lastIdOf(cursor, FORM_STAGE)}`],
      orderBy: 'asset.id',
      limit: FORM_ROWS,
    });
    return search(ctx, query);
  },
  read(ctx, { cursor }, json) {
    let last = lastIdOf(cursor, FORM_STAGE);
    const items = rowsOf(ctx.accountId, json).map((row) => {
      const asset = objectAt(row, 'asset');
      last = risen(digitsAt(asset, 'id'), last);
      // An asset has no status and cannot be removed.
      return { id: last, name: nameOfForm(asset), active: true };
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
  // `URL` would silently cut out spaces, line ends and control characters, so they are refused here.
  const isHttps =
    typeof address === 'string' &&
    /^https:\/\/[^\s/?#]\S*$/i.test(address) &&
    !/\p{Cc}/u.test(address);
  if (!isHttps || !isUrl(address)) throw new TypeError(`${what} is not an https address`);
}

/** Letters and digits only, in one spelling: how an echo is encoded or cut then does not matter. */
const bare = (text: string): string =>
  text
    .normalize('NFKD')
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]/gu, '');
/** So many signs of the key in a row are a part of it. */
const PART = 6;

function holdsPartOf(key: string, text: string): boolean {
  const [whole, found] = [bare(key), bare(text)];
  if (whole.length <= PART) return whole !== '' && found.includes(whole);
  return Array.from({ length: whole.length - PART + 1 }, (_, i) => whole.slice(i, i + PART)).some(
    (part) => found.includes(part),
  );
}

/** `assetError.LEAD_FORM_MISSING_AGREEMENT`, or the word of a status. */
const CODE = /^(?:[a-z][A-Za-z]*\.)?[A-Z][A-Z0-9_]*$/;
/** `operations[0].create.lead_form_asset.headline` */
const NAMES = /^[a-z][A-Za-z_]*(?:\[\d+\])?(?:\.[a-z][A-Za-z_]*(?:\[\d+\])?)*$/;

/**
 * An error of Google can say again what was sent, in any spelling, and that holds the key of the
 * form. So nothing of its message is given, and code and field only when they are what they should be.
 */
function withoutKey(error: WireError, key: string): WireError {
  const { code, field } = error;
  return {
    ...error,
    code:
      /^http_\d+$/.test(code) || (CODE.test(code) && !holdsPartOf(key, code)) ? code : 'not_shown',
    message:
      'Google refused the lead form. Its message is left out: it can repeat the key of the form.',
    field: field !== null && NAMES.test(field) && !holdsPartOf(key, field) ? field : null,
  };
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
    const made = onlyAt(json, 'results');
    return { ok: true, value: { id: digits(madeIn(ctx, made, 'assets'), 'asset') } };
  },
  onError(_ctx, { notify }, error) {
    return notify === null ? null : { ok: false, error: withoutKey(error, notify.key) };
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

/** The number at the end of the name of an object of this account. */
const numberOf = (ctx: WireContext, data: JsonObject, key: string, collection: string): string => {
  const id = digitsAt({ [key]: lastId(textAt(data, key)) }, key);
  checkOwn(ctx, data, key, collection);
  return id;
};

/** `customers/<account>/adGroupAds/<ad group>~<ad>`: the last part is our id of the ad. */
function adOf(ctx: WireContext, data: JsonObject): string {
  const id = lastId(textAt(data, 'adGroupAd'));
  let isAd = false;
  try {
    isAd = readAdId(id).kind === 'ad';
  } catch {
    // The same as an id of another kind.
  }
  if (!isAd) throw new Unreadable('adGroupAd is not an ad');
  checkOwn(ctx, data, 'adGroupAd', 'adGroupAds');
  return id;
}

/** Without an offset the time is one of the account's zone. */
function timeOf(data: JsonObject, utcOf: (text: string) => string): string {
  const text = textAt(data, 'submissionDateTime');
  try {
    return utcOf(text);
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

function leadOf(ctx: WireContext, utcOf: (text: string) => string, row: JsonObject): WireLead {
  const data = objectAt(row, 'leadFormSubmissionData');
  const id = textAt(data, 'id');
  if (id === '') throw new Unreadable('id is empty');
  return {
    id,
    formId: numberOf(ctx, data, 'asset', 'assets'),
    at: timeOf(data, utcOf),
    campaignId: optObject(row, 'campaign') === null ? null : idOfCampaign(ctx, row),
    // Google leaves these three out, or empty, when it has none.
    adGroupId: optText(data, 'adGroup')
      ? adGroupId(numberOf(ctx, data, 'adGroup', 'adGroups'))
      : null,
    adId: optText(data, 'adGroupAd') ? adOf(ctx, data) : null,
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
    const utcOf = utcReader(ctx.timeZone);
    const items = rowsOf(ctx.accountId, json).map((row) => leadOf(ctx, utcOf, row));
    const token = nextPageToken(json, sent);
    return {
      ok: true,
      value: { items, nextCursor: token === null ? null : writeCursor(LEAD_STAGE, token) },
    };
  },
});
