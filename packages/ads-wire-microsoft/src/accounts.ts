// The accounts a person reaches, and one account. `manager.ts` searches with the same request.
import { faultOf, unreadable } from './errors.ts';
import { isKnownCurrency } from './money.ts';
import type { WireNote } from './note.ts';
import {
  customerRequest,
  heldContext,
  idFrom,
  idText,
  isObject,
  readJson,
  refuse,
} from './request.ts';
import { fromVendorZone } from './time-zones.ts';
import type {
  Paged,
  WireAccount,
  WireAnswer,
  WireContext,
  WireOperations,
  WireRequest,
  WireResponse,
} from './wire.ts';

const PAGE_SIZE = 100;
/** The number of a page as this package writes it. */
const PAGE = /^(?:0|[1-9][0-9]{0,8})$/;
/** Without it an account that refuses campaigns looks like any other. */
const ASKED = { ReturnAdditionalFields: 'AccountMode' };

export interface AccountPredicate {
  Field: 'UserId' | 'AccountName' | 'CustomerId';
  Operator: 'Equals' | 'Contains';
  Value: string;
}

/** The person whose token it is: the smallest harmless read of this service. */
export const askUser = (ctx: WireContext): WireRequest =>
  customerRequest(ctx, 'POST', 'User/Query', { UserId: null });

// ---------- one account ----------

/** `PauseReason`: 2 is Microsoft's billing, 4 billing and the user. */
const pausedByBilling = (reason: unknown) => reason === 2 || reason === 4;
/** Not paused, or by the user only. The page calls the field a flag, so another number may hold 2. */
const billingIsClear = (reason: unknown) =>
  reason === null || reason === undefined || reason === 0 || reason === 1;

function payableOf(raw: Record<string, unknown>): boolean | null {
  const reason = typeof raw.PauseReason === 'string' ? Number(raw.PauseReason) : raw.PauseReason;
  const financial = raw.AccountFinancialStatus;
  if (pausedByBilling(reason) || financial === 'Hold' || financial === 'WriteOff') return false;
  return financial === 'ClearFinancialStatus' && billingIsClear(reason) ? true : null;
}

/** Microsoft's `AdvertiserAccount`; null without an id or a currency. */
export function readAccount(raw: unknown): WireAccount | null {
  if (!isObject(raw)) return null;
  const accountId = idFrom(raw.Id);
  const currency = raw.CurrencyCode;
  if (accountId === null || typeof currency !== 'string' || !/^[A-Z]{3}$/.test(currency)) {
    return null;
  }
  const zone = fromVendorZone(raw.TimeZone);
  return {
    accountId,
    managerId: idFrom(raw.ParentCustomerId),
    name: typeof raw.Name === 'string' ? raw.Name : '',
    currency,
    timeZone: zone ?? (typeof raw.TimeZone === 'string' ? raw.TimeZone : ''),
    usable:
      raw.AccountLifeCycleStatus === 'Active' &&
      zone !== null &&
      isKnownCurrency(currency) &&
      (raw.AccountMode ?? 'Expert') === 'Expert',
    payable: payableOf(raw),
    cap: null,
  };
}

// ---------- a page of accounts ----------

/** `cursor`: the number of the page as text, or null for the first. */
export function searchAccounts(
  ctx: WireContext,
  predicates: readonly AccountPredicate[],
  cursor: string | null,
): WireRequest {
  if (cursor !== null && !PAGE.test(cursor)) {
    refuse('bad_cursor', 'cursor', 'The cursor is not one that this operation gave.');
  }
  return customerRequest(ctx, 'POST', 'Accounts/Search', {
    Predicates: predicates,
    Ordering: [{ Field: 'Id', Order: 'Ascending' }],
    PageInfo: { Index: Number(cursor ?? 0), Size: PAGE_SIZE },
    ...ASKED,
  });
}

/** The answer of `searchAccounts`. All or nothing: a row that cannot be read may be the one looked for. */
export function readAccounts(
  response: WireResponse,
  cursor: string | null,
): WireAnswer<Paged<WireAccount>> {
  const fault = faultOf(response, null);
  if (fault !== null) return { ok: false, error: fault };
  const body = readJson(response);
  const rows = isObject(body) ? body.Accounts : undefined;
  if (!Array.isArray(rows)) return { ok: false, error: unreadable('Accounts') };
  const items = rows.map(readAccount).filter((account) => account !== null);
  if (items.length < rows.length) return { ok: false, error: unreadable('Accounts') };
  const nextCursor = rows.length >= PAGE_SIZE ? String(Number(cursor ?? 0) + 1) : null;
  return { ok: true, value: { items, nextCursor } };
}

