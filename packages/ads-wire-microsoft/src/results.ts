// Goals for results, and the results themselves: won and qualified customers sent back to Microsoft.
// Every input gets an answer of its own; what the wire does not send is refused entry by entry.
import { createdId } from './create.ts';
import { changeResult, unreadable } from './errors.ts';
import { hashedEmail, hashedPhone, valueCutter } from './hash.ts';
import { checkCurrency, currencyDoubt, toVendor } from './money.ts';
import type { WireNote } from './note.ts';
import { MAX_LIST_BYTES, readRows } from './objects.ts';
import { campaignRequest, heldContext, isDay, isObject, refusal, refuse } from './request.ts';
import type {
  SendResultsInput,
  WireContext,
  WireError,
  WireOperations,
  WireResult,
} from './wire.ts';

const GOAL_NAME_LENGTH = 100;
/**
 * The most results in one request: the largest multiple of 50 of the longest entries that fits
 * 262,144 bytes. `maxResults is measured` in results.test.ts proves it with finished requests.
 */
export const MAX_RESULTS = 350;
const MAX_AGE_MS = 90 * 24 * 60 * 60 * 1000;
const CURRENCY = /^[A-Z]{3}$/;

// ---------- goals ----------

/**
 * A goal is named by its name everywhere. Control characters and halves of pairs take six bytes in
 * JSON; without them `MAX_RESULTS` entries always fit.
 */
function checkGoalName(name: string, field: string): string {
  if (name.trim() === '') refuse('missing_field', field, 'The name of the goal is missing.');
  if (name.length > GOAL_NAME_LENGTH) {
    refuse('too_long', field, `Microsoft takes at most ${GOAL_NAME_LENGTH} characters.`);
  }
  if (/[\p{Cc}\p{Cs}]/u.test(name)) {
    refuse('bad_name', field, 'The name of the goal holds a control character or a broken one.');
  }
  return name;
}

const GOAL_CATEGORIES = new Map<string, string>([
  ['won', 'Purchase'],
  ['qualified', 'SubmitLeadForm'],
]);
const OFFLINE_TYPES: readonly unknown[] = ['OfflineConversion', 'OfflineConversionGoal'];

export const listConversions: NonNullable<WireOperations['listConversions']> = {
  effect: 'read',
  build(ctx, { cursor }) {
    if (cursor !== null) {
      refuse('bad_cursor', 'cursor', 'This list has one page, so there is no cursor.');
    }
    const body = { ConversionGoalIds: null, ConversionGoalTypes: 'OfflineConversion' };
    return campaignRequest(ctx, 'POST', 'ConversionGoals/QueryByIds', body, MAX_LIST_BYTES);
  },
  parse(_ctx, _input, response) {
    const answer = readRows(response, 'ConversionGoals');
    if ('fault' in answer) return { ok: false, error: answer.fault };
    if (answer.partial !== null) return { ok: false, error: answer.partial };
    const broken = { ok: false, error: unreadable('ConversionGoals') } as const;
    if (answer.rows === null) return broken;
    const items: { id: string; name: string }[] = [];
    for (const row of answer.rows) {
      if (row === null) continue;
      if (!isObject(row)) return broken;
      const { Name: name, Type: type, Status: status } = row;
      if (typeof type !== 'string' || typeof status !== 'string') return broken;
      if (!OFFLINE_TYPES.includes(type) || status !== 'Active') continue;
      if (typeof name !== 'string' || name === '') return broken;
      items.push({ id: name, name });
    }
    return { ok: true, value: { items, nextCursor: null } };
  },
};

