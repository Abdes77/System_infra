// Conditions in words: any stored condition as a tree and as a sentence
// (autobuild/steps/TUI02-CONDITION.md, "Pure functions"). Pure: no React, no I/O.
//
// `t` gets keys with their namespace (`builder:condition.…`, `records:list.op.…`), so the caller's
// own default namespace does not matter.
import { minorToMajor } from '@erp/blocks';
import { parseRoleCondition } from '@erp/config';
import { type Literal, parseExpr } from '@erp/records/expr';
import type { FieldTypeKey } from '@erp/records/model';
import type {
  ConditionIds,
  ConditionNames,
  ConditionVariable,
  WordsNode,
  WordsValue,
} from './types.ts';

type Json = Record<string, unknown>;
type LineNode = Extract<WordsNode, { kind: 'line' }>;
type Translate = (key: string, values?: Record<string, unknown>) => string;
type Field = ConditionNames['fields'][string];

const UNKNOWN: WordsNode = { kind: 'unknown' };
const UUID = /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/i;
const WHOLE_UUID = new RegExp(`^${UUID.source}$`, 'i');
/** Null for every member, and for a portal user who stands for no record. */
const PORTAL_RECORD = 'user.portalRecord';
/**
 * Role variables that may be empty also where the caller does not offer them: no field type can
 * hold a group, and the portal record is of use in a portal role alone.
 */
const EMPTY_ANYWAY: ReadonlySet<string> = new Set(['user.groups', PORTAL_RECORD]);

/** An own member only: a field may be called `constructor`. */
const own = <T>(map: Readonly<Record<string, T>> | undefined, key: string): T | undefined =>
  map && Object.hasOwn(map, key) ? map[key] : undefined;

// ---------- trees ----------

/** The operand of a stored comparison, as the words hold it (the same shape). */
const operandsOf = (node: Json): WordsValue[] => {
  if (node.op === 'empty') return [node.arg as WordsValue];
  const right = Array.isArray(node.right) ? node.right : [node.right];
  return [node.left, ...right] as WordsValue[];
};

function lineOf(op: string, operands: WordsValue[]): LineNode {
  const [first, ...rest] = operands;
  return first && 'field' in first
    ? { kind: 'line', field: first.field, op, values: rest }
    : { kind: 'line', field: null, op, values: operands };
}

/** The tree of a condition the engine has accepted. */
function nodeOf(node: Json): WordsNode {
  const op = node.op as string;
  if (op === 'and' || op === 'or') {
    return { kind: op === 'and' ? 'all' : 'any', items: (node.args as Json[]).map(nodeOf) };
  }
  if (op === 'not') return { kind: 'not', item: nodeOf(node.arg as Json) };
  return lineOf(op, operandsOf(node));
}

function accepts(parse: (x: unknown) => unknown, expr: unknown): boolean {
  try {
    parse(expr);
    return true;
  } catch {
    return false;
  }
}

/**
 * The tree of a stored condition, also one the lines cannot show; `unknown` for one that neither
 * `parseRoleCondition` nor `parseExpr` accepts. A comparison without a field on its left has
 * `field: null` and all its operands as `values`, as `access.explain` gives it.
 */
export function treeOf(expr: unknown): WordsNode {
  if (!accepts(parseRoleCondition, expr) && !accepts(parseExpr, expr)) return UNKNOWN;
  return nodeOf((expr as { root: Json }).root);
}

interface Explained {
  steps: string[];
  line: { field: string | null; op: string; values: WordsValue[] | null };
}

/** The node at one place of the paths: a comparison, a `not` or a group. */
function placed(lines: readonly Explained[], at: number): WordsNode | null {
  const [first] = lines;
  if (!first) return null;
  const step = first.steps[at];
  if (step === undefined) {
    if (lines.length !== 1) return null;
    const { field, op, values } = first.line;
    return { kind: 'line', field, op, values };
  }
  if (lines.some((l) => l.steps[at] !== step)) return null;
  if (step === 'not') {
    const item = placed(lines, at + 1);
    return item && { kind: 'not', item };
  }
  if (step !== 'and' && step !== 'or') return null;
  const places = new Map<number, Explained[]>();
  for (const l of lines) {
    const index = l.steps[at + 1] ?? '';
    if (!/^\d+$/.test(index)) return null;
    const there = places.get(Number(index));
    if (there) there.push(l);
    else places.set(Number(index), [l]);
  }
  const items: WordsNode[] = [];
  for (const [, there] of [...places].sort(([a], [b]) => a - b)) {
    const item = placed(there, at + 2);
    if (!item) return null;
    items.push(item);
  }
  return { kind: step === 'and' ? 'all' : 'any', items };
}