// ---------- operations ----------

/** `<user id>:<page>`. */
function splitCursor(cursor: string): { user: string; page: string } | null {
  const [, user, page] = /^([0-9]{1,19}):([0-9]+)$/.exec(cursor) ?? [];
  return user === undefined || page === undefined ? null : { user, page };
}

export const listAccounts: WireOperations['listAccounts'] = {
  effect: 'read',
  build(ctx, { cursor }) {
    if (cursor === null) return askUser(ctx);
    const { user, page } =
      splitCursor(cursor) ??
      refuse('bad_cursor', 'cursor', 'The cursor is not one that this operation gave.');
    return searchAccounts(ctx, [{ Field: 'UserId', Operator: 'Equals', Value: user }], page);
  },
  parse(_ctx, { cursor }, response) {
    if (cursor === null) {
      const fault = faultOf(response, null);
      if (fault !== null) return { ok: false, error: fault };
      const body = readJson(response);
      const user = isObject(body) && isObject(body.User) ? idFrom(body.User.Id) : null;
      return user === null
        ? { ok: false, error: unreadable('User') }
        : { ok: true, value: { items: [], nextCursor: `${user}:0` } };
    }
    const at = splitCursor(cursor);
    const answer = readAccounts(response, at?.page ?? null);
    if (!answer.ok) return answer;
    const { items, nextCursor } = answer.value;
    return {
      ok: true,
      value: { items, nextCursor: nextCursor === null ? null : `${at?.user}:${nextCursor}` },
    };
  },
};

export const getAccount: WireOperations['getAccount'] = {
  effect: 'read',
  build: (ctx) =>
    customerRequest(ctx, 'POST', 'Account/Query', {
      AccountId: idText(ctx.accountId, 'accountId'),
      ...ASKED,
    }),
  parse(ctx, _input, response) {
    const fault = faultOf(response, null);
    if (fault !== null) return { ok: false, error: fault };
    const body = readJson(response);
    const account = isObject(body) ? readAccount(body.Account) : null;
    return account === null || account.accountId !== heldContext(ctx).accountId
      ? { ok: false, error: unreadable('Account') }
      : { ok: true, value: account };
  },
};

// ---------- notes ----------

const READING =
  'managerId is ParentCustomerId. usable: only with the life cycle Active, a known time zone, a currency we know and, ' +
  'when Microsoft names it, the AccountMode Expert. payable: false for Hold, WriteOff and a pause by ' +
  "Microsoft's billing, true for ClearFinancialStatus unless the reason of a pause is unknown, else " +
  'null. An unknown time zone keeps ' +
  "Microsoft's name and an unknown currency its code: every amount in such an account is refused. cap is null: no answer holds one. Not seen here: that the person may only look " +
  '(role 100, viewer); such a person gets usable true and is refused at the first change.';

export const ACCOUNT_NOTES: Record<string, WireNote> = {
  listAccounts: {
    page: 'https://learn.microsoft.com/en-us/advertising/customer-management-service/searchaccounts?view=bingads-13',
    read: '2026-12-22',
    confirmed: false,
    note:
      "The first answer is always empty: it reads the person's id (User/Query, of which nothing else is " +
      'read), so follow nextCursor even when items is empty. Then 100 accounts a page. One account ' +
      'without an id or a currency, or a list that is null, missing or holds null, makes the answer ' +
      'unreadable: only [] means "none" (our reading, for the live check). A new account can be missing ' +
      `for up to 5 minutes. ${READING}`,
  },
  getAccount: {
    page: 'https://learn.microsoft.com/en-us/advertising/customer-management-service/getaccount?view=bingads-13',
    read: '2026-12-22',
    confirmed: true,
    note:
      'An answer about another account than the one asked for is unreadable. The page does not say what ' +
      `an unknown id answers; 106 and 1001 (permission) or 210 (notFound) are to be expected. ${READING}`,
  },
};
