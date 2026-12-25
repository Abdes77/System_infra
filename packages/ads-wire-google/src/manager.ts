// Our manager account (Q41.626): it makes the accounts of our customers and finds them again.
// `ctx.accountId` is the manager's own id, in the address and for `accountOf`.
import { clientsIn, clientsQuery } from './accounts.ts';
import { lastIdOf, writeCursor } from './cursor.ts';
import { contains } from './gaql.ts';
import { accountIn, checkMarker, checkNamed, digits } from './ids.ts';
import { operation } from './operation.ts';
import { textAt, Unreadable } from './read.ts';
import { refusal, refusalError, refusalRequest } from './refuse.ts';
import { adsPost, search } from './request.ts';
import { localText } from './time.ts';
import type { WireManager } from './wire.ts';

const CURRENCY = /^[A-Z]{3}$/;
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
    const accountId = accountIn(textAt(json, 'resourceName'));
    if (accountId === null || accountId === ctx.accountId || accountId === ctx.managerId) {
      throw new Unreadable('resourceName does not name a new account');
    }
    return { ok: true, value: { accountId } };
  },
});

/** Closed accounts are given too. An empty list does not prove that no account was made just now. */
const findAccounts: WireManager['findAccounts'] = operation({
  effect: 'read',
  manager: true,
  check(_ctx, { marker }) {
    if (marker !== null) checkMarker(marker);
  },
  build(ctx, { cursor, marker }) {
    const where =
      marker === null ? [] : [`customer_client.descriptive_name LIKE ${contains(`[${marker}]`)}`];
    return search(ctx, clientsQuery(lastIdOf(cursor, STAGE), where), { manager: true });
  },
  read(ctx, { cursor, marker }, json) {
    const { accounts, last } = clientsIn(json, ctx.accountId, lastIdOf(cursor, STAGE));
    // `LIKE` finds the marker anywhere and in capitals too. Only the end of a name is ours: before
    // it stands what the customer wrote, and this list spans the accounts of all customers.
    const items = accounts.filter(({ name }) => marker === null || name.endsWith(` [${marker}]`));
    return {
      ok: true,
      value: { items, nextCursor: last === null ? null : writeCursor(STAGE, last) },
    };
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
