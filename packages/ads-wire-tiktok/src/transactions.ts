// What the wire of the server's contract lacks for a managed account at TikTok (Q41.1212): the
// list of transfers, the room for one, closing an account, the trades and the linked TikTok
// accounts. The facts behind each shape are in docs/research/advertising-managed-tiktok.md.
// The server does not import a wire before its binding exists, so the type is written out here.
import { accountOf } from './account-of.ts';
import { fromAmount } from './amount.ts';
import { at, idAt, listAt, readAnswer, textAt, wholeAt } from './answer.ts';
import { cursorOf, readCursor } from './cursor.ts';
import { readInstant } from './days.ts';
import { errorOf, missing } from './errors.ts';
import { readIdentity, readIdentityRow } from './identities.ts';
import { isId } from './ids.ts';
import { operation } from './operation.ts';
import { checkPage, endsEarly, readRows } from './paging.ts';
import { checkId, refuse } from './refuse.ts';
import { get, post } from './request.ts';
import type {
  AdsPlatform,
  Page,
  Paged,
  WireContext,
  WireError,
  WireIdentity,
  WireOperation,
  WireRequest,
} from './wire.ts';

export interface TransferEntry {
  id: string;
  accountId: string;
  /** Without tax; above zero into the account. */
  deltaMinor: number;
  /** With tax. */
  outOfCenterMinor: number;
  /** ISO 8601 in UTC. */
  at: string;
  /** false: TikTok does not say that this is money moved between us and the account. */
  transfer: boolean;
}

export interface ManagedExtras {
  platform: AdsPlatform;
  /** The account a finished manager request moves money of or closes. Read from the request. */
  targetOf?(request: WireRequest): string | null;
  /** `from` and `to` are instants, both included. */
  listTransfers?: WireOperation<
    Page & { accountId: string; from: string; to: string },
    Paged<TransferEntry>
  >;
  /** Smallest amount in, largest back; null: the platform does not say. */
  transferRoom?: WireOperation<
    { accountId: string },
    { minInMinor: number | null; maxBackMinor: number | null }
  >;
  closeAccount?: WireOperation<{ accountId: string }, { ok: true }>;
  listTrades?: WireOperation<Page, Paged<{ id: string; name: string; parentId: string | null }>>;
  /** Only identities of the kind BC_AUTH_TT of our Business Center, asked for one account. */
  listLinkedIdentities?: WireOperation<Page & { accountId: string }, Paged<WireIdentity>>;
}

const centerOf = (ctx: WireContext): string => checkId(ctx.accountId, 'accountId');
const failed = (error: WireError) => ({ ok: false, error }) as const;
const differs = (message: string, field: string) =>
  failed(errorOf('answer_differs', message, field));

// ---------- whose account a request names ----------

const ACCOUNT_KEY = /(?:^|_)(?:advertiser|account)_ids?$/;
const CENTER_KEY = /(?:^|_)bc_ids?$/;

/** Every id under a name for an account or a Business Center, at any depth. Throws for no one id. */
function collectIds(value: unknown, accounts: Set<string>, centers: Set<string>): void {
  if (typeof value !== 'object' || value === null) return;
  for (const [key, entry] of Object.entries(value)) {
    const isAccount = !Array.isArray(value) && ACCOUNT_KEY.test(key);
    if (!isAccount && (Array.isArray(value) || !CENTER_KEY.test(key))) {
      collectIds(entry, accounts, centers);
      continue;
    }
    const ids: unknown[] = key.endsWith('s') ? (entry as unknown[]) : [entry];
    const [id] = ids;
    if (!Array.isArray(ids) || ids.length !== 1 || !isId(id)) throw new TypeError('not one id');
    (isAccount ? accounts : centers).add(id);
  }
}

/**
 * The one advertising account named in the query, the body or `filtering.account_ids`; null when
 * there is none, when another stands anywhere in the request, when it is a Business Center named
 * beside it, and for a request that could be read in two ways.
 */
