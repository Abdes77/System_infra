// Q41.1011: the Pages in whose name the signed-in person may advertise.
import { parsing, unreadable } from './errors.ts';
import { idOf, organizationIdOf } from './ids.ts';
import { elementsOf, isObject, nextStart, readJson, startOf } from './json.ts';
import { restRequest } from './request.ts';
import { value } from './restli.ts';
import type { Page, Paged, WireAnswer, WireIdentity, WireOperation } from './wire.ts';

const COUNT = 100;
/** The collection of the roles members have on a page. */
export const PAGE_ROLES = 'organizationAcls';
/** The role that may advertise as the page and do nothing else. */
export const POSTER = 'DIRECT_SPONSORED_CONTENT_POSTER';
const MAY_ADVERTISE = ['ADMINISTRATOR', POSTER];

interface PageRole {
  /** The bare id of the organization. */
  id: string;
  state: unknown;
}

/** The rows with one of these roles, and the whole answer for its paging. Brand pages are left out. */
export function readRoles(
  body: Uint8Array,
  wanted: readonly string[],
): WireAnswer<{ answer: unknown; roles: PageRole[] }> {
  const json = readJson(body);
  if (!json.ok) return unreadable('The answer with the page roles is not JSON');
  const roles: PageRole[] = [];
  for (const entry of elementsOf(json.value)) {
    if (!isObject(entry) || typeof entry.role !== 'string') {
      return unreadable('A page role has no name of the role');
    }
    if (!wanted.includes(entry.role)) continue;
    // The page's samples show both names of the member.
    const organization = entry.organization ?? entry.organizationTarget;
    // A brand page: we send `urn:li:organization` only, so it could not be used.
    if (idOf(organization, 'organizationBrand') !== null) continue;
    const id = organizationIdOf(organization);
    if (id === null) return unreadable('A page role names no organization');
    roles.push({ id, state: entry.state });
  }
  return { ok: true, value: { answer: json.value, roles } };
}

export const listIdentities: WireOperation<Page, Paged<WireIdentity>> = {
  effect: 'read',
  build: (_, { cursor }) =>
    restRequest({
      method: 'GET',
      path: [PAGE_ROLES],
      query: [
        ['q', value('roleAssignee')],
        ['state', value('APPROVED')],
        ['count', value(`${COUNT}`)],
        ['start', value(`${startOf(cursor)}`)],
      ],
    }),
  parse: parsing([200], (_, { cursor }, { body }) => {
    const read = readRoles(body, MAY_ADVERTISE);
    if (!read.ok) return read;
    const ids = new Set(read.value.roles.map(({ id }) => id));
    const items = [...ids].map((id) => ({ id, name: id, kind: 'organization' as const }));
    // Over the raw rows: the ones left out above count too.
    return {
      ok: true,
      value: { items, nextCursor: nextStart(read.value.answer, startOf(cursor), COUNT) },
    };
  }),
};
