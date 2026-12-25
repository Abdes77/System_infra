// Which Pages a person may post for, with the Instagram account joined to each, which permissions were
// given, and what Instagram still allows today: `accounts`, `granted` and `facts` of
// docs/research/posting-meta.md. Members of `PostWire`; both wires use the first two pairs.
import type {
  AccountFacts,
  FoundAccount,
  WireAccount,
  WireAnswer,
  WirePage,
  WireRequest,
  WireResponse,
} from '@erp/posts';
import { NO_ACCOUNT_FACTS, rulesOf } from '@erp/posts';
import { FIELDS } from './account-of.ts';
import { readAnswer } from './errors.ts';
import { at, idOf, pageOf, textOf, wholeOf } from './read.ts';
import { get } from './request.ts';

/** The tasks of a Page that let a person publish as it; `MANAGE` and its kind do for Instagram only. */
const PAGE_TASKS = ['CREATE_CONTENT', 'PROFILE_PLUS_CREATE_CONTENT', 'PROFILE_PLUS_FULL_CONTROL'];
const INSTAGRAM_TASKS = [...PAGE_TASKS, 'MANAGE', 'PROFILE_PLUS_MANAGE'];

/** `fields` is never left out: without it Meta answers the access token of each Page. */
export const accounts = (page: string | null): WireRequest =>
  get('/me/accounts', { fields: FIELDS.me.accounts, limit: 100, after: page });

const atName = (username: string | null) => (username === null ? null : `@${username}`);

/** Whether posts can be made with these tasks, nothing more. */
function blockedOf(tasks: unknown, may: readonly string[]): string | null {
  return Array.isArray(tasks) && tasks.some((task) => may.includes(task as string))
    ? null
    : 'role_missing';
}

/** The accounts of one entry of the list: the Page and, if one is joined, its Instagram account. */
function found(entry: unknown): FoundAccount[] | null {
  const id = idOf(at(entry, 'id'));
  const name = textOf(at(entry, 'name'));
  if (id === null || name === null) return null;
  const tasks = at(entry, 'tasks');
  const page: FoundAccount = {
    network: 'facebook',
    externalId: id,
    parentExternalId: null,
    facts: NO_ACCOUNT_FACTS,
    name,
    detail: atName(textOf(at(entry, 'username'))),
    blocked: blockedOf(tasks, PAGE_TASKS),
  };
  const joined = at(entry, 'instagram_business_account') ?? null;
  if (joined === null) return [page];
  const joinedId = idOf(at(joined, 'id'));
  const username = textOf(at(joined, 'username'));
  const joinedName = textOf(at(joined, 'name')) ?? username;
  if (joinedId === null || joinedName === null) return null;
  const instagram: FoundAccount = {
    network: 'instagram',
    externalId: joinedId,
    parentExternalId: id,
    facts: NO_ACCOUNT_FACTS,
    name: joinedName,
    detail: atName(username),
    blocked: blockedOf(tasks, INSTAGRAM_TASKS),
  };
  return [page, instagram];
}

/**
 * One page of the list. An entry that cannot be read, or two that contradict each other, spoil the whole
 * answer: a Page that silently vanishes looks like a lost right. The same entry twice counts once.
 */
export function readAccounts(
  r: WireResponse,
  page: string | null,
): WireAnswer<WirePage<FoundAccount>> {
  return readAnswer(r, (json) => {
    const list = pageOf(json, page);
    if (list === null) return null;
    const pages = new Map<string, string>();
    const instagrams = new Set<string>();
    const items: FoundAccount[] = [];
    for (const entry of list.items) {
      const both = found(entry);
      if (both === null) return null;
      const [own, joined] = both as [FoundAccount, FoundAccount?];
      const said = JSON.stringify(both);
      const before = pages.get(own.externalId);
      if (before === said) continue;
      if (before !== undefined) return null;
      if (joined !== undefined) {
        if (instagrams.has(joined.externalId)) return null;
        instagrams.add(joined.externalId);
      }
      pages.set(own.externalId, said);
      items.push(...both);
    }
    return { items, next: list.after };
  });
}

export const granted = (): WireRequest => get('/me/permissions', {});

/**
 * The names of the permissions that were given. A list that goes on is no whole answer, and one that names a
 * permission with two different states is not believed. The same entry twice counts once.
 */
export function readGranted(r: WireResponse): WireAnswer<readonly string[]> {
  return readAnswer(r, (json) => {
    const list = pageOf(json, null);
    if (list === null || list.after !== null) return null;
    const states = new Map<string, string>();
    for (const entry of list.items) {
      const permission = textOf(at(entry, 'permission'));
      const status = textOf(at(entry, 'status'));
      if (permission === null || status === null) return null;
      if ((states.get(permission) ?? status) !== status) return null;
      states.set(permission, status);
    }
    return [...states].flatMap(([name, status]) => (status === 'granted' ? [name] : []));
  });
}

/** What Instagram still allows today. */
export function facts(account: WireAccount): WireRequest {
  const id = idOf(account.externalId);
  if (id === null) throw new TypeError('the account must be 1 to 20 digits');
  return get(`/${id}/content_publishing_limit`, {
    fields: FIELDS.instagram.content_publishing_limit.limit,
  });
}

export function readFacts(r: WireResponse, _account: WireAccount): WireAnswer<AccountFacts> {
  return readAnswer(r, (json) => {
    const total = wholeOf(at(json, 'data', 0, 'config', 'quota_total'));
    const used = wholeOf(at(json, 'data', 0, 'quota_usage'));
    if (total === null || used === null) return null;
    // Our ceiling is the lowest number Meta's pages name; an account's own number counts only below it.
    const ceiling = rulesOf('instagram').perDay.picture ?? total;
    return { ...NO_ACCOUNT_FACTS, perDay: Math.min(total, ceiling), postedToday: used };
  });
}
