// Conditions as lines: a stored condition to the lines a person edits and back
// (autobuild/steps/TUI02-CONDITION.md, "Pure functions"). Pure: no React, no I/O.
//
// The value of a line, by its operator:
// - `eq` … `startsWith`: what the input holds (`literalOf` of `../forms/expr-rules.ts` reads it),
//   or `{ var: name }` for a variable. A stored date-time is its whole instant (ISO, UTC): the
//   input shows it in the reader's zone;
// - `in`: a list of such values, the list variables among them;
// - `hasAny`, `hasAll`: a list of ids, or the same joined by commas as `ExprEditor` holds them;
// - `empty`, `notEmpty`: none.
import { parseRoleCondition, ROLE_VARIABLES } from '@erp/config';
import type { Expr, ExprNode, Literal } from '@erp/records/expr';
import { FIELD_TYPES, type FieldTypeKey } from '@erp/records/model';
import { idsOf, literalOf, type RuleField, rawOf } from '../forms/expr-rules.ts';
import type { ConditionChange, ConditionField, ConditionVariable, Line, Lines } from './types.ts';

type Json = Record<string, unknown>;
type Fields = ReadonlyMap<string, ConditionField>;
type Variables = ReadonlyMap<string, ConditionVariable>;
type Operand = { value: Literal } | { var: string };

const isObject = (x: unknown): x is Json =>
  typeof x === 'object' && x !== null && !Array.isArray(x);

const COMPARE: ReadonlySet<string> = new Set([
  'eq',
  'ne',
  'lt',
  'lte',
  'gt',
  'gte',
  'contains',
  'startsWith',
]);
/** The comparisons whose right side may be a variable. */
const WITH_VARIABLE: ReadonlySet<string> = new Set(['eq', 'ne', 'lt', 'lte', 'gt', 'gte']);
/** The entries of one list (records.md §4.1). */
const LIST_MAX = 200;
/** Deeper than any condition the engine takes: a stored one below this is not read further. */
const READ_DEPTH = 32;

const ruleField = (field: ConditionField): RuleField => ({
  id: field.id,
  type: field.type,
  ...(field.options ? { options: field.options.map((o) => o.id) } : {}),
});

/** A day of the calendar: `Date` rolls 30 February over into March. */
function isDay(day: string): boolean {
  const at = new Date(`${day}T00:00:00Z`);
  return !Number.isNaN(at.getTime()) && at.toISOString().slice(0, 10) === day;
}

function literal(field: ConditionField, raw: unknown, lang: string): Literal | undefined {
  if (field.type === 'date' || field.type === 'dateTime') {
    const text = typeof raw === 'string' ? raw.trim() : '';
    if (!isDay(text.slice(0, 10))) return undefined;
  }
  return literalOf(ruleField(field), raw, lang);
}

/** The variable a line's value names, if the caller knows it and it fits the field. */
function variableOf(
  field: ConditionField,
  raw: Json,
  variables: Variables,
): ConditionVariable | undefined {
  const variable = typeof raw.var === 'string' ? variables.get(raw.var) : undefined;
  return variable?.fits(field) ? variable : undefined;
}

/** `hasAny`, `hasAll`: every entry an id of the field; a list variable never stands here. */
function idEntries(field: ConditionField, raw: unknown): Operand[] | undefined {
  const list = Array.isArray(raw) ? raw : typeof raw === 'string' ? raw.split(',') : [];
  const ids = new Set<string>();
  for (const entry of list) {
    const [id] = typeof entry === 'string' ? idsOf(ruleField(field), [entry]) : [];
    if (id === undefined) return undefined;
    ids.add(id);
  }
  if (ids.size === 0 || ids.size > LIST_MAX) return undefined;
  return [...ids].map((value) => ({ value }));
}

/** `in`: values of the field and variables, list variables among them. */
function inEntries(
  field: ConditionField,
  raw: unknown,
  variables: Variables,
  lang: string,
): Operand[] | undefined {
  if (!Array.isArray(raw) || raw.length === 0) return undefined;
  const out: Operand[] = [];
  for (const entry of raw) {
    if (isObject(entry) && 'var' in entry) {
      const variable = variableOf(field, entry, variables);
      if (!variable) return undefined;
      out.push({ var: variable.name });
    } else {
      const value = literal(field, entry, lang);
      if (value === undefined) return undefined;
      out.push({ value });
    }
  }
  return out;
}

/** The right side of a comparison. */
function single(
  field: ConditionField,
  op: string,
  raw: unknown,
  variables: Variables,
  lang: string,
): Operand | undefined {
  if (isObject(raw) && 'var' in raw) {
    const variable = variableOf(field, raw, variables);
    // Without a unit `ne` is true, and the rule would reach every record.
    const usable =
      variable?.kind === 'value' && WITH_VARIABLE.has(op) && !(op === 'ne' && variable.mayBeEmpty);
    return usable ? { var: variable.name } : undefined;
  }
  const value = literal(field, raw, lang);
  return value === undefined ? undefined : { value };
}

