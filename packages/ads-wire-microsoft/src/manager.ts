// Accounts under our own customer. `ctx.accountId` is our customer's id here. An account can never be
// unlinked from us, so a second one by mistake stays: every doubt has the outcome `unknown`.
import { readAccounts, searchAccounts } from './accounts.ts';
import { faultOf, unreadable } from './errors.ts';
import { isKnownCurrency } from './money.ts';
import type { WireNote } from './note.ts';
import { checkMarker } from './objects.ts';
import { customerRequest, idFrom, idText, isObject, readJson, refuse } from './request.ts';
import { toVendorZone } from './time-zones.ts';
import markets from './vendor/markets.json' with { type: 'json' };
import type { CreateAccountInput, WireManager } from './wire.ts';

/** `Customer.Industry`. */
const TRADES = [
  'AgencySalesHouse',
  'Automotive',
  'ConsumerPackagedGoods',
  'Education',
  'Entertainment',
  'FinancialServices',
  'FoodServices',
  'Gaming',
  'GovernmentNonprofitPolitical',
  'Healthcare',
  'NA',
  'Other',
  'Pharmaceuticals',
  'PublishingAndWebMedia',
  'RealEstate',
  'Retail',
  'Services',
  'Technology',
  'Telecommunications',
  'TravelHospitality',
];
const LANGUAGE_OF_COUNTRY = new Map(Object.entries(markets));
/** Where an address needs its state and postal code. Of other countries Microsoft names no list. */
const WITH_STATES = ['US', 'CA'];
const LINE_LENGTH = 35;
const LINES = 4;

// ---------- the address ----------

/** The text without white space around it; refused when it is too long, or empty but needed. */
function textOf(value: string, field: string, max: number, needed: boolean): string {
  const text = value.trim();
  if (needed && text === '') refuse('missing_field', field, 'This field may not be empty.');
  if (text.length > max) refuse('too_long', field, `Microsoft takes at most ${max} characters.`);
  return text;
}

/** The street in up to four lines, each as full as its words allow. */
function linesOf(street: string): Record<string, string> {
  const field = 'advertiser.street';
  const lines: string[] = [];
  for (const word of textOf(street, field, Number.POSITIVE_INFINITY, true).split(/\s+/)) {
    const longer = `${lines.at(-1)} ${word}`;
    if (lines.length > 0 && longer.length <= LINE_LENGTH) lines[lines.length - 1] = longer;
    else lines.push(word);
  }
  if (lines.length > LINES || lines.some((line) => line.length > LINE_LENGTH)) {
    refuse('too_long', field, 'The street does not fit into 4 lines of 35 characters.');
  }
  return Object.fromEntries(lines.map((line, i) => [`Line${i + 1}`, line]));
}

function addressOf({ advertiser, country }: CreateAccountInput) {
  const withStates = WITH_STATES.includes(country);
  const prefix = `${country}-`;
  const region = advertiser.region.trim();
  const state = region.startsWith(prefix) ? region.slice(prefix.length) : region;
  const postalCode = textOf(advertiser.postalCode, 'advertiser.postalCode', 10, withStates);
  return {
    BusinessName: textOf(advertiser.legalName, 'advertiser.legalName', 100, true),
    ...linesOf(advertiser.street),
    City: textOf(advertiser.city, 'advertiser.city', 35, true),
    StateOrProvince:
      textOf(state, 'advertiser.region', Number.POSITIVE_INFINITY, withStates) || null,
    PostalCode: postalCode || null,
    CountryCode: country,
  };
}

// ---------- operations ----------

/** Does one of the two ids say that something was made, even one that cannot be read? */
const saysMade = (body: Record<string, unknown>) =>
  [body.CustomerId, body.AccountId].some(
    (id) => ![undefined, null, 0, '0', ''].includes(id as null),
  );

