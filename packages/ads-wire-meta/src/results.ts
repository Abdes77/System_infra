// What became of the people an ad brought: qualified, won, lost (Q41.726). Each result is judged
// alone, by the same rules when the request is written and when its answer is read. One that Meta
// would refuse never gets into the request, because there it could spoil the others.
import { pageQuery, readId, readPage, readText, wholeNumber } from './answers.ts';
import { MAX_RESULTS } from './constants.ts';
import { parseCreated } from './create.ts';
import { AnswerError, member, readAnswer, refused } from './errors.ts';
import { hashEmail, hashPhone, holdsPhone, withoutContacts } from './hash.ts';
import { bareNumber, wellFormed } from './json.ts';
import { toPlainDecimal } from './money.ts';
import { actPath, digits, getRequest, postRequest } from './request.ts';
import { digitsOf } from './tables.ts';
import { readInstant } from './time.ts';
import type { WireError, WireOperations, WireResult } from './wire.ts';

const HOUR = 3_600_000;
/** Meta takes 7 days, and one event that is older spoils the whole request: an hour less. */
const MAX_AGE = (7 * 24 - 1) * HOUR;

/** The contract's limit; `[hidden]` can be longer than what it replaces. */
const MAX_MESSAGE = 1_000;

/** The names Meta gets for the stages of its own leads. */
const LEAD_STAGES = { qualified: 'qualified', won: 'converted', lost: 'lost' } as const;

/** Why a result is not sent, or null. `now` is `ctx.now`. Never throws: the others still go out. */
function refusalOf(result: WireResult, now: string): WireError | null {
  try {
    return judge(result, now);
  } catch {
    return refused('bad_result', 'The result cannot be read');
  }
}

function judge(result: WireResult, now: string): WireError | null {
  const { at, platformLeadId, phone, valueMinor, currency, kind, consent } = result;
  // Any other word would go out as a customer won.
  if (!Object.hasOwn(LEAD_STAGES, kind)) {
    return refused('bad_kind', 'The kind of the result is not known');
  }
  // A no, in whatever word, must not be read as a yes.
  if (consent !== 'granted' && consent !== 'unknown') {
    return refused('no_consent', 'The result is not cleared for sending');
  }
  let age: number;
  try {
    age = readInstant(now) - readInstant(at);
  } catch {
    return refused('bad_time', 'The time of the result cannot be read');
  }
  if (age >= MAX_AGE) return refused('too_old', 'The result is older than Meta takes');
  if (age < 0) return refused('in_future', 'The result lies in the future');
  if (platformLeadId === null) {
    if (kind === 'lost') {
      return refused('not_supported', 'Meta takes a lost customer only with its lead id');
    }
  } else if (typeof platformLeadId !== 'string' || !/^[1-9]\d{14,16}$/.test(platformLeadId)) {
    return refused('bad_lead_id', 'The lead id of the result does not have 15 to 17 digits');
  } else if (holdsPhone(platformLeadId, phone)) {
    return refused('bad_lead_id', 'The lead id of the result holds its phone number');
  }
  if (valueMinor !== null && !(Number.isSafeInteger(valueMinor) && valueMinor >= 0)) {
    return refused('bad_value', 'The value of the result is not a whole number of minor units');
  }
  const isKnown = typeof currency === 'string' && digitsOf(currency) !== null;
  if (!isKnown && (currency !== null || valueMinor)) {
    return refused('bad_currency', 'The currency of the result is not known');
  }
  if (Object.keys(userData(result)).length === 0) {
    return refused(
      'no_identifier',
      'The result has no lead id, click id, e-mail or phone to match',
    );
  }
  return null;
}

/**
 * Meta's click id as `fbc`; null when there is none that can be one. A bare one wants the instant
 * it was first seen, which the contract does not hand over: the time of the result stands in.
 */
function clickIdOf({ clickIds, at, phone }: WireResult): string | null {
  const { fbclid } = clickIds;
  if (typeof fbclid !== 'string' || holdsPhone(fbclid, phone)) return null;
  // Meta's own library may add one more short part at the end of a ready one.
  const ready = /^fb\.\d\.\d{13}\.([\w-]{1,500})(?:\.[A-Za-z][\w-]{0,15})?$/.exec(fbclid);
  const bare = ready ? ready[1] : fbclid;
  // Without a letter it is a number of somebody, not a click id.
  if (bare === undefined || !/^[\w-]{1,500}$/.test(bare) || !/[A-Za-z]/.test(bare)) return null;
  return ready ? fbclid : `fb.1.${readInstant(at)}.${fbclid}`;
}

