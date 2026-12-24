// The units of the workspace (`org.unitsList`) as the unit fields show them: pure functions that
// put them in tree order and search them. The data comes through `useUnits` of `hooks.ts`.
import { type LocalizedText, text } from '@erp/i18n';
import type { UnitOption } from '../hooks.ts';

/** What the tree needs of a unit; `org.unitsList` answers it with more. */
export interface UnitNode {
  id: string;
  parentId: string | null;
  name: LocalizedText;
  archived: boolean;
}

/**
 * The units in tree order: a parent before the units below it, siblings by their name in `lang`
 * (equal names by id, so the order never changes by itself). A unit whose parent is not among
 * `units` stands at the top. No unit is left out: of units that name each other as parent the
 * first by name stands at the top.
 */
export function unitOptions(units: readonly UnitNode[], lang: string): UnitOption[] {
  const { compare } = new Intl.Collator(lang);
  const names = new Map(units.map((u) => [u.id, text(u.name, lang)]));
  const nameOf = (unit: UnitNode) => names.get(unit.id) ?? '';
  const sorted = [...units].sort((a, b) => compare(nameOf(a), nameOf(b)) || (a.id < b.id ? -1 : 1));
  /** The units below each unit; under null those at the top. */
  const below = new Map<string | null, UnitNode[]>();
  for (const unit of sorted) {
    const parent = unit.parentId !== null && names.has(unit.parentId) ? unit.parentId : null;
    const siblings = below.get(parent);
    if (siblings) siblings.push(unit);
    else below.set(parent, [unit]);
  }
  const options: UnitOption[] = [];
  const seen = new Set<string>();
  const add = (unit: UnitNode, above: readonly string[]) => {
    if (seen.has(unit.id)) return;
    seen.add(unit.id);
    const path = [...above, nameOf(unit)];
    const { id, name, archived } = unit;
    options.push({ id, name, path, depth: above.length, archived });
    for (const child of below.get(id) ?? []) add(child, path);
  };
  // What the top does not reach belongs to a cycle, or stands below one.
  for (const unit of [...(below.get(null) ?? []), ...sorted]) add(unit, []);
  return options;
}

/**
 * The accents of Latin, Greek and Cyrillic letters and the vowel points of Hebrew and Arabic. The
 * vowel signs of other scripts are part of the name (as in the search of `people.list`).
 */
const ACCENT =
  /(?:[\u0300-\u036f]|[\u0591-\u05bd]|[\u05bf\u05c1\u05c2\u05c4\u05c5\u05c7]|[\u064b-\u065f]|\u0670)/g;

const fold = (value: string): string =>
  value.normalize('NFKD').replace(ACCENT, '').toLocaleLowerCase('und');

/**
 * The options whose path holds every word of `query`, without accents or case and in the order
 * given; so the name of a unit also finds the units below it. An empty query finds all.
 */
export function searchUnits(options: readonly UnitOption[], query: string): UnitOption[] {
  const words = fold(query).split(/\s+/).filter(Boolean);
  return options.filter((option) => {
    // The separator lets somebody type a path the way it is read.
    const path = fold(option.path.join(' / '));
    return words.every((word) => path.includes(word));
  });
}
