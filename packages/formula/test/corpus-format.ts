// The format of the formula corpus (docs/FORMULAS.md, "The corpus"): the example and
// environment types, the loaders, the function names of design 4.3 and the operators. The
// corpus is the specification of the language; this file only reads it.
import { readdirSync, readFileSync } from 'node:fs';
import type { CheckOptions, FormulaErrorCode, FormulaIssueCode, FType } from '../src/types.ts';

/** A value as the corpus writes it (docs/FORMULAS.md, "Value encoding"). */
export type EncodedValue =
  | string
  | boolean
  | null
  | { num: string }
  | { money: string; currency: string }
  | { date: string }
  | { dateTime: string }
  | { ms: string }
  | EncodedValue[];

export type EnvField = {
  id: string;
  type: FType;
  /** `labels[0]` is the `en` label. */
  options?: { id: string; labels: string[] }[];
  /** The env a reference field points at. */
  target?: string;
  computed?: 'save' | 'read' | 'job';
  /** Condition operators of records.md section 2.1 plus `empty`; absent: not filterable. */
  filterOps?: string[];
  unusable?: true;
};

/** A variable: a type, or `{ record: "<env>" }` for a record variable (an env name, not a type id). */
export type EnvVar = FType | { record: string };

export type EnvJson = {
  typeId: string;
  fields: Record<string, EnvField>;
  reverse?: Record<string, { typeId: string; fieldId: string; env: string }>;
  vars?: Record<string, EnvVar>;
};

export type Envs = Record<string, EnvJson>;

export type ExpectedIssue = {
  code: FormulaIssueCode;
  from: number;
  to: number;
  /** `formula.slice(from, to)`. */
  span: string;
  /** Only for `unknown_name`: the first unknown segment. */
  name?: string;
};

export type Expected =
  | { type: FType; value: EncodedValue }
  | { error: FormulaErrorCode }
  | { issues: ExpectedIssue[] };

export type ExampleContext = {
  now?: string;
  today?: string;
  timeZone?: string;
  userId?: string | null;
  deadlineMs?: number;
  /** Values reached through a relation, by dotted name (`customer.region.name`). */
  via?: Record<string, EncodedValue>;
  /** Rollup values in the order the rollups first appear in the formula. */
  rollups?: EncodedValue[];
  /** A value variable's value, or a record variable's values by field name. */
  vars?: Record<string, EncodedValue | Record<string, EncodedValue>>;
};

export type Example = {
  name: string;
  formula: string;
  env: string;
  /** Values of the own record by field id; `null`: every field is empty. */
  record: Record<string, EncodedValue> | null;
  expected: Expected;
  options?: CheckOptions;
  ctx?: ExampleContext;
};

/** An erratum: `expected` replaces the example's; `rule` cites a heading of docs/FORMULAS.md. */
export type Correction = { name: string; expected: Expected; rule: string; reason: string };

/** The context every example starts from; `ctx` members replace these. */
export const DEFAULT_CONTEXT = {
  now: '2026-03-15T10:30:00.000Z',
  today: '2026-03-15',
  timeZone: 'Europe/Paris',
  userId: '0190a5e0-0000-7000-8000-00000000aaaa',
  deadlineMs: 50,
} as const;

export const CURRENCY_DIGITS: Readonly<Record<string, number>> = { EUR: 2, USD: 2, JPY: 0, KWD: 3 };

/** Digits of a currency in the corpus: the table above, else 2. */
export function currencyDigits(code: string): number {
  return Object.hasOwn(CURRENCY_DIGITS, code) ? (CURRENCY_DIGITS[code] as number) : 2;
}

/** Every function name of design 4.3, once each (`MIN` and `MAX` are numbers and rollups). */
export const FUNCTION_NAMES = [
  // logic
  'IF',
  'IFS',
  'SWITCH',
  'AND',
  'OR',
  'NOT',
  'ISBLANK',
  'IFBLANK',
  'IN',
  // text
  'CONCAT',
  'LEN',
  'LOWER',
  'UPPER',
  'TRIM',
  'LEFT',
  'RIGHT',
  'MID',
  'CONTAINS',
  'STARTSWITH',
  'ENDSWITH',
  'REPLACE',
  'PAD',
  'TEXT',
  'VALUE',
  'LABEL',
  // number
  'ROUND',
  'ROUNDUP',
  'ROUNDDOWN',
  'ABS',
  'SIGN',
  'MIN',
  'MAX',
  'FLOOR',
  'CEILING',
  'MOD',
  'POWER',
  // money
  'MONEY',
  'AMOUNT',
  'CURRENCY',
  // dates
  'DATE',
  'DATETIME',
  'YEAR',
  'MONTH',
  'DAY',
  'WEEKDAY',
  'HOUR',
  'MINUTE',
  'DAYS',
  'HOURS',
  'MINUTES',
  'ADDMONTHS',
  'STARTOFMONTH',
  'ENDOFMONTH',
  'DATEDIFF',
  // rollups (MIN and MAX above)
  'SUM',
  'COUNT',
  'AVG',
  // volatile
  'NOW',
  'TODAY',
  'CURRENT_USER',
] as const;

