// The accounts of a Business Center with their balances (doc 1739939106470913), one page. The list
// also holds names and addresses of people, and TikTok cannot leave them out: only the fields
// named here are read, and nothing else leaves this file.
import { at, idAt, textAt } from './answer.ts';
import { missing } from './errors.ts';
import { holds } from './marker.ts';
import { checkPage, endsEarly, readRows } from './paging.ts';
import { checkId, refuse } from './refuse.ts';
import { get } from './request.ts';
import type { WireAccount, WireAnswer, WireContext, WireRequest, WireResponse } from './wire.ts';

const PAGE_SIZE = 50;
const BALANCE_FIELDS = [
  'account_balance',
  'valid_account_balance',
  'frozen_balance',
  'tax',
  'cash_balance',
  'grant_balance',
  'transferable_amount',
  'payment_portfolio_id',
  'payment_portfolio_type',
  'budget_mode',
  'budget',
] as const;

export interface BcAccount {
  account: WireAccount;
  /** TikTok's own values, unchecked; undefined where the row has none. */
  balance: Readonly<Record<(typeof BALANCE_FIELDS)[number], unknown>>;
}
export interface BcAccountsPage {
  rows: BcAccount[];
  nextPage: number | null;
  /** TikTok ends the list here and counts more accounts than it gave: one not found may exist. */
  isShort: boolean;
}

/** `keyword` is searched in names and ids; null lists every account. */
export function buildBcAccounts(
  _ctx: WireContext,
  bcId: string,
  page: number,
  keyword: string | null,
): WireRequest {
  if (keyword === '') refuse('marker_missing', 'keyword');
  return get('/advertiser/balance/get/', {
    bc_id: checkId(bcId, 'managerId'),
    filtering: keyword === null ? undefined : { keyword },
    page: checkPage(page),
    page_size: PAGE_SIZE,
  });
}

/**
 * How TikTok matches a keyword is not documented, so with one only the rows stay whose name holds
 * exactly that text, and not as a part of a longer word. Who searched for an id reads with null
 * and compares the ids.
 */
export function parseBcAccounts(
  _ctx: WireContext,
  bcId: string,
  page: number,
  keyword: string | null,
  response: WireResponse,
): WireAnswer<BcAccountsPage> {
  const read = readRows(response, 'advertiser_account_list', page, PAGE_SIZE);
  if (!read.ok) return read;
  const rows: BcAccount[] = [];
  for (const row of read.rows) {
    const accountId = idAt(row, 'advertiser_id');
    const name = textAt(row, 'advertiser_name');
    const currency = textAt(row, 'currency');
    const timeZone = textAt(row, 'timezone');
    if (accountId === undefined) return { ok: false, error: missing('advertiser_id') };
    if (name === undefined) return { ok: false, error: missing('advertiser_name') };
    if (!currency) return { ok: false, error: missing('currency') };
    if (!timeZone) return { ok: false, error: missing('timezone') };
    if (keyword !== null && !holds(name, keyword)) continue;
    const usable = at(row, 'advertiser_status') === 'SHOW_ACCOUNT_STATUS_APPROVED';
    rows.push({
      account: {
        accountId,
        managerId: bcId,
        name,
        currency,
        timeZone,
        usable,
        payable: null,
        cap: null,
      },
      balance: Object.fromEntries(
        BALANCE_FIELDS.map((field) => [field, at(row, field)]),
      ) as BcAccount['balance'],
    });
  }
  const isShort = endsEarly(read, page, PAGE_SIZE);
  return { ok: true, value: { rows, nextPage: read.nextPage, isShort } };
}
