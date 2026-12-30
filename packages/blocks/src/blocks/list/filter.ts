// The user's filter of the list block: the fields and operators the filter editor
// (`react-querybuilder`) offers for a record type, and the conversion of its rule tree into an
// expression of `@erp/records/expr`. Pure; the editor component is FilterEditor.tsx.
import type { Expr, ExprNode, Literal } from '@erp/records/expr';
import { FIELD_TYPES, type FieldTypeKey } from '@erp/records/model';
import { DEFAULT_CURRENCY, majorToMinor } from '../../fields/index.ts';

/** The operators of the editor: those of records.md §2.1 except `in`, plus empty and not empty. */
export type FilterOp =
  | 'eq'
  | 'ne'
  | 'lt'
  | 'lte'
  | 'gt'
  | 'gte'
  | 'contains'
  | 'startsWith'
  | 'hasAny'
  | 'hasAll'
  | 'empty'
  | 'notEmpty';

/** What the editor needs of a field. */
export interface FilterField {
  id: string;
  type: FieldTypeKey;
  /** `choice` and `multiChoice`: the option ids, in order. */
  options?: readonly string[];
}

/** A rule and a group as `react-querybuilder` keeps them (the members this module reads). */
export interface FilterRule {
  field: string;
  operator: string;
  value?: unknown;
}
export interface FilterGroup {
  combinator: string;
  not?: boolean;
  rules: ReadonlyArray<FilterRule | FilterGroup | string>;
}

export function operatorsOf(type: FieldTypeKey): FilterOp[] {
  // A field type this code does not know can only be asked whether it is empty.
  const ops = (FIELD_TYPES[type]?.ops.filter((op) => op !== 'in') ?? []) as FilterOp[];
  return [...ops, 'empty', 'notEmpty'];
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const DATE = /^\d{4}-\d{2}-\d{2}$/;
const MONEY = /^\s*(-?\d+(?:[.,]\d+)?)\s*([A-Za-z]{3})?\s*$/;

/** The stored value the editor's raw input stands for; `undefined` while it is incomplete. */
export function literalOf(field: FilterField, raw: unknown, lang = 'en'): Literal | undefined {
  const s = typeof raw === 'string' ? raw.trim() : '';
  switch (field.type) {
    case 'text':
    case 'longText':
    case 'phone':
    case 'url':
      return s === '' ? undefined : s;
    case 'email':
      return s === '' ? undefined : s.toLowerCase();
    case 'number': {
      const n = typeof raw === 'number' ? raw : s === '' ? Number.NaN : Number(s);
      return Number.isFinite(n) ? n : undefined;
    }
    case 'money': {
      const m = MONEY.exec(s);
      if (!m) return undefined;
      const currency = (m[2] ?? DEFAULT_CURRENCY).toUpperCase();
      const amount = majorToMinor(m[1] ?? '', currency, lang);
      return typeof amount === 'number' && Number.isSafeInteger(amount)
        ? { amount, currency }
        : undefined;
    }
    case 'date':
      return DATE.test(s) && !Number.isNaN(Date.parse(`${s}T00:00:00Z`)) ? s : undefined;
    case 'dateTime': {
      if (s === '') return undefined;
      const at = new Date(s);
      return Number.isNaN(at.getTime()) ? undefined : at.toISOString();
    }
    case 'boolean':
      if (typeof raw === 'boolean') return raw;
      return s === 'true' ? true : s === 'false' ? false : undefined;
    case 'choice':
      return field.options?.includes(s) ? s : undefined;
    case 'reference':
    case 'user':
    case 'orgUnit':
    case 'legalEntity': {
      const id = s.toLowerCase();
      return UUID.test(id) ? id : undefined;
    }
    default:
      return undefined;
  }
}

/** The option ids of a multi-select value (an array, or text separated by commas). */
function idsOf(field: FilterField, raw: unknown): string[] {
  const list = Array.isArray(raw) ? raw : typeof raw === 'string' ? raw.split(',') : [];
  const ids = list.map((x) => String(x).trim()).filter((x) => field.options?.includes(x));
  return [...new Set(ids)].slice(0, 200);
}

function ruleNode(
  rule: FilterRule,
  fields: ReadonlyMap<string, FilterField>,
  lang: string,
): ExprNode | null {
  const field = fields.get(rule.field);
  if (!field) return null;
  const op = rule.operator as FilterOp;
  if (!operatorsOf(field.type).includes(op)) return null;
  const left = { field: field.id };
  if (op === 'empty') return { op: 'empty', arg: left };
  if (op === 'notEmpty') return { op: 'not', arg: { op: 'empty', arg: left } };
  if (op === 'hasAny' || op === 'hasAll') {
    const ids = idsOf(field, rule.value);
    return ids.length === 0 ? null : { op, left, right: ids.map((value) => ({ value })) };
  }
  const value = literalOf(field, rule.value, lang);
  return value === undefined ? null : { op, left, right: { value } };
}

function groupNode(
  group: FilterGroup,
  fields: ReadonlyMap<string, FilterField>,
  lang: string,
): ExprNode | null {
  const args: ExprNode[] = [];
  for (const r of group.rules) {
    if (typeof r === 'string') continue;
    const node = 'rules' in r ? groupNode(r, fields, lang) : ruleNode(r, fields, lang);
    if (node) args.push(node);
  }
  if (args.length === 0) return null;
  const op = group.combinator === 'or' ? 'or' : 'and';
  const node: ExprNode = args.length === 1 ? (args[0] as ExprNode) : { op, args };
  return group.not ? { op: 'not', arg: node } : node;
}

/**
 * The expression of the editor's rule tree. Rules that are not complete yet (no value, a value
 * that is not one the field can hold) are left out; `undefined` when nothing is left. An amount is
 * read by the decimal sign of `lang`, the language it was typed in.
 */
export function filterToExpr(
  group: FilterGroup,
  fields: readonly FilterField[],
  lang = 'en',
): Expr | undefined {
  const root = groupNode(group, new Map(fields.map((f) => [f.id, f])), lang);
  return root ? { v: 1, root } : undefined;
}
