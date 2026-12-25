// Which places of Google a person may post for, and whether Google still answers for one by its name
// (docs/research/posting-google.md, `### accounts`, `### places`). Google keeps places below accounts, so
// the two levels are walked with `next`: it names the accounts whose places are still to be asked (the
// first one is asked next), the token of the next page of its places and that of the next page of
// accounts. The step may have passed through a browser: it is read strictly, for what stands in it goes
// into an address that is asked with the person's token.
import type {
  AccountFacts,
  FoundAccount,
  WireAccount,
  WireAnswer,
  WirePage,
  WireRequest,
  WireResponse,
} from '@erp/posts';
import { NO_ACCOUNT_FACTS } from '@erp/posts';
import { ACCOUNTS_HOST, PLACES_HOST } from './constants.ts';
import { readAnswer } from './errors.ts';
import { accountName, at, pageToken, placeName, textOf } from './read.ts';
import { get } from './request.ts';

/** `pageSize` of the list of accounts, which is also the most a step holds. */
const MOST_ACCOUNTS = 20;
/** A page of places. */
const PLACES_A_PAGE = 100;
/** What is read of a place, in the list and by its name. */
const READ_MASK = 'name,title,storefrontAddress,metadata';
const NOT_A_STEP = 'not a step of the list of places';

interface Step {
  open: readonly string[];
  places: string | null;
  accounts: string | null;
}

const FIRST: Step = { open: [], places: null, accounts: null };

const isToken = (x: unknown): x is string | null => x === null || pageToken(x, null) === x;

/** The step that `text` holds; null for anything else. */
function stepOf(text: string): Step | null {
  let step: unknown;
  try {
    step = JSON.parse(text);
  } catch {
    // Without the cause: its message repeats the first signs of the input.
    return null;
  }
  if (typeof step !== 'object' || step === null || Array.isArray(step)) return null;
  const names = Object.keys(step).sort().join();
  if (names !== 'accounts,open,places') return null;
  const { open, places, accounts: next } = step as Record<string, unknown>;
  if (!Array.isArray(open) || open.length > MOST_ACCOUNTS) return null;
  if (!open.every((one) => accountName(one) !== null)) return null;
  if (!isToken(places) || !isToken(next)) return null;
  // Something is left to ask, and a page of places is one of an account.
  if (open.length === 0 && (next === null || places !== null)) return null;
  return { open: open as string[], places, accounts: next };
}

/** The request for one step of the list; `page` null: the first. */
export function accounts(page: string | null): WireRequest {
  const step = page === null ? FIRST : stepOf(page);
  if (step === null) throw new TypeError(NOT_A_STEP);
  const [account] = step.open;
  if (account === undefined) {
    return get(ACCOUNTS_HOST, '/v1/accounts', {
      pageSize: MOST_ACCOUNTS,
      pageToken: step.accounts,
    });
  }
  return get(PLACES_HOST, `/v1/${account}/locations`, {
    readMask: READ_MASK,
    pageSize: PLACES_A_PAGE,
    pageToken: step.places,
  });
}

const written = ({ open, places, accounts: next }: Step): string | null =>
  open.length === 0 && next === null ? null : JSON.stringify({ open, places, accounts: next });

function accountsOf(json: unknown, asked: string | null): WirePage<FoundAccount> | null {
  const list = at(json, 'accounts');
  const token = pageToken(at(json, 'nextPageToken'), asked);
  // More than asked for would not fit a step.
  if (!Array.isArray(list) || list.length > MOST_ACCOUNTS || token === undefined) return null;
  const open: string[] = [];
  for (const entry of list) {
    const name = accountName(at(entry, 'name'));
    // A page with an account left out would look like a lost right.
    if (name === null) return null;
    open.push(name);
  }
  return { items: [], next: written({ open, places: null, accounts: token }) };
}

/** Street, postal code and town: the first line alone does not tell two towns apart. */
function detailOf(address: unknown): string | null {
  const lines = at(address, 'addressLines');
  const parts = [
    ...(Array.isArray(lines) ? lines : []),
    at(address, 'postalCode'),
    at(address, 'locality'),
  ].flatMap((part) => textOf(part) ?? []);
  return parts.length === 0 ? null : parts.join(', ');
}

function placeOf(entry: unknown, account: string): FoundAccount | null {
  const externalId = placeName(at(entry, 'name'));
  const name = textOf(at(entry, 'title'));
  // A title of blanks alone says as little as an empty one.
  if (externalId === null || name === null || name.trim() === '') return null;
  return {
    network: 'google_business',
    externalId,
    parentExternalId: account,
    name,
    detail: detailOf(at(entry, 'storefrontAddress')),
    // Only `true` counts. A place that is not usable is listed, so that the person sees why.
    blocked: at(entry, 'metadata', 'hasVoiceOfMerchant') === true ? null : 'not_verified',
    facts: NO_ACCOUNT_FACTS,
  };
}

function placesOf(json: unknown, step: Step): WirePage<FoundAccount> | null {
  // Only a member that is missing or null is an account without places: anything else that is no list
  // is one cut short, which would look whole.
  const list = at(json, 'locations') ?? [];
  const token = pageToken(at(json, 'nextPageToken'), step.places);
  if (!Array.isArray(list) || token === undefined) return null;
  const [account = '', ...rest] = step.open;
  const items: FoundAccount[] = [];
  for (const entry of list) {
    const place = placeOf(entry, account);
    if (place === null) return null;
    items.push(place);
  }
  const next =
    token === null
      ? { open: rest, places: null, accounts: step.accounts }
      : { ...step, places: token };
  return { items, next: written(next) };
}

/** `page`: the one the request was made with. */
export function readAccounts(
  r: WireResponse,
  page: string | null,
): WireAnswer<WirePage<FoundAccount>> {
  return readAnswer(r, (json) => {
    const step = page === null ? FIRST : stepOf(page);
    if (step === null) return null;
    return step.open.length === 0 ? accountsOf(json, step.accounts) : placesOf(json, step);
  });
}

/** One place by its name. The account behind it has no part in this address. */
export function facts(account: WireAccount): WireRequest {
  const place = placeName(account.externalId);
  if (place === null) throw new TypeError('not a place of Google');
  return get(PLACES_HOST, `/v1/${place}`, { readMask: READ_MASK });
}

/**
 * That the place was read: Google says nothing that `AccountFacts` holds. A place without Voice of
 * Merchant is answered the same way, for it is there and was read; `AccountFacts` has no member for it,
 * and only `blocked` of `readAccounts` says `not_verified`.
 */
export function readFacts(r: WireResponse, account: WireAccount): WireAnswer<AccountFacts> {
  return readAnswer(r, (json) => {
    const name = placeName(at(json, 'name'));
    return name !== null && name === account.externalId ? NO_ACCOUNT_FACTS : null;
  });
}