/** Whom the result is about; empty when nothing can be matched. */
function userData(result: WireResult): Record<string, unknown> {
  const { platformLeadId, email, phone } = result;
  const parts = {
    lead_id: platformLeadId === null ? null : bareNumber(platformLeadId),
    em: hashEmail(email),
    ph: hashPhone(phone),
    fbc: clickIdOf(result),
  };
  return Object.fromEntries(Object.entries(parts).filter(([, value]) => value !== null));
}

/** The value of a customer won, in whole units of its own currency; null without one. */
function moneyOf({ kind, valueMinor, currency }: WireResult) {
  if (kind !== 'won' || !valueMinor || currency === null) return null;
  const digits = digitsOf(currency);
  return digits === null ? null : { value: toPlainDecimal(valueMinor, digits), currency };
}

function eventName({ kind, platformLeadId }: WireResult, hasValue: boolean): string {
  if (platformLeadId !== null) return LEAD_STAGES[kind];
  if (kind === 'qualified') return 'Lead';
  // Meta's `Purchase` must have a value.
  return hasValue ? 'Purchase' : 'won';
}

function eventOf(result: WireResult): object {
  const ofLead = result.platformLeadId !== null;
  const money = moneyOf(result);
  const customData = {
    ...(ofLead ? { event_source: 'crm', lead_event_source: 'ERP' } : {}),
    ...money,
  };
  return {
    event_name: eventName(result, money !== null),
    event_time: Math.floor(readInstant(result.at) / 1000),
    event_id: result.key,
    action_source: ofLead ? 'system_generated' : 'other',
    user_data: userData(result),
    ...(Object.keys(customData).length > 0 ? { custom_data: customData } : {}),
  };
}

/** The key goes out as it is. No message names it: it could hold what must not be seen. */
function checkKey({ key, phone }: WireResult): void {
  if (typeof key !== 'string' || !/^[A-Za-z0-9_:.-]{1,100}$/.test(key)) {
    throw new TypeError('the key of a result must be 1 to 100 of A-Z, a-z, 0-9, _, :, . and -');
  }
  if (holdsPhone(key, phone)) throw new TypeError('the key of a result holds its phone number');
}

export const listConversions: NonNullable<WireOperations['listConversions']> = {
  effect: 'read',
  build: (ctx, input) =>
    getRequest(`${actPath(ctx.accountId)}/adspixels`, { fields: 'id,name', ...pageQuery(input) }),
  parse: (_ctx, { cursor }, response) =>
    readAnswer(response, (json) => {
      const { items, nextCursor } = readPage(json, cursor);
      return {
        items: items.map((item) => ({ id: readId(item, 'id'), name: readText(item, 'name') })),
        nextCursor,
      };
    }),
};

/** One dataset takes every kind of result, so `kind` is not sent. */
export const createConversion: NonNullable<WireOperations['createConversion']> = {
  effect: 'change',
  build: (ctx, { name }) => postRequest(`${actPath(ctx.accountId)}/adspixels`, {}, { name }),
  parse: parseCreated,
};

export const sendResults: NonNullable<WireOperations['sendResults']> = {
  effect: 'change',
  build: (ctx, { conversionId, results }) => {
    if (results.length > MAX_RESULTS) {
      throw new TypeError(`one request takes at most ${MAX_RESULTS} results`);
    }
    // A broken clock would refuse every result; it breaks the contract instead.
    readInstant(ctx.now);
    results.forEach(checkKey);
    const data = results.filter((result) => refusalOf(result, ctx.now) === null).map(eventOf);
    return postRequest(`/${digits(conversionId)}/events`, {}, { data });
  },
  parse: (ctx, { results }, response) => {
    const answers = results.map((result) => ({
      key: result.key,
      error: refusalOf(result, ctx.now),
    }));
    const sent = answers.filter(({ error }) => error === null).length;
    const answer = readAnswer(response, (json) => {
      const count = wholeNumber(member(json, 'events_received'));
      if (count === null) throw new Error('events_received is no number');
      if (count !== sent) {
        throw new AnswerError('count_mismatch', `Meta counted ${count} of ${sent} results`);
      }
    });
    if (answer.ok) return { ok: true, value: answers };
    const { message, field } = answer.error;
    // Meta does not say which ones it took, and it may repeat what it was sent.
    const whole: WireError = {
      ...answer.error,
      message: wellFormed(withoutContacts(message).slice(0, MAX_MESSAGE)),
      field: field === null ? null : withoutContacts(field),
      outcome: 'unknown',
    };
    return {
      ok: true,
      value: answers.map(({ key, error }) => ({ key, error: error ?? whole })),
    };
  },
};
