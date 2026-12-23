// What became of the leads, told to TikTok (Q41.918, doc 1771101303285761). An address or a number
// leaves this file only as a hash and only with consent; no error and no refusal quotes the input.
import { fromAmount } from './amount.ts';
import { readAnswer } from './answer.ts';
import { type EventSource, readConversionId } from './conversions.ts';
import { readInstant } from './days.ts';
import { hashEmail, hashPhone, holdsPlain } from './hash.ts';
import { isId } from './ids.ts';
import { operation } from './operation.ts';
import { refuse } from './refuse.ts';
import { type Body, post } from './request.ts';
import words from './vendor/words.json' with { type: 'json' };
import type {
  SendResultsInput,
  SendResultsOutput,
  WireContext,
  WireError,
  WireResult,
} from './wire.ts';

/**
 * TikTok takes 1,000 events, but the gate's body holds 262,144 bytes. Measured with every field
 * filled by `test/max-results.test.ts`.
 */
export const MAX_RESULTS = 650;
/** Our own limit: no page of TikTok names one. */
const MAX_AGE_MS = 28 * 86_400_000;
/** The most digits of a telephone number (E.164); the lead ids of TikTok's answers have 19. */
const MAX_PHONE_DIGITS = 15;

/** What looks like an e-mail address, also as it stands in a link. */
const ADDRESS = /[^\s@](?:@|%40)[^\s@]{1,254}\.[^\s@]/i;

/** The name of each kind at TikTok. Offline events must be standard ones, CRM events our own. */
const EVENTS: Readonly<Record<EventSource, Partial<Record<WireResult['kind'], string>>>> = {
  crm: { qualified: 'qualified', won: 'won', lost: 'lost' },
  offline: { won: 'Purchase' },
};

/** Why one result stays out of the request while the others go. */
type Reason =
  | 'kind_not_supported'
  | 'no_match_key'
  | 'id_invalid'
  | 'day_invalid'
  | 'in_future'
  | 'too_old'
  | 'amount_invalid';

/** `field` is the name of a field, never a value. */
function leftOut(code: Reason, field: keyof WireResult): { error: WireError } {
  const message = `ads-wire-tiktok: ${code}: ${field}`;
  const error: WireError = {
    class: 'invalid',
    code,
    message,
    retryAfterMs: null,
    field,
    outcome: 'not_applied',
  };
  return { error };
}

/**
 * The value in the result's own currency. Undefined when there is none, when TikTok does not take
 * the currency, and when a JSON number cannot hold the amount exactly.
 */
function propertiesOf(ctx: WireContext, result: WireResult): Body | undefined {
  const { valueMinor, currency } = result;
  const table: Readonly<Record<string, number>> = words.resultCurrencies;
  if (valueMinor === null || currency === null || !Object.hasOwn(table, currency)) return undefined;
  const currencyDigits =
    currency === ctx.currency ? ctx.currencyDigits : (table[currency] as number);
  const value = Number(`${valueMinor}e-${currencyDigits}`);
  const exact = fromAmount(value, { currency, currencyDigits }, 'down') === valueMinor;
  return exact ? { currency, value } : undefined;
}

/**
 * The event of one result, or why it cannot go. `build` and `parse` both ask here, so that the
 * answer speaks of the same results as the request.
 */
function eventOf(
  ctx: WireContext,
  now: number,
  source: EventSource,
  result: WireResult,
): { event: Body } | { error: WireError } {
  const { key, kind, valueMinor, platformLeadId } = result;
  const names = EVENTS[source];
  if (!Object.hasOwn(names, kind)) return leftOut('kind_not_supported', 'kind');

  // Anything but a clear yes is no.
  const consent = result.consent === 'granted';
  const email = consent ? hashEmail(result.email) : undefined;
  const phone = consent ? hashPhone(result.phone) : undefined;
  const user = email === undefined && phone === undefined ? undefined : { email, phone };
  if (source === 'crm') {
    // Another text than TikTok's digits, an address for example, must not leave.
    const isLeadId = isId(platformLeadId);
    const isPhone =
      isLeadId &&
      platformLeadId.length <= MAX_PHONE_DIGITS &&
      holdsPlain(platformLeadId, null, result.phone);
    if (!isLeadId || isPhone) return leftOut('no_match_key', 'platformLeadId');
  } else if (user === undefined) {
    return leftOut('no_match_key', consent ? 'email' : 'consent');
  }
  // The key goes as it is. An address in it is one also when the result names no address.
  if (ADDRESS.test(key) || holdsPlain(key, result.email, result.phone)) {
    return leftOut('id_invalid', 'key');
  }

  const time = readInstant(result.at);
  if (time === null) return leftOut('day_invalid', 'at');
  if (time > now) return leftOut('in_future', 'at');
  if (now - time > MAX_AGE_MS) return leftOut('too_old', 'at');
  if (valueMinor !== null && (!Number.isSafeInteger(valueMinor) || valueMinor < 0)) {
    return leftOut('amount_invalid', 'valueMinor');
  }

  const event = {
    event: names[kind],
    event_time: Math.floor(time / 1_000),
    event_id: key,
    user,
    properties: propertiesOf(ctx, result),
    lead: source === 'crm' ? { lead_id: platformLeadId, lead_event_source: 'crm' } : undefined,
  };
  return { event };
}

function decide(ctx: WireContext, { conversionId, results }: SendResultsInput) {
  const { source, eventSetId } = readConversionId(conversionId);
  if (results.length > MAX_RESULTS) refuse('too_many', 'results');
  const now = readInstant(ctx.now) ?? refuse('day_invalid', 'now');
  const decided = results.map((result) => {
    // TikTok knows a repeated event by it.
    if (typeof result.key !== 'string' || result.key === '') refuse('id_invalid', 'key');
    return { key: result.key, ...eventOf(ctx, now, source, result) };
  });
  return { source, eventSetId, decided };
}

export const sendResults = operation<SendResultsInput, SendResultsOutput>({
  effect: 'change',
  build(ctx, input) {
    const { source, eventSetId, decided } = decide(ctx, input);
    return post('/event/track/', {
      event_source: source,
      event_source_id: eventSetId,
      data: decided.flatMap((entry) => ('event' in entry ? [entry.event] : [])),
    });
  },
  parse(ctx, input, response) {
    const { decided } = decide(ctx, input);
    const answer = readAnswer(response);
    // 20001 is "partially successful", without a word on which: nobody knows for any of them.
    const partly = !answer.ok && answer.error.code === '20001' ? answer.error : null;
    if (!answer.ok && partly === null) return answer;
    const value = decided.map((entry) => ({
      key: entry.key,
      error: 'error' in entry ? entry.error : partly,
    }));
    return { ok: true, value };
  },
});