/** The operators of design 4.3; `unary -` is the minus sign in front of an operand. */
export const OPERATORS = [
  'OR',
  'AND',
  'NOT',
  '=',
  '<>',
  '<',
  '<=',
  '>',
  '>=',
  '&',
  '+',
  '-',
  '*',
  '/',
  'unary -',
] as const;
export type CorpusOperator = (typeof OPERATORS)[number];

const TEXT_LITERAL = /"(?:[^"]|"")*"/g;
const CALL_PATTERNS = FUNCTION_NAMES.map(
  (name) => [name, new RegExp(`(?<![A-Z0-9_])${name}\\(`)] as const,
);

/** The names of `FUNCTION_NAMES` the formula calls (a name directly followed by `(`, outside
 * text literals), in the order of `FUNCTION_NAMES`. */
export function callsOf(formula: string): string[] {
  const code = formula.replace(TEXT_LITERAL, '""');
  return CALL_PATTERNS.filter(([, pattern]) => pattern.test(code)).map(([name]) => name);
}

const TOKEN =
  /\s+|"(?:[^"]|"")*"?|[0-9]+(?:\.[0-9]+)?|[A-Za-z_][A-Za-z0-9_]*(?:\.[A-Za-z_][A-Za-z0-9_]*)*|<>|<=|>=|[\s\S]/gy;
const SYMBOL_OPERATORS = new Set(['=', '<>', '<', '<=', '>', '>=', '&', '+', '-', '*', '/']);
const WORD_OPERATORS = new Set(['AND', 'OR', 'NOT']);

/** The operators a formula uses, read from its tokens (`-` after an operand is binary, else
 * unary; `AND(`, `OR(`, `NOT(` are calls, not operators). */
export function operatorsOf(formula: string): Set<CorpusOperator> {
  const found = new Set<CorpusOperator>();
  let prev: { text: string; operand: boolean } | null = null;
  TOKEN.lastIndex = 0;
  for (let m = TOKEN.exec(formula); m !== null; m = TOKEN.exec(formula)) {
    const text = m[0];
    if (/^\s+$/.test(text)) continue;
    const next = formula[TOKEN.lastIndex];
    let operand = false;
    if (WORD_OPERATORS.has(text) && next !== '(') {
      found.add(text as CorpusOperator);
    } else if (text === '-' && (prev === null || !prev.operand)) {
      found.add('unary -');
    } else if (SYMBOL_OPERATORS.has(text)) {
      found.add(text as CorpusOperator);
    } else {
      operand = text !== '(' && text !== ',' && text !== 'WHERE' && next !== '(';
    }
    prev = { text, operand };
  }
  return found;
}

const CORPUS_DIR = new URL('./corpus/', import.meta.url);

function readJson(url: URL): unknown {
  return JSON.parse(readFileSync(url, 'utf8'));
}

/** The corpus files as written, sorted by file name, without corrections. */
export function loadCorpusFiles(): { file: string; examples: Example[] }[] {
  return readdirSync(CORPUS_DIR)
    .filter((f) => f.endsWith('.json'))
    .sort()
    .map((file) => ({ file, examples: readJson(new URL(file, CORPUS_DIR)) as Example[] }));
}

/** The errata (`corpus-corrections.json`). */
export function loadCorrections(): Correction[] {
  return readJson(new URL('./corpus-corrections.json', import.meta.url)) as Correction[];
}

/** Every example with its file name and every correction applied. Throws when a correction
 * names no example. */
export function loadCorpus(): (Example & { file: string })[] {
  const all = loadCorpusFiles().flatMap(({ file, examples }) =>
    examples.map((e) => ({ ...e, file })),
  );
  for (const c of loadCorrections()) {
    const i = all.findIndex((e) => e.name === c.name);
    const target = all[i];
    if (target === undefined) throw new Error(`corpus correction names no example: ${c.name}`);
    all[i] = { ...target, expected: c.expected };
  }
  return all;
}

/** The test environments (`envs.json`). */
export function loadEnvs(): Envs {
  return readJson(new URL('./envs.json', import.meta.url)) as Envs;
}
