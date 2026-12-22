// Our manager account (Q41.626): it makes the accounts of our customers and finds them again.
// `ctx.accountId` is the manager's own id, in the address and for `accountOf`.
import { accountOfClient } from './accounts.ts';
import { readCursor, writeCursor } from './cursor.ts';
import { contains, select } from './gaql.ts';
import { checkMarker, checkNamed, digits } from './ids.ts';
import { operation } from './operation.ts';
import { type JsonObject, listAt, textAt, Unreadable } from './read.ts';
import { refusal, refusalError, refusalRequest } from './refuse.ts';
import { adsPost, search } from './request.ts';
import { localText } from './time.ts';
import type { WireAccount, WireManager } from './wire.ts';

const CURRENCY = /^[A-Z]{3}$/;
const CUSTOMER = /^customers\/([1-9]\d{0,18})$/;
const ROWS = 500;
const STAGE = 'client';

/**
 * Google has nothing against a repeated request: sent twice, it makes two accounts. So an answer
 * that does not name the new account is `unknown`, and the caller looks with `findAccounts` first.
 */
const createAccount: NonNullable<WireManager['createAccount']> = operation({
  effect: 'change',
  manager: true,
  check(ctx, { name, marker, currency, timeZone }) {
    checkNamed(name, marker);
    if (typeof currency !== 'string' || !CURRENCY.test(currency)) {
      throw new TypeError('currency is not three capital letters');
    }
    // Throws for a zone that `Intl` does not know.
    localText(ctx.now, timeZone);
  },
  build(ctx, { name, currency, timeZone }) {
    // Google has no field for the rest of the input.
    const customerClient = { descriptiveName: name, currencyCode: currency, timeZone };
    return adsPost(ctx, ':createCustomerClient', { customerClient }, { manager: true });
  },
  read(ctx, _input, json) {
    const accountId = CUSTOMER.exec(textAt(json, 'resourceName'))?.[1];
    if (accountId === undefined || accountId === ctx.accountId || accountId === ctx.managerId) {
      throw new Unreadable('resourceName does not name a new account');
    }
    return { ok: true, value: { accountId } };
  },
});

/** The last id given, `0` at the start. The cursor is not signed: its id is checked again. */
const lastOf = (cursor: string | null): string =>
  cursor === null ? '0' : digits(readCursor(cursor, [STAGE]).token, 'cursor');

/** Closed accounts are given too. An empty list does not prove that no account was made just now. */
const findAccounts: WireManager['findAccounts'] = operation({
  effect: 'read',
  manager: true,
  check(_ctx, { marker }) {
    if (marker !== null) checkMarker(marker);
  },
  build(ctx, { cursor, marker }) {
    const where = ['customer_client.manager = FALSE'];
    if (marker !== null) {
      where.push(`customer_client.descriptive_name LIKE ${contains(`[${marker}]`)}`);
    }
    where.push(`customer_client.id > ${lastOf(cursor)}`);
    const query = select({
      fields: [
        'customer_client.id',
        'customer_client.descriptive_name',
        'customer_client.currency_code',
        'customer_client.time_zone',
        'customer_client.status',
        'customer_client.manager',
        'customer_client.level',
      ],
      from: 'customer_client',
      where,
      orderBy: 'customer_client.id',
      limit: ROWS,
    });
    return search(ctx, query, { manager: true });
  },
  read(ctx, { cursor, marker }, json) {
    const rows = listAt(json, 'results') as JsonObject[];
    const items: WireAccount[] = [];
    let last = lastOf(cursor);
    for (const [i, row] of rows.entries()) {
      const account = accountOfClient(row, ctx.accountId);
      // Reached through two managers below ours, an account may have two rows.
      if (i > 0 && account.accountId === last) continue;
      // The ids must rise, else a page could come back for ever or leave an account out.
      if (BigInt(account.accountId) <= BigInt(last))
        throw new Unreadable('results is out of order');
      last = account.accountId;
      // `LIKE` takes capitals for small letters; a marker has only small ones.
      if (marker === null || account.name.includes(`[${marker}]`)) items.push(account);
    }
    const nextCursor = rows.length >= ROWS ? writeCursor(STAGE, last) : null;
    return { ok: true, value: { items, nextCursor } };
  },
});

const NO_CLOSING = refusal(
  'not_supported',
  null,
  'Google lets nobody close an account through its API.',
);

/** Ending the link instead would leave the account running where we can no longer stop it. */
const closeAccount: NonNullable<WireManager['closeAccount']> = operation({
  effect: 'change',
  manager: true,
  check(_ctx, { accountId }) {
    digits(accountId, 'accountId');
  },
  refuse: () => NO_CLOSING,
  build: (ctx) => refusalRequest(ctx, true),
  read: () => ({ ok: false, error: refusalError(NO_CLOSING) }),
});

export const manager: WireManager = { createAccount, findAccounts, closeAccount };
