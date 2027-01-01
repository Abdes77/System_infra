// Reports leads that became something back to Google, through Data Manager (Q41.624, with C15 and
// C16 and `sendResults` in docs/research/advertising-wire-google.md). The one place where personal
// data leaves: only hashed, and only without a click id. Google takes a request as a whole or not
// at all, so one wrong event keeps all others back.
import { ACCOUNT_REASONS, decidingViolation, TOO_NEW_REASON, violationsOf } from './errors.ts';
import { hashedEmail, hashedPhone } from './hash.ts';
import { accountNamed, digits, holdsPlaceholder } from './ids.ts';
import { digitsFor, digitsOf, toUnits } from './money.ts';
import { operation } from './operation.ts';
import type { JsonObject } from './read.ts';
import { refusal, refusalError, refusalRequest } from './refuse.ts';
import { dataPost } from './request.ts';
import { localText } from './time.ts';
import type {
  SendResultsInput,
  SendResultsOutput,
  WireAnswer,
  WireContext,
  WireError,
  WireOperations,
  WireResponse,
  WireResult,
} from './wire.ts';

/**
 * The most results of one request: the largest multiple of 50 full entries that fits `BODY_BYTES`.
 * Measured by the test `measured: the largest sendResults body fits the gate`.
 */
export const MAX_RESULTS = 450;

const KEY_BYTES = 100;
const CLICK_ID_BYTES = 200;
const KEPT_MS = 90 * 86_400_000;
const KINDS: readonly string[] = ['qualified', 'won', 'lost'];
/** Google's click ids; the first that is there is used. */
const CLICK_IDS = ['gclid', 'gbraid', 'wbraid'] as const;
/** The signs of a click id, percent signs of an address with them. */
const CLICK_ID = /^[A-Za-z0-9_.~%=+-]+$/;
/** What no click id looks like: an e-mail address, or nothing but a phone number. */
const PERSONAL = /@|^(?:tel:)?[\s\d+()./\p{Pd}]{7,}$/iu;
/** Google names an event by its number among those sent (OP13). */
const EVENT = /^(?:events\.)?events\[(\d+)\]/;

const NOT_PROCESSED: WireError = {
  // Send it again without the wrong one; `transient` would leave open whether it arrived.
  class: 'rate',
  code: 'not_processed',
  message: 'Google processed none of the results, because another one of the request was wrong.',
  retryAfterMs: null,
  field: null,
  outcome: 'not_applied',
};

/** What becomes of one result: an event that is sent, or the wire's own refusal. */
type Place = { event: JsonObject; refused: null } | { event: null; refused: WireError };

const refused = (code: string, field: string, message: string): Place => ({
  event: null,
  refused: refusalError(refusal(code, field, message)),
});

function instantOf(value: string, what: string): number {
  try {
    localText(value, 'UTC');
  } catch {
    throw new TypeError(`${what} is not an instant`);
  }
  return Date.parse(value);
}

/** The bytes a text takes between its quotes in the body, so that the limits hold for any text. */
const jsonBytes = (text: string): number =>
  new TextEncoder().encode(JSON.stringify(text)).length - 2;

/**
 * Whether a click id is personal data. It is looked at without its percent signs, also when they were
 * encoded again (`%2540`), and with wide letters as plain ones. What is sent stays as it was.
 */
function isPersonal(id: string): boolean {
  const text = id
    .replace(/%(?:25)+/g, '%')
    .replace(/(?:%[\da-f]{2})+/gi, (run) =>
      new TextDecoder().decode(
        Uint8Array.from(run.slice(1).split('%'), (hex) => Number.parseInt(hex, 16)),
      ),
    );
  return PERSONAL.test(text.normalize('NFKC'));
}

/** It comes from the address a visitor opened, so anything can stand in it. */
const isClickId = (id: string): boolean =>
  CLICK_ID.test(id) && accountNamed(id) === null && !isPersonal(id);

function clickIdOf(clickIds: WireResult['clickIds']): { name: string; id: string } | null {
  for (const name of CLICK_IDS) {
    const id = clickIds[name];
    if (typeof id === 'string' && isClickId(id)) return { name, id };
  }
  return null;
}

/** Hashes only. What cannot be read is left out: the hash of nothing passes Google's check. */
function identifiersOf({ email, phone }: WireResult): JsonObject[] {
  const emailAddress = email === null ? null : hashedEmail(email);
  const phoneNumber = phone === null ? null : hashedPhone(phone);
  return [
    ...(emailAddress === null ? [] : [{ emailAddress }]),
    ...(phoneNumber === null ? [] : [{ phoneNumber }]),
  ];
}

const isCurrency = (value: unknown): value is string =>
  typeof value === 'string' && digitsOf(value) !== null;

function amountOf(ctx: WireContext, { valueMinor, currency: own }: WireResult): JsonObject {
  if (valueMinor === null) return {};
  const currency = own ?? ctx.currency;
  // One that nobody knows was refused before; that of the account throws here.
  const digits = currency === ctx.currency ? digitsFor(ctx) : (digitsOf(currency) as number);
  return { conversionValue: toUnits(valueMinor, digits), currency };
}

