// The organisations a person may post for, and what is known of one (docs/research/posting-linkedin.md,
// `accounts.*`). LinkedIn has no list of granted permissions, so there is no `granted`.
//
// Roles and names stand in two places. First all pages of roles are read, then the names: an organisation
// comes once for each role of the person, also on several pages, and only the last page tells whether one of
// its roles may post. What was seen so far travels in `next`. So the list is whole only when it was read to
// `next` null.
import { type FoundAccount, NO_ACCOUNT_FACTS, type PostWire, type WirePage } from '@erp/posts';
import { type ErrorCode, failed, isMessage, readAnswer } from './errors.ts';
import { organizationIdOf } from './ids.ts';
import { at, countOf, pageOf, textOf } from './read.ts';
import { get, list, value } from './request.ts';

/** Asked for in one request, of roles and of names. No page names a largest number. */
const MOST = 50;

/** `acl` and `posts` write the content administrator's role each in its own way. */
const MAY_POST = ['ADMINISTRATOR', 'CONTENT_ADMINISTRATOR', 'CONTENT_ADMIN'];

/** Each organisation by its number, in the order they came: whether one of its roles may post. */
type Seen = ReadonlyMap<string, boolean>;

/** Where the list stands: at the row `start` of the roles, or, with `start` null, at the names. */
interface Step {
  start: number | null;
  seen: Seen;
}

const listed = (seen: Seen): string =>
  [...seen].map(([id, mayPost]) => `${id}=${mayPost ? 1 : 0}`).join(',');

const PAGE = /^(?:roles:(\d{1,9})|names):((?:\d{1,25}=[01](?:,\d{1,25}=[01])*)?)$/;

/** What `listed` wrote into a page; null for a page of another form. */
function stepOf(page: string | null): Step | null {
  if (page === null) return { start: 0, seen: new Map() };
  const parts = PAGE.exec(page);
  if (parts === null) return null;
  const start = parts[1] === undefined ? null : Number(parts[1]);
  const entries = parts[2] === '' ? [] : (parts[2] as string).split(',');
  const seen = new Map(
    entries.map((entry) => [entry.slice(0, -2), entry.endsWith('1')] as [string, boolean]),
  );
  // An organisation twice, or names of none, was never named by a reader.
  if (seen.size !== entries.length || (start === null && seen.size === 0)) return null;
  return { start, seen };
}

const lookup = (ids: readonly string[], account?: string) =>
  get(['rest', 'organizationsLookup'], { ids: list(ids.map(value)) }, account);

/** `accounts.list` for the pages of roles, `accounts.names` for those of names. */
export const accounts: PostWire['accounts'] = (page) => {
  const step = stepOf(page);
  if (step === null) throw new TypeError('a page of accounts must be one that a reader named');
  if (step.start === null) return lookup([...step.seen.keys()].slice(0, MOST));
  return get(['rest', 'organizationAcls'], {
    q: value('roleAssignee'),
    state: value('APPROVED'),
    count: value(`${MOST}`),
    start: value(`${step.start}`),
  });
};

/** The URN of something that is no organisation, such as a brand page. */
const ANOTHER_KIND = /^urn:li:(?!organization:)[A-Za-z]\w*:./;

/**
 * One row of roles: the organisation and whether the role may post; `left_out` for a row that says nothing
 * of an organisation the person has a role in; null for one that cannot be read. An organisation that
 * vanished in silence would look like a lost right, so nothing unreadable is left out.
 */
function roleIn(row: unknown): { id: string; mayPost: boolean } | 'left_out' | null {
  const state = at(row, 'state');
  if (state !== undefined && state !== 'APPROVED') {
    return textOf(state) === null ? null : 'left_out';
  }
  // The page shows it under either name; under both at once it must be the same.
  const [urn, ...others] = [at(row, 'organization'), at(row, 'organizationTarget')].filter(
    (x) => x !== undefined && x !== null,
  );
  if (others.some((other) => other !== urn)) return null;
  if (typeof urn === 'string' && ANOTHER_KIND.test(urn)) return 'left_out';
  const id = organizationIdOf(urn);
  const role = textOf(at(row, 'role'));
  return id === null || role === null ? null : { id, mayPost: MAY_POST.includes(role) };
}