export const createConversion: NonNullable<WireOperations['createConversion']> = {
  effect: 'change',
  build(given, { name, kind }) {
    const ctx = heldContext(given);
    const goal = {
      Type: 'OfflineConversion',
      Name: checkGoalName(name, 'name'),
      GoalCategory:
        GOAL_CATEGORIES.get(kind) ??
        refuse('not_supported', 'kind', 'A goal is for won or qualified customers.'),
      CountType: 'All',
      ConversionWindowInMinutes: 129_600,
      Revenue: {
        Type: 'VariableValue',
        CurrencyCode: CURRENCY.test(ctx.currency)
          ? ctx.currency
          : refuse('bad_currency', 'currency', 'A currency is three capital letters.'),
      },
      Scope: 'Account',
      // Without it a result that has only a hash counts nothing.
      IsEnhancedConversionsEnabled: true,
      Status: 'Active',
    };
    return campaignRequest(ctx, 'POST', 'ConversionGoals', { ConversionGoals: [goal] });
  },
  parse(_ctx, { name }, response) {
    const made = createdId(response, 'ConversionGoalIds');
    return made.ok ? { ok: true, value: { id: name } } : made;
  },
};

// ---------- which results go ----------

/**
 * `YYYY-MM-DDTHH:MM:SS`, up to three decimals and `Z`, as milliseconds; null for no such instant and
 * for what is no text, which `exec` would turn into one or throw on.
 */
function instant(text: unknown): number | null {
  if (typeof text !== 'string') return null;
  const match =
    /^([0-9-]{10})T((?:[01][0-9]|2[0-3]):[0-5][0-9]:[0-5][0-9])(?:\.([0-9]{1,3}))?Z$/.exec(text);
  if (match === null) return null;
  const [, day = '', time, decimals = ''] = match;
  return isDay(day) ? Date.parse(`${day}T${time}.${decimals.padEnd(3, '0')}Z`) : null;
}

/** Why nothing can be said about any result of this context. */
const NO_PRESENT = [
  'bad_time',
  'now',
  'The present time is no instant like 2027-01-31T15:00:00Z.',
] as const;

function refusedTime(now: number, at: string): WireError | null {
  const time = instant(at);
  if (time === null) {
    return refusal('bad_time', 'at', 'The time is no instant like 2027-01-31T15:00:00Z.');
  }
  if (time < now - MAX_AGE_MS) {
    return refusal('too_old', 'at', 'Microsoft takes results of the last 90 days only.');
  }
  return time > now ? refusal('in_future', 'at', 'The time lies in the future.') : null;
}

type Value = { ConversionValue?: number; ConversionCurrencyCode?: string };

function worthOf(ctx: WireContext, result: WireResult): { value: Value } | { error: WireError } {
  const { valueMinor, currency } = result;
  const badValue = (message: string) => ({ error: refusal('bad_value', 'valueMinor', message) });
  if (valueMinor === null) return { value: {} };
  if (!Number.isSafeInteger(valueMinor) || valueMinor < 0) {
    return badValue('The value is a whole number of minor units, 0 or more.');
  }
  if (currency !== ctx.currency) {
    const message = "The value is not in the account's currency.";
    return { error: refusal('currency_mismatch', 'currency', message) };
  }
  try {
    const amount = toVendor(valueMinor, ctx.currencyDigits, 'valueMinor');
    return { value: { ConversionValue: amount, ConversionCurrencyCode: currency } };
  } catch {
    return badValue('The value is too large to be sent without a change.');
  }
}

type Decision = { entry: Record<string, unknown> } | { error: WireError };

function decide(ctx: WireContext, now: number, goal: string, result: WireResult): Decision {
  if (result.consent !== 'granted') {
    return { error: refusal('no_consent', 'consent', 'There is no consent for this result.') };
  }
  if (!GOAL_CATEGORIES.has(result.kind)) {
    const message = 'Only won and qualified customers are sent.';
    return { error: refusal('not_supported', 'kind', message) };
  }
  const refused = refusedTime(now, result.at);
  if (refused !== null) return { error: refused };
  const worth = worthOf(ctx, result);
  if ('error' in worth) return worth;

  const { msclkid = '' } = result.clickIds;
  const click = /^[A-Za-z0-9_-]{1,64}$/.test(msclkid) ? msclkid : null;
  const email = result.email === null ? null : hashedEmail(result.email);
  const phone = result.phone === null ? null : hashedPhone(result.phone);
  if (click === null && email === null && phone === null) {
    const message = 'There is no click id of Microsoft, and no e-mail or phone that can be read.';
    return { error: refusal('no_match_key', null, message) };
  }
  return {
    entry: {
      ConversionName: goal,
      ConversionTime: result.at,
      ...(click === null ? {} : { MicrosoftClickId: click }),
      ...worth.value,
      ...(email === null ? {} : { HashedEmailAddress: email }),
      ...(phone === null ? {} : { HashedPhoneNumber: phone }),
    },
  };
}

