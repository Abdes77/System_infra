// What takes `unknown` answers with a value or with issues and never throws (Q56.1801). The input is
// first copied, once, into plain data under a running total; the schemas of `docs.ts` read only the
// copy, so a getter or proxy is read one time and no input is slow.
import type { z } from 'zod';
import { bytesOf } from './bytes.ts';
import {
  type DealTerms,
  dealTermsSchema,
  type ListingDoc,
  listingSchema,
  type MarketProfile,
  profileSchema,
  type WantedDoc,
  wantedSchema,
} from './docs.ts';

export type IssueCode =
  | 'unknown_member'
  | 'missing'
  | 'wrong_type'
  | 'bad_format'
  | 'empty'
  | 'too_short'
  | 'too_long'
  | 'too_few'
  | 'too_many'
  | 'out_of_range'
  | 'not_whole'
  | 'bad_form'
  | 'bad_day'
  | 'bad_language'
  | 'unknown_currency'
  | 'not_text'
  | 'names_nothing'
  | 'years_reversed'
  | 'not_rising'
  | 'too_large'
  | 'not_readable';

/** Where and what, never the value. */
export type Issue = Readonly<{ path: readonly (string | number)[]; code: IssueCode }>;

export type Parsed<T> =
  | Readonly<{ ok: true; value: T }>
  | Readonly<{ ok: false; issues: readonly Issue[] }>;

const MAX_UNITS = 131_072;
const MAX_ENTRIES = 5_000;
const MAX_BYTES = 65_536;
const MAX_ISSUES = 100;
const MAX_NAME = 40;

/** Stands in the copy for what is neither plain data nor a primitive. */
const OTHER = Symbol('other');

/** A path as a chain to its parent, written out only when an issue needs it. */
type Trail = { readonly up: Trail; readonly name: string | number } | null;

function pathOf(trail: Trail): (string | number)[] {
  const path: (string | number)[] = [];
  for (let at = trail; at; at = at.up) path.push(at.name);
  return path.reverse();
}

function cut(name: string | number): string | number {
  if (typeof name === 'number') return name;
  return [...name.slice(0, 2 * MAX_NAME)].slice(0, MAX_NAME).join('');
}

const issue = (path: readonly (string | number)[], code: IssueCode): Issue => ({
  path: path.map(cut),
  code,
});

type Copy = { value: unknown; issues: Issue[] } | { value?: never; stop: Issue };