function targetOf(request: WireRequest): string | null {
  try {
    // Throws for whatever could be read in two ways.
    accountOf(request);
    const { url, body } = request;
    // In a query a list and an object stand as JSON text.
    const query = [...new URL(url).searchParams].map(([name, value]) => [
      name,
      /^[[{]/.test(value) ? JSON.parse(value) : value,
    ]);
    const text = typeof body === 'string' ? body : new TextDecoder().decode(body);
    const parts: unknown[] = [Object.fromEntries(query), text === '' ? {} : JSON.parse(text)];
    const accounts = new Set<string>();
    const centers = new Set<string>();
    for (const part of parts) collectIds(part, accounts, centers);
    // An id deeper inside must agree, but does not say whose request it is.
    const isNamed = parts.some(
      (part) =>
        at(part, 'advertiser_id') !== undefined ||
        at(part, 'advertiser_ids') !== undefined ||
        at(at(part, 'filtering'), 'account_ids') !== undefined,
    );
    const [id, another] = accounts;
    if (!isNamed || id === undefined || another !== undefined || centers.has(id)) return null;
    return id;
  } catch {
    return null;
  }
}

// ---------- the list of transactions ----------

const TRANSACTION_PAGE = 50;
const DAY_MS = 86_400_000;
/** TikTok takes 365 days, and we ask one day wider at each end. */
const MAX_RANGE_MS = 363 * DAY_MS;
const CARD_CHECKS = ['CARD_VERIFICATION', 'CARD_VERIFICATION_REFUND'];
const CREATED = /^(\d{4}-\d\d-\d\d) ((?:[01]\d|2[0-3]):[0-5]\d:[0-5]\d)$/;
const ZONE = /^UTC([+-](?:0\d|1[0-4]):[0-5]\d)$/;

type TransferInput = Page & { accountId: string; from: string; to: string };

function rangeOf({ from, to }: TransferInput): { first: number; last: number } {
  const first = typeof from === 'string' ? readInstant(from) : null;
  const last = typeof to === 'string' ? readInstant(to) : null;
  if (first === null) refuse('day_invalid', 'from');
  if (last === null || last < first) refuse('day_invalid', 'to');
  if (last - first > MAX_RANGE_MS) refuse('range_too_long', 'to');
  return { first, last };
}

/** The page of a cursor, and how many entries TikTok counted when the list began. */
function placeOf(cursor: string | null): { page: number; counted: number | null } {
  if (cursor === null) return { page: 1, counted: null };
  const [page, counted] = readCursor(cursor, { transfers: ['whole', 'whole'] }).values;
  return { page: checkPage(page), counted };
}

/** A moment as TikTok writes it, cut to the second. */
const textOf = (moment: number): string =>
  new Date(moment).toISOString().slice(0, 19).replace('T', ' ');

/**
 * How many entries TikTok counts, or null when this page does not hold as many as it must: every
 * page before the last is full, the last has the rest, and the count is still the one of page 1.
 * Else an entry may be missing, and what the list does not have is taken for money not moved.
 */
function countOf(
  { rows, nextPage, pageInfo }: { rows: unknown[]; nextPage: number | null; pageInfo: unknown },
  page: number,
  counted: number | null,
): number | null {
  const total = wholeAt(pageInfo, 'total_number');
  if (total === undefined || wholeAt(pageInfo, 'page') !== page) return null;
  if (counted !== null && counted !== total) return null;
  // Should TikTok give smaller pages than asked for, it says so.
  const stated = wholeAt(pageInfo, 'page_size') ?? TRANSACTION_PAGE;
  const each = stated >= 1 && stated <= TRANSACTION_PAGE ? stated : TRANSACTION_PAGE;
  return rows.length === (nextPage === null ? total - (page - 1) * each : each) ? total : null;
}

/**
 * One of TikTok's amounts with the sign of `amount_type`; null when it cannot be read or says the
 * opposite. Rounded up on the number line: more counts as put in, less as come back.
 */
function signed(value: unknown, sign: 1 | -1, ctx: WireContext): number | null {
  if (typeof value !== 'number' && typeof value !== 'string') return null;
  const text = String(value);
  const below = text.startsWith('-');
  if (sign === 1) {
    return below && fromAmount(text, ctx, 'down') !== 0 ? null : fromAmount(text, ctx, 'up');
  }
  return fromAmount(below ? text : `-${text}`, ctx, 'up');
}

/** `create_time`, local to `timezone`, as an instant; null when either is not as the page says. */
function momentOf(row: unknown): number | null {
  const [, day, time] = CREATED.exec(textAt(row, 'create_time') ?? '') ?? [];
  const [, offset] = ZONE.exec(textAt(row, 'timezone') ?? '') ?? [];
  if (day === undefined || offset === undefined) return null;
  return readInstant(`${day}T${time}${offset}`);
}

/** The entry of one row, null for a row that moves no balance, or why the list is refused. */
function entryOf(
  ctx: WireContext,
  accountId: string,
  row: unknown,
): { ok: true; entry: TransferEntry | null } | { ok: false; error: WireError } {
  const type = textAt(row, 'transaction_type');
  if (!type) return failed(missing('transaction_type'));
  // A bill is paid to TikTok, not moved on the account.
  if (type === 'BILL_PAYMENT') return { ok: true, entry: null };

  const id = idAt(row, 'transaction_id');
  if (id === undefined) return failed(missing('transaction_id'));
  if (idAt(row, 'account_id') !== accountId) {
    return differs('TikTok lists a transaction of another account', 'account_id');
  }
  const center = at(row, 'bc_id');
  if (center !== undefined && idAt(row, 'bc_id') !== ctx.accountId) {
    return differs('TikTok lists a transaction of another Business Center', 'bc_id');
  }
  if (textAt(row, 'currency') !== ctx.currency) {
    return differs(`A transaction has another currency than ${ctx.currency}`, 'currency');
  }

  const amountType = textAt(row, 'amount_type');
  if (amountType === 'OTHER' && CARD_CHECKS.includes(type)) return { ok: true, entry: null };
  const sign = amountType === 'POSITIVE' ? 1 : amountType === 'NEGATIVE' ? -1 : null;
  const contradicts =
    (type === 'INCREASE_BALANCE' && sign !== 1) || (type === 'DECREASE_BALANCE' && sign !== -1);
  if (sign === null || contradicts) return failed(missing('amount_type'));

  const deltaMinor = signed(at(row, 'subtotal'), sign, ctx);
  if (deltaMinor === null) return failed(missing('subtotal'));
  const outOfCenterMinor = signed(at(row, 'amount'), sign, ctx);
  if (outOfCenterMinor === null) return failed(missing('amount'));
  const moment = momentOf(row);
  if (moment === null) return failed(missing('create_time'));

  return {
    ok: true,
    entry: {
      id,
      accountId,
      deltaMinor,
      outOfCenterMinor,
      at: `${new Date(moment).toISOString().slice(0, 19)}Z`,
      transfer: type === 'INCREASE_BALANCE' || type === 'DECREASE_BALANCE',
    },
  };
}

const listTransfers = operation<TransferInput, Paged<TransferEntry>>({
  effect: 'read',
  build(ctx, input) {
    const { first, last } = rangeOf(input);
    return get('/bc/account/transaction/get/', {
      bc_id: centerOf(ctx),
      // No filter by type: it would hide entries.
      filtering: {
        account_ids: [checkId(input.accountId, 'accountId')],
        // Whichever zone TikTok reads them in, a day more at each end covers it.
        start_time: textOf(first - DAY_MS),
        end_time: textOf(last + DAY_MS),
      },
      page: placeOf(input.cursor).page,
      page_size: TRANSACTION_PAGE,
    });
  },
  parse(ctx, input, response) {
    const { first, last } = rangeOf(input);
    const { page, counted } = placeOf(input.cursor);
    const read = readRows(response, 'transaction_list', page, TRANSACTION_PAGE);
    if (!read.ok) return read;
    const total = countOf(read, page, counted);
    if (total === null) return failed(missing('transaction_list'));
    const items: TransferEntry[] = [];
    const ids = new Set<string>();
    for (const row of read.rows) {
      const one = entryOf(ctx, input.accountId, row);
      if (!one.ok) return one;
      if (one.entry === null) continue;
      // Whoever takes an id once would lose the amount of the second.
      if (ids.has(one.entry.id)) {
        const message = 'TikTok lists one transaction twice';
        return failed(errorOf('answer_ambiguous', message, 'transaction_id'));
      }
      ids.add(one.entry.id);
      const moment = Date.parse(one.entry.at);
      // An entry is cut to the second, `from` may be finer.
      if (moment > first - 1000 && moment <= last) items.push(one.entry);
    }
    const nextCursor = read.nextPage === null ? null : cursorOf('transfers', read.nextPage, total);
    return { ok: true, value: { items, nextCursor } };
  },
});

// ---------- the room for a transfer ----------

/** All six: the only form for which TikTok's page says that the additional fields come together. */
const ROOM_FIELDS = [
  'budget_remaining',
  'budget_frequency_restriction',
  'budget_amount_restriction',
  'min_transferable_amount',
  'max_transferable_amount',
  'balance_info',
];

const isNone = (value: unknown): boolean => value === undefined || value === null || value === '';

/** null when TikTok does not say; undefined when it says something that is no amount from 0 on. */
function limitOf(value: unknown, ctx: WireContext, rounding: 'up' | 'down') {
  if (isNone(value)) return null;
  const minor = fromAmount(value, ctx, rounding);
  return minor === null || minor < 0 ? undefined : minor;
}

const transferRoom = operation<
  { accountId: string },
  { minInMinor: number | null; maxBackMinor: number | null }
>({
  effect: 'read',
  build: (ctx, { accountId }) =>
    get('/advertiser/balance/get/', {
      bc_id: centerOf(ctx),
      filtering: { keyword: checkId(accountId, 'accountId') },
      fields: ROOM_FIELDS,
      page: 1,
      page_size: 1,
    }),
  parse(ctx, { accountId }, response) {
    const read = readRows(response, 'advertiser_account_list', 1, 1);
    if (!read.ok) return read;
    const total = wholeAt(read.pageInfo, 'total_number');
    if (total === undefined) return failed(missing('total_number'));
    const unsaid = { ok: true, value: { minInMinor: null, maxBackMinor: null } } as const;
    // The keyword also searches names, so only a single hit with our id counts.
    if (total !== 1) return unsaid;
    const [row] = read.rows;
    const found = idAt(row, 'advertiser_id');
    if (found === undefined) return failed(missing('advertiser_id'));
    if (found !== accountId) return unsaid;
    if (textAt(row, 'currency') !== ctx.currency) {
      return differs(`Account ${accountId} has another currency than ${ctx.currency}`, 'currency');
    }
    const smallest = at(at(row, 'min_transferable_amount'), 'cash_amount');
    const minInMinor = limitOf(smallest, ctx, 'up');
    if (minInMinor === undefined) return failed(missing('min_transferable_amount'));
    // With a portfolio the figures are the portfolio's, not the account's.
    const portfolio = at(row, 'payment_portfolio_id');
    const inPortfolio =
      !(isNone(portfolio) || /^0+$/.test(String(portfolio))) ||
      !isNone(at(row, 'payment_portfolio_type'));
    const largest = inPortfolio ? null : at(row, 'transferable_amount');
    const maxBackMinor = limitOf(largest, ctx, 'down');
    if (maxBackMinor === undefined) return failed(missing('transferable_amount'));
    return { ok: true, value: { minInMinor, maxBackMinor } };
  },
});

// ---------- closing an account ----------

const REASON = /^[A-Z][A-Z_]{0,49}$/;

/** The refusal that stands in `failed_infos` although `code` is 0. */
function refused(reasons: unknown) {
  // TikTok's words only when they look like its codes.
  const named = (Array.isArray(reasons) ? reasons : [])
    .filter((reason): reason is string => typeof reason === 'string' && REASON.test(reason))
    .slice(0, 10);
  const why = named.length === 0 ? '' : `: ${named.join(', ')}`;
  return failed({
    class: 'invalid',
    code: 'close_refused',
    message: `TikTok did not close the account${why}`,
    retryAfterMs: null,
    field: 'accountId',
    outcome: 'not_applied',
  });
}

const closeAccount = operation<{ accountId: string }, { ok: true }>({
  effect: 'change',
  build: (ctx, { accountId }) =>
    post('/bc/advertiser/disable/', {
      bc_id: centerOf(ctx),
      advertiser_ids: [checkId(accountId, 'accountId')],
    }),
  // Closing is final: whatever is not plainly closed or plainly refused is unknown.
  parse(_ctx, { accountId }, response) {
    const answer = readAnswer(response);
    if (!answer.ok) {
      const { error } = answer;
      return error.class === 'conflict' ? failed({ ...error, outcome: 'unknown' }) : answer;
    }
    const done = at(answer.data, 'disabled_advertiser_ids') ?? [];
    if (!Array.isArray(done)) return failed(missing('disabled_advertiser_ids'));
    const rest = at(answer.data, 'failed_infos') ?? {};
    if (typeof rest !== 'object' || Array.isArray(rest)) return failed(missing('failed_infos'));
    const notDone = Object.keys(rest as object);
    // Not `String`, which takes the id out of a list in the list.
    const named = [...done.map((id) => (typeof id === 'number' ? String(id) : id)), ...notDone];
    if (named.some((id) => id !== accountId)) {
      return differs('TikTok answers about another account', 'advertiser_ids');
    }
    const isDone = done.length > 0;
    const isRefused = notDone.length > 0;
    if (isDone === isRefused) return failed(missing('disabled_advertiser_ids'));
    return isRefused ? refused(at(rest, accountId)) : { ok: true, value: { ok: true } };
  },
});

// ---------- the trades ----------

type Trade = { id: string; name: string; parentId: string | null };

const listTrades = operation<Page, Paged<Trade>>({
  effect: 'read',
  build(_ctx, { cursor }) {
    // TikTok has no pages here.
    if (cursor !== null) refuse('cursor', 'cursor');
    return get('/bc/industry/get/', { lang: 'en' });
  },
  parse(_ctx, _input, response) {
    const answer = readAnswer(response);
    if (!answer.ok) return answer;
    const rows = listAt(answer.data, 'industries');
    if (rows === undefined || rows.length === 0) return failed(missing('industries'));
    const items: Trade[] = [];
    for (const row of rows) {
      const selectable = at(row, 'is_selectable');
      if (typeof selectable !== 'boolean') return failed(missing('is_selectable'));
      if (!selectable) continue;
      const id = idAt(row, 'industry_id');
      if (id === undefined) return failed(missing('industry_id'));
      const name = textAt(row, 'industry_name');
      if (!name) return failed(missing('industry_name'));
      const none = isNone(at(row, 'parent_industry_id'));
      const parentId = none ? null : idAt(row, 'parent_industry_id');
      if (parentId === undefined) return failed(missing('parent_industry_id'));
      items.push({ id, name, parentId });
    }
    return { ok: true, value: { items, nextCursor: null } };
  },
});

// ---------- the linked TikTok accounts ----------

const IDENTITY_PAGE = 100;

/** TikTok counts from 1. */
const linkedPageOf = (cursor: string | null): number =>
  cursor === null ? 1 : checkPage(readCursor(cursor, { linked: ['whole'] }).values[0]);

const listLinkedIdentities = operation<Page & { accountId: string }, Paged<WireIdentity>>({
  effect: 'read',
  build: (ctx, { accountId, cursor }) =>
    get('/identity/get/', {
      advertiser_id: checkId(accountId, 'accountId'),
      identity_type: 'BC_AUTH_TT',
      identity_authorized_bc_id: checkId(ctx.managerId as string, 'managerId'),
      page: linkedPageOf(cursor),
      page_size: IDENTITY_PAGE,
    }),
  parse(ctx, { cursor }, response) {
    const page = linkedPageOf(cursor);
    const read = readRows(response, 'identity_list', page, IDENTITY_PAGE);
    if (!read.ok) return read;
    // "Not in the list" is an answer to the customer, so the list must be whole.
    const isCounted = wholeAt(read.pageInfo, 'total_number') !== undefined;
    if (!isCounted || endsEarly(read, page, IDENTITY_PAGE)) return failed(missing('identity_list'));
    const items: WireIdentity[] = [];
    for (const row of read.rows) {
      const one = readIdentityRow(row, 'center');
      if (!one.ok) return one;
      if (one.item === null) continue;
      const identity = readIdentity(one.item.id);
      if (identity.type === 'BC_AUTH_TT' && identity.bcId === ctx.managerId) items.push(one.item);
    }
    const nextCursor = read.nextPage === null ? null : cursorOf('linked', read.nextPage);
    return { ok: true, value: { items, nextCursor } };
  },
});

export const managedExtras: ManagedExtras = {
  platform: 'tiktok',
  targetOf,
  listTransfers,
  transferRoom,
  closeAccount,
  listTrades,
  listLinkedIdentities,
};
