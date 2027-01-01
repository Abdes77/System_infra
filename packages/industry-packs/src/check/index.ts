// The check of a pack (Q48.104): everything that is wrong with it at once, each with its path and a
// stable code. It never throws, whatever it is given.
import type { PackIssueCode } from '../lists.ts';
import { SECTIONS } from '../sections/index.ts';
import { addressIssues, once } from '../sections/issues.ts';
import type { IndustryPack, ModuleRef, PackIssue, PackRefs } from '../types.ts';
import { WORDS } from '../words/index.ts';
import { plainCopy } from './plain.ts';
import { hasAllKeys, judgeModules, judgeRules, modulesOf, refsOf } from './rules.ts';
import { closedValues, judgeForm, type Known } from './shape.ts';
import { versionIssues } from './versions.ts';

/** Where an issue of an argument stands that is not the pack. */
type Beside = '@before' | '@refs';

const compare = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);

function byPlace(a: PackIssue, b: PackIssue): number {
  // An issue without a detail stands before every one that has it.
  const none = Number(a.detail !== undefined) - Number(b.detail !== undefined);
  return (
    compare(a.path, b.path) ||
    compare(a.code, b.code) ||
    none ||
    compare(a.detail ?? '', b.detail ?? '')
  );
}

/** The answer: sorted and frozen. The type stays the plain list the callers were promised. */
function answer(issues: readonly PackIssue[]): PackIssue[] {
  const sorted = issues.map((issue) => Object.freeze({ ...issue })).sort(byPlace);
  return Object.freeze(sorted) as PackIssue[];
}

/** `checkPack` with other words and sections instead of those there are; for tests only. */
export function checkPackWith(
  known: Known,
  input: unknown,
  before?: IndustryPack,
  refs?: { readonly modules: readonly ModuleRef[] },
): PackIssue[] {
  const copied = plainCopy(input);
  if (copied.issues !== null) return answer(copied.issues);
  const pack = copied.copy;

  // These two come first, so that they are said however much is wrong with the pack.
  const found = once();
  const say = (path: Beside, code: PackIssueCode) => found.add({ path, code });
  /** The copy of a value beside the pack; `undefined`: not given, or said to be unreadable. */
  const beside = (value: unknown, path: Beside): unknown => {
    if (value === undefined) return undefined;
    const other = plainCopy(value);
    if (other.issues === null) return other.copy;
    for (const { code } of other.issues) say(path, code);
    return undefined;
  };
  const oldPack = beside(before, '@before');
  const given = beside(refs, '@refs');
  const modules = given === undefined ? null : modulesOf(given);
  if (given !== undefined && modules === null) say('@refs', 'format');
  const changes = oldPack === undefined ? [] : versionIssues(pack, oldPack);
  // That `before` cannot be compared is said first too; what differs from it, after the rules.
  for (const issue of changes) if (issue.path === '@before') found.add(issue);

  judgeForm({ pack, known, refs: refsOf(pack), allKeysRead: hasAllKeys(pack), found });
  judgeRules(pack, found);
  if (modules !== null) judgeModules(pack, modules, found);
  addressIssues(pack, closedValues(pack, known), found);
  for (const issue of changes) found.add(issue);
  return answer(found.issues);
}

/**
 * Everything that is wrong with `input` as a pack; `[]` is good. `before` is the version it follows.
 * Without `refs` nothing is said about roles and types.
 */
export function checkPack(
  input: unknown,
  before?: IndustryPack,
  refs?: { readonly modules: readonly ModuleRef[] },
): PackIssue[] {
  return checkPackWith({ words: WORDS, sections: SECTIONS }, input, before, refs);
}

/**
 * What the sections of the pack may name, retired ones too. An entry without a key that is a text is
 * left out; an `on` or `type` that is none is `''`.
 */
export function packRefs(pack: IndustryPack): PackRefs {
  return refsOf(pack);
}
