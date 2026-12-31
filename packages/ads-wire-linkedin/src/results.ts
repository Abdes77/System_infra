// Q41.1024: conversion rules, and the results sent to them. A plain e-mail address or phone number
// goes into `hash.ts` and nowhere else: not into a request, an error or an exception.
import { decimalText } from './amounts.ts';
import { constants } from './constants.ts';
import { digitsOf } from './currencies.ts';
import { DAY_MS, instantOf } from './days.ts';
import { clean, createdId, MAX_CODE, MAX_TEXT, parsing, readError, unreadable } from './errors.ts';
import { emailHash, phoneHash } from './hash.ts';
import { idIn, isReference, leadUrn, urn } from './ids.ts';
import { elementsOf, isObject, readJson } from './json.ts';
import { masked, withoutContactData } from './leads.ts';
import { MAX_RESPONSE, restRequest } from './request.ts';
import { value } from './restli.ts';
import type {
  SendResultsInput,
  SendResultsOutput,
  WireContext,
  WireError,
  WireOperations,
  WireResponse,
  WireResult,
} from './wire.ts';

const MOST_DAYS_MS = 90 * DAY_MS;

// ---------- the conversion rules ----------

export const listConversions: NonNullable<WireOperations['listConversions']> = {
  effect: 'read',
  build: (ctx, { cursor }) => {
    if (cursor !== null) throw new TypeError('The conversion rules come in one page');
    return restRequest({
      method: 'GET',
      path: ['conversions'],
      query: [
        ['q', value('account')],
        ['account', value(urn('sponsoredAccount', ctx.accountId))],
      ],
      maxResponseBytes: MAX_RESPONSE,
    });
  },
  parse: parsing([200], (_ctx, _input, { body }) => {
    const json = readJson(body);
    if (!json.ok) return unreadable('The answer with the conversion rules is not JSON');
    const items: { id: string; name: string }[] = [];
    for (const rule of elementsOf(json.value)) {
      if (!isObject(rule)) return unreadable('A conversion rule is no object');
      // A rule of the website tag has no method. LinkedIn refuses results for a disabled rule.
      if (rule.conversionMethod !== 'CONVERSIONS_API' || rule.enabled === false) continue;
      const { name } = rule;
      const id = idIn(rule.id, 'llaPartnerConversion');
      if (id === null || typeof name !== 'string') {
        return unreadable('A conversion rule has no id or name');
      }
      items.push({ id, name });
    }
    return { ok: true, value: { items, nextCursor: null } };
  }),
};

const TYPES = { qualified: 'QUALIFIED_LEAD', won: 'PURCHASE' } as const;

export const createConversion: NonNullable<WireOperations['createConversion']> = {
  effect: 'change',
  build: (ctx, { name, kind }) => {
    if (!Object.hasOwn(TYPES, kind)) throw new TypeError('Not a kind of conversion rule');
    return restRequest({
      method: 'POST',
      path: ['conversions'],
      query: [['autoAssociationType', value('ALL_CAMPAIGNS')]],
      body: {
        name,
        account: urn('sponsoredAccount', ctx.accountId),
        conversionMethod: 'CONVERSIONS_API',
        type: TYPES[kind],
        postClickAttributionWindowSize: 90,
        viewThroughAttributionWindowSize: 30,
        attributionType: 'LAST_TOUCH_BY_CAMPAIGN',
      },
    });
  },
  parse: parsing([201], (_ctx, _input, response) => createdId(response, 'llaPartnerConversion')),
};

// ---------- the results ----------

const errorOf = (
  kind: 'invalid' | 'conflict',
  code: string,
  message: string,
  field: string | null = null,
): WireError => ({
  class: kind,
  code,
  message,
  retryAfterMs: null,
  field,
  outcome: 'not_applied',
});

/** One result: the element to send, or why the wire does not send it. */
type Outcome = { event: object; error?: undefined } | { event?: undefined; error: WireError };
type Checked = { key: string } & Outcome;

/** The value, when it is in the currency of the context: the input does not give its digits. */
function worthOf(ctx: WireContext, { valueMinor, currency }: WireResult): object {
  if (valueMinor === null || currency === null) return {};
  // First: beside a currency nobody knows, every value would be left out in silence.
  const digits = digitsOf(ctx);
  if (currency !== ctx.currency) return {};
  const amount = decimalText(valueMinor, digits);
  return { conversionValue: { currencyCode: currency, amount } };
}

function checkOne(ctx: WireContext, now: number, conversion: string, result: WireResult): Outcome {
  const refused = (code: string, message: string, field?: string) => ({
    error: errorOf('invalid', code, message, field),
  });
  const at = instantOf(result.at);
  // Any other word would be passed over, and the result sent as a conversion.
  if (result.kind !== 'lost' && !Object.hasOwn(TYPES, result.kind)) {
    throw new TypeError('The kind of a result is not known');
  }
  if (result.consent !== 'granted' && result.consent !== 'unknown') {
    throw new TypeError('The consent of a result is not known');
  }
  if (result.kind === 'lost') {
    return refused('not_supported', 'LinkedIn takes no lost results', 'kind');
  }
  if (at < now - MOST_DAYS_MS) {
    return refused('too_old', 'LinkedIn takes results of the past 90 days only', 'at');
  }
  if (at > now) return refused('in_future', 'The result lies in the future', 'at');
  const clickId = result.clickIds.li_fat_id ?? null;
  const leadId = result.platformLeadId;
  if (clickId !== null && !isReference(clickId)) {
    return refused('bad_identifier', 'The click id does not have the form of one', 'li_fat_id');
  }
  if (leadId !== null && !isReference(leadId)) {
    return refused('bad_identifier', 'The lead id does not have the form of one', 'platformLeadId');
  }
  const userIds = [
    { idType: 'SHA256_EMAIL', idValue: result.email === null ? null : emailHash(result.email) },
    { idType: 'SHA256_PHONE', idValue: result.phone === null ? null : phoneHash(result.phone) },
    { idType: 'LINKEDIN_FIRST_PARTY_ADS_TRACKING_UUID', idValue: clickId },
  ].filter(({ idValue }) => idValue !== null);
  if (userIds.length === 0 && leadId === null) {
    return refused(
      'no_identifier',
      'The result has nothing by which LinkedIn could know the person',
    );
  }
  return {
    event: {
      conversion,
      conversionHappenedAt: at,
      eventId: result.key,
      ...worthOf(ctx, result),
      // LinkedIn wants the list also when it is empty.
      user: { userIds, ...(leadId === null ? {} : { lead: leadUrn(leadId) }) },
    },
  };
}

