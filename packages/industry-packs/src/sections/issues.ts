// What is wrong with the value of one section, in the codes of the pack format.
import type { z } from 'zod';
import { PACK_ISSUE_CODES, PACK_LIMITS, type PackIssueCode } from '../lists.ts';
import { joinPath, memberPath } from '../path.ts';
import type { PackIssue, PackRefs, Section } from '../types.ts';
import { looksLikeAddress } from './address.ts';
import { isAcceptedLink, notesGoodAddress, outsideLink } from './helpers.ts';

const CODES: ReadonlySet<string> = new Set(PACK_ISSUE_CODES);
const isCode = (code: string): code is PackIssueCode => CODES.has(code);

type Place = readonly PropertyKey[];

function pathOf(place: Place): string {
  return place.reduce<string>(
    (path, step) => memberPath(path, typeof step === 'number' ? step : String(step)),
    '',
  );
}

/** Whether nothing stands at the place; the value itself is always there. */
function isAbsent(root: unknown, place: Place): boolean {
  let value = root;
  for (const step of place) {
    if (typeof value !== 'object' || value === null || !Object.hasOwn(value, step)) return true;
    value = (value as Record<PropertyKey, unknown>)[step];
  }
  return value === undefined;
}

/** What a refinement says: our codes as they are, one of another package as `detail`. */
function refusal(params: Record<string, unknown> | undefined, place: Place): PackIssue | null {
  const code = params?.code;
  if (typeof code !== 'string') return null;
  const inner = params?.inner;
  const path = joinPath(pathOf(place), typeof inner === 'string' ? inner : '');
  return isCode(code) ? { path, code } : { path, code: 'format', detail: code };
}

/**
 * One issue of zod in our codes. `above` is the place its path begins at; into `links` go the paths
 * of the links that were refused for something else than their address.
 */
function translated(
  issue: z.core.$ZodIssue,
  root: unknown,
  above: Place,
  links: Set<string>,
): PackIssue[] {
  const place = [...above, ...issue.path];
  if (issue.code === 'unrecognized_keys') {
    return issue.keys.map((key) => ({ path: pathOf([...place, key]), code: 'unknown_member' }));
  }
  if (issue.code === 'custom') {
    if (notesGoodAddress(issue.params)) {
      links.add(pathOf(place));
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
  return [{ path: pathOf(place), code: isAbsent(root, place) ? 'missing_member' : 'format' }];
}

const LINK = outsideLink();

/** Whether an object that did not come out of a schema would be accepted as a link. */
function wouldBeLink(value: object): boolean {
  return Object.hasOwn(value, 'url') && LINK.safeParse(value).success;
}

/** Every text and every key of a record that looks like an address, but the `url` of a link. */
function addressIssues(
  root: unknown,
  isLink: (value: object, path: string) => boolean,
): PackIssue[] {
  const found: PackIssue[] = [];
  const look = (text: string, path: string) => {
    if (looksLikeAddress(text)) found.push({ path, code: 'address_not_allowed' });
  };
  const walk = (value: unknown, path: string, level: number) => {
    if (typeof value === 'string') look(value, path);
    if (typeof value !== 'object' || value === null) return;
    // The check of a pack never lets anything as deep as this come here, nor a cycle.
    if (level > PACK_LIMITS.nesting) {
      found.push({ path, code: 'not_plain_data' });
      return;
    }
    if (Array.isArray(value)) {
      value.forEach((entry, index) => {
        walk(entry, memberPath(path, index), level + 1);
      });
      return;
    }
    const link = isLink(value, path);
    for (const [key, member] of Object.entries(value)) {
      const place = memberPath(path, key);
      look(key, place);
      if (!(link && key === 'url')) walk(member, place, level + 1);
    }
  };
  walk(root, '', 1);
  return found;
}

/** Each issue once, in the order they were found; two codes of another package's check are two. */
function once(issues: readonly PackIssue[]): PackIssue[] {
  const seen = new Map<string, PackIssue>();
  for (const issue of issues) {
    const key = JSON.stringify([issue.path, issue.code, issue.detail]);
    if (!seen.has(key)) seen.set(key, issue);
  }
  return [...seen.values()];
}

/**
 * What is wrong with `value` as the value of the section; `[]` is good. Paths begin inside the
 * section. It never throws for plain data. An own member `__proto__` has to be refused before:
 * `z.record` drops it without a word, so nothing would be said about it here.
 */
export function sectionIssues(section: Section, value: unknown, refs: PackRefs): PackIssue[] {
  let form: PackIssue[];
  const links = new Set<string>();
  try {
    const parsed = section.schema(refs).safeParse(value);
    if (parsed.success) return once(addressIssues(parsed.data, isAcceptedLink));
    form = parsed.error.issues.flatMap((issue) => translated(issue, value, [], links));
    // A value that was refused is never good, whatever was said about it.
    if (form.length === 0) form = [{ path: '', code: 'format' }];
  } catch {
    // The schema could not read it, for example because it is nested too deep.
    form = [{ path: '', code: 'format' }];
  }
  // The value as it came, so that an address in it is told together with the other faults.
  const isLink = (member: object, path: string) => links.has(path) || wouldBeLink(member);
  return once([...form, ...addressIssues(value, isLink)]);
}