function placeOf(ctx: WireContext, result: WireResult, now: number): Place {
  const { key, kind, currency } = result;
  if (typeof key !== 'string' || key === '') throw new TypeError('key is empty');
  if (!KINDS.includes(kind)) throw new TypeError('kind is not known');
  const at = instantOf(result.at, 'at');

  if (kind === 'lost') return refused('not_supported', 'kind', 'Google takes no lost results.');
  if (jsonBytes(key) > KEY_BYTES) {
    return refused('key_too_long', 'key', `A key has at most ${KEY_BYTES} characters.`);
  }
  if (accountNamed(key) !== null || holdsPlaceholder(key)) {
    // It would keep all others of the request back.
    return refused('text_not_valid', 'key', 'A key cannot read like an account or a credential.');
  }
  if (at > now) {
    return refused('in_future', 'at', 'The time of a result cannot be later than now.');
  }
  if (at < now - KEPT_MS) return refused('too_old', 'at', 'A result can be at most 90 days old.');
  if (currency !== null && !isCurrency(currency)) {
    return refused(
      'currency_not_valid',
      'currency',
      'The currency is not one we know by its three capital letters.',
    );
  }
  const click = clickIdOf(result.clickIds);
  if (click !== null && jsonBytes(click.id) > CLICK_ID_BYTES) {
    const message = `A click id has at most ${CLICK_ID_BYTES} characters.`;
    return refused('click_id_too_long', `clickIds.${click.name}`, message);
  }
  // With a click id e-mail and phone are not even read.
  const userIdentifiers = click === null ? identifiersOf(result) : [];
  if (click === null && userIdentifiers.length === 0) {
    const message = 'The result has no click id, e-mail or phone that Google can use.';
    return refused('no_match_key', 'clickIds', message);
  }
  const event: JsonObject = {
    transactionId: key,
    eventTimestamp: new Date(at).toISOString(),
    eventSource: 'WEB',
    ...amountOf(ctx, result),
    ...(click === null
      ? { userData: { userIdentifiers } }
      : { adIdentifiers: { [click.name]: click.id } }),
  };
  // Not known is never claimed: then the account's own setting counts.
  if (result.consent === 'granted') {
    event.consent = { adUserData: 'CONSENT_GRANTED', adPersonalization: 'CONSENT_GRANTED' };
  }
  return { event, refused: null };
}

/** One place for each result, in the order of the input. */
function placesOf(ctx: WireContext, { conversionId, results }: SendResultsInput): Place[] {
  digits(conversionId, 'conversionId');
  if (results.length < 1 || results.length > MAX_RESULTS) {
    throw new TypeError(`results does not have 1 to ${MAX_RESULTS} entries`);
  }
  const now = instantOf(ctx.now, 'now');
  return results.map((result) => placeOf(ctx, result, now));
}

const eventsOf = (places: readonly Place[]): JsonObject[] =>
  places.flatMap(({ event }) => (event === null ? [] : [event]));

/** An answer for each result; `errorOfEvent` gets the number of an event among those sent. */
function answered(
  { results }: SendResultsInput,
  places: readonly Place[],
  errorOfEvent: (event: number) => WireError | null,
): WireAnswer<SendResultsOutput> {
  let sent = 0;
  const value = places.map((place, i) => ({
    key: (results[i] as WireResult).key,
    error: place.refused ?? errorOfEvent(sent++),
  }));
  return { ok: true, value };
}

/** The number of the event a violation names, or null when it names none that was sent. */
function eventIn({ field }: WireError, sent: number): number | null {
  const match = EVENT.exec(field ?? '');
  const event = match === null ? sent : Number(match[1]);
  return event < sent ? event : null;
}

/** What Google finds wrong with single events, or null when its answer is one for all of them. */
function blamed(
  input: SendResultsInput,
  places: readonly Place[],
  response: WireResponse,
): WireAnswer<SendResultsOutput> | null {
  const violations = violationsOf(response);
  if (violations.length === 0) return null;
  // Too new is the conversion, not the event, whatever Google names (C15).
  if (violations.some(({ code }) => code === TOO_NEW_REASON)) return null;
  const sent = eventsOf(places).length;
  // What names no event speaks for all: then no single result may be blamed (OP13).
  const forAll = decidingViolation(violations.filter((one) => eventIn(one, sent) === null));
  if (forAll !== undefined) return { ok: false, error: forAll };
  // Terms nobody accepted count whatever the status is (C16).
  const isCertain =
    response.status === 400 || violations.every(({ code }) => ACCOUNT_REASONS.includes(code));
  if (!isCertain) return null;
  const errors = new Map<number, WireError>();
  for (const violation of violations) {
    const event = eventIn(violation, sent) as number;
    if (!errors.has(event)) errors.set(event, violation);
  }
  return answered(input, places, (event) => errors.get(event) ?? { ...NOT_PROCESSED });
}

const sending: NonNullable<WireOperations['sendResults']> = operation({
  effect: 'change',
  textsApart: true,
  build(ctx, input) {
    const events = eventsOf(placesOf(ctx, input));
    if (events.length === 0) return refusalRequest(ctx);
    const account = (accountId: string) => ({ accountType: 'GOOGLE_ADS', accountId });
    const destination = {
      operatingAccount: account(digits(ctx.accountId, 'accountId')),
      loginAccount: account(digits(ctx.managerId ?? ctx.accountId, 'managerId')),
      productDestinationId: digits(input.conversionId, 'conversionId'),
    };
    return dataPost(ctx, '/events:ingest', {
      destinations: [destination],
      encoding: 'HEX',
      events,
    });
  },
  // Accepted, not counted yet: Google works on the events later.
  read: (ctx, input) => answered(input, placesOf(ctx, input), () => null),
});

export const sendResults: NonNullable<WireOperations['sendResults']> = {
  ...sending,
  parse(ctx, input, response) {
    try {
      const places = placesOf(ctx, input);
      // The harmless read says nothing about the results, so its answer is not looked at (Q41.606).
      if (eventsOf(places).length === 0) return answered(input, places, () => null);
      const isRefused = response.status < 200 || response.status >= 300;
      const answer = isRefused ? blamed(input, places, response) : null;
      if (answer !== null) return answer;
    } catch {
      // An input that breaks the contract: below it becomes an error, never a throw.
    }
    return sending.parse(ctx, input, response);
  },
};
