// Entry `@erp/formula/print`: `printFormula` writes a tree back as formula text that parses to
// the same tree (positions aside), with the fewest parentheses the precedence of docs/FORMULAS.md
// ("Expressions and precedence") needs. No parser library: this entry never imports src/parse/.
import type { BinOp, Node } from './types.ts';

/**
 * How resolved nodes are written. Each member returns formula text: `field` a (dotted) name,
 * `variable` a variable name or `name.field`, `reverse` a reverse relation's name; `option`
 * returns the option's label, which the printer writes as a text literal.
 */
export type PrintNames = {
  field(id: string, via?: string[]): string;
  variable(name: string, fieldId?: string): string;
  option(fieldId: string, id: string): string;
  reverse(typeId: string, fieldId: string): string;
};

/** Precedence levels, weakest first (1 `OR` ... 8 unary `-`, 9 an operand). */
const BIN_LEVEL: Readonly<Record<BinOp, number>> = {
  or: 1,
  and: 2,
  '=': 4,
  '<>': 4,
  '<': 4,
  '<=': 4,
  '>': 4,
  '>=': 4,
  '&': 5,
  '+': 6,
  '-': 6,
  '*': 7,
  '/': 7,
};
const NOT_LEVEL = 3;

/** The level of a binary operator; an operator a tree names that does not exist throws (it is
 * read as an own member only, never from the prototype). */
function binLevel(op: string): number {
  if (!Object.hasOwn(BIN_LEVEL, op)) throw new Error(`printFormula: no binary operator ${op}`);
  return BIN_LEVEL[op as BinOp];
}
const MINUS_LEVEL = 8;
const OPERAND_LEVEL = 9;

function level(node: Node): number {
  if (node.k === 'bin') return binLevel(node.op);
  if (node.k === 'un') return node.op === 'not' ? NOT_LEVEL : MINUS_LEVEL;
  return OPERAND_LEVEL;
}

const textLiteral = (v: string): string => `"${v.replaceAll('"', '""')}"`;

function needNames(names: PrintNames | undefined, k: string): PrintNames {
  if (names === undefined) throw new Error(`printFormula: a resolved '${k}' node needs names`);
  return names;
}

/** Writes `node`, in parentheses when its level is below `min`. */
function wrap(node: Node, min: number, names: PrintNames | undefined): string {
  const text = print(node, names);
  return level(node) < min ? `(${text})` : text;
}

function print(node: Node, names: PrintNames | undefined): string {
  switch (node.k) {
    case 'num':
      return node.v;
    case 'text':
      return textLiteral(node.v);
    case 'bool':
      return node.v ? 'TRUE' : 'FALSE';
    case 'blank':
      return 'BLANK';
    case 'name':
      return node.path.join('.');
    case 'un':
      return node.op === 'not'
        ? `NOT ${wrap(node.a, NOT_LEVEL, names)}`
        : `-${wrap(node.a, MINUS_LEVEL, names)}`;
    case 'bin': {
      const p = binLevel(node.op);
      const op = node.op === 'or' || node.op === 'and' ? node.op.toUpperCase() : node.op;
      // Left-associative: a right operand of the same level needs parentheses.
      return `${wrap(node.l, p, names)} ${op} ${wrap(node.r, p + 1, names)}`;
    }
    case 'call': {
      const args = node.args.map((a) => print(a, names));
      if (node.where !== undefined) {
        if (args.length === 0) throw new Error('printFormula: a WHERE needs a first argument');
        args[0] = `${args[0]} WHERE ${print(node.where, names)}`;
      }
      return `${node.fn}(${args.join(', ')})`;
    }
    case 'field':
      return needNames(names, node.k).field(node.id, node.via);
    case 'var':
      return needNames(names, node.k).variable(node.name, node.fieldId);
    case 'option':
      return textLiteral(needNames(names, node.k).option(node.fieldId, node.id));
    case 'rollup': {
      const n = needNames(names, node.k);
      let arg = n.reverse(node.typeId, node.fieldId);
      if (node.measure !== undefined) arg += `.${n.field(node.measure)}`;
      if (node.where !== undefined) arg += ` WHERE ${print(node.where, names)}`;
      return `${node.fn}(${arg})`;
    }
  }
}

/**
 * The formula text of a tree. Unresolved trees need no `names`; a resolved node (`field`, `var`,
 * `option`, `rollup`) without `names` throws a plain `Error`.
 */
export function printFormula(ast: Node, names?: PrintNames): string {
  return print(ast, names);
}