/** The comparison a line stands for; `null` while it is unfinished. */
function lineNode(line: Line, fields: Fields, variables: Variables, lang: string): ExprNode | null {
  const field = fields.get(line.field);
  if (!field) return null;
  const op = line.operator;
  const left = { field: field.id };
  if (op === 'empty') return { op, arg: left };
  if (op === 'notEmpty') return { op: 'not', arg: { op: 'empty', arg: left } };
  if (!(FIELD_TYPES[field.type].ops as readonly string[]).includes(op)) return null;
  if (op === 'in' || op === 'hasAny' || op === 'hasAll') {
    const right =
      op === 'in' ? inEntries(field, line.value, variables, lang) : idEntries(field, line.value);
    return right ? ({ op, left, right } as ExprNode) : null;
  }
  const right = COMPARE.has(op) ? single(field, op, line.value, variables, lang) : undefined;
  return right ? ({ op, left, right } as ExprNode) : null;
}

const hasLine = (group: Lines): boolean => group.rules.some((r) => !('rules' in r) || hasLine(r));

/** The node of a group that has a line, and how many of its parts are unfinished. */
function groupNode(
  group: Lines,
  fields: Fields,
  variables: Variables,
  lang: string,
): { node: ExprNode | null; open: number } {
  const args: ExprNode[] = [];
  let open = 0;
  for (const rule of group.rules) {
    if ('rules' in rule && !hasLine(rule)) {
      open += 1; // a group left empty beside something
      continue;
    }
    const part =
      'rules' in rule
        ? groupNode(rule, fields, variables, lang)
        : { node: lineNode(rule, fields, variables, lang), open: 0 };
    open += part.node === null && part.open === 0 ? 1 : part.open;
    if (part.node) args.push(part.node);
  }
  if (open > 0) return { node: null, open };
  const node: ExprNode =
    args.length === 1
      ? (args[0] as ExprNode)
      : { op: group.combinator === 'or' ? 'or' : 'and', args };
  return { node: group.not ? { op: 'not', arg: node } : node, open: 0 };
}

/** The names the engine reads itself. */
const ENGINE_VARIABLES: ReadonlySet<string> = new Set([
  'user.id',
  'now',
  ...ROLE_VARIABLES.map((v) => v.name),
]);
const ANY_ID = '0190f302-0000-7000-8000-000000000000';

/**
 * Whether the engine takes the condition, for its depth and size. A variable only the caller's own
 * server knows is measured as one id.
 */
function engineTakes(expr: Expr): boolean {
  const known = JSON.stringify(expr, (_key, x: unknown) =>
    isObject(x) && typeof x.var === 'string' && !ENGINE_VARIABLES.has(x.var)
      ? { value: ANY_ID }
      : x,
  );
  try {
    parseRoleCondition(JSON.parse(known));
    return true;
  } catch {
    return false;
  }
}

const byKey = <T>(items: readonly T[], key: (item: T) => string): Map<string, T> =>
  new Map(items.map((item) => [key(item), item]));

/**
 * The condition the lines stand for, or that it is not finished: never a smaller one. An amount is
 * read, and by `toLines` written, with the decimal sign of `lang`.
 */
export function fromLines(
  lines: Lines,
  fields: readonly ConditionField[],
  variables: readonly ConditionVariable[],
  lang = 'en',
): ConditionChange {
  if (!hasLine(lines)) return { status: 'empty' };
  const { node, open } = groupNode(
    lines,
    byKey(fields, (f) => f.id),
    byKey(variables, (v) => v.name),
    lang,
  );
  if (!node) return { status: 'incomplete', open };
  const value: Expr = { v: 1, root: node };
  // Too deep or too large for the engine: nothing is stored, as for an unfinished line.
  return engineTakes(value) ? { status: 'complete', value } : { status: 'incomplete', open: 1 };
}

// ---------- the way back ----------

/** What a line holds for a stored operand; `undefined` for one a line has no place for. */
function held(field: FieldTypeKey, operand: unknown, lang: string): unknown {
  if (!isObject(operand)) return undefined;
  if (typeof operand.var === 'string') return { var: operand.var };
  const value = operand.value;
  if (isObject(value)) {
    return typeof value.amount === 'number' && typeof value.currency === 'string'
      ? rawOf({ id: '', type: field }, value as { amount: number; currency: string }, lang)
      : undefined;
  }
  // A date and time stays the whole instant: `rawOf` cuts it to the text of another time zone.
  return value;
}

