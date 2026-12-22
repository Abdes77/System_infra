// Our Business Center (Q41.919): opening an account for a customer, finding it again, its balance,
// and moving money to it or back. The Business Center is `ctx.accountId` and goes out as `bc_id`.
import { fromAmount } from './amount.ts';
import { at, idAt, listAt, readAnswer, textAt } from './answer.ts';
import { type BcAccount, buildBcAccounts, parseBcAccounts } from './bc-accounts.ts';
import { amountOf } from './bid.ts';
import { cursorOf, readCursor } from './cursor.ts';
import { errorOf, missing } from './errors.ts';
import { isId } from './ids.ts';
import { checkMarker } from './marker.ts';
import { checkMarked } from './names.ts';
import { operation } from './operation.ts';
import { checkPage } from './paging.ts';
import { checkId, refuse } from './refuse.ts';
import { type Body, post } from './request.ts';
import { requestId32 } from './request-id.ts';
import words from './vendor/words.json' with { type: 'json' };
import type {
  CreateAccountInput,
  Page,
  Paged,
  WireAccount,
  WireContext,
  WireError,
} from './wire.ts';

const centerOf = (ctx: WireContext): string => checkId(ctx.accountId, 'accountId');

// ---------- opening an account ----------

const MAX_NAME = 100;
const MAX_LEGAL_NAME = 255;
const MAX_LINK = 255;
/** TikTok wants documents, a licence number or an address for invoices the contract has not. */
const NEEDS_DOCUMENTS = ['FR', 'BR', 'MX', 'CN', 'HK'];
/** The regions of TikTok's table (doc 1737586324313089); it has no `Etc/…`, `UTC` or `US/…`. */
const TIME_ZONE =
  /^(?:Africa|America|Asia|Atlantic|Australia|Europe|Indian|Pacific)(?:\/[A-Za-z][\w+-]*)+$/;

function checkLength(text: string, max: number, field: string): string {
  if (typeof text !== 'string' || text.trim() === '') refuse('text_not_supported', field);
  if (text.length > max) refuse('too_long', field);
  return text;
}

function accountBody(ctx: WireContext, input: CreateAccountInput): Body {
  const { name, marker, currency, timeZone, country, advertiser, billingId } = input;
  const { legalName, websiteUrl, trade, phone } = advertiser;
  if (!/^[A-Z]{3}$/.test(currency)) refuse('not_supported', 'currency');
  if (!TIME_ZONE.test(timeZone)) refuse('not_supported', 'timeZone');
  if (!/^[A-Z]{2}$/.test(country) || NEEDS_DOCUMENTS.includes(country)) {
    refuse('not_supported', 'country');
  }
  if (!isId(trade)) {
    refuse('industry_needed', 'advertiser.trade');
  }
  const link = checkLength(websiteUrl, MAX_LINK, 'advertiser.websiteUrl');
  // A space must be written as %20.
  if (!/^https?:\/\/\S+$/i.test(link)) refuse('not_supported', 'advertiser.websiteUrl');
  return {
    bc_id: centerOf(ctx),
    advertiser_info: {
      name: checkMarked(checkLength(name, MAX_NAME, 'name'), marker),
      currency,
      timezone: timeZone,
      type: 'AUCTION',
    },
    customer_info: {
      [words.keys.companyName]: checkLength(legalName, MAX_LEGAL_NAME, 'advertiser.legalName'),
      industry_id: trade,
      registered_area: country,
    },
    qualification_info: { promotion_link: link },
    contact_info: phone === null || phone.trim() === '' ? undefined : { number: phone },
    payment_info:
      billingId === null ? undefined : { payment_portfolio_id: checkId(billingId, 'billingId') },
  };
}

export const createAccount = operation<CreateAccountInput, { accountId: string }>({
  effect: 'change',
  build: (ctx, input) => post('/bc/advertiser/create/', accountBody(ctx, input)),
  parse(_ctx, _input, response) {
    const answer = readAnswer(response);
    if (!answer.ok) return answer;
    const accountId = idAt(answer.data, 'advertiser_id');
    if (accountId === undefined) return { ok: false, error: missing('advertiser_id') };
    // A portfolio that could not be linked stands beside it; the account exists all the same.
    return { ok: true, value: { accountId } };
  },
});

// ---------- finding it again ----------

const STAGES = { accounts: ['whole'] } as const;

const pageOf = (cursor: string | null): number =>
  cursor === null ? 1 : checkPage(readCursor(cursor, STAGES).values[0]);

const keywordOf = (marker: string | null): string | null =>
  marker === null ? null : checkMarker(marker);

/** An empty page with a `nextCursor` is not "nothing found". */
export const findAccounts = operation<Page & { marker: string | null }, Paged<WireAccount>>({
  effect: 'read',
  build: (ctx, { marker, cursor }) =>
    buildBcAccounts(ctx, centerOf(ctx), pageOf(cursor), keywordOf(marker)),
  parse(ctx, { marker, cursor }, response) {
    const page = pageOf(cursor);
    const read = parseBcAccounts(ctx, ctx.accountId, page, keywordOf(marker), response);
    if (!read.ok) return read;
    const { rows, nextPage, isShort } = read.value;
    // "Nothing found" leads to opening the account a second time.
    if (isShort) return { ok: false, error: missing('advertiser_account_list') };
    const nextCursor = nextPage === null ? null : cursorOf('accounts', nextPage);
    return { ok: true, value: { items: rows.map(({ account }) => account), nextCursor } };
  },
});

// ---------- the balance ----------

