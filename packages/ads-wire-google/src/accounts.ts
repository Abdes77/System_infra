// Which advertising accounts a sign-in reaches, and one account (Q41.610).
import { readCursor, risen, writeCursor } from './cursor.ts';
import { select } from './gaql.ts';
import { accountIn, digits } from './ids.ts';
import { operation } from './operation.ts';
import {
  digitsAt,
  flagAt,
  type JsonObject,
  listAt,
  objectAt,
  optText,
  textAt,
  Unreadable,
} from './read.ts';
import { accessibleCustomers, search } from './request.ts';
import type { Paged, WireAccount, WireOperations } from './wire.ts';

/** What an account is read from; `customer` and `customer_client` have the same names. */
const FIELDS = ['id', 'descriptive_name', 'currency_code', 'time_zone', 'status', 'manager'];
const CLIENT_ROWS = 500;

const CUSTOMER_QUERY = select({
  fields: FIELDS.map((field) => `customer.${field}`),
  from: 'customer',
  limit: 1,
});

function accountFrom(found: JsonObject, managerId: string | null): WireAccount {
  const accountId = digitsAt(found, 'id');
  return {
    accountId,
    managerId,
    name: optText(found, 'descriptiveName') || accountId,
    currency: textAt(found, 'currencyCode'),
    timeZone: textAt(found, 'timeZone'),
    usable: optText(found, 'status') === 'ENABLED' && !flagAt(found, 'manager'),
    payable: null,
    cap: null,
  };
}

/** The `customer` of the only row. Another account than the asked one is never taken for it. */
function customerOf(json: JsonObject, asked: string): JsonObject {
  const [row] = listAt(json, 'results');
  if (row === undefined) throw new Unreadable('results has no row');
  const customer = objectAt(row as JsonObject, 'customer');
  if (digitsAt(customer, 'id') !== asked) throw new Unreadable('id is of another account');
  return customer;
}

/** `row` is one of `results` of a search `FROM customer_client` on the manager. */
export function accountOfClient(row: JsonObject, managerId: string): WireAccount {
  return accountFrom(objectAt(row, 'customerClient'), managerId);
}

/**
 * The query for a page of the accounts below a manager, on all levels and without managers:
 * those after the id `after`.
 */
export const clientsQuery = (after: string, where: readonly string[] = []): string =>
  select({
    fields: [...FIELDS, 'level'].map((field) => `customer_client.${field}`),
    from: 'customer_client',
    where: ['customer_client.manager = FALSE', ...where, `customer_client.id > ${after}`],
    orderBy: 'customer_client.id',
    limit: CLIENT_ROWS,
  });

/** The accounts of such a page. `last` is the last id when a further page may come, else null. */
export function clientsIn(
  json: JsonObject,
  managerId: string,
  after: string,
): { accounts: WireAccount[]; last: string | null } {
  const rows = listAt(json, 'results') as JsonObject[];
  const accounts: WireAccount[] = [];
  let last = after;
  for (const row of rows) {
    const account = accountOfClient(row, managerId);
    // Reached through two managers below this one, a client may have two rows.
    if (accounts.length > 0 && account.accountId === last) continue;
    last = risen(account.accountId, last);
    accounts.push(account);
  }
  return { accounts, last: rows.length >= CLIENT_ROWS ? last : null };
}

export const getAccount: WireOperations['getAccount'] = operation({
  effect: 'read',
  build: (ctx) => search(ctx, CUSTOMER_QUERY),
  read: (ctx, _input, json) => ({
    ok: true,
    value: accountFrom(customerOf(json, ctx.accountId), ctx.managerId),
  }),
});

/** One request of the list. `left` are the ids from the first turn that still have to be asked. */
type Turn =
  | { stage: 'ids' }
  | { stage: 'account'; id: string; left: readonly string[] }
  /** `after`: the last client given, `0` for the first page. */
  | { stage: 'clients'; manager: string; after: string; left: readonly string[] };

const idsOf = (text: string): string[] =>
  text === '' ? [] : text.split(',').map((id) => digits(id, 'cursor'));

/** The cursor is not signed: every id in it is checked again. */
function turnOf(cursor: string | null): Turn {
  if (cursor === null) return { stage: 'ids' };
  const { stage, token } = readCursor(cursor, ['account', 'clients']);
  if (stage === 'account') {
    const [id, ...left] = idsOf(token);
    return { stage, id: digits(id, 'cursor'), left };
  }
  const [manager, after, left, ...more] = token.split(':');
  if (left === undefined || more.length > 0) {
    throw new TypeError('cursor does not have the expected form');
  }
  return {
    stage: 'clients',
    manager: digits(manager, 'cursor'),
    after: after === '0' ? after : digits(after, 'cursor'),
    left: idsOf(left),
  };
}

const accountsCursor = (left: readonly string[]): string | null =>
  left.length === 0 ? null : writeCursor('account', left.join(','));

const clientsCursor = (manager: string, after: string, left: readonly string[]): string =>
  writeCursor('clients', `${manager}:${after}:${left.join(',')}`);

/** The ids of the first turn, in Google's order. */
function accessibleIds(json: JsonObject): string[] {
  return listAt(json, 'resourceNames').map((name) => {
    const id = accountIn(name);
    if (id === null) throw new Unreadable('resourceNames holds a name that is not of an account');
    return id;
  });
}

function clientsPage(
  json: JsonObject,
  { manager, after, left }: Extract<Turn, { stage: 'clients' }>,
): Paged<WireAccount> {
  const { accounts, last } = clientsIn(json, manager, after);
  const nextCursor = last === null ? accountsCursor(left) : clientsCursor(manager, last, left);
  return { items: accounts, nextCursor };
}

/**
 * Every call is one request: first the ids, then each id by itself, and after a manager its
 * clients. An account that is reached both directly and through a manager is given for each.
 */
export const listAccounts: WireOperations['listAccounts'] = operation({
  effect: 'read',
  build(ctx, { cursor }) {
    const turn = turnOf(cursor);
    switch (turn.stage) {
      case 'ids':
        return accessibleCustomers();
      case 'account':
        return search(ctx, CUSTOMER_QUERY, { account: turn.id, login: turn.id });
      case 'clients':
        return search(ctx, clientsQuery(turn.after), {
          account: turn.manager,
          login: turn.manager,
        });
    }
  },
  read(_ctx, { cursor }, json) {
    const turn = turnOf(cursor);
    switch (turn.stage) {
      case 'ids':
        return { ok: true, value: { items: [], nextCursor: accountsCursor(accessibleIds(json)) } };
      case 'account': {
        const customer = customerOf(json, turn.id);
        if (flagAt(customer, 'manager')) {
          const nextCursor = clientsCursor(turn.id, '0', turn.left);
          return { ok: true, value: { items: [], nextCursor } };
        }
        const items = [accountFrom(customer, null)];
        return { ok: true, value: { items, nextCursor: accountsCursor(turn.left) } };
      }
      case 'clients':
        return { ok: true, value: clientsPage(json, turn) };
    }
  },
  /** An account that may not be read (a closed one, say) is left out and the list goes on. */
  onError(_ctx, { cursor }, error) {
    const turn = turnOf(cursor);
    if (turn.stage === 'ids' || !['permission', 'notFound'].includes(error.class)) return null;
    return { ok: true, value: { items: [], nextCursor: accountsCursor(turn.left) } };
  },
});