function read(node: unknown, fields: Fields, depth: number, lang: string): Line | Lines | null {
  if (!isObject(node) || depth > READ_DEPTH) return null;
  const op = node.op;
  if (op === 'and' || op === 'or') {
    if (!Array.isArray(node.args)) return null;
    const rules: Lines['rules'] = [];
    for (const arg of node.args) {
      const rule = read(arg, fields, depth + 1, lang);
      if (!rule) return null;
      rules.push(rule);
    }
    return { combinator: op, rules };
  }
  if (op === 'not') {
    const arg = node.arg;
    if (isObject(arg) && arg.op === 'empty') {
      const line = read(arg, fields, depth + 1, lang) as Line | null;
      return line && { ...line, operator: 'notEmpty' };
    }
    const inner = read(arg, fields, depth + 1, lang);
    if (!inner) return null;
    return 'rules' in inner && !inner.not
      ? { ...inner, not: true }
      : { combinator: 'and', not: true, rules: [inner] };
  }
  if (typeof op !== 'string') return null;
  const left = op === 'empty' ? node.arg : node.left;
  if (!isObject(left) || typeof left.field !== 'string') return null;
  const field = fields.get(left.field);
  if (!field) return null;
  if (op === 'empty') return { field: field.id, operator: op };
  if (op === 'in' || op === 'hasAny' || op === 'hasAll') {
    if (!Array.isArray(node.right)) return null;
    const value = node.right.map((entry) => held(field.type, entry, lang));
    return value.includes(undefined) ? null : { field: field.id, operator: op, value };
  }
  const value = held(field.type, node.right, lang);
  return value === undefined ? null : { field: field.id, operator: op, value };
}

/** Deep equality of two JSON values, the order of members free. */
export function same(a: unknown, b: unknown): boolean {
  if (a === b) return true;
  if (typeof a !== 'object' || typeof b !== 'object' || a === null || b === null) return false;
  if (Array.isArray(a) !== Array.isArray(b)) return false;
  const keys = Object.keys(a);
  return (
    keys.length === Object.keys(b).length &&
    keys.every((key) => Object.hasOwn(b, key) && same((a as Json)[key], (b as Json)[key]))
  );
}

/**
 * The lines that show `expr`; `null` when they cannot: `fromLines` would not give the same
 * expression again (deep equal, the order of members free). No expression (`undefined`) is no line.
 */
export function toLines(
  expr: unknown,
  fields: readonly ConditionField[],
  variables: readonly ConditionVariable[],
  lang = 'en',
): Lines | null {
  if (expr === undefined) return { combinator: 'and', rules: [] };
  if (!isObject(expr)) return null;
  const root = read(
    expr.root,
    byKey(fields, (f) => f.id),
    1,
    lang,
  );
  if (!root) return null;
  const lines: Lines = 'rules' in root ? root : { combinator: 'and', rules: [root] };
  const back = fromLines(lines, fields, variables, lang);
  return back.status === 'complete' && same(back.value, expr) ? lines : null;
}

/**
 * The same lines with every amount that can be read in `from` written as `to` writes it: the same
 * object where no amount is written otherwise, so nothing is drawn again for it.
 */
export function linesIn(
  lines: Lines,
  fields: readonly ConditionField[],
  from: string,
  to: string,
): Lines {
  const money = byKey(
    fields.filter((f) => f.type === 'money'),
    (f) => f.id,
  );
  const written = (field: ConditionField, raw: unknown): unknown => {
    if (Array.isArray(raw)) {
      const entries = raw.map((entry) => written(field, entry));
      return entries.some((entry, i) => entry !== raw[i]) ? entries : raw;
    }
    const value = typeof raw === 'string' ? literal(field, raw, from) : undefined;
    return value === undefined ? raw : rawOf(ruleField(field), value, to);
  };
  const group = (old: Lines): Lines => {
    const rules = old.rules.map((rule) => {
      if ('rules' in rule) return group(rule);
      const field = money.get(rule.field);
      const value = field ? written(field, rule.value) : rule.value;
      return value === rule.value ? rule : { ...rule, value };
    });
    return rules.some((rule, i) => rule !== old.rules[i]) ? { ...old, rules } : old;
  };
  return group(lines);
}

// ---------- the variables of a role condition ----------

/** The field types each variable fits and its text; a variable without an entry is not offered. */
const OFFERED: Readonly<Record<string, { key: string; fits: FieldTypeKey; mayBeEmpty: boolean }>> =
  {
    'user.id': { key: 'me', fits: 'user', mayBeEmpty: false },
    now: { key: 'now', fits: 'dateTime', mayBeEmpty: false },
    'user.orgUnits': { key: 'orgUnits', fits: 'orgUnit', mayBeEmpty: true },
    'user.orgUnitsBelow': { key: 'orgUnitsBelow', fits: 'orgUnit', mayBeEmpty: true },
    'user.colleagues': { key: 'colleagues', fits: 'user', mayBeEmpty: false },
    'user.primaryOrgUnit': { key: 'primaryOrgUnit', fits: 'orgUnit', mayBeEmpty: true },
    // The record a portal user stands for, of whatever type; null for every member.
    'user.portalRecord': { key: 'portalRecord', fits: 'reference', mayBeEmpty: true },
  };

/** The variables of a role condition: `user.id`, `now` and the role variables a field can hold. */
export function roleVariables(t: (key: string) => string): ConditionVariable[] {
  const all = [
    { name: 'user.id', kind: 'value' as const },
    { name: 'now', kind: 'value' as const },
    ...ROLE_VARIABLES,
  ];
  return all.flatMap(({ name, kind }) => {
    const offered = OFFERED[name];
    if (!offered) return [];
    const { key, fits, mayBeEmpty } = offered;
    const label = t(`builder:condition.var.${key}`);
    return [{ name, kind, label, mayBeEmpty, fits: (field) => field.type === fits }];
  });
}
