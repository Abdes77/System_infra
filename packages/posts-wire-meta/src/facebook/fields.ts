// The webhook fields a Page sends us (`fb.fields.*`), and one Page asked for by its id (the Facebook form
// of `facts`), of docs/research/posting-meta.md. Instagram has no fields of its own: its notices are
// switched on at the app and at the Page behind the account, so the caller comes here with that Page.
import type {
  AccountFacts,
  CommentWire,
  WireAccount,
  WireAnswer,
  WireRequest,
  WireResponse,
} from '@erp/posts';
import { NO_ACCOUNT_FACTS } from '@erp/posts';
import { FIELDS } from '../account-of.ts';
import { readAnswer } from '../errors.ts';
import { at, idOf } from '../read.ts';
import { get, post } from '../request.ts';

const NAME = /^[a-z_]+$/;

/** The Page of the account, as the address takes it: one number, never a post. */
function pageId(account: WireAccount): string {
  const id = idOf(account.externalId);
  if (id === null) throw new TypeError('the account must be 1 to 20 digits');
  return id;
}

const isName = (x: unknown): x is string => typeof x === 'string' && NAME.test(x);

/** The fields an entry says; null: it does not say them. */
function fieldsOf(entry: unknown): readonly string[] | null {
  const list = at(entry, 'subscribed_fields');
  return Array.isArray(list) && list.every(isName) ? list : null;
}

/** The fields of all entries, each once; null when one does not say its own, or says `least` of none. */
function union(entries: readonly unknown[], least: number): string[] | null {
  const lists = entries.map(fieldsOf);
  return lists.every((list): list is readonly string[] => list !== null && list.length >= least)
    ? [...new Set(lists.flat())]
    : null;
}

/** By the order of `CommentWire.fields`. null is `unclear`, which is never `[]`. */
function subscribed(json: unknown, appId: string, account: WireAccount): string[] | null {
  const data = at(json, 'data');
  // Without our app's id our entry could stand there and not be known.
  if (!Array.isArray(data) || idOf(appId) === null) return null;
  const ids = data.map((entry) => idOf(at(entry, 'id')));
  const entriesOf = (...of: (string | null)[]) =>
    data.filter((_, i) => ids[i] !== null && of.includes(ids[i] as string));
  const ours = entriesOf(appId);
  if (ours.length > 0) return union(ours, 0);
  const paging = at(json, 'paging') ?? null;
  const goesOn =
    paging !== null && (typeof paging !== 'object' || (at(paging, 'next') ?? null) !== null);
  if (goesOn || ids.includes(null)) return null;
  // One page of Meta shows the Page's id where another shows the app's.
  const maybeOurs = entriesOf(account.externalId, account.parentExternalId);
  return maybeOurs.length > 0 ? union(maybeOurs, 1) : [];
}

export const fields = {
  request: (account: WireAccount): WireRequest => get(`/${pageId(account)}/subscribed_apps`, {}),
  read: (r: WireResponse, appId: string, account: WireAccount): WireAnswer<readonly string[]> =>
    readAnswer(r, (json) => subscribed(json, appId, account)),
  /**
   * Taken as replacing the whole list. Joining what was read with what is needed is the caller's. Answered
   * by `errorOf(r, sent)`.
   */
  write(account: WireAccount, list: readonly string[]): WireRequest {
    // A hole of a sparse list would be sent as null.
    const names = Array.isArray(list) ? [...list] : [];
    if (names.length === 0 || !names.every(isName)) {
      throw new TypeError('the fields must be a list of names');
    }
    return post(`/${pageId(account)}/subscribed_apps`, { subscribed_fields: names });
  },
} satisfies NonNullable<CommentWire['fields']>;

/** Whether the Page is there. `fields` is never left out: without it a token could come back. */
export function facts(account: WireAccount): WireRequest {
  const id = pageId(account);
  return get(`/${id}`, { fields: FIELDS.facebook[''].page }, id);
}

export const readFacts = (r: WireResponse, account: WireAccount): WireAnswer<AccountFacts> =>
  readAnswer(r, (json) => (idOf(at(json, 'id')) === account.externalId ? NO_ACCOUNT_FACTS : null));
