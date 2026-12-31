// The accounts a connection reaches, and one of them (Q41.909).
//
// A list in stages, the example for the others. TikTok needs several requests for it; each page of
// ours is one request, and the cursor carries what is left to read. A stage that only finds out
// what to ask next gives no rows and a `nextCursor`; the end is `nextCursor: null`.
//
//   centers   the user's Business Centers, 50 at a time
//   assets    the accounts of the first Business Center still to read, 50 at a time
//   account   one account, the only stage with rows
import { at, idAt, listAt, readAnswer, textAt } from './answer.ts';
import { buildBcAccounts, parseBcAccounts } from './bc-accounts.ts';
import { cursorOf, readCursor } from './cursor.ts';
import { missing } from './errors.ts';
import { operation } from './operation.ts';
import { checkPage, readRows } from './paging.ts';
import { checkId, refuse } from './refuse.ts';
import { get } from './request.ts';
import type { Page, Paged, WireAccount, WireAnswer, WireRequest, WireResponse } from './wire.ts';

const PAGE_SIZE = 50;
/** Without it TikTok also sends names, addresses and telephone numbers of people. */
const FIELDS = ['advertiser_id', 'name', 'currency', 'timezone', 'status', 'owner_bc_id'];
/** The account does not exist or cannot be matched. 40007 also means a path that is gone. */
const GONE = ['40300', '40301'];

// ---------- one account ----------

function buildAccount(accountId: string): WireRequest {
  const id = checkId(accountId, 'accountId');
  return get('/advertiser/info/', { advertiser_ids: [id], fields: FIELDS });
}

/** `managerId` stands in when TikTok does not name the owning Business Center. */
function parseAccount(
  response: WireResponse,
  accountId: string,
  managerId: string | null,
): WireAnswer<WireAccount> {
  const answer = readAnswer(response);
  if (!answer.ok) return answer;
  const rows = listAt(answer.data, 'list');
  if (rows === undefined) return { ok: false, error: missing('list') };
  const [row] = rows;
  if (rows.length !== 1 || idAt(row, 'advertiser_id') !== accountId) {
    return { ok: false, error: missing('advertiser_id') };
  }
  const name = textAt(row, 'name');
  const currency = textAt(row, 'currency');
  const timeZone = textAt(row, 'timezone');
  if (name === undefined) return { ok: false, error: missing('name') };
  if (!currency) return { ok: false, error: missing('currency') };
  if (!timeZone) return { ok: false, error: missing('timezone') };
  return {
    ok: true,
    value: {
      accountId,
      managerId: idAt(row, 'owner_bc_id') ?? managerId,
      name,
      currency,
      timeZone,
      usable: at(row, 'status') === 'STATUS_ENABLE',
      payable: null,
      cap: null,
    },
  };
}

export const getAccount = operation<Record<string, never>, WireAccount>({
  effect: 'read',
  build: (ctx) => buildAccount(ctx.accountId),
  parse: (ctx, _input, response) => parseAccount(response, ctx.accountId, ctx.managerId),
});

// ---------- the cursor ----------

/** With a `managerId` one list has everything, and the cursor is its page. */
const MANAGED = { managed: ['whole'] } as const;
const STAGES = {
  centers: ['whole'],
  assets: ['text', 'whole', 'whole'],
  account: ['id', 'text', 'text', 'whole', 'whole'],
} as const;

/** What is left once the accounts at hand are read. */
interface Rest {
  /** Business Centers still to read, at most one page of them. */
  centers: string[];
  /** The page of accounts to read next of the first one. */
  assetsPage: number;
  /** The next page of Business Centers, 0 for none. */
  centersPage: number;
}
interface Found {
  id: string;
  /** The user may only view it. `/advertiser/info/` does not say so. */
  viewOnly: boolean;
}
type Place =
  | { stage: 'centers'; page: number }
  | { stage: 'assets'; center: string; rest: Rest }
  | { stage: 'account'; center: string; account: Found; others: Found[]; rest: Rest };

const joinCenters = (centers: readonly string[]): string => centers.join('.');
const joinFound = (found: readonly Found[]): string =>
  found.map(({ id, viewOnly }) => (viewOnly ? `${id}v` : id)).join('.');

function splitCenters(text: string): string[] {
  if (text === '') return [];
  if (!/^\d+(?:\.\d+)*$/.test(text)) refuse('cursor', 'cursor');
  return text.split('.');
}

function splitFound(text: string): Found[] {
  if (!/^\d+v?(?:\.\d+v?)*$/.test(text)) refuse('cursor', 'cursor');
  return text.split('.').map((part) => ({ id: part.replace('v', ''), viewOnly: /v$/.test(part) }));
}

