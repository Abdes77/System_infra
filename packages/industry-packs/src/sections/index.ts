// The sections there are (Q48.103): one entry per section.
import type { Section } from '../types.ts';
import { suppliers } from './suppliers.ts';

/** The sections by key, frozen. Throws a `TypeError` for a key twice. */
export function sectionTable(sections: readonly Section[]): Readonly<Record<string, Section>> {
  const table = new Map<string, Section>();
  for (const section of sections) {
    if (table.has(section.key)) throw new TypeError(`the section ${section.key} is defined twice`);
    table.set(section.key, section);
  }
  return Object.freeze(Object.fromEntries(table));
}

export const SECTIONS = sectionTable([suppliers]);

export const SECTION_KEYS: readonly string[] = Object.freeze(Object.keys(SECTIONS));
