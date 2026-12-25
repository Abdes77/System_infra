// Who wrote a comment (docs/research/posting-linkedin.md, `names.*`). The names of people are LinkedIn's
// data with a short life, so they travel apart from the comment and only for authors.
//
// Organisations and persons are asked in two places, so in two steps: page null asks for the organisations
// when there are any, else for the persons; page `people` for the persons. Whoever hides from us is missing
// in the answer, which is no error; nothing is made up in that place.
import type { CommentWire } from '@erp/posts';
import { readAnswer } from './errors.ts';
import { organizationIdOf, personIdOf } from './ids.ts';
import { at, textOf } from './read.ts';
import { get, list, record, value } from './request.ts';

/** Asked for in one request, of each kind. No page names a largest number. */
const MOST = 50;
const PEOPLE = 'people';

/** Each kind's refs by the id LinkedIn knows them by; every other ref is left out. */
function kindsOf(refs: readonly string[]): {
  organizations: Map<string, string>;
  persons: Map<string, string>;
} {
  const organizations = new Map<string, string>();
  const persons = new Map<string, string>();
  for (const ref of refs) {
    const organization = organizationIdOf(ref);
    const person = personIdOf(ref);
    if (organization !== null) organizations.set(organization, ref);
    if (person !== null) persons.set(person, ref);
  }
  return { organizations, persons };
}

function nameIn(entry: unknown, people: boolean): string | null {
  if (!people) return textOf(at(entry, 'localizedName'));
  const parts = [at(entry, 'localizedFirstName'), at(entry, 'localizedLastName')].map(textOf);
  return parts.filter((part) => part !== null).join(' ') || null;
}

export const names: NonNullable<CommentWire['names']> = {
  request({ externalId }, refs, page) {
    const { organizations, persons } = kindsOf(refs);
    if (organizations.size > MOST || persons.size > MOST) {
      throw new TypeError(`names are asked for at most ${MOST} of each kind`);
    }
    if (page === null && organizations.size > 0) {
      const ids = list([...organizations.keys()].map(value));
      return get(['rest', 'organizationsLookup'], { ids }, externalId);
    }
    if ((page !== null && page !== PEOPLE) || persons.size === 0) {
      throw new TypeError('there is nobody to ask the name of');
    }
    const ids = list([...persons.keys()].map((id) => record([['id', value(id)]])));
    return get(['v2', 'people'], { ids }, externalId);
  },
  read(r, refs, page) {
    const { organizations, persons } = kindsOf(refs);
    const people = page !== null || organizations.size === 0;
    const asked = people ? persons : organizations;
    return readAnswer(r, 'read', [200], (json) => {
      const results = at(json, 'results');
      if (asked.size === 0 || (page !== null && page !== PEOPLE)) return null;
      if (typeof results !== 'object' || results === null || Array.isArray(results)) return null;
      // By the entry's own id: no page shows the key of a person.
      const found = new Map<string, string>();
      for (const entry of Object.values(results)) {
        const id = at(entry, 'id');
        const name = nameIn(entry, people);
        if ((typeof id === 'string' || typeof id === 'number') && name !== null) {
          found.set(`${id}`, name);
        }
      }
      const items = [...asked].flatMap(([id, ref]) => {
        const name = found.get(id);
        return name === undefined ? [] : [{ ref, name }];
      });
      const next = !people && persons.size > 0 ? PEOPLE : null;
      return { items, next };
    });
  },
};