/** Every result in its place. `build` and `parse` both ask here, so they always agree. */
function check(ctx: WireContext, { conversionId, results }: SendResultsInput): Checked[] {
  if (results.length > constants.maxResults) {
    throw new TypeError(`More than ${constants.maxResults} results`);
  }
  if (!results.every(({ key }) => isReference(key))) {
    throw new TypeError('The key of a result does not have the form of one');
  }
  const conversion = urn('llaPartnerConversion', conversionId);
  const now = instantOf(ctx.now);
  return results.map((result) => ({
    key: result.key,
    ...checkOne(ctx, now, conversion, result),
  }));
}

/** An answer: the wire's own reasons, and for the results sent what `sentError` says of each. */
const answerFor = (
  checked: readonly Checked[],
  sentError: (index: number) => WireError | null,
): { ok: true; value: SendResultsOutput } => {
  let sent = 0;
  const own = checked.map(({ key, error }) => {
    if (error) return { key, error };
    sent += 1;
    return { key, error: sentError(sent - 1) };
  });
  return { ok: true, value: own };
};

// A value goes on to the next member or the end, not to the first odd sign: cut before its `@`, the
// rest of an address would not be known as one, and not be masked.
const TYPE = /\btype=(.+?)(?=[,\s]\s?(?:field|batchIndex|type|message)\s*[=:]|\}?\]?$)/s;
const FIELD = /\bfield=(.+?)(?=[,\s]\s?(?:field|batchIndex|type|message)\s*[=:]|\}?\]?$)/s;

/**
 * What LinkedIn says of the elements it names, by their index: `… because [{field=…, batchIndex=0,
 * type=…, message=…}, {…}]`. LinkedIn's words can repeat what we sent, so they are masked.
 */
function namedErrors(body: Uint8Array): Map<number, WireError> {
  const json = readJson(body);
  const said = json.ok && isObject(json.value) ? json.value.message : null;
  const named = new Map<number, WireError>();
  for (const part of clean(said, Number.POSITIVE_INFINITY).split(/\}\s*,\s*(?=\{)/)) {
    const indexes = [...part.matchAll(/\bbatchIndex\s*[=:]\s*(-?[0-9]+)/g)];
    if (indexes.length === 0) continue;
    const word = TYPE.exec(part)?.[1] ?? '400';
    const text = /\bmessage=(.+)$/s.exec(part)?.[1] ?? part;
    const field = FIELD.exec(part)?.[1];
    const error = errorOf(
      'invalid',
      masked(clean(word, MAX_CODE), MAX_CODE),
      masked(clean(text.replace(/\}\]\s*$/, ''), MAX_TEXT), MAX_TEXT),
      field === undefined ? null : masked(clean(field, MAX_TEXT), MAX_TEXT),
    );
    for (const [, index] of indexes) {
      if (!named.has(Number(index))) named.set(Number(index), error);
    }
  }
  return named;
}

function readRefusal(ctx: WireContext, input: SendResultsInput, response: WireResponse) {
  const error = readError(ctx, response);
  const checked = check(ctx, input);
  const sent = checked.filter((one) => one.event).length;
  const named = error.class === 'invalid' ? namedErrors(response.body) : new Map<number, never>();
  if (named.size === 0 || [...named.keys()].some((index) => !(index >= 0 && index < sent))) {
    return { ok: false, error } as const;
  }
  const other = errorOf(
    'conflict',
    'batch_rejected',
    'LinkedIn refused the whole batch because of another result',
  );
  return answerFor(checked, (index) => named.get(index) ?? other);
}

const readResults: NonNullable<WireOperations['sendResults']>['parse'] = parsing(
  [200, 201, 400],
  (ctx, input, response) => {
    if (response.status === 400) return readRefusal(ctx, input, response);
    const checked = check(ctx, input);
    const nothingSent = checked.every((one) => one.error);
    if (response.status !== 201 && !(nothingSent && response.body.length === 0)) {
      return unreadable('The status is not the one of results that arrived; they may have arrived');
    }
    return answerFor(checked, () => null);
  },
);

export const sendResults: NonNullable<WireOperations['sendResults']> = {
  effect: 'change',
  build: (ctx, input) =>
    restRequest({
      method: 'POST',
      path: ['conversionEvents'],
      restliMethod: 'BATCH_CREATE',
      body: { elements: check(ctx, input).flatMap(({ event }) => event ?? []) },
    }),
  parse: (ctx, input, response) => {
    const answer = readResults(ctx, input, response);
    return answer.ok ? answer : { ok: false, error: withoutContactData(answer.error) };
  },
};
