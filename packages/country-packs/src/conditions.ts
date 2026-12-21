// Conditions of a pack (design part 14, P3): the shape check that `validatePack` runs on every
// `when` of `invoice`, and their evaluation over the facts of one invoice (T14CS06). Conditions are
// JSON, never code.
import { TAX_CATEGORIES } from '@erp/tax';
import type { Condition, PackFacts } from './format.ts';
import type { PackIssue, PackIssueCode } from './validate.ts';
import { FACT_KEYS, TAX_REASONS } from './vocabulary.ts';

/** Conditions nested deeper than this (the outermost condition is depth 1) answer `format`. */
const MAX_CONDITION_DEPTH = 10;

const LIST_FACTS: readonly string[] = ['categories', 'reasons'];
const BOOLEAN_FACTS: readonly string[] = [
  'buyerBusiness',
  'buyerEu',
  'foreignCurrency',
  'sellerFTax',
];
const KINDS: readonly string[] = ['invoice', 'credit_note'];
const COUNTRY = /^[A-Z]{2}$/;

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function member(o: Record<string, unknown>, key: string): unknown {
  return Object.hasOwn(o, key) ? o[key] : undefined;
}

/**
 * The issues of one condition at `path` (`invoice.legalMentions[0].when`): `format` for a value
 * that is not an object, a combinator whose operand has the wrong JSON type, or a depth beyond
 * `MAX_CONDITION_DEPTH`; `unknown_fact` for a fact outside `FACT_KEYS`, `has` on a fact that is not
 * a list, `eq` on a list fact, an `eq`/`has` value of the wrong type, a `kind` other than `invoice`
 * or `credit_note`, a reason outside `TAX_REASONS`, and an object that is none of the six shapes;
 * `unknown_category` for a category outside `TAX_CATEGORIES`; `country` for a `sellerCountry` not
 * `^[A-Z]{2}$`. Expects plain data (`validatePack` checks that first); never throws on it.
 */
export function conditionIssues(cond: unknown, path: string): PackIssue[] {
  const out: PackIssue[] = [];
  walk(cond, path, 1, (p, code) => {
    if (!out.some((i) => i.path === p && i.code === code)) out.push({ path: p, code });
  });
  return out;
}

function walk(
  cond: unknown,
  path: string,
  depth: number,
  add: (path: string, code: PackIssueCode) => void,
): void {
  if (!isRecord(cond)) {
    add(path, 'format');
    return;
  }
  if (depth > MAX_CONDITION_DEPTH) {
    add(path, 'format');
    return;
  }
  const keys = Object.keys(cond);
  if (keys.length === 1 && (keys[0] === 'all' || keys[0] === 'any')) {
    const key = keys[0];
    const list = member(cond, key);
    if (!Array.isArray(list)) {
      add(`${path}.${key}`, 'format');
      return;
    }
    for (let i = 0; i < list.length; i++) walk(list[i], `${path}.${key}[${i}]`, depth + 1, add);
    return;
  }
  if (keys.length === 1 && keys[0] === 'not') {
    walk(member(cond, 'not'), `${path}.not`, depth + 1, add);
    return;
  }
  const isFact =
    keys.length === 2 && keys.includes('fact') && (keys.includes('eq') || keys.includes('has'));
  if (!isFact) {
    add(path, 'unknown_fact');
    return;
  }
  const fact = member(cond, 'fact');
  if (typeof fact !== 'string' || !(FACT_KEYS as readonly string[]).includes(fact)) {
    add(`${path}.fact`, 'unknown_fact');
    return;
  }
  const isList = LIST_FACTS.includes(fact);
  if (keys.includes('has')) {
    const value = member(cond, 'has');
    if (!isList || typeof value !== 'string') {
      add(`${path}.has`, 'unknown_fact');
      return;
    }
    if (fact === 'categories') {
      if (!(TAX_CATEGORIES as readonly string[]).includes(value)) {
        add(`${path}.has`, 'unknown_category');
      }
    } else if (!(TAX_REASONS as readonly string[]).includes(value)) {
      add(`${path}.has`, 'unknown_fact');
    }
    return;
  }
  const value = member(cond, 'eq');
  if (isList) {
    add(`${path}.eq`, 'unknown_fact');
    return;
  }
  if (BOOLEAN_FACTS.includes(fact)) {
    if (typeof value !== 'boolean') add(`${path}.eq`, 'unknown_fact');
    return;
  }
  if (typeof value !== 'string') {
    add(`${path}.eq`, 'unknown_fact');
    return;
  }
  if (fact === 'kind') {
    if (!KINDS.includes(value)) add(`${path}.eq`, 'unknown_fact');
    return;
  }
  // sellerCountry
  if (!COUNTRY.test(value)) add(`${path}.eq`, 'country');
}

/**
 * Whether `cond` holds for `facts`. `all` of `[]` is true, `any` of `[]` false, `not` negates;
 * `{ fact, has }` is true when the fact's list contains the value; `{ fact, eq }` compares with
 * `===` (a value of the wrong type is simply unequal). Facts are trusted as typed (the caller
 * builds them; members beyond `FACT_KEYS` are never read). Throws `TypeError` for a condition
 * that is none of the six shapes (exactly the members of one of them), a combinator whose operand
 * is not a list (`all`, `any`) or a condition (`not`), a fact outside `FACT_KEYS`, and nesting
 * deeper than 10 (a cycle included), all of which `validatePack` refuses (T14CS08). Pure: never
 * changes its input.
 */
export function evaluateCondition(cond: Condition, facts: PackFacts): boolean {
  return holds(cond as unknown, facts, 1);
}

function holds(c: unknown, facts: PackFacts, depth: number): boolean {
  if (!isRecord(c)) throw new TypeError('a condition is an object');
  if (depth > MAX_CONDITION_DEPTH) {
    throw new TypeError(`a condition nested deeper than ${MAX_CONDITION_DEPTH}`);
  }
  const keys = Object.keys(c);
  const only = (...names: string[]): boolean =>
    keys.length === names.length && names.every((n) => keys.includes(n));
  if (only('all') || only('any')) {
    const list = member(c, keys[0] as string);
    if (!Array.isArray(list)) throw new TypeError(`${String(keys[0])} needs a list of conditions`);
    // By index, so that a hole of a sparse list is a condition that is not an object (`every` and
    // `some` would skip it and answer `true` / `false`).
    const all = keys[0] === 'all';
    for (let i = 0; i < list.length; i++) {
      if (holds(list[i], facts, depth + 1) !== all) return !all;
    }
    return all;
  }
  if (only('not')) return !holds(member(c, 'not'), facts, depth + 1);
  if (!only('fact', 'has') && !only('fact', 'eq')) {
    throw new TypeError('a condition is none of the six shapes');
  }
  const fact = member(c, 'fact');
  if (typeof fact !== 'string' || !(FACT_KEYS as readonly string[]).includes(fact)) {
    throw new TypeError(`a condition names an unknown fact: ${String(fact)}`);
  }
  const value = (facts as unknown as Record<string, unknown>)[fact];
  if (keys.includes('has')) {
    return Array.isArray(value) && (value as unknown[]).includes(member(c, 'has'));
  }
  return value === member(c, 'eq');
}