function placeOf(cursor: string | null): Place {
  if (cursor === null) return { stage: 'centers', page: 1 };
  const place = readCursor(cursor, STAGES);
  if (place.stage === 'centers') return { stage: 'centers', page: checkPage(place.values[0]) };
  if (place.stage === 'assets') {
    const [text, assetsPage, centersPage] = place.values;
    const centers = splitCenters(text);
    const [center] = centers;
    if (center === undefined) return refuse('cursor', 'cursor');
    return {
      stage: 'assets',
      center,
      rest: { centers, assetsPage: checkPage(assetsPage), centersPage },
    };
  }
  const [center, foundText, centersText, assetsPage, centersPage] = place.values;
  const [account, ...others] = splitFound(foundText) as [Found, ...Found[]];
  const centers = splitCenters(centersText);
  const rest = { centers, assetsPage: checkPage(assetsPage), centersPage };
  return { stage: 'account', center, account, others, rest };
}

/** The cursor once no account is at hand: the next accounts, else the next Business Centers. */
function onward({ centers, assetsPage, centersPage }: Rest): string | null {
  if (centers.length > 0) {
    return cursorOf('assets', joinCenters(centers), assetsPage, centersPage);
  }
  return centersPage > 0 ? cursorOf('centers', centersPage) : null;
}

function onwardWith(center: string, found: readonly Found[], rest: Rest): string | null {
  if (found.length === 0) return onward(rest);
  const { centers, assetsPage, centersPage } = rest;
  return cursorOf(
    'account',
    center,
    joinFound(found),
    joinCenters(centers),
    assetsPage,
    centersPage,
  );
}

// ---------- the list ----------

type AccountsPage = WireAnswer<Paged<WireAccount>>;

const managedPage = (cursor: string | null): number =>
  cursor === null ? 1 : checkPage(readCursor(cursor, MANAGED).values[0]);

function parseCenters(response: WireResponse, page: number): AccountsPage {
  const read = readRows(response, 'list', page, PAGE_SIZE);
  if (!read.ok) return read;
  const centers: string[] = [];
  for (const row of read.rows) {
    const id = idAt(at(row, 'bc_info'), 'bc_id');
    if (id === undefined) return { ok: false, error: missing('bc_id') };
    centers.push(id);
  }
  const nextCursor = onward({ centers, assetsPage: 1, centersPage: read.nextPage ?? 0 });
  return { ok: true, value: { items: [], nextCursor } };
}

function parseAssets(response: WireResponse, center: string, rest: Rest): AccountsPage {
  const read = readRows(response, 'list', rest.assetsPage, PAGE_SIZE);
  if (!read.ok) return read;
  const found: Found[] = [];
  for (const row of read.rows) {
    const id = idAt(row, 'asset_id');
    if (id === undefined) return { ok: false, error: missing('asset_id') };
    const mayChange = ['ADMIN', 'OPERATOR'].includes(textAt(row, 'advertiser_role') ?? '');
    found.push({ id, viewOnly: !mayChange });
  }
  const after: Rest =
    read.nextPage === null
      ? { ...rest, centers: rest.centers.slice(1), assetsPage: 1 }
      : { ...rest, assetsPage: read.nextPage };
  return { ok: true, value: { items: [], nextCursor: onwardWith(center, found, after) } };
}

export const listAccounts = operation<Page, Paged<WireAccount>>({
  effect: 'read',
  build(ctx, { cursor }) {
    if (ctx.managerId !== null) {
      return buildBcAccounts(ctx, ctx.managerId, managedPage(cursor), null);
    }
    const place = placeOf(cursor);
    if (place.stage === 'centers') {
      return get('/bc/get/', { page: place.page, page_size: PAGE_SIZE });
    }
    if (place.stage === 'assets') {
      return get('/bc/asset/get/', {
        bc_id: place.center,
        asset_type: 'ADVERTISER',
        page: place.rest.assetsPage,
        page_size: PAGE_SIZE,
      });
    }
    return buildAccount(place.account.id);
  },
  parse(ctx, { cursor }, response) {
    if (ctx.managerId !== null) {
      const read = parseBcAccounts(ctx, ctx.managerId, managedPage(cursor), null, response);
      if (!read.ok) return read;
      const { rows, nextPage } = read.value;
      const nextCursor = nextPage === null ? null : cursorOf('managed', nextPage);
      return { ok: true, value: { items: rows.map(({ account }) => account), nextCursor } };
    }
    const place = placeOf(cursor);
    if (place.stage === 'centers') return parseCenters(response, place.page);
    if (place.stage === 'assets') return parseAssets(response, place.center, place.rest);
    const { center, account, others, rest } = place;
    const nextCursor = onwardWith(center, others, rest);
    const read = parseAccount(response, account.id, center);
    if (!read.ok) {
      // An account that is gone must not end the list for all others.
      return GONE.includes(read.error.code) ? { ok: true, value: { items: [], nextCursor } } : read;
    }
    const usable = read.value.usable && !account.viewOnly;
    return { ok: true, value: { items: [{ ...read.value, usable }], nextCursor } };
  },
});