/** One decision per input, in order. `build` and `parse` both ask it, so an `Index` fits its entry. */
const plan = (ctx: WireContext, now: number, input: SendResultsInput): Decision[] =>
  input.results.map((result) => decide(ctx, now, input.conversionId, result));

/** An error of Microsoft's without the values and hashes of the customers. */
function withoutValues(error: WireError, cut: ReturnType<typeof valueCutter>): WireError {
  // The limits are those of `errors.ts`. Microsoft's numbers have at most 6 digits, no telephone
  // number so few: such a code stays, or a value like "5604" would take it away.
  const kept = /^[0-9]{1,6}$/.test(error.code) ? error.code : cut(error.code, 100).trim();
  const code = kept || 'withheld';
  // Without a text of Microsoft's the message quotes the code, which may end in half a value.
  const quoted = error.message.replaceAll(error.code, () => code);
  // The limit moves with the length: a text that was shortened still counts as shortened.
  const message = cut(quoted, 1000 + quoted.length - error.message.length).trim();
  return {
    ...error,
    code,
    message: message || "Microsoft's message held a customer's data and is left out.",
    field: error.field === null ? null : cut(error.field, 1000).trim() || null,
  };
}

export const sendResults: NonNullable<WireOperations['sendResults']> = {
  effect: 'change',
  build(given, input) {
    const ctx = heldContext(given);
    // For results without a value too, so that one context is right or wrong for all of them.
    checkCurrency(ctx);
    checkGoalName(input.conversionId, 'conversionId');
    if (input.results.length > MAX_RESULTS) {
      refuse('too_many', 'results', `At most ${MAX_RESULTS} results go in one request.`);
    }
    const now = instant(ctx.now) ?? refuse(...NO_PRESENT);
    return campaignRequest(ctx, 'POST', 'OfflineConversions/Apply', {
      OfflineConversions: plan(ctx, now, input).flatMap((d) => ('entry' in d ? [d.entry] : [])),
    });
  },
  parse(given, input, response) {
    const ctx = heldContext(given);
    const now = instant(ctx.now);
    // `plan` looks at the currency and the time. `build` refuses a context without them, so it changed
    // in between, and nobody knows which entries were sent.
    const doubt = currencyDoubt(ctx, 'change');
    if (doubt !== null || now === null) {
      const error: WireError = doubt ?? { ...refusal(...NO_PRESENT), outcome: 'unknown' };
      return { ok: true, value: input.results.map(({ key }) => ({ key, error })) };
    }
    const decisions = plan(ctx, now, input);
    const sent = decisions.filter((decision) => 'entry' in decision).length;
    // For an empty list Microsoft's answer says nothing (it refuses one with 5600).
    const answer = changeResult(response, 'PartialErrors', sent);
    let cut: ReturnType<typeof valueCutter> | null = null;
    // One error may stand on every entry: it is cleaned once.
    const cleaned = new Map<WireError, WireError>();
    const clean = (error: WireError) => {
      cut ??= valueCutter(input.results);
      const known = cleaned.get(error) ?? withoutValues(error, cut);
      cleaned.set(error, known);
      return known;
    };
    let index = -1;
    const value = decisions.map((decision, i) => {
      const { key } = input.results[i] as WireResult;
      if ('error' in decision) return { key, error: decision.error };
      index += 1;
      const error = answer.ok ? (answer.errors[index] ?? null) : answer.error;
      return { key, error: error === null ? null : clean(error) };
    });
    return { ok: true, value };
  },
};

// ---------- notes ----------

const PAGES = 'https://learn.microsoft.com/en-us/advertising/campaign-management-service';

