// Ad accounts and Pages (Q41.712).
import {
  isObject,
  pageQuery,
  part,
  readId,
  readPage,
  readText,
  roundedDown,
  wholeNumber,
} from './answers.ts';
import { member, readAnswer } from './errors.ts';
import { fromMeta } from './money.ts';
import { actPath, getRequest } from './request.ts';
import { currencyUnit, digitsOf } from './tables.ts';
import type { Paged, WireAccount, WireIdentity, WireOperations } from './wire.ts';

/** What `readAccount` needs of an account. */
export const ACCOUNT_FIELDS =
  'account_id,name,currency,timezone_name,account_status,business,funding_source,spend_cap,amount_spent,user_tasks';

/** Active, unsettled, pending settlement, in grace period, any active. All others are not usable. */
const USABLE = [1, 3, 8, 9, 201];
/** Unsettled and pending settlement: a payment is owed. */
const UNPAID = [3, 8];

/** With the right to advertise, or nothing said about rights. */
function mayAdvertise(json: unknown): boolean {
  const tasks = part(json, 'user_tasks');
  if (tasks === undefined) return true;
  return Array.isArray(tasks) && (tasks.includes('MANAGE') || tasks.includes('ADVERTISE'));
}

/** Both amounts are in Meta's smallest unit of the account's own currency. */
function readCap(json: unknown, currency: string): WireAccount['cap'] {
  const cap = part(json, 'spend_cap');
  if (cap === undefined || wholeNumber(cap) === 0) return null;
  // In a currency Meta does not list, or one we do not know, no amount can be written either, so the
  // account is of no use to us; an error would make a whole list unreadable for it.
  const digits = digitsOf(currency);
  if (currencyUnit(currency) === null || digits === null) return null;
  const amountMinor = roundedDown((rounding) => fromMeta(cap, currency, digits, rounding));
  if (amountMinor === null) throw new Error('spend_cap is no amount');
  const spentMinor = fromMeta(member(json, 'amount_spent'), currency, digits, 'up');
  if (spentMinor === null) throw new Error('amount_spent is no amount');
  return { amountMinor, spentMinor };
}

/** One account as Meta answers it, alone or in a list. Throws when a member that must be there is not. */
export function readAccount(json: unknown): WireAccount {
  const status = wholeNumber(member(json, 'account_status'));
  if (status === null) throw new Error('account_status is no number');
  const funding = part(json, 'funding_source');
  const paying = funding !== undefined && funding !== '' && wholeNumber(funding) !== 0;
  const currency = readText(json, 'currency');
  const business = part(json, 'business');
  return {
    accountId: readId(json, 'account_id'),
    managerId: isObject(business) ? readId(business, 'id') : null,
    name: readText(json, 'name'),
    currency,
    timeZone: readText(json, 'timezone_name'),
    usable: USABLE.includes(status) && mayAdvertise(json),
    payable: UNPAID.includes(status) ? false : paying || null,
    cap: readCap(json, currency),
  };
}

/** One page of accounts. */
export function readAccounts(json: unknown, asked: string | null): Paged<WireAccount> {
  const { items, nextCursor } = readPage(json, asked);
  return { items: items.map(readAccount), nextCursor };
}

export const listAccounts: WireOperations['listAccounts'] = {
  effect: 'read',
  build: (_ctx, input) =>
    getRequest('/me/adaccounts', { fields: ACCOUNT_FIELDS, ...pageQuery(input) }),
  parse: (_ctx, { cursor }, response) => readAnswer(response, (json) => readAccounts(json, cursor)),
};

export const getAccount: WireOperations['getAccount'] = {
  effect: 'read',
  build: (ctx) => getRequest(actPath(ctx.accountId), { fields: ACCOUNT_FIELDS }),
  parse: (_ctx, _input, response) => readAnswer(response, readAccount),
};

/** Pages we may advertise as. Their `access_token` is never asked for. */
export const listIdentities: NonNullable<WireOperations['listIdentities']> = {
  effect: 'read',
  build: (_ctx, input) =>
    getRequest('/me/accounts', { fields: 'id,name,tasks', ...pageQuery(input) }),
  parse: (_ctx, { cursor }, response) =>
    readAnswer(response, (json) => {
      const { items, nextCursor } = readPage(json, cursor);
      const ours = items.filter((page) => {
        const tasks = part(page, 'tasks');
        return Array.isArray(tasks) && tasks.includes('ADVERTISE');
      });
      return {
        items: ours.map(
          (page): WireIdentity => ({
            id: readId(page, 'id'),
            name: readText(page, 'name'),
            kind: 'page',
          }),
        ),
        nextCursor,
      };
    }),
};
