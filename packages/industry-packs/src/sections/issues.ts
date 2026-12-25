// What is wrong with the value of one section, in the codes of the pack format.
import type { z } from 'zod';
import { PACK_ISSUE_CODES, PACK_LIMITS, type PackIssueCode } from '../lists.ts';
import { cutName, joinPath, memberPath } from '../path.ts';
import type { PackIssue, PackRefs, Section } from '../types.ts';
import { looksLikeAddress } from './address.ts';
import { isAcceptedLink, notesGoodAddress, outsideLink } from './helpers.ts';

const CODES: ReadonlySet<string> = new Set(PACK_ISSUE_CODES);
const isCode = (code: string): code is PackIssueCode => CODES.has(code);

/** The steps from a value down to one inside it. */
export type Place = readonly PropertyKey[];

export function pathOf(place: Place): string {
  return place.reduce<string>(
    (path, step) => memberPath(path, typeof step === 'number' ? step : cutName(String(step))),
    '',
  );
}

/** What stands at the place; `undefined` when nothing does. */
function valueAt(root: unknown, place: Place): unknown {
  let value = root;
  for (const step of place) {
    if (typeof value !== 'object' || value === null || !Object.hasOwn(value, step)) {
      return undefined;
    }
    value = (value as Record<PropertyKey, unknown>)[step];
  }
  return value;
}

/** What a refinement says: our codes as they are, one of another package as `detail`. */
function refusal(params: Record<string, unknown> | undefined, place: Place): PackIssue | null {
  const code = params?.code;
  if (typeof code !== 'string') return null;
  const inner = params?.inner;
  const path = joinPath(pathOf(place), typeof inner === 'string' ? inner : '');
  return isCode(code) ? { path, code } : { path, code: 'format', detail: code };
}

/** Links by the object itself and its paths: a path alone can be cut and stand for two. */
export type RefusedLinks = Map<unknown, Set<string>>;

/**
 * One issue of zod in our codes. `above` is the place its path begins at, seen from `root`; into
 * `links` go the links that were refused for something else than their address.
 */
export function translated(
  issue: z.core.$ZodIssue,
  root: unknown,
  above: Place,
  links: RefusedLinks,
): PackIssue[] {
  const place = [...above, ...issue.path];
  if (issue.code === 'unrecognized_keys') {
    return issue.keys.map((key) => ({ path: pathOf([...place, key]), code: 'unknown_member' }));
  }
  if (issue.code === 'custom') {
    if (notesGoodAddress(issue.params)) {
      const link = valueAt(root, place);
      links.set(link, (links.get(link) ?? new Set()).add(pathOf(place)));
      return [];
    }
    const said = refusal(issue.params, place);
    if (said !== null) return [said];
  }
  // The key of a record: what its schema says about it stands inside, without a path.
  if (issue.code === 'invalid_key') {
    return issue.issues.flatMap((inner) => translated(inner, root, place, links));
  }
  if (issue.code === 'invalid_union') {
    const branches = issue.errors.map((branch) =>
      branch.flatMap((inner) => translated(inner, root, place, links)),
    );
    const [first, ...others] = branches;
    // No branch at all: the member that chooses one has a value nobody defined.
    if (first !== undefined) {
      return others.reduce((best, b) => (b.length < best.length ? b : best), first);
    }
  }
  return [
    { path: pathOf(place), code: valueAt(root, place) === undefined ? 'missing_member' : 'format' },
  ];
}

const LINK = outsideLink();

/** Whether an object that did not come out of a schema would be accepted as a link. */
function wouldBeLink(value: object): boolean {
  return Object.hasOwn(value, 'url') && LINK.safeParse(value).success;
}

/**
 * Asked for each member of an object or a list: `true` when the walk for addresses leaves it out,
 * else what is asked for the members below it.
 */
export type LeftOut = (
  holder: object,
  member: string | number,
  value: unknown,
  path: string,
) => true | LeftOut;

