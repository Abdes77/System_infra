// The expression editor's two-way conversion: the rule tree of `react-querybuilder` to an
// expression of `@erp/records/expr` and back. Pure. An expression the editor cannot show (a
// page variable, a field compared with a field) is `null` from `exprToQuery`; the editor then
// offers the expression as JSON instead of changing it.
import { majorToMinor, minorToMajor } from '@erp/blocks';
import { type Expr, type ExprNode, type Literal, parseExpr } from '@erp/records/expr';
import { FIELD_TYPES, type FieldTypeKey } from '@erp/records/model';

/** What the editor needs of a field. */
export interface RuleField {
  id: string;
  type: FieldTypeKey;
  /**
   * `choice` and `multiChoice`: the option ids. `money`: the workspace's base currency alone,
   * where the caller knows it (the condition editor hands on only this member).
   */
  options?: readonly string[];
}

export interface Rule {
  field: string;
  operator: string;
  value?: unknown;
}
export interface Group {
  combinator: string;
  not?: boolean;
  rules: Array<Rule | Group>;
}

export type RuleOp =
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

export function operatorsOf(type: FieldTypeKey): RuleOp[] {
  // A type this build does not know has no flags: whether it is empty can be asked of every field.
  const known = Object.hasOwn(FIELD_TYPES, type) ? FIELD_TYPES[type].ops : [];
  const ops = known.filter((op) => op !== 'in') as RuleOp[];
  return [...ops, 'empty', 'notEmpty'];
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const DATE = /^\d{4}-\d{2}-\d{2}$/;
const MONEY = /^\s*(-?\d+(?:[.,]\d+)?)\s*([A-Za-z]{3})?\s*$/;

/** The stored value that the editor's raw input stands for; `undefined` while incomplete. */
export function literalOf(field: RuleField, raw: unknown, lang = 'en'): Literal | undefined {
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
      // Never a guessed currency: without one typed or known, the line is not finished.
      const currency = (m?.[2] ?? field.options?.[0])?.toUpperCase();
      if (!m || !currency) return undefined;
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

/** The raw input that shows a stored value in the editor. */
export function rawOf(field: RuleField, value: Literal, lang = 'en'): unknown {
  if (typeof value === 'object')
    return `${minorToMajor(value.amount, value.currency, lang)} ${value.currency}`;
  if (field.type === 'dateTime' && typeof value === 'string') return value.slice(0, 16);
  return value;
}

/** The field types whose value is a list of record or file ids (no options to choose from). */
const ID_LISTS: ReadonlySet<FieldTypeKey> = new Set(['multiReference', 'attachment']);

/**
 * The entries of a `hasAny`/`hasAll` rule: option ids of a `multiChoice` field, lower-case UUIDs
 * of a `multiReference` or `attachment` field; no duplicates, at most 200.
 */
export function idsOf(field: RuleField, raw: unknown): string[] {
  const list = Array.isArray(raw) ? raw : typeof raw === 'string' ? raw.split(',') : [];
  const trimmed = list.map((x) => String(x).trim());
  const ids = ID_LISTS.has(field.type)
    ? trimmed.map((x) => x.toLowerCase()).filter((x) => UUID.test(x))
    : trimmed.filter((x) => field.options?.includes(x));
  return [...new Set(ids)].slice(0, 200);
}

function ruleNode(
  rule: Rule,
  fields: ReadonlyMap<string, RuleField>,
  lang: string,
): ExprNode | null {
  const field = fields.get(rule.field);
  if (!field) return null;
  const op = rule.operator as RuleOp;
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
  group: Group,
  fields: ReadonlyMap<string, RuleField>,
  lang: string,
): ExprNode | null {
  const args: ExprNode[] = [];
  for (const r of group.rules) {
    const node = 'rules' in r ? groupNode(r, fields, lang) : ruleNode(r, fields, lang);
    if (node) args.push(node);
  }
  if (args.length === 0) return null;
  const node: ExprNode =
    args.length === 1
      ? (args[0] as ExprNode)
      : { op: group.combinator === 'or' ? 'or' : 'and', args };
  return group.not ? { op: 'not', arg: node } : node;
}

/**
 * The expression of the rule tree; incomplete rules are left out; `undefined` when nothing is left.
 * An amount is read, and by `exprToQuery` written, with the decimal sign of `lang`.
 */
export function queryToExpr(
  group: Group,
  fields: readonly RuleField[],
  lang = 'en',
): Expr | undefined {
  const root = groupNode(group, new Map(fields.map((f) => [f.id, f])), lang);
  return root ? { v: 1, root } : undefined;
}

const COMPARE = new Set(['eq', 'ne', 'lt', 'lte', 'gt', 'gte', 'contains', 'startsWith']);

function nodeToRules(
  node: ExprNode,
  fields: ReadonlyMap<string, RuleField>,
  lang: string,
): Rule | Group | null {
  switch (node.op) {
    case 'and':
    case 'or': {
      const rules: Array<Rule | Group> = [];
      for (const a of node.args) {
        const r = nodeToRules(a, fields, lang);
        if (!r) return null;
        rules.push(r);
      }
      return { combinator: node.op, rules };
    }
    case 'not': {
      if (node.arg.op === 'empty' && 'field' in node.arg.arg) {
        const field = fields.get(node.arg.arg.field);
        return field ? { field: field.id, operator: 'notEmpty', value: '' } : null;
      }
      const inner = nodeToRules(node.arg, fields, lang);
      return inner ? { combinator: 'and', not: true, rules: [inner] } : null;
    }
    case 'empty': {
      if (!('field' in node.arg)) return null;
      const field = fields.get(node.arg.field);
      return field ? { field: field.id, operator: 'empty', value: '' } : null;
    }
    default: {
      if (!('field' in node.left)) return null;
      const field = fields.get(node.left.field);
      if (!field) return null;
      if (node.op === 'hasAny' || node.op === 'hasAll') {
        const ids: string[] = [];
        for (const r of node.right) {
          if (!('value' in r) || typeof r.value !== 'string') return null;
          ids.push(r.value);
        }
        return { field: field.id, operator: node.op, value: ids.join(',') };
      }
      if (node.op === 'in' || !COMPARE.has(node.op)) return null;
      if (!('value' in node.right)) return null;
      return { field: field.id, operator: node.op, value: rawOf(field, node.right.value, lang) };
    }
  }
}

/** The rule tree that shows `expr`; `null` when the editor cannot show it faithfully. */
export function exprToQuery(
  expr: Expr | undefined,
  fields: readonly RuleField[],
  lang = 'en',
): Group | null {
  if (!expr) return { combinator: 'and', rules: [] };
  const map = new Map(fields.map((f) => [f.id, f]));
  const root = nodeToRules(expr.root, map, lang);
  if (!root) return null;
  const group: Group = 'rules' in root ? root : { combinator: 'and', rules: [root] };
  // A faithful view converts back to the same expression.
  const back = queryToExpr(group, fields, lang);
  return back && JSON.stringify(back) === JSON.stringify(expr) ? group : null;
}

/** An expression of JSON text, or an error message of `parseExpr`. */
export function parseExprText(text: string): { expr: Expr } | { error: string } {
  try {
    return { expr: parseExpr(JSON.parse(text)) as Expr };
  } catch (e) {
    return { error: e instanceof Error ? e.message : String(e) };
  }
}