function copyOf(input: unknown): Copy {
  let units = 0;
  let entries = 0;
  let trail: Trail = null;
  const issues: Issue[] = [];
  const stop = (code: IssueCode, path: (string | number)[] = []): Copy => ({
    stop: issue(path, code),
  });
  const root: Record<string, unknown> = {};
  type Job = { source: unknown; into: object; name: string | number; trail: Trail };
  const jobs: Job[] = [{ source: input, into: root, name: 'value', trail: null }];
  const put = (into: object, name: string | number, value: unknown) =>
    Object.defineProperty(into, name, {
      value,
      enumerable: true,
      writable: true,
      configurable: true,
    });
  try {
    for (let job = jobs.pop(); job; job = jobs.pop()) {
      const { source, into, name } = job;
      trail = job.trail;
      if (typeof source === 'string') {
        units += source.length;
        if (units > MAX_UNITS) return stop('too_large');
        put(into, name, source);
        continue;
      }
      if (typeof source !== 'object' || source === null) {
        put(into, name, typeof source === 'function' ? OTHER : source);
        continue;
      }
      if (Array.isArray(source)) {
        const length: unknown = source.length;
        if (typeof length !== 'number' || !Number.isInteger(length) || length < 0) {
          return stop('not_readable', pathOf(trail));
        }
        entries += length;
        if (entries > MAX_ENTRIES) return stop('too_large');
        const copy = new Array<unknown>(length);
        put(into, name, copy);
        // A list holds its entries and its length; any other own member is unknown.
        for (const key of Reflect.ownKeys(source)) {
          if (key === 'length') continue;
          if (typeof key === 'string' && /^(0|[1-9]\d*)$/.test(key) && Number(key) < length) {
            continue;
          }
          entries += 1;
          units += String(key).length;
          if (entries > MAX_ENTRIES || units > MAX_UNITS) return stop('too_large');
          if (issues.length < MAX_ISSUES) {
            issues.push(issue([...pathOf(trail), String(key)], 'unknown_member'));
          }
        }
        // Pushed from the end, so that the entries are read in their order.
        for (let i = length - 1; i >= 0; i -= 1) {
          trail = { up: job.trail, name: i };
          jobs.push({ source: source[i], into: copy, name: i, trail });
        }
        continue;
      }
      const proto: object | null = Object.getPrototypeOf(source);
      // Plain is what has no prototype or the `Object.prototype` of any realm; an object made from
      // another one would hide the members it inherits.
      const plain =
        proto === null ||
        (Object.getPrototypeOf(proto) === null && Object.hasOwn(proto, 'isPrototypeOf'));
      if (!plain) {
        put(into, name, OTHER);
        continue;
      }
      const keys = Reflect.ownKeys(source);
      entries += keys.length;
      if (entries > MAX_ENTRIES) return stop('too_large');
      const copy = {};
      put(into, name, copy);
      const inner: Job[] = [];
      for (const key of keys) {
        const text = String(key);
        units += text.length;
        if (units > MAX_UNITS) return stop('too_large');
        // `__proto__` is refused here: a schema would drop it without a word.
        if (typeof key !== 'string' || key === '__proto__') {
          if (issues.length < MAX_ISSUES) {
            issues.push(issue([...pathOf(job.trail), text], 'unknown_member'));
          }
          continue;
        }
        trail = { up: job.trail, name: key };
        inner.push({
          source: (source as Record<string, unknown>)[key],
          into: copy,
          name: key,
          trail,
        });
      }
      // The members are defined now, in their own order, and filled when their turn comes.
      for (const member of inner) put(copy, member.name, undefined);
      jobs.push(...inner.reverse());
    }
  } catch {
    return stop('not_readable', pathOf(trail));
  }
  return { value: root.value, issues };
}

/** The value of the copy at `path`, to tell a member that is not there from one of another type. */
function at(value: unknown, path: readonly PropertyKey[]): unknown {
  let here = value;
  for (const name of path) here = (here as Record<PropertyKey, unknown> | undefined)?.[name];
  return here;
}

function issuesOf(error: z.ZodError, copy: unknown): Issue[] {
  return error.issues.flatMap((found): Issue[] => {
    const path = found.path as (string | number)[];
    switch (found.code) {
      case 'unrecognized_keys':
        return found.keys.map((key) => issue([...path, key], 'unknown_member'));
      case 'invalid_type':
        return [issue(path, at(copy, path) === undefined ? 'missing' : 'wrong_type')];
      case 'too_big':
        return [issue(path, 'too_many')];
      case 'too_small':
        return [issue(path, 'too_few')];
      default:
        return [issue(path, found.message as IssueCode)];
    }
  });
}

function parse<T extends object>(schema: z.ZodType<T>, input: unknown): Parsed<T> {
  const copy = copyOf(input);
  if ('stop' in copy) return { ok: false, issues: [copy.stop] };
  const read = schema.safeParse(copy.value);
  const issues = read.success ? copy.issues : [...copy.issues, ...issuesOf(read.error, copy.value)];
  if (issues.length > 0 || !read.success) {
    return { ok: false, issues: issues.slice(0, MAX_ISSUES) };
  }
  if (new TextEncoder().encode(bytesOf(read.data)).length > MAX_BYTES) {
    return { ok: false, issues: [issue([], 'too_large')] };
  }
  return { ok: true, value: read.data };
}

export const parseListing = (input: unknown): Parsed<ListingDoc> => parse(listingSchema, input);
export const parseWanted = (input: unknown): Parsed<WantedDoc> => parse(wantedSchema, input);
export const parseProfile = (input: unknown): Parsed<MarketProfile> => parse(profileSchema, input);
export const parseDealTerms = (input: unknown): Parsed<DealTerms> => parse(dealTermsSchema, input);
