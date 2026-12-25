// Our own business at Meta: accounts under it, and the right to advertise as a customer's Page. Written
// from docs/research/advertising-wire-meta.md, sections `createAccount`, `findAccounts`,
// `requestIdentity` and `identityState`; the pages of `/{business}/adaccount` and
// `/{business}/client_pages`, the guide on Pages and the table of zones were opened again on
// 25 December 2026.
import type { WireAccount } from '@erp/ads-wire-meta';
import { cannotSay, decimalsOf, jsonAnswer, onePage, pageAnswer } from './answer.ts';
import type { Look, Sayer, Understood } from './look.ts';
import {
  ACCOUNT_FIELDS,
  accountSaid,
  checkFields,
  cursorOf,
  fieldsOf,
  understood,
} from './reads.ts';
import {
  accountOf,
  entriesOf,
  idOf,
  isId,
  meaningOf,
  members,
  type Parts,
  refuse,
  sameNames,
  textOf,
} from './request.ts';
import type { Json } from './types.ts';

type Body = Readonly<Record<string, Json>>;

/** Meta's numbers of the zones the fixtures and cases use, from its table of zones. */
const ZONES: Readonly<Record<string, string>> = {
  '1': 'America/Los_Angeles',
  '6': 'America/Chicago',
  '7': 'America/New_York',
};
/** Any other value can never be changed again. None of these is heard, so another one must show here. */
const BEHIND = { end_advertiser: 'UNFOUND', media_agency: 'UNFOUND', partner: 'NONE' };

/** Who pays. The credit line of our business has no name in the request, so then nothing is heard. */
function billingHeard({ invoice, invoice_group_id: group }: Body): { billingId?: string | null } {
  if (invoice === undefined && group === undefined) return { billingId: null };
  if (invoice !== true) refuse(`invoice is ${JSON.stringify(invoice)}`);
  return group === undefined
    ? {}
    : { billingId: `group:${idOf(textOf('invoice_group_id', group))}` };
}

function accountHeard(body: Body): Json {
  members(Object.keys(body), {
    required: ['name', 'currency', 'timezone_id', ...Object.keys(BEHIND)],
    optional: ['invoice', 'invoice_group_id'],
  });
  for (const [name, word] of Object.entries(BEHIND)) {
    if (body[name] !== word) refuse(`${name} is ${JSON.stringify(body[name])} and not ${word}`);
  }
  const name = textOf('name', body.name);
  const [, marker] = / \[(\w+)\]$/.exec(name) ?? [];
  if (marker === undefined) return refuse(`the name "${name}" does not end with a marker`);
  const currency = textOf('currency', body.currency);
  // Throws for one the speaker does not know: nobody can correct it later.
  decimalsOf(currency);
  if (typeof body.timezone_id !== 'number') refuse('timezone_id is no number');
  return {
    name,
    marker,
    currency,
    timeZone: meaningOf('timezone_id', body.timezone_id, ZONES),
    ...billingHeard(body),
  };
}

/** Meta takes other tasks too; for ads these two are asked for, and `Heard` has no place for them. */
const TASKS = ['ADVERTISE', 'ANALYZE'];
/** The most entries of each list inside `identityState`, as the request asks. */
const MOST = 100;
const LISTS = [`client_pages.limit(${MOST}){id}`, `pending_client_pages.limit(${MOST})`];

export function hearManager(parts: Parts): Understood | null {
  const { method, path, query, headers, body } = parts;
  const [on = '', edge, ...more] = path;
  // `act_1001` and `me` are no business.
  if (more.length > 0 || accountOf(on) !== null) return null;
  const plain = () => members(headers.keys(), {});
  if (method === 'GET') {
    if (edge === 'owned_ad_accounts') {
      plain();
      const cursor = cursorOf(parts, ['fields']);
      checkFields(parts, ACCOUNT_FIELDS);
      return understood('manager.findAccounts', { cursor }, { managerId: idOf(on) });
    }
    if (edge !== undefined) return null;
    if (!sameNames(fieldsOf(parts), LISTS)) return null;
    plain();
    members(query.keys(), { required: ['fields'] });
    // Which Page is meant stands nowhere: the wire looks for it in both lists.
    return understood('manager.identityState', {}, { managerId: idOf(on) });
  }
  if (body === null || (edge !== 'adaccount' && edge !== 'client_pages')) return null;
  plain();
  members(query.keys(), {});
  const managerId = idOf(on);
  if (edge === 'adaccount') {
    return understood('manager.createAccount', accountHeard(body), { managerId });
  }
  members(Object.keys(body), { required: ['page_id', 'permitted_tasks'] });
  const tasks = entriesOf('permitted_tasks', body.permitted_tasks).map(String);
  if (!sameNames(tasks, TASKS)) refuse(`permitted_tasks is ${tasks.join()}`);
  const identityId = idOf(textOf('page_id', body.page_id));
  return understood(
    'manager.requestIdentity',
    { identityId },
    { managerId, objectIds: [identityId] },
  );
}

const pagesOf = (managerId: string | null, look: Look) =>
  look.clientPages?.(managerId ?? '') ?? cannotSay(`the Pages of the business ${managerId}`);

/** The first 100 of a list, with `next` when there are more. */
function listSaid(path: string, ids: readonly string[], entry: (id: string) => Json) {
  const wrong = ids.find((id) => !isId(id));
  if (wrong !== undefined) cannotSay(`the Page ${wrong}`);
  return onePage(path, ids.slice(0, MOST).map(entry), ids.length > MOST ? 'Qg' : null);
}

export const managerAnswers: Readonly<Record<string, Sayer>> = {
  'manager.createAccount'({ managerId }, value) {
    const { accountId } = value as { accountId: string };
    if (!isId(accountId)) cannotSay(`the new account ${accountId}`);
    return jsonAnswer({
      id: `act_${accountId}`,
      account_id: accountId,
      business_id: managerId,
      end_advertiser_id: BEHIND.end_advertiser,
      media_agency_id: BEHIND.media_agency,
      partner_id: BEHIND.partner,
    });
  },
  'manager.findAccounts'({ managerId }, value, look) {
    const { items, nextCursor } = value as unknown as {
      items: readonly WireAccount[];
      nextCursor: string | null;
    };
    const data = items.map((one) => {
      if (one.managerId !== managerId) cannotSay(`${one.accountId} below another business`);
      return accountSaid(one, look);
    });
    return pageAnswer(`${managerId}/owned_ad_accounts`, data, nextCursor);
  },
  'manager.requestIdentity'({ managerId, objectIds: [page = ''] }, _value, look) {
    // The guide: agreed at once when we have the right already, else the owner of the Page must agree.
    const has = pagesOf(managerId, look).granted.includes(page);
    return jsonAnswer({ access_status: has ? 'CONFIRMED' : 'PENDING' });
  },
  /** The state itself is not looked at: the request names no Page, so only the lists can be said. */
  'manager.identityState'({ managerId }, _value, look) {
    const { granted, asked } = pagesOf(managerId, look);
    const business = `${managerId}`;
    // A request has an id of its own; the Page stands inside.
    const waiting = listSaid(`${business}/pending_client_pages`, asked, (id) => ({
      id: `55${id}`,
      page: { id, name: `Page ${id}` },
      permitted_tasks: TASKS,
    }));
    return jsonAnswer({
      // As recorded: the one list is left out when it is empty, the other is there without an entry.
      ...(granted.length === 0
        ? {}
        : { client_pages: listSaid(`${business}/client_pages`, granted, (id) => ({ id })) }),
      pending_client_pages: { paging: {}, ...waiting },
      id: business,
    });
  },
};
