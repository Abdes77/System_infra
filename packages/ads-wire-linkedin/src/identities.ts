// Q41.1011: the Pages in whose name the signed-in person may advertise; and, by Q41.1598, the names
// of Pages by their ids.
import { parsing, unreadable } from './errors.ts';
import { bareId, idIn, idOf, organizationIdOf } from './ids.ts';
import { elementsOf, isObject, nextStart, readJson, startOf } from './json.ts';
import { PAGE_ROWS, restRequest, rowsFrom } from './request.ts';
import { list, value } from './restli.ts';
import type { Page, Paged, WireAnswer, WireIdentity, WireOperation } from './wire.ts';

/** The collection of the roles members have on a page. */
export const PAGE_ROLES = 'organizationAcls';
/** The role that may advertise as the page and do nothing else. */
export const POSTER = 'DIRECT_SPONSORED_CONTENT_POSTER';
const MAY_ADVERTISE = ['ADMINISTRATOR', POSTER];

interface PageRole {
  /** The bare id of the organization. */
  id: string;
  state: unknown;
  /** `roleAssignee` as the answer has it: who the role belongs to, not yet judged. */
  member: unknown;
}

/**
 * The rows with one of these roles, and the whole answer for its paging. Brand pages are left out of
 * `roles`; `members` has the raw member of every row with a wanted role, theirs too.
 */
export function readRoles(
  body: Uint8Array,
  wanted: readonly string[],
): WireAnswer<{ answer: unknown; roles: PageRole[]; members: unknown[] }> {
  const json = readJson(body);
  if (!json.ok) return unreadable('The answer with the page roles is not JSON');
  const roles: PageRole[] = [];
  const members: unknown[] = [];
  for (const entry of elementsOf(json.value)) {
    if (!isObject(entry) || typeof entry.role !== 'string') {
      return unreadable('A page role has no name of the role');
    }
    if (!wanted.includes(entry.role)) continue;
    members.push(entry.roleAssignee);
    // The page's samples show both names of the member.
    const organization = entry.organization ?? entry.organizationTarget;
    // A brand page: we send `urn:li:organization` only, so it could not be used.
    if (idOf(organization, 'organizationBrand') !== null) continue;
    const id = organizationIdOf(organization);
    if (id === null) return unreadable('A page role names no organization');
    roles.push({ id, state: entry.state, member: entry.roleAssignee });
  }
  return { ok: true, value: { answer: json.value, roles, members } };
}

export const listIdentities: WireOperation<Page, Paged<WireIdentity>> = {
  effect: 'read',
  build: (_, { cursor }) =>
    restRequest({
      method: 'GET',
      path: [PAGE_ROLES],
      query: [['q', value('roleAssignee')], ['state', value('APPROVED')], ...rowsFrom(cursor)],
    }),
  parse: parsing([200], (_, { cursor }, { body }) => {
    const read = readRoles(body, MAY_ADVERTISE);
    if (!read.ok) return read;
    const ids = new Set(read.value.roles.map(({ id }) => id));
    const items = [...ids].map((id) => ({ id, name: id, kind: 'organization' as const }));
    // Over the raw rows: the ones left out above count too.
    return {
      ok: true,
      value: { items, nextCursor: nextStart(read.value.answer, startOf(cursor), PAGE_ROWS) },
    };
  }),
};

/** The most ids of one request. LinkedIn's page names no limit. */
const MAX_PAGES = 50;

function askedPages(ids: readonly string[]): readonly string[] {
  if (!Array.isArray(ids) || ids.length < 1 || ids.length > MAX_PAGES) {
    throw new TypeError(`Names are asked for 1 to ${MAX_PAGES} pages`);
  }
  // By `from`, so a hole in the list is an id of another form.
  const asked = Array.from(ids, (id) => bareId('organization', id));
  if (new Set(asked).size !== asked.length) throw new TypeError('A page is asked for twice');
  return asked;
}

export const pageNames: WireOperation<{ ids: string[] }, { id: string; name: string }[]> = {
  effect: 'read',
  build: (_, { ids }) =>
    restRequest({
      method: 'GET',
      path: ['organizationsLookup'],
      query: [['ids', list(askedPages(ids).map(value))]],
    }),
  parse: parsing([200], (_ctx, { ids }, { body }) => {
    const asked = askedPages(ids);
    const json = readJson(body);
    const results = json.ok && isObject(json.value) ? json.value.results : null;
    if (!isObject(results)) return unreadable('The answer has no results');
    const notAsked = () => unreadable('The answer is about a page that was not asked for');
    if (Object.keys(results).some((key) => !asked.includes(key))) return notAsked();
    const names: { id: string; name: string }[] = [];
    for (const id of asked) {
      const page = Object.hasOwn(results, id) ? results[id] : null;
      if (!isObject(page)) continue;
      // The name of one page must never be shown for another.
      if (page.id !== undefined && idIn(page.id, 'organization') !== id) return notAsked();
      const name = page.localizedName;
      if (typeof name === 'string' && name.trim() !== '') names.push({ id, name });
    }
    return { ok: true, value: names };
  }),
};
