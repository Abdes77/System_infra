// One section of a pack: the part that belongs to a module (Q48.103). A module adds a file beside
// this one with one `defineSection` and one entry in `index.ts`. A section carries only data: an
// amount, a rate and an address only through the helpers of `helpers.ts`, a class, a field and an
// identifier only through `refs.ts`; `schemaRules` proves it for every section.
import type { z } from 'zod';
import { MODULE_KEYS, PACK_LIMITS } from '../lists.ts';
import type { PackRefs, Section } from '../types.ts';
import { sectionIssues } from './issues.ts';

const KEY = /^[a-z][a-z0-9_]{0,29}$/;

/** What a section may name when there is no pack. */
export const NO_REFS: PackRefs = Object.freeze({
  classes: Object.freeze([]),
  fields: Object.freeze([]),
  identifiers: Object.freeze([]),
  languages: Object.freeze([]),
});

/** A copy of a plain value that nobody can change. */
function frozenCopy(value: unknown, level = 1): unknown {
  if (typeof value !== 'object' || value === null) return value;
  if (level > PACK_LIMITS.nesting) throw new TypeError('the neutral value is nested too deep');
  if (Array.isArray(value)) {
    return Object.freeze(value.map((entry) => frozenCopy(entry, level + 1)));
  }
  return Object.freeze(
    Object.fromEntries(
      Object.entries(value).map(([key, member]) => [key, frozenCopy(member, level + 1)]),
    ),
  );
}

/**
 * A new section, frozen, with a frozen copy of `neutral`: what counts without a pack or without this
 * section. Throws a `TypeError` for a key, a module or a neutral value that cannot be one.
 */
export function defineSection<T>(
  key: string,
  module: string,
  schema: (refs: PackRefs) => z.ZodType<T>,
  neutral: T,
): Section<T> {
  if (!KEY.test(key)) throw new TypeError(`not a key of a section: ${key}`);
  // Countries and prices do not belong in a pack.
  if (key === 'market') throw new TypeError('no section can have the key market');
  if (!(MODULE_KEYS as readonly string[]).includes(module)) {
    throw new TypeError(`the section ${key} names an unknown module: ${module}`);
  }
  const section = Object.freeze({ key, module, schema, neutral: frozenCopy(neutral) as T });
  const [issue] = sectionIssues(section, section.neutral, NO_REFS);
  if (issue !== undefined) {
    throw new TypeError(
      `the neutral value of the section ${key} is refused: ${issue.code} at '${issue.path}'`,
    );
  }
  return section;
}
