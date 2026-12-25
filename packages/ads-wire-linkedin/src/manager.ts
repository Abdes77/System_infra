// Q41.1025: an ad account for a customer who has none, and the right to advertise as a page.
// LinkedIn has no manager account: `ctx.accountId` is the id of our member who signed in.
import { accountsRequest, readAccounts } from './accounts.ts';
import { createdId, parsing, unreadable } from './errors.ts';
import { PAGE_ROLES, POSTER, readRoles } from './identities.ts';
import { bareId, idOf, urn } from './ids.ts';
import { nextStart } from './json.ts';
import { fitName, hasMarker } from './names.ts';
import { needed } from './objects.ts';
import { inAccount, restRequest } from './request.ts';
import { record, value } from './restli.ts';
import type { WireManager } from './wire.ts';

/** The currencies of an ad account (question 10 of the research document). */
const CURRENCIES =
  'AED ARS AUD BRL CAD CHF CLP CNY COP DKK EGP EUR GBP HKD IDR INR JPY KRW MXN MYR NOK NZD PEN PLN SAR SEK SGD THB TRY USD ZAR'.split(
    ' ',
  );
/** LinkedIn names no greatest count and may give fewer rows. */
const COUNT = 500;

export const createAccount: NonNullable<WireManager['createAccount']> = {
  effect: 'change',
  build: (_, { name, marker, currency, identityId }) => {
    if (!CURRENCIES.includes(currency)) throw new TypeError('LinkedIn does not take this currency');
    const reference = identityId === null ? {} : { reference: urn('organization', identityId) };
    // What LinkedIn has no field for is left out: `WIRE_NOTES` lists it.
    return restRequest({
      method: 'POST',
      path: ['adAccounts'],
      body: { name: fitName(name, marker), currency, type: 'BUSINESS', ...reference },
    });
  },
  parse: parsing([201], (_ctx, _input, response) => {
    const created = createdId(response, 'sponsoredAccount');
    return created.ok ? { ok: true, value: { accountId: created.value.id } } : created;
  }),
};

export const findAccounts: WireManager['findAccounts'] = {
  effect: 'read',
  build: (_, input) => {
    if (input.marker !== null) needed(input.marker);
    return accountsRequest(input);
  },
  parse: parsing([200], (_ctx, input, { body }) => {
    const { marker } = input;
    const page = readAccounts(input, body);
    if (!page.ok || marker === null) return page;
    const items = page.value.items.filter(({ name }) => hasMarker(name, needed(marker)));
    return { ok: true, value: { ...page.value, items } };
  }),
};

export const requestIdentity: NonNullable<WireManager['requestIdentity']> = {
  effect: 'change',
  build: (ctx, { identityId }) => {
    const organization = urn('organization', identityId);
    // LinkedIn takes the request only for the member who is signed in.
    const roleAssignee = urn('person', ctx.accountId);
    const key = record([
      ['organization', value(organization)],
      ['role', value(POSTER)],
      ['roleAssignee', value(roleAssignee)],
    ]);
    return restRequest({
      method: 'PUT',
      path: [PAGE_ROLES, key],
      body: { organization, role: POSTER, roleAssignee, state: 'REQUESTED' },
    });
  },
  parse: parsing([204], () => ({ ok: true, value: { ok: true } })),
};

/** The URN of a person as plain text: an encoded one is not taken (Q41.1598). */
const isPerson = (text: unknown) =>
  typeof text === 'string' && !text.includes('%') && idOf(text, 'person') !== null;

export const identityState: NonNullable<WireManager['identityState']> = {
  effect: 'read',
  build: (_, { identityId }) => {
    // Another form would match no row, and "none" would be wrong.
    bareId('organization', identityId);
    return restRequest({
      method: 'GET',
      path: [PAGE_ROLES],
      query: [
        ['q', value('roleAssignee')],
        ['role', value(POSTER)],
        ['count', value(`${COUNT}`)],
        ['start', value('0')],
      ],
    });
  },
  parse: parsing([200], (ctx, { identityId }, { body }) => {
    const read = readRoles(body, [POSTER]);
    if (!read.ok) return read;
    const { answer, roles, members } = read.value;
    // Whose right it is: only our member's rows count. A row that names no person could be ours or
    // another's, so nothing is said at all.
    const ours = urn('person', ctx.accountId);
    if (!members.every((member) => member === ours || isPerson(member))) {
      return unreadable('A page role names no person');
    }
    const states = roles
      .filter(({ id, member }) => id === identityId && member === ours)
      .map(({ state }) => state);
    const right = states.includes('APPROVED')
      ? 'granted'
      : states.includes('REQUESTED')
        ? 'pending'
        : 'none';
    if (right === 'none' && states.some((state) => typeof state !== 'string')) {
      return unreadable('The role on the page has no state');
    }
    if (states.length === 0 && nextStart(answer, 0, COUNT) !== null) {
      return unreadable(
        'LinkedIn has more page roles than one answer holds, and the page is not in this one',
        'truncated',
      );
    }
    return { ok: true, value: { state: right } };
  }),
};

export const closeAccount: NonNullable<WireManager['closeAccount']> = {
  effect: 'change',
  build: (_, { accountId }) =>
    restRequest({
      method: 'POST',
      path: inAccount(accountId),
      restliMethod: 'PARTIAL_UPDATE',
      body: { patch: { $set: { status: 'PENDING_DELETION' } } },
    }),
  parse: parsing([204], () => ({ ok: true, value: { ok: true } })),
};