function rolesIn(json: unknown, start: number, before: Seen): WirePage<FoundAccount> | null {
  const page = pageOf(json, start, countOf(json, MOST));
  if (page === null) return null;
  const seen = new Map(before);
  for (const row of page.items) {
    const role = roleIn(row);
    if (role === null) return null;
    // A weak role never hides a strong one, whichever comes first.
    if (role !== 'left_out') seen.set(role.id, role.mayPost || seen.get(role.id) === true);
  }
  if (page.next !== null) return { items: [], next: `roles:${page.next}:${listed(seen)}` };
  return { items: [], next: seen.size === 0 ? null : `names:${listed(seen)}` };
}

/**
 * What the batch says of one number: its entry, or the status of LinkedIn's error about it. null when that
 * is not certain: the number in neither place or in both, another organisation, an error that cannot be
 * read as one, a status that says something else.
 */
function lookedUp(json: unknown, id: string): { entry: unknown } | { status: number } | null {
  const entry = at(json, 'results', id);
  const error = at(json, 'errors', id);
  const said = at(json, 'statuses', id);
  if (error === undefined) {
    const own = at(entry, 'id');
    const isIt = (typeof own === 'number' ? `${own}` : own) === id;
    return isIt && (said === undefined || said === 200) ? { entry } : null;
  }
  const status = at(error, 'status');
  if (entry !== undefined || typeof status !== 'number') return null;
  if (!isMessage(at(error, 'message'))) return null;
  return said === undefined || said === status ? { status } : null;
}

function namesIn(json: unknown, seen: Seen): WirePage<FoundAccount> | null {
  const all = [...seen];
  const items: FoundAccount[] = [];
  const add = (
    externalId: string,
    name: string,
    detail: string | null,
    blocked: ErrorCode | null,
  ) =>
    items.push({
      externalId,
      parentExternalId: null,
      facts: NO_ACCOUNT_FACTS,
      network: 'linkedin',
      name,
      detail,
      blocked,
    });
  for (const [id, mayPost] of all.slice(0, MOST)) {
    const about = lookedUp(json, id);
    if (about === null) return null;
    if ('entry' in about) {
      const name = textOf(at(about.entry, 'localizedName'));
      if (name === null) return null;
      add(id, name, textOf(at(about.entry, 'vanityName')), mayPost ? null : 'role_missing');
    } else if (about.status === 404) {
      // One closed organisation must not keep the person from the others.
      add(id, id, null, 'not_available');
    } else return null;
  }
  const rest = new Map(all.slice(MOST));
  return { items, next: rest.size === 0 ? null : `names:${listed(rest)}` };
}

/**
 * Read as `account_one`, although `aboutOf` calls these requests `read`: a 404 to the whole request
 * (LinkedIn: also "a restricted API") is then `unclear` and never `gone`, or one closed organisation could
 * end the whole list.
 */
export const readAccounts: PostWire['readAccounts'] = (r, page) => {
  const step = stepOf(page);
  return readAnswer(r, 'account_one', [200], (json) => {
    if (step === null) return null;
    return step.start === null ? namesIn(json, step.seen) : rolesIn(json, step.start, step.seen);
  });
};

/** `accounts.facts`: whether the organisation stands at LinkedIn. */
export const facts: NonNullable<PostWire['facts']> = ({ externalId }) =>
  lookup([externalId], externalId);

/**
 * A good answer says that the organisation stands at LinkedIn, **not** that the person may still post for
 * it: this address needs no administrator. Only `accounts` says that. `not_found` has one reason alone,
 * LinkedIn's own 404 about this number; a missing or unreadable answer never says that it is gone.
 */
export const readFacts: NonNullable<PostWire['readFacts']> = (r, { externalId }) => {
  const said = readAnswer(r, 'account_one', [200], (json) => lookedUp(json, externalId));
  if (!said.ok) return said;
  // LinkedIn tells nothing that a post needs.
  if ('entry' in said.value) return { ok: true, value: NO_ACCOUNT_FACTS };
  if (said.value.status === 404) return failed('not_found', 'gone');
  return said.value.status === 403 ? failed('refused', 'no_right') : failed('unclear', 'unclear');
};