/** The tree of the comparisons `access.explain` gives, from their `path`; `unknown` for none. */
export function treeOfLines(
  lines: readonly {
    path: string;
    field: string | null;
    op: string;
    values: WordsValue[] | null;
  }[],
): WordsNode {
  const explained = lines.map((line) => ({
    steps: line.path === '' ? [] : line.path.split('.'),
    line,
  }));
  return placed(explained, 0) ?? UNKNOWN;
}

// ---------- what a tree holds ----------

/** Every comparison of a tree, with whether it stands under an odd number of `not`. */
function comparisons(node: WordsNode, odd = false): { line: LineNode; odd: boolean }[] {
  if (node.kind === 'line') return [{ line: node, odd }];
  if (node.kind === 'not') return comparisons(node.item, !odd);
  return node.kind === 'unknown' ? [] : node.items.flatMap((item) => comparisons(item, odd));
}

/** The field whose type the literals of a comparison have: the left one, else one beside them. */
function fieldOf(line: LineNode, fields: ConditionNames['fields']): Field | undefined {
  const beside = line.values?.find((v) => 'field' in v);
  const id = line.field ?? (beside && 'field' in beside ? beside.field : null);
  return id === null ? undefined : own(fields, id);
}

/** The unit, person and record ids the literals of a tree hold, each once. */
export function idsIn(node: WordsNode, fields: ConditionNames['fields']): ConditionIds {
  const units = new Set<string>();
  const people = new Set<string>();
  const records = new Map<string, Set<string>>();
  const listOf = (field: Field): Set<string> | undefined => {
    if (field.type === 'orgUnit') return units;
    if (field.type === 'user') return people;
    if (field.type !== 'reference' && field.type !== 'multiReference') return undefined;
    if (field.targetTypeId === undefined) return undefined;
    const list = records.get(field.targetTypeId) ?? new Set<string>();
    records.set(field.targetTypeId, list);
    return list;
  };
  for (const { line } of comparisons(node)) {
    const field = fieldOf(line, fields);
    if (!field) continue;
    for (const v of line.values ?? []) {
      if ('value' in v && typeof v.value === 'string' && WHOLE_UUID.test(v.value)) {
        listOf(field)?.add(v.value);
      }
    }
  }
  return {
    units: [...units],
    people: [...people],
    records: Object.fromEntries([...records].map(([type, ids]) => [type, [...ids]])),
  };
}

/** The variables that, when they are empty, may make the condition true for every record. */
function openedBy(node: WordsNode, variables: readonly ConditionVariable[]): string[] {
  const mayBeEmpty = (name: string): boolean =>
    variables.find((x) => x.name === name)?.mayBeEmpty ?? EMPTY_ANYWAY.has(name);
  // Without a unit `ne` is true, `empty` is true, and every other comparison false.
  return comparisons(node)
    .filter(({ line, odd }) => line.op === 'ne' || (line.op === 'empty' ? !odd : odd))
    .flatMap(({ line }) => line.values ?? [])
    .flatMap((v) => ('var' in v && mayBeEmpty(v.var) ? [v.var] : []));
}

/** Whether somebody without a unit, a group or a portal record may reach every record with this. */
export const mayReachAll = (node: WordsNode, variables: readonly ConditionVariable[]): boolean =>
  openedBy(node, variables).length > 0;

/** Who that is: people without a unit (or a group), those without a portal record, or both. */
export function reachAllBy(
  node: WordsNode,
  variables: readonly ConditionVariable[],
): { unit: boolean; portal: boolean } {
  const names = openedBy(node, variables);
  return {
    unit: names.some((name) => name !== PORTAL_RECORD),
    portal: names.includes(PORTAL_RECORD),
  };
}

// ---------- sentences ----------

const word = (t: Translate, key: string, values?: Record<string, unknown>): string =>
  t(`builder:condition.${key}`, values);

/** A stored day or instant in the reader's language; `null` for a text that is neither. */
function momentOf(type: FieldTypeKey, value: string, t: Translate): string | null {
  const day = /^\d{4}-\d{2}-\d{2}/.exec(value)?.[0];
  const start = new Date(`${day}T00:00:00Z`);
  if (day === undefined || Number.isNaN(start.getTime())) return null;
  if (start.toISOString().slice(0, 10) !== day) return null;
  if (type === 'date') return value === day ? word(t, 'value.date', { at: start }) : null;
  const at = new Date(value);
  if (Number.isNaN(at.getTime())) return null;
  const whole = at.getUTCSeconds() === 0;
  return word(t, whole ? 'value.dateTime' : 'value.dateTimeSeconds', { at });
}

