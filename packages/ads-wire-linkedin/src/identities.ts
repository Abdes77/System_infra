// Q41.1011: the Pages in whose name the signed-in person may advertise.
import { parsing, unreadable } from './errors.ts';
import { idOf, organizationIdOf } from './ids.ts';
import { elementsOf, isObject, nextStart, readJson } from './json.ts';
import { restRequest } from './request.ts';
import { value } from './restli.ts';
import type { Page, Paged, WireIdentity, WireOperation } from './wire.ts';

const COUNT = 100;
const MAY_ADVERTISE = ['ADMINISTRATOR', 'DIRECT_SPONSORED_CONTENT_POSTER'];

function startOf(cursor: string | null): number {
  if (cursor === null) return 0;
  const start = /^[0-9]+$/.test(cursor) ? Number(cursor) : Number.NaN;
  if (!Number.isSafeInteger(start)) throw new TypeError('The cursor of the Pages is not a number');
  return start;
}

export const listIdentities: WireOperation<Page, Paged<WireIdentity>> = {
  effect: 'read',
  build: (_, { cursor }) =>
    restRequest({
      method: 'GET',
      path: ['organizationAcls'],
      query: [
        ['q', value('roleAssignee')],
        ['state', value('APPROVED')],
        ['count', value(`${COUNT}`)],
        ['start', value(`${startOf(cursor)}`)],
      ],
    }),
  parse: parsing([200], (_, { cursor }, { body }) => {
    const json = readJson(body);
    if (!json.ok) return unreadable('The answer with the page roles is not JSON');
    const ids = new Set<string>();
    for (const entry of elementsOf(json.value)) {
      if (!isObject(entry) || typeof entry.role !== 'string') {
        return unreadable('A page role has no name of the role');
      }
      if (!MAY_ADVERTISE.includes(entry.role)) continue;
      // The page's samples show both names of the member.
      const organization = entry.organization ?? entry.organizationTarget;
      // A brand page: we send `urn:li:organization` only, so it could not be used.
      if (idOf(organization, 'organizationBrand') !== null) continue;
      const id = organizationIdOf(organization);
      if (id === null) return unreadable('A page role names no organization');
      ids.add(id);
    }
    const items = [...ids].map((id) => ({ id, name: id, kind: 'organization' as const }));
    // Over the raw rows: the ones left out above count too.
    return {
      ok: true,
      value: { items, nextCursor: nextStart(json.value, startOf(cursor), COUNT) },
    };
  }),
};