export const RESULT_NOTES: Record<string, WireNote> = {
  listConversions: {
    page: `${PAGES}/getconversiongoalsbyids?view=bingads-13`,
    read: '2026-12-22',
    confirmed: true,
    note:
      'Lists the goals of the account that take results: offline goals that are active, all in one ' +
      'page. The id is the name of the goal, because results name it so; the number is not given. ' +
      'Goals of other kinds and paused goals are left out, so a name that is missing here can still ' +
      'be taken. A goal that was not made here may lack IsEnhancedConversionsEnabled: a result with ' +
      'only hashes then counts nothing, and this list does not show it. A partial error, a missing ' +
      'list and a goal without a kind, a status or a name are an error, never a ' +
      'shorter list. Refused: a cursor.',
  },
  createConversion: {
    page: `${PAGES}/addconversiongoals?view=bingads-13`,
    read: '2026-12-22',
    confirmed: true,
    note:
      'Makes an active offline goal of the account: counts every result, up to 90 days after the ' +
      'click, with the value of each result in the currency of the account; the category is Purchase ' +
      'for won and SubmitLeadForm for qualified. The id is the name that was sent. A name must be ' +
      'unique in the whole customer, not only in the account: with several accounts under one ' +
      'customer the second gets 5317 (conflict), so the caller chooses names that differ. Refused: an ' +
      'empty name, one over 100 characters or with control or broken characters. Making a goal switches ' +
      'MSCLKIDAutoTaggingEnabled on for the account. Results are taken only two hours later (5615). ' +
      'After the outcome unknown look with listConversions before it is made again.',
  },
  sendResults: {
    page: `${PAGES}/applyofflineconversions?view=bingads-13`,
    read: '2026-12-22',
    confirmed: false,
    note:
      `At most ${MAX_RESULTS} results in one request, measured, not Microsoft's 1,000: the largest ` +
      'multiple of 50 of the longest entries that fits 262,144 bytes (test "maxResults is measured: the ' +
      'longest entries fit, 50 more do not"). With a goal name in plain ASCII 530 of the longest would ' +
      'fit. More are refused (too_many), and so is a conversionId that is empty, over 100 characters or ' +
      'holds control or broken characters. ' +
      'The answer is always ok, with one entry for each input: the caller must look there also for an ' +
      'error of the whole request, class auth and rate included, which stands on every entry that was ' +
      'sent. An error that names no entry stands there too, of several with the outcome unknown. Pass the ' +
      'same ctx (its now) to build and parse, its currency too: with another one that can be read errors ' +
      'land on the wrong entry, and a result that was sent can look refused (not_applied). ' +
      'Refused by the wire, entry by entry, in this order: no_consent (Microsoft has no field for ' +
      'consent), not_supported (lost), bad_time (at is YYYY-MM-DDTHH:MM:SS with up to three decimals ' +
      'and Z), too_old (over 90 days), in_future, bad_value, currency_mismatch (a value in another ' +
      'currency than that of the account, or in none), no_match_key. If nothing is left an empty list ' +
      'is sent, and the answer is only the refusals. ' +
      'Not sent: key and platformLeadId (no field), click ids other than msclkid, an msclkid that is ' +
      'not 1 to 64 letters, digits, - or _, an e-mail or phone that cannot be read, a phone without ' +
      'country code. Without valueMinor neither value nor currency is sent, and Microsoft counts the ' +
      "goal's own value. " +
      'E-mail and phone leave only as SHA-256: the e-mail trimmed, in lower case, without the part from ' +
      'the first + and without dots before the @, for every domain; the phone in E.164 with its plus ' +
      "sign. These rules stand in Microsoft's guide on website events and are unconfirmed here. A wrong " +
      'one misses a match or, where a provider tells a.b@ and ab@ apart, can meet another person; no ' +
      "error says so. Values and hashes are cut out of Microsoft's error texts. " +
      'at is sent letter for letter, because Microsoft ignores a repeat by click id and time only, ' +
      'without an error. For an entry with only hashes a repeat may count twice (unconfirmed): do not ' +
      'repeat it after the outcome unknown. 5615 (the goal is younger than two hours) is class invalid ' +
      'but works later. ' +
      'Without auto-tagging (MSCLKIDAutoTaggingEnabled) no msclkid ever arrives: it is on for a new ' +
      'account and goes on when a goal is made; TADB2 reads and sets it for older ones. No page shows ' +
      'the answer when all went well.',
  },
};