/** What a stored string says beside a field of this kind. It never is a raw id. */
function textOf(
  value: string,
  field: Field | undefined,
  names: ConditionNames,
  t: Translate,
): string {
  const id = <T>(map: Readonly<Record<string, T>> | undefined, gone: string): T | string =>
    own(map, value) ?? word(t, `gone.${gone}`);
  if (!field) {
    // Nobody knows what kind of value this is, so it may be an id.
    const name = own(names.units, value) ?? own(names.people, value);
    return name ?? own(names.records, value) ?? word(t, 'gone.value');
  }
  switch (field.type) {
    case 'orgUnit':
      return id(names.units, 'unit');
    case 'user':
      return id(names.people, 'person');
    case 'reference':
    case 'multiReference':
      return id(names.records, 'record');
    case 'attachment':
      return id(names.records, 'file');
    case 'legalEntity':
      return id(names.records, 'legalEntity');
    case 'choice':
    case 'multiChoice':
      return id(field.options, 'option');
    default: {
      const moment =
        field.type === 'date' || field.type === 'dateTime' ? momentOf(field.type, value, t) : null;
      if (moment !== null) return moment;
      return UUID.test(value) ? word(t, 'gone.value') : word(t, 'value.text', { text: value });
    }
  }
}

function literalWords(
  value: Literal | null,
  field: Field | undefined,
  names: ConditionNames,
  t: Translate,
  lang: string,
): string {
  if (value === null) return word(t, 'hidden.record');
  if (typeof value === 'boolean') return word(t, value ? 'value.yes' : 'value.no');
  if (typeof value === 'number') return String(value);
  if (typeof value === 'object') {
    return `${minorToMajor(value.amount, value.currency, lang)} ${value.currency}`;
  }
  return textOf(value, field, names, t);
}

const fieldName = (id: string, names: ConditionNames, t: Translate): string =>
  own(names.fields, id)?.name ?? word(t, 'gone.field');

function operandWords(
  operand: WordsValue,
  field: Field | undefined,
  names: ConditionNames,
  t: Translate,
  lang: string,
): string {
  if ('field' in operand) return fieldName(operand.field, names, t);
  if ('var' in operand) return own(names.variables, operand.var) ?? word(t, 'gone.variable');
  return literalWords(operand.value, field, names, t, lang);
}

function lineWords(
  line: LineNode,
  negated: boolean,
  names: ConditionNames,
  t: Translate,
  lang: string,
): string {
  const field = fieldOf(line, names.fields);
  const say = (operand: WordsValue) => operandWords(operand, field, names, t, lang);
  let rest = line.values;
  let subject: string;
  if (line.field !== null) subject = fieldName(line.field, names, t);
  else if (rest === null) subject = word(t, 'hidden.field');
  else {
    const [first] = rest;
    subject = first ? say(first) : word(t, 'gone.value');
    rest = rest.slice(1);
  }
  // Neither field nor values: an operator without its right side would break the sentence off.
  if (line.op !== 'empty' && line.field === null && rest === null) return subject;
  const key = line.op === 'empty' && negated ? 'notEmpty' : line.op;
  const op = key === 'in' ? word(t, 'op.in') : t(`records:list.op.${key}`);
  if (line.op === 'empty') return word(t, 'sentence.unary', { field: subject, op });
  const value =
    rest === null || rest.length === 0
      ? word(t, 'hidden.value')
      : rest.map(say).reduce((left, right) => word(t, 'sentence.list', { left, right }));
  return word(t, 'sentence.line', { field: subject, op, value });
}

/** Whether a part reads as several joined parts: a group of one part reads as that part alone. */
function isJoined(node: WordsNode): boolean {
  if (!('items' in node)) return false;
  const [only] = node.items;
  return node.items.length === 1 && only ? isJoined(only) : node.items.length > 1;
}

/**
 * One sentence for a summary or an `aria-label`. It never holds a raw id. An amount is written with
 * the decimal sign of `lang`, the language of `t`.
 */
export function sentenceOf(
  node: WordsNode,
  names: ConditionNames,
  t: Translate,
  lang = 'en',
): string {
  switch (node.kind) {
    case 'unknown':
      return word(t, 'sentence.unknown');
    case 'line':
      return lineWords(node, false, names, t, lang);
    case 'not':
      // "is not empty" is its own operator.
      return node.item.kind === 'line' && node.item.op === 'empty'
        ? lineWords(node.item, true, names, t, lang)
        : word(t, 'sentence.not', { what: sentenceOf(node.item, names, t, lang) });
    default: {
      const joint = node.kind === 'all' ? 'sentence.and' : 'sentence.or';
      const parts = node.items.map((item) => {
        const what = sentenceOf(item, names, t, lang);
        return node.items.length > 1 && isJoined(item) ? word(t, 'sentence.group', { what }) : what;
      });
      if (parts.length === 0) {
        return word(t, node.kind === 'all' ? 'sentence.always' : 'sentence.never');
      }
      return parts.reduce((left, right) => word(t, joint, { left, right }));
    }
  }
}