export const createAccount: NonNullable<WireManager['createAccount']> = {
  effect: 'change',
  build(ctx, input) {
    const { name, marker, advertiser, country } = input;
    if (input.billingId !== null) {
      refuse('not_supported', 'billingId', "Microsoft takes the invoice of the manager's account.");
    }
    checkMarker(marker);
    if (!name.includes(marker)) {
      refuse('marker_missing', 'name', 'Without its marker the account could not be found again.');
    }
    if (name.length > 90) refuse('too_long', 'name', 'Microsoft takes at most 90 characters.');
    if (!TRADES.includes(advertiser.trade)) {
      refuse('unknown_trade', 'advertiser.trade', "The trade is not one of Microsoft's twenty.");
    }
    const language =
      LANGUAGE_OF_COUNTRY.get(country) ??
      refuse('unknown_country', 'country', 'Microsoft names no market language for this country.');
    // Such an account could never be unlinked, and no amount could be sent in it.
    if (!isKnownCurrency(input.currency)) {
      refuse('bad_currency', 'currency', 'This currency is not known.');
    }
    const parent = idText(ctx.accountId, 'accountId');
    return customerRequest(ctx, 'POST', 'Customer/Signup', {
      ParentCustomerId: parent,
      Customer: {
        Name: name,
        Industry: advertiser.trade,
        MarketCountry: country,
        MarketLanguage: language,
      },
      Account: {
        Name: name,
        ParentCustomerId: parent,
        CurrencyCode: input.currency,
        TimeZone: toVendorZone(input.timeZone, 'account'),
        BusinessAddress: addressOf(input),
      },
    });
  },
  parse(_ctx, _input, response) {
    const body = readJson(response);
    const accountId = isObject(body) ? idFrom(body.AccountId) : null;
    const fault = faultOf(response, null);
    if (fault !== null) {
      // An error beside an account: "not applied" would lead to a second one.
      if (accountId !== null) return { ok: false, error: unreadable('AccountId') };
      const inDoubt = isObject(body) && saysMade(body);
      return { ok: false, error: inDoubt ? { ...fault, outcome: 'unknown' } : fault };
    }
    return accountId === null
      ? { ok: false, error: unreadable('AccountId') }
      : { ok: true, value: { accountId } };
  },
};

export const findAccounts: WireManager['findAccounts'] = {
  effect: 'read',
  build(ctx, { cursor, marker }) {
    if (marker === null) {
      const ours = idText(ctx.accountId, 'accountId');
      return searchAccounts(
        ctx,
        [{ Field: 'CustomerId', Operator: 'Equals', Value: ours }],
        cursor,
      );
    }
    checkMarker(marker);
    return searchAccounts(
      ctx,
      [{ Field: 'AccountName', Operator: 'Contains', Value: marker }],
      cursor,
    );
  },
  parse(_ctx, { cursor, marker }, response) {
    const answer = readAccounts(response, cursor);
    if (!answer.ok || marker === null) return answer;
    const { items, nextCursor } = answer.value;
    // It may be ours: "not found" would lead to a second account.
    if (items.some(({ name }) => name === '')) return { ok: false, error: unreadable('Accounts') };
    return {
      ok: true,
      value: { items: items.filter(({ name }) => name.includes(marker)), nextCursor },
    };
  },
};

// ---------- notes ----------

const PAGES = 'https://learn.microsoft.com/en-us/advertising/customer-management-service';

export const MANAGER_NOTES: Record<string, WireNote> = {
  createAccount: {
    page: `${PAGES}/signupcustomer?view=bingads-13`,
    read: '2026-12-22',
    confirmed: false,
    note:
      'Makes a new customer and its first account under ctx.accountId, our own customer. Not sent, because ' +
      'Microsoft has no field for them: phone, websiteUrl, identityId. Refused: a billingId (Microsoft ' +
      'takes our invoice), a name without its marker (12 characters, no white space), a trade that is not ' +
      "one of Microsoft's twenty, a " +
      'country without a market language, a currency we do not know (three capital letters), an unknown time ' +
      'zone, an empty legal name, street or city, in ' +
      'the US and Canada an empty region or postal code, and every text that is too long (name 90, legal ' +
      'name 100, city 35, postal code 10, street 4 lines of 35). White space around a part of the address ' +
      'falls away, and in the street several spaces or a line break count as one space. In other countries ' +
      'an empty region or postal code is sent as null; where Microsoft needs one, it refuses. The address ' +
      'decides the tax; an aggregator gives its own, an agency that of the client. An answer without a ' +
      'readable id has the outcome unknown: the account may exist, can be missing from lists for 5 minutes ' +
      'and can never be unlinked from us. So wait and look with findAccounts by marker before it is made again. Open: ' +
      'one page calls the Aggregator role required, another says it is "typically" needed; without it ' +
      'expect a refusal of class permission. A new account is a Draft, and not usable, until Microsoft has ' +
      'checked the payment.',
  },
  findAccounts: {
    page: `${PAGES}/searchaccounts?view=bingads-13`,
    read: '2026-12-22',
    confirmed: false,
    note:
      'A short or empty list proves nothing. Before an account is made again only the search by marker ' +
      'counts, on all its pages, and not before 5 minutes have passed, because a new account can be ' +
      'missing for that long. By marker: the accounts our user reaches whose name holds the marker exactly ' +
      'as written; an account without a readable name makes the answer unreadable, because it could be ' +
      'ours. With marker null: a search by our customer id; whether that finds the accounts in the ' +
      'customers under us is not confirmed. managerId is the new customer, which all later calls need. ' +
      'A page has 100 accounts and can be empty here although another follows: go by nextCursor.',
  },
};