/** Something the answer says for certain. */
function fault(cls: 'billing' | 'notFound', code: string, message: string, field: string) {
  const error: WireError = {
    class: cls,
    code,
    message,
    retryAfterMs: null,
    field,
    outcome: 'not_applied',
  };
  return { ok: false, error } as const;
}

const isNone = (value: unknown): boolean => value === undefined || value === null || value === '';

/** The code for an account linked to a payment portfolio, or null when it is linked to none. */
function portfolioOf(balance: BcAccount['balance']): string | null {
  const { payment_portfolio_id: id, payment_portfolio_type: type } = balance;
  if ((isNone(id) || /^0+$/.test(String(id))) && isNone(type)) return null;
  return type === 'SHARED' ? 'shared_portfolio' : 'payment_portfolio';
}

export const readBalance = operation<{ accountId: string }, { balanceMinor: number }>({
  effect: 'read',
  build: (ctx, { accountId }) =>
    buildBcAccounts(ctx, centerOf(ctx), 1, checkId(accountId, 'accountId')),
  parse(ctx, { accountId }, response) {
    // The keyword is an id and stands in no name, so the rows are compared here.
    const read = parseBcAccounts(ctx, ctx.accountId, 1, null, response);
    if (!read.ok) return read;
    const { rows, nextPage, isShort } = read.value;
    const [row, another] = rows.filter(({ account }) => account.accountId === accountId);
    if (nextPage !== null || another !== undefined) {
      const message = `TikTok found more than one place for account ${accountId}`;
      return { ok: false, error: errorOf('answer_ambiguous', message) };
    }
    if (row === undefined) {
      if (isShort) return { ok: false, error: missing('advertiser_account_list') };
      const message = `The Business Center does not list account ${accountId}`;
      return fault('notFound', 'account_not_listed', message, 'accountId');
    }
    const portfolio = portfolioOf(row.balance);
    if (portfolio !== null) {
      const message = 'The balance is that of a payment portfolio, not of the account';
      return fault('billing', portfolio, message, 'payment_portfolio_id');
    }
    if (row.account.currency !== ctx.currency) {
      const message = `Account ${accountId} has another currency than ${ctx.currency}`;
      return { ok: false, error: errorOf('answer_differs', message, 'currency') };
    }
    // Rounded up like spending: the ceiling may count too much and never too little.
    const balanceMinor = fromAmount(row.balance.account_balance, ctx, 'up');
    if (balanceMinor === null) return { ok: false, error: missing('account_balance') };
    return { ok: true, value: { balanceMinor } };
  },
});

// ---------- moving money ----------

/** `cash_amount` for either direction. TikTok rounds it to two decimals, so finer is refused. */
function cashOf(deltaMinor: number, ctx: WireContext): number {
  if (!Number.isSafeInteger(deltaMinor)) refuse('amount_invalid', 'deltaMinor');
  const amount = amountOf(Math.abs(deltaMinor), ctx, 'deltaMinor');
  if (/\.\d{3}/.test(String(amount))) refuse('amount_precision', 'deltaMinor');
  return amount;
}

/** Whether `party`, one side of a transaction, is neither another account nor unreadable. */
function isOurs(party: unknown, accountId: string, centerId: string): boolean {
  if (party === undefined || party === null) return true;
  const id = idAt(party, 'account_id');
  switch (textAt(party, 'account_type')) {
    case 'ADVERTISER':
      return id === accountId;
    case 'BC':
      return id === centerId;
    default:
      return at(party, 'account_type') === 'PORTFOLIO';
  }
}

export const moveBalance = operation<
  { accountId: string; deltaMinor: number; requestId: string },
  { ok: true }
>({
  effect: 'change',
  build: (ctx, { accountId, deltaMinor, requestId }) =>
    post('/bc/transfer/', {
      bc_id: centerOf(ctx),
      transfer_level: 'ADVERTISER',
      advertiser_id: checkId(accountId, 'accountId'),
      cash_amount: cashOf(deltaMinor, ctx),
      transfer_type: deltaMinor > 0 ? 'RECHARGE' : 'REFUND',
      request_id: requestId32(requestId),
    }),
  // Money may have moved whenever the answer does not name our two parties and a transaction.
  parse(ctx, { accountId }, response) {
    const answer = readAnswer(response);
    if (!answer.ok) {
      const { error } = answer;
      // 40202, a conflict of two writes, does not say which of them was made.
      return error.class === 'conflict'
        ? { ok: false, error: { ...error, outcome: 'unknown' } }
        : answer;
    }
    const { data } = answer;
    const infos = listAt(data, 'transaction_infos') ?? [];
    if (infos.length === 0) return { ok: false, error: missing('transaction_infos') };
    if (idAt(data, 'advertiser_id') !== accountId) return elsewhere('advertiser_id');
    if (idAt(data, 'bc_id') !== ctx.accountId) return elsewhere('bc_id');
    for (const info of infos) {
      if (isNone(at(info, 'transaction_id')))
        return { ok: false, error: missing('transaction_id') };
      for (const side of ['payee_account', 'remitter_account']) {
        if (!isOurs(at(info, side), accountId, ctx.accountId)) return elsewhere(side);
      }
    }
    return { ok: true, value: { ok: true } };
  },
});

/** Class and outcome `unknown`: the money may be where it was not meant to go. */
function elsewhere(field: string) {
  const message = 'The transfer TikTok answers with is not the one asked for';
  return { ok: false, error: errorOf('answer_differs', message, field) } as const;
}
