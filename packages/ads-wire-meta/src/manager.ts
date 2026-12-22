// Accounts under our own business, and the right to advertise as a customer's Page (Q41.727). Here
// `ctx.accountId` is the id of our business.
import { ACCOUNT_FIELDS, readAccounts } from './accounts.ts';
import { PAGE_SIZE, pageQuery, part, readId, readPage } from './answers.ts';
import { checkName } from './create.ts';
import { AnswerError, member, readAnswer } from './errors.ts';
import { checkMarker } from './objects.ts';
import { digits, getRequest, postRequest } from './request.ts';
import { currencyUnit, zoneOf } from './tables.ts';
import type { CreateAccountInput, WireManager } from './wire.ts';

/**
 * Who stands behind an account. Any other value than these two words can never be changed again,
 * so they are fixed here and no input reaches them. `UNFOUND`: there is one, without a Page or app
 * named. `NONE`: there is none.
 */
const BEHIND = { end_advertiser: 'UNFOUND', media_agency: 'UNFOUND', partner: 'NONE' } as const;

/** Meta's number of a zone. A wrong zone or currency of an account cannot be corrected. */
function zoneNumber(timeZone: string): number {
  const zone = zoneOf(timeZone);
  if (zone === null) throw new TypeError(`Meta has no number for the zone ${timeZone}`);
  return Number(zone.id);
}

function knownCurrency(currency: string): string {
  if (currencyUnit(currency) === null) {
    throw new TypeError(`Meta does not list the currency ${currency}`);
  }
  return currency;
}

/** Who pays: nobody yet, our credit line, or one invoice group on it (`group:<digits>`). */
function billingOf(billingId: CreateAccountInput['billingId']): object {
  if (billingId === null) return {};
  if (typeof billingId !== 'string' || billingId.trim() === '') {
    throw new TypeError('a billing id is null or text');
  }
  if (!billingId.startsWith('group:')) return { invoice: true };
  return { invoice: true, invoice_group_id: digits(billingId.slice('group:'.length)) };
}

export const createAccount: NonNullable<WireManager['createAccount']> = {
  effect: 'change',
  build: (ctx, input) => {
    checkName(input.name, input.marker);
    return postRequest(
      `/${digits(ctx.accountId)}/adaccount`,
      {},
      {
        name: input.name,
        currency: knownCurrency(input.currency),
        timezone_id: zoneNumber(input.timeZone),
        ...BEHIND,
        ...billingOf(input.billingId),
      },
    );
  },
  parse: (_ctx, _input, response) =>
    readAnswer(response, (json) => ({ accountId: readId(json, 'account_id') })),
};

/** Meta does not say what its search looks in, so all accounts come and `parse` compares. */
export const findAccounts: WireManager['findAccounts'] = {
  effect: 'read',
  build: (ctx, input) => {
    if (input.marker !== null) checkMarker(input.marker);
    return getRequest(`/${digits(ctx.accountId)}/owned_ad_accounts`, {
      fields: ACCOUNT_FIELDS,
      ...pageQuery(input),
    });
  },
  parse: (_ctx, { marker }, response) =>
    readAnswer(response, (json) => {
      if (marker !== null) checkMarker(marker);
      const { items, nextCursor } = readAccounts(json);
      return {
        items: marker === null ? items : items.filter(({ name }) => name.includes(marker)),
        nextCursor,
      };
    }),
};

/** With a zero in front it would never equal the id Meta writes, and the state be `none` for ever. */
function pageId(id: string): string {
  if (digits(id).startsWith('0')) throw new TypeError('the id of a Page does not start with 0');
  return id;
}

export const requestIdentity: NonNullable<WireManager['requestIdentity']> = {
  effect: 'change',
  build: (ctx, { identityId }) =>
    postRequest(
      `/${digits(ctx.accountId)}/client_pages`,
      {},
      { page_id: pageId(identityId), permitted_tasks: ['ADVERTISE', 'ANALYZE'] },
    ),
  parse: (_ctx, _input, response) =>
    readAnswer(response, (json) => {
      const status = member(json, 'access_status');
      if (status !== 'PENDING' && status !== 'CONFIRMED') {
        throw new Error('access_status is neither PENDING nor CONFIRMED');
      }
      return { ok: true };
    }),
};

/** The Page a waiting request is about; the request's own `id` is another number. */
function requestedPage(request: unknown): string {
  const page = part(request, 'page');
  if (part(page, 'id') === undefined) throw new Error('page.id is missing');
  return readId(page, 'id');
}

/** A list inside the answer. Meta may leave out an empty one, so an absent one counts as empty. */
const listIn = (json: unknown, name: string) =>
  part(json, name) === undefined ? { items: [], nextCursor: null } : readPage(part(json, name));

/**
 * `none` lets the caller ask the Page's owner, and asking again looks like spam. So it is said only
 * when both lists were read to their end and every entry's Page is known.
 */
export const identityState: NonNullable<WireManager['identityState']> = {
  effect: 'read',
  build: (ctx, { identityId }) => {
    pageId(identityId);
    return getRequest(`/${digits(ctx.accountId)}`, {
      fields: `client_pages.limit(${PAGE_SIZE}){id},pending_client_pages.limit(${PAGE_SIZE})`,
    });
  },
  parse: (ctx, { identityId }, response) =>
    readAnswer(response, (json) => {
      const wanted = pageId(identityId);
      // Both lists may be absent, so the id is what shows that this is our business.
      if (readId(json, 'id') !== ctx.accountId) throw new Error('id is not our business');
      const granted = listIn(json, 'client_pages');
      if (granted.items.map((page) => readId(page, 'id')).includes(wanted)) {
        return { state: 'granted' };
      }
      const pending = listIn(json, 'pending_client_pages');
      if (pending.items.map(requestedPage).includes(wanted)) return { state: 'pending' };
      if (granted.nextCursor !== null || pending.nextCursor !== null) {
        throw new AnswerError(
          'list_truncated',
          'The Page is not in the part of the list Meta sent, and the list goes on',
        );
      }
      return { state: 'none' };
    }),
};