/** Every text and every key of a record that looks like an address, but what is left out. */
export function addressIssues(root: unknown, leftOut: LeftOut, found: IssueList): void {
  const look = (text: string, path: string) => {
    if (looksLikeAddress(text)) found.add({ path, code: 'address_not_allowed' });
  };
  const walk = (value: unknown, path: string, level: number, ask: LeftOut) => {
    if (typeof value === 'string') look(value, path);
    if (typeof value !== 'object' || value === null) return;
    // The check of a pack never lets anything as deep as this come here, nor a cycle.
    if (level > PACK_LIMITS.nesting) {
      found.add({ path, code: 'not_plain_data' });
      return;
    }
    const enter = (member: string | number, inner: unknown, place: string) => {
      const below = ask(value, member, inner, path);
      if (below !== true) walk(inner, place, level + 1, below);
    };
    if (Array.isArray(value)) {
      for (const [index, entry] of value.entries()) {
        if (found.full) return;
        enter(index, entry, memberPath(path, index));
      }
      return;
    }
    for (const [key, member] of Object.entries(value)) {
      if (found.full) return;
      const place = memberPath(path, cutName(key));
      look(key, place);
      enter(key, member, place);
    }
  };
  walk(root, '', 1, leftOut);
}

/** Leaves out the `url` of each object that is a link. */
function urlOf(isLink: (value: object, path: string) => boolean): LeftOut {
  const ask: LeftOut = (holder, member, _value, path) =>
    member === 'url' && isLink(holder, path) ? true : ask;
  return ask;
}

/** Different issues in the order they were found. */
export interface IssueList {
  readonly issues: readonly PackIssue[];
  /** Whether it takes no more. */
  readonly full: boolean;
  add(issue: PackIssue): void;
}

/**
 * A list that takes each issue once and at most `limit` of them; two codes of another package's
 * check are two. What has the code `passedOver` is not taken.
 */
export function once(limit: number = PACK_LIMITS.issues, passedOver?: PackIssueCode): IssueList {
  const seen = new Set<string>();
  const issues: PackIssue[] = [];
  return {
    issues,
    get full() {
      return issues.length >= limit;
    },
    add(issue) {
      if (issues.length >= limit || issue.code === passedOver) return;
      const key = JSON.stringify([issue.path, issue.code, issue.detail]);
      if (seen.has(key)) return;
      seen.add(key);
      issues.push(issue);
    },
  };
}

/**
 * What is wrong with `value` as the value of the section; `[]` is good. Paths begin inside the
 * section. After `PACK_LIMITS.issues` different ones it stops; one with the code `passedOver` is
 * neither said nor counted. It never throws for plain data. An own member `__proto__` has to be
 * refused before: `z.record` drops it without a word, so nothing would be said about it here.
 */
export function sectionIssues(
  section: Section,
  value: unknown,
  refs: PackRefs,
  passedOver?: PackIssueCode,
): readonly PackIssue[] {
  let found = once(PACK_LIMITS.issues, passedOver);
  const links: RefusedLinks = new Map();
  try {
    const parsed = section.schema(refs).safeParse(value);
    if (parsed.success) {
      addressIssues(parsed.data, urlOf(isAcceptedLink), found);
      return found.issues;
    }
    let silent = true;
    for (const issue of parsed.error.issues) {
      for (const said of translated(issue, value, [], links)) {
        silent = false;
        found.add(said);
      }
      if (found.full) return found.issues;
    }
    // A value that was refused is never good, whatever was said about it.
    if (silent) found.add({ path: '', code: 'format' });
  } catch {
    // The schema could not read it, for example because it is nested too deep.
    found = once();
    found.add({ path: '', code: 'format' });
  }
  // The value as it came, so that an address in it is told together with the other faults.
  const isLink = (member: object, path: string) =>
    links.get(member)?.has(path) === true || wouldBeLink(member);
  addressIssues(value, urlOf(isLink), found);
  return found.issues;
}
