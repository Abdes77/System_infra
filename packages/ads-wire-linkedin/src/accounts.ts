// Q41.1010: the ad accounts the signed-in person can manage, and one of them.
import { parsing, unreadable } from './errors.ts';
import { bareId, idOrUrn } from './ids.ts';
import { elementsOf, isObject, nextPageToken, readJson } from './json.ts';
import { restRequest } from './request.ts';
import { list, record, value } from './restli.ts';
import type { Page, Paged, WireAccount, WireAnswer, WireOperation, WireRequest } from './wire.ts';

const PAGE_SIZE = '100';

/** A filter of the finders `q=search`: `(values:List(a,b))`. */
export const oneOf = (words: readonly string[]) => record([['values', list(words.map(value))]]);

/** One page of the search; `manager.findAccounts` sends the same request. */
export function accountsRequest({ cursor }: Page): WireRequest {
  const search = record([
    ['type', oneOf(['BUSINESS'])],
    ['status', oneOf(['ACTIVE', 'CANCELED'])],
  ]);
  return restRequest({
    method: 'GET',
    path: ['adAccounts'],
    query: [
      ['q', value('search')],
      ['search', search],
      ['pageSize', value(PAGE_SIZE)],
      ...(cursor === null ? [] : [['pageToken', value(cursor)] as const]),
    ],
  });
}

/** One account of an answer; null without its id, name or currency. */
export function readAccount(x: unknown): WireAccount | null {
  if (!isObject(x)) return null;
  const { name, currency } = x;
  const accountId = idOrUrn(typeof x.id === 'number' ? `${x.id}` : x.id, 'sponsoredAccount');
  if (accountId === null || typeof name !== 'string' || name === '') return null;
  if (typeof currency !== 'string' || !/^[A-Z]{3}$/.test(currency)) return null;
  const serving: unknown[] = Array.isArray(x.servingStatuses) ? x.servingStatuses : [];
  const held = serving.includes('RESTRICTED_HOLD') || serving.includes('INTERNAL_HOLD');
  return {
    accountId,
    managerId: null,
    name,
    currency,
    // LinkedIn's budget day and its figures are in UTC; an account has no zone.
    timeZone: 'UTC',
    usable: x.status === 'ACTIVE' && !held,
    payable: serving.includes('BILLING_HOLD') ? false : serving.includes('RUNNABLE') ? true : null,
    cap: null,
  };
}

/** One page of accounts. An account that cannot be read makes the whole answer unreadable. */
export function readAccounts(body: Uint8Array): WireAnswer<Paged<WireAccount>> {
  const json = readJson(body);
  if (!json.ok) return unreadable('The answer with the accounts is not JSON');
  const items: WireAccount[] = [];
  for (const element of elementsOf(json.value)) {
    const account = readAccount(element);
    if (account === null) return unreadable('An account has no id, name or currency');
    items.push(account);
  }
  return { ok: true, value: { items, nextCursor: nextPageToken(json.value) } };
}

export const listAccounts: WireOperation<Page, Paged<WireAccount>> = {
  effect: 'read',
  build: (_, input) => accountsRequest(input),
  parse: parsing([200], (_, _input, { body }) => readAccounts(body)),
};

export const getAccount: WireOperation<Record<string, never>, WireAccount> = {
  effect: 'read',
  build: (ctx) =>
    restRequest({
      method: 'GET',
      path: ['adAccounts', value(bareId('sponsoredAccount', ctx.accountId))],
    }),
  parse: parsing([200], (_, _input, { body }) => {
    const json = readJson(body);
    const account = json.ok ? readAccount(json.value) : null;
    return account === null
      ? unreadable('The answer is not an account with id, name and currency')
      : { ok: true, value: account };
  }),
};
