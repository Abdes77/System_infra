// Seeded generators of the KF2 measurement (docs/design/part-07.md section 9; autobuild Q7.34,
// Q7.35). No library: a small PRNG (mulberry32) drives everything, so a seed always gives the
// same formulas and rows.
//
// - `generateFormulas`: formula texts over a list of fields, type-directed (most of them check)
//   with a few mistakes, syntax damage and limit breakers mixed in; every operator and every
//   function is reached (the root production rotates through all of them).
// - `generateSubset`: boolean formulas of the `toExpr` subset (docs/FORMULAS.md "toExpr"):
//   every accepted form on every field, literals on both sides, long-digit numbers included.
// - `generateRows`: stored values (records.md section 2.2: numbers as JSON numbers, money in
//   minor units, dates and date-times as text) keyed by field name, empty values mixed in.
//
// Shared by `generated.test.ts` and `packages/records/test/formula/to-expr-sql.test.ts`, so it
// imports types only.
import type { FType } from '../src/types.ts';

export type GenOption = { id: string; labels: string[] };
/** A name a formula may use (dotted for a relation or a record variable) and its type. */
export type GenField = { name: string; type: FType; options?: GenOption[] };
/** A reverse relation (`task`) and the fields of the related type (measures, `WHERE`). */
export type GenReverse = { name: string; fields: GenField[] };
export type GenOptions = { reverses?: GenReverse[] };

/** The instant, day and user the generated values circle around (the corpus default context). */
export const GEN_NOW = '2026-03-15T10:30:00.000Z';
export const GEN_TODAY = '2026-03-15';
/** User and record ids of the generated values; the first is the current user. */
export const GEN_IDS = [
  '0190a5e0-0000-7000-8000-00000000aaaa',
  '0190a5e0-0000-7000-8000-00000000bbbb',
  '0190a5e0-0000-7000-8000-00000000cccc',
] as const;
export const GEN_USER: string = GEN_IDS[0];

// ---- PRNG ------------------------------------------------------------------------------------

/** mulberry32: 32 bits of state, good enough for test data, the same on every platform. */
export class Rng {
  private state: number;
  constructor(seed: number) {
    this.state = seed >>> 0;
  }
  /** A whole number from 0 to 2^32 - 1. */
  next(): number {
    this.state = (this.state + 0x6d2b79f5) >>> 0;
    let t = this.state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return (t ^ (t >>> 14)) >>> 0;
  }
  /** From 0 (included) to 1 (excluded). */
  float(): number {
    return this.next() / 4294967296;
  }
  /** A whole number from 0 to n - 1. */
  int(n: number): number {
    return Math.floor(this.float() * n);
  }
  pick<T>(xs: readonly T[]): T {
    if (xs.length === 0) throw new Error('Rng.pick: empty list');
    return xs[this.int(xs.length)] as T;
  }
  chance(p: number): boolean {
    return this.float() < p;
  }
  shuffle<T>(xs: readonly T[]): T[] {
    const out = [...xs];
    for (let i = out.length - 1; i > 0; i--) {
      const j = this.int(i + 1);
      [out[i], out[j]] = [out[j] as T, out[i] as T];
    }
    return out;
  }
}

// ---- Kinds -----------------------------------------------------------------------------------

export type Kind =
  | 'text'
  | 'number'
  | 'money'
  | 'boolean'
  | 'date'
  | 'dateTime'
  | 'duration'
  | 'user'
  | 'choice'
  | 'record'
  | 'list';

const KINDS: readonly Kind[] = [
  'text',
  'number',
  'money',
  'boolean',
  'date',
  'dateTime',
  'duration',
  'user',
  'choice',
  'record',
  'list',
];

/** The generation kind of a formula type. */
export function kindOf(t: FType): Kind {
  if (typeof t === 'string') return t;
  if ('choice' in t) return 'choice';
  if ('record' in t) return 'record';
  return 'list';
}

// ---- Value pools -----------------------------------------------------------------------------

/** Number literals: small, decimal, leading zeros, 16 and more significant digits, overflow. */
const NUM_LITS = [
  '0',
  '1',
  '2',
  '3',
  '7',
  '10',
  '12.5',
  '0.5',
  '0.1',
  '100',
  '007',
  '3.14159',
  '1000000',
  '10001',
  '1234567890123456',
  '12345678901234567890',
  '0.30000000000000004',
  '1000000000000000000000000000000',
];
const SMALL_INTS = ['0', '1', '2', '3', '5', '12', '-1'];
const TEXT_LITS = [
  '',
  'a',
  'Alpha',
  'alpha beta',
  'x y',
  'say "hi"',
  'Émile',
  'line\nbreak',
  '12.5',
  '-3',
  'abc',
  '2026-03-15',
  '2026-02-30',
  '2026-03-15T10:30:00Z',
  'EUR',
];
const ZONES = ['Europe/Paris', 'UTC', 'Asia/Tokyo', 'America/New_York', 'Mars/Base'];
const CURRENCIES = ['EUR', 'USD', 'JPY', 'KWD', 'eur'];
const UNITS = ['days', 'months', 'years', 'weeks'];

const ORDER_OPS = ['=', '<>', '<', '<=', '>', '>='] as const;
const EQ_OPS = ['=', '<>'] as const;
const ORDERED: readonly Kind[] = ['text', 'number', 'money', 'date', 'dateTime', 'duration'];
const EQ_ONLY: readonly Kind[] = ['boolean', 'user', 'choice', 'record'];

// ---- Trees and text --------------------------------------------------------------------------

/** A generated expression before it becomes text. */
type G =
  | { t: 'atom'; s: string }
  | { t: 'bin'; op: string; l: G; r: G }
  | { t: 'un'; op: '-' | 'NOT'; a: G }
  | { t: 'call'; fn: string; args: G[]; where?: G };

const atom = (s: string): G => ({ t: 'atom', s });
const call = (fn: string, args: G[], where?: G): G =>
  where === undefined ? { t: 'call', fn, args } : { t: 'call', fn, args, where };
const bin = (op: string, l: G, r: G): G => ({ t: 'bin', op, l, r });
const textLit = (s: string): string => `"${s.replaceAll('"', '""')}"`;

const BIN_LEVEL: Readonly<Record<string, number>> = {
  OR: 1,
  AND: 2,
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

function levelOf(g: G): number {
  if (g.t === 'bin') return BIN_LEVEL[g.op] as number;
  if (g.t === 'un') return g.op === 'NOT' ? 3 : 8;
  return 9;
}

/** Writes trees as text with random spacing and the odd redundant pair of parentheses. */
class Writer {
  constructor(private readonly rng: Rng) {}

  /** Optional white space. */
  private ws(): string {
    return this.rng.pick(['', '', ' ', ' ', ' ', '  ', '\n', '\t ']);
  }
  /** White space that must be there (around word operators). */
  private gap(): string {
    return this.rng.pick([' ', ' ', ' ', '  ', '\n', '\t']);
  }

  write(g: G, min = 0): string {
    const text = this.bare(g);
    const needed = levelOf(g) < min;
    if (needed || this.rng.chance(0.04)) return `(${this.ws()}${text}${this.ws()})`;
    return text;
  }

  private bare(g: G): string {
    switch (g.t) {
      case 'atom':
        return g.s;
      case 'un':
        return g.op === 'NOT'
          ? `NOT${this.gap()}${this.write(g.a, 3)}`
          : `-${this.ws()}${this.write(g.a, 8)}`;
      case 'bin': {
        const p = BIN_LEVEL[g.op] as number;
        const word = g.op === 'AND' || g.op === 'OR';
        const [a, b] = word ? [this.gap(), this.gap()] : [this.ws(), this.ws()];
        return `${this.write(g.l, p)}${a}${g.op}${b}${this.write(g.r, p + 1)}`;
      }
      case 'call': {
        const args = g.args.map((x) => this.write(x));
        if (g.where !== undefined && args.length > 0) {
          args[0] = `${args[0]}${this.gap()}WHERE${this.gap()}${this.write(g.where)}`;
        }
        const sep = () => `${this.ws()},${this.ws()}`;
        let out = `${g.fn}(${this.ws()}`;
        args.forEach((a, i) => {
          out += (i === 0 ? '' : sep()) + a;
        });
        return `${out}${this.ws()})`;
      }
    }
  }
}

// ---- Formula productions ---------------------------------------------------------------------

/** An argument: a kind to generate, or a fixed form. */
type Arg = Kind | ((g: FormulaGen) => G);
type Prod = { name: string; kind: Kind; make: (g: FormulaGen, depth: number) => G };

const num = (g: FormulaGen) => atom(g.rng.pick(NUM_LITS));
const small = (g: FormulaGen) => {
  const n = g.rng.pick(SMALL_INTS);
  return n.startsWith('-') ? ({ t: 'un', op: '-', a: atom(n.slice(1)) } as G) : atom(n);
};
const zone = (g: FormulaGen) => atom(textLit(g.rng.pick(ZONES)));
const currency = (g: FormulaGen) => atom(textLit(g.rng.pick(CURRENCIES)));
const unit = (g: FormulaGen) => atom(textLit(g.rng.pick(UNITS)));
const anyKind = (g: FormulaGen, depth: number) => g.sub(g.rng.pick(KINDS), depth);

function fnProd(name: string, kind: Kind, args: Arg[], tag = ''): Prod {
  return {
    name: `fn:${name}${tag}`,
    kind,
    make: (g, d) =>
      call(
        name,
        args.map((a) => (typeof a === 'string' ? g.sub(a, d - 1) : a(g))),
      ),
  };
}
function binProd(op: string, kind: Kind, l: Kind, r: Kind): Prod {
  return {
    name: `op:${op}:${l}:${r}`,
    kind,
    make: (g, d) => bin(op, g.sub(l, d - 1), g.sub(r, d - 1)),
  };
}
function variadic(name: string, kind: Kind, arg: Kind, min: number, max: number): Prod {
  return {
    name: `fn:${name}:${arg}`,
    kind,
    make: (g, d) => {
      const n = min + g.rng.int(max - min + 1);
      return call(
        name,
        Array.from({ length: n }, () => g.sub(arg, d - 1)),
      );
    },
  };
}

/** `IF`, `IFS`, `SWITCH`, `IFBLANK` for one result kind. */
function branchProds(kind: Kind): Prod[] {
  return [
    {
      name: `fn:IF:${kind}`,
      kind,
      make: (g, d) => {
        const args = [g.sub('boolean', d - 1), g.sub(kind, d - 1)];
        if (g.rng.chance(0.8)) args.push(g.sub(kind, d - 1));
        return call('IF', args);
      },
    },
    {
      name: `fn:IFS:${kind}`,
      kind,
      make: (g, d) => {
        const args: G[] = [];
        const pairs = 1 + g.rng.int(3);
        for (let i = 0; i < pairs; i++) args.push(g.sub('boolean', d - 1), g.sub(kind, d - 1));
        if (g.rng.chance(0.5)) args.push(g.sub(kind, d - 1));
        return call('IFS', args);
      },
    },
    {
      name: `fn:SWITCH:${kind}`,
      kind,
      make: (g, d) => {
        const subject = g.rng.pick<Kind>(['text', 'number', 'choice']);
        const args: G[] = [g.sub(subject, d - 1)];
        const pairs = 1 + g.rng.int(3);
        for (let i = 0; i < pairs; i++) {
          args.push(g.caseOf(subject, args[0] as G), g.sub(kind, d - 1));
        }
        if (g.rng.chance(0.6)) args.push(g.sub(kind, d - 1));
        return call('SWITCH', args);
      },
    },
    fnProd('IFBLANK', kind, [kind, kind], `:${kind}`),
  ];
}

/** Rollups over a reverse relation: `COUNT(task WHERE ...)`, `SUM(task.hours)`. */
const ROLLUPS: Prod[] = [
  {
    name: 'fn:COUNT',
    kind: 'number',
    make: (g) => g.rollup('COUNT', null),
  },
  { name: 'fn:SUM:rollup', kind: 'number', make: (g) => g.rollup('SUM', ['number', 'money']) },
  { name: 'fn:AVG:rollup', kind: 'number', make: (g) => g.rollup('AVG', ['number', 'money']) },
  {
    name: 'fn:MIN:rollup',
    kind: 'number',
    make: (g) => g.rollup('MIN', ['number', 'money', 'date']),
  },
  {
    name: 'fn:MAX:rollup',
    kind: 'number',
    make: (g) => g.rollup('MAX', ['number', 'money', 'date']),
  },
];

const PRODS: readonly Prod[] = [
  // boolean
  binProd('OR', 'boolean', 'boolean', 'boolean'),
  binProd('AND', 'boolean', 'boolean', 'boolean'),
  {
    name: 'op:NOT',
    kind: 'boolean',
    make: (g, d) => ({ t: 'un', op: 'NOT', a: g.sub('boolean', d - 1) }),
  },
  ...ORDER_OPS.map(
    (op): Prod => ({
      name: `op:${op}`,
      kind: 'boolean',
      make: (g, d) => {
        const k = g.rng.pick(op === '=' || op === '<>' ? [...ORDERED, ...EQ_ONLY] : ORDERED);
        return bin(op, g.sub(k, d - 1), g.sub(k, d - 1));
      },
    }),
  ),
  {
    name: 'op:=:option',
    kind: 'boolean',
    make: (g, d) => {
      const f = g.fieldOf('choice');
      const field = f === undefined ? g.sub('choice', d - 1) : atom(f.name);
      const opt = g.optionText(f);
      return g.rng.chance(0.5)
        ? bin(g.rng.pick(EQ_OPS), field, opt)
        : bin(g.rng.pick(EQ_OPS), opt, field);
    },
  },
  variadic('AND', 'boolean', 'boolean', 1, 3),
  variadic('OR', 'boolean', 'boolean', 1, 3),
  fnProd('NOT', 'boolean', ['boolean']),
  { name: 'fn:ISBLANK', kind: 'boolean', make: (g, d) => call('ISBLANK', [anyKind(g, d - 1)]) },
  {
    name: 'fn:IN',
    kind: 'boolean',
    make: (g, d) => {
      const k = g.rng.pick<Kind>(['text', 'number', 'choice', 'list']);
      const first = g.sub(k, d - 1);
      const subject: Kind = k === 'list' ? 'choice' : k;
      const n = 1 + g.rng.int(3);
      const rest = Array.from({ length: n }, () => g.caseOf(subject, first));
      return call('IN', [first, ...rest]);
    },
  },
  fnProd('CONTAINS', 'boolean', ['text', 'text']),
  fnProd('STARTSWITH', 'boolean', ['text', 'text']),
  fnProd('ENDSWITH', 'boolean', ['text', 'text']),
  // text
  {
    name: 'op:&',
    kind: 'text',
    make: (g, d) => bin('&', anyKind(g, d - 1), anyKind(g, d - 1)),
  },
  {
    name: 'fn:CONCAT',
    kind: 'text',
    make: (g, d) =>
      call(
        'CONCAT',
        Array.from({ length: 1 + g.rng.int(3) }, () => anyKind(g, d - 1)),
      ),
  },
  fnProd('LOWER', 'text', ['text']),
  fnProd('UPPER', 'text', ['text']),
  fnProd('TRIM', 'text', ['text']),
  fnProd('LEFT', 'text', ['text', small]),
  fnProd('RIGHT', 'text', ['text', 'number']),
  fnProd('MID', 'text', ['text', small, small]),
  fnProd('REPLACE', 'text', ['text', 'text', 'text']),
  {
    name: 'fn:PAD',
    kind: 'text',
    make: (g, d) => {
      const args = [anyKind(g, d - 1), g.rng.chance(0.7) ? small(g) : g.sub('number', d - 1)];
      if (g.rng.chance(0.5)) args.push(g.sub('text', d - 1));
      return call('PAD', args);
    },
  },
  {
    name: 'fn:TEXT',
    kind: 'text',
    make: (g, d) => {
      const args = [anyKind(g, d - 1)];
      if (g.rng.chance(0.4)) args.push(small(g));
      return call('TEXT', args);
    },
  },
  fnProd('LABEL', 'text', ['choice']),
  fnProd('CURRENCY', 'text', ['money']),
  // number
  binProd('+', 'number', 'number', 'number'),
  binProd('-', 'number', 'number', 'number'),
  binProd('*', 'number', 'number', 'number'),
  binProd('/', 'number', 'number', 'number'),
  binProd('/', 'number', 'money', 'money'),
  {
    name: 'op:unary-',
    kind: 'number',
    make: (g, d) => ({ t: 'un', op: '-', a: g.sub('number', d - 1) }),
  },
  fnProd('LEN', 'number', ['text']),
  fnProd('VALUE', 'number', ['text']),
  fnProd('ROUND', 'number', ['number']),
  fnProd('ROUND', 'number', ['number', small], ':digits'),
  fnProd('ROUNDUP', 'number', ['number', small]),
  fnProd('ROUNDDOWN', 'number', ['number']),
  fnProd('ABS', 'number', ['number']),
  fnProd('SIGN', 'number', ['number']),
  variadic('MIN', 'number', 'number', 1, 3),
  variadic('MAX', 'number', 'number', 1, 3),
  fnProd('FLOOR', 'number', ['number']),
  fnProd('CEILING', 'number', ['number', num]),
  fnProd('MOD', 'number', ['number', 'number']),
  fnProd('POWER', 'number', ['number', small]),
  variadic('SUM', 'number', 'number', 1, 3),
  variadic('AVG', 'number', 'number', 1, 3),
  fnProd('AMOUNT', 'number', ['money']),
  fnProd('YEAR', 'number', ['date']),
  fnProd('MONTH', 'number', ['dateTime', zone]),
  fnProd('DAY', 'number', ['date']),
  fnProd('WEEKDAY', 'number', ['dateTime']),
  fnProd('HOUR', 'number', ['dateTime']),
  fnProd('MINUTE', 'number', ['dateTime', zone]),
  fnProd('DAYS', 'number', ['duration'], ':of'),
  fnProd('HOURS', 'number', ['duration'], ':of'),
  fnProd('MINUTES', 'number', ['duration'], ':of'),
  fnProd('DATEDIFF', 'number', ['date', 'date', unit]),
  fnProd('DATEDIFF', 'number', ['dateTime', 'dateTime', unit], ':time'),
  ...ROLLUPS,
  // money
  binProd('+', 'money', 'money', 'money'),
  binProd('-', 'money', 'money', 'money'),
  binProd('*', 'money', 'money', 'number'),
  binProd('*', 'money', 'number', 'money'),
  binProd('/', 'money', 'money', 'number'),
  {
    name: 'op:unary-:money',
    kind: 'money',
    make: (g, d) => ({ t: 'un', op: '-', a: g.sub('money', d - 1) }),
  },
  fnProd('MONEY', 'money', ['number', currency]),
  fnProd('ROUND', 'money', ['money'], ':money'),
  fnProd('ABS', 'money', ['money'], ':money'),
  variadic('MIN', 'money', 'money', 1, 3),
  variadic('SUM', 'money', 'money', 1, 3),
  // date
  fnProd('TODAY', 'date', []),
  fnProd('DATE', 'date', [small, small, small], ':ymd'),
  fnProd('DATE', 'date', ['text'], ':text'),
  fnProd('DATE', 'date', ['dateTime', zone], ':zone'),
  fnProd('ADDMONTHS', 'date', ['date', small]),
  fnProd('STARTOFMONTH', 'date', ['date']),
  fnProd('ENDOFMONTH', 'date', ['date']),
  binProd('+', 'date', 'date', 'duration'),
  binProd('-', 'date', 'date', 'duration'),
  // dateTime
  fnProd('NOW', 'dateTime', []),
  fnProd('DATETIME', 'dateTime', ['date', small, small, zone]),
  fnProd('DATETIME', 'dateTime', ['text'], ':text'),
  fnProd('ADDMONTHS', 'dateTime', ['dateTime', 'number'], ':time'),
  binProd('+', 'dateTime', 'dateTime', 'duration'),
  binProd('-', 'dateTime', 'dateTime', 'duration'),
  // duration
  binProd('-', 'duration', 'date', 'date'),
  binProd('-', 'duration', 'dateTime', 'dateTime'),
  binProd('+', 'duration', 'duration', 'duration'),
  binProd('*', 'duration', 'duration', 'number'),
  binProd('/', 'duration', 'duration', 'number'),
  fnProd('DAYS', 'duration', ['number']),
  fnProd('HOURS', 'duration', ['number']),
  fnProd('MINUTES', 'duration', ['number']),
  // user
  fnProd('CURRENT_USER', 'user', []),
  // branches of every kind
  ...KINDS.flatMap(branchProds),
];

const PRODS_BY_KIND = new Map<Kind, Prod[]>();
for (const p of PRODS) {
  const list = PRODS_BY_KIND.get(p.kind) ?? [];
  list.push(p);
  PRODS_BY_KIND.set(p.kind, list);
}

/** The names of the productions (`op:+:number:number`, `fn:ROUND`), for coverage reports. */
export const PRODUCTION_NAMES: readonly string[] = PRODS.map((p) => p.name);

const PINNED_KINDS: readonly Kind[] = ['choice', 'record', 'list'];

class FormulaGen {
  private readonly byKind = new Map<Kind, GenField[]>();

  constructor(
    readonly rng: Rng,
    private readonly fields: readonly GenField[],
    private readonly reverses: readonly GenReverse[],
  ) {
    for (const f of fields) {
      const k = kindOf(f.type);
      const list = this.byKind.get(k) ?? [];
      list.push(f);
      this.byKind.set(k, list);
    }
  }

  /** Choices of two fields, records of two types and lists never meet: one formula uses one
   * field of each of these kinds (chosen by `pin`). */
  private readonly pinned = new Map<Kind, GenField>();

  pin(): void {
    for (const k of PINNED_KINDS) {
      const list = this.byKind.get(k);
      if (list === undefined) this.pinned.delete(k);
      else this.pinned.set(k, this.rng.pick(list));
    }
  }

  fieldOf(kind: Kind): GenField | undefined {
    const pinned = this.pinned.get(kind);
    if (pinned !== undefined) return pinned;
    const list = this.byKind.get(kind);
    return list === undefined ? undefined : this.rng.pick(list);
  }

  /** A sub-expression of `kind`; now and then of another kind (a type mistake). */
  sub(kind: Kind, depth: number): G {
    const k = this.rng.chance(0.01) ? this.rng.pick(KINDS) : kind;
    return this.expr(k, depth);
  }

  expr(kind: Kind, depth: number): G {
    if (depth <= 0 || this.rng.chance(0.3)) return this.leaf(kind);
    const prods = PRODS_BY_KIND.get(kind);
    if (prods === undefined) return this.leaf(kind);
    return this.rng.pick(prods).make(this, depth);
  }

  /** The text of an option of `f` (an id or a label), now and then one that does not exist. */
  optionText(f: GenField | undefined): G {
    const opts = f?.options ?? [];
    if (opts.length === 0 || this.rng.chance(0.03)) return atom(textLit('nope'));
    const o = this.rng.pick(opts);
    const texts = [o.id, ...o.labels];
    return atom(textLit(this.rng.pick(texts)));
  }

  /** A case or candidate compared with `subject` (`SWITCH`, `IN`). */
  caseOf(kind: Kind, subject: G): G {
    if (kind === 'choice') {
      const named =
        subject.t === 'atom' ? this.fields.find((f) => f.name === subject.s) : undefined;
      return this.optionText(named ?? this.fieldOf('choice'));
    }
    if (kind === 'number') return num(this);
    return atom(textLit(this.rng.pick(TEXT_LITS)));
  }

  leaf(kind: Kind): G {
    const r = this.rng;
    if (r.chance(0.03)) return atom('BLANK');
    if (r.chance(0.004)) return atom('no_such_name');
    if (r.chance(0.003)) return call('NO_SUCH_FUNCTION', [num(this)]);
    const f = this.fieldOf(kind);
    const useField = f !== undefined && r.chance(0.6);
    if (useField) return atom(f.name);
    switch (kind) {
      case 'text':
        return atom(textLit(r.pick(TEXT_LITS)));
      case 'number':
        return num(this);
      case 'boolean':
        return atom(r.pick(['TRUE', 'FALSE']));
      case 'money':
        return call('MONEY', [num(this), currency(this)]);
      case 'date':
        return r.chance(0.5) ? call('TODAY', []) : call('DATE', [atom(textLit(r.pick(TEXT_LITS)))]);
      case 'dateTime':
        return call('NOW', []);
      case 'duration':
        return call(r.pick(['DAYS', 'HOURS', 'MINUTES']), [num(this)]);
      case 'user':
        return call('CURRENT_USER', []);
      default:
        return f === undefined ? atom('BLANK') : atom(f.name);
    }
  }

  /** A rollup over a reverse relation; `measures` null for `COUNT`. */
  rollup(fn: string, measures: Kind[] | null): G {
    if (this.reverses.length === 0) return call(fn, [num(this)]);
    const rev = this.rng.pick(this.reverses);
    let arg = rev.name;
    if (measures !== null) {
      const fits = rev.fields.filter((f) => measures.includes(kindOf(f.type)));
      const m = fits.length > 0 ? this.rng.pick(fits) : this.rng.pick(rev.fields);
      arg = `${rev.name}.${m.name}`;
    }
    if (this.rng.chance(0.4)) {
      const inner = new FormulaGen(this.rng, rev.fields, []);
      inner.pin();
      return call(fn, [atom(arg)], inner.expr('boolean', 2));
    }
    return call(fn, [atom(arg)]);
  }
}

/** Damages a text: cuts it, or puts a character that starts no token into it. */
function damage(rng: Rng, text: string): string {
  const at = rng.int(text.length + 1);
  switch (rng.int(3)) {
    case 0:
      return text.slice(0, at);
    case 1:
      return `${text.slice(0, at)}${rng.pick(['!', '@', '^', ';', '{', ',', ')', '('])}${text.slice(at)}`;
    default:
      return `${text.slice(0, at)}${text.slice(at + 1)}`;
  }
}

/** A formula that breaks a limit: too long, too many nodes, too deep, or many steps. */
function limitBreaker(rng: Rng, fields: readonly GenField[]): string {
  const name = fields.find((f) => kindOf(f.type) === 'number')?.name ?? '1';
  switch (rng.int(5)) {
    case 0:
      return `"${'x'.repeat(4000)}"`;
    case 1:
      return Array.from({ length: 260 }, () => name).join(' + ');
    case 2:
      return `${'('.repeat(40)}1${')'.repeat(40)}`;
    case 3:
      return `LEN(PAD("ab", 10001))`;
    default:
      return `${'-'.repeat(35)}1`;
  }
}

/**
 * `count` formula texts over `fields` (and the reverse relations of `opts`). Formula `i` has the
 * production `i mod n` at its root, so every operator and function occurs once `count` passes
 * the number of productions.
 */
export function generateFormulas(
  seed: number,
  count: number,
  fields: readonly GenField[],
  opts: GenOptions = {},
): string[] {
  const rng = new Rng(seed);
  const gen = new FormulaGen(rng, fields, opts.reverses ?? []);
  const writer = new Writer(rng);
  const out: string[] = [];
  for (let i = 0; i < count; i++) {
    if (rng.chance(0.01)) {
      out.push(limitBreaker(rng, fields));
      continue;
    }
    const prod = PRODS[i % PRODS.length] as Prod;
    gen.pin();
    let text = writer.write(prod.make(gen, 2 + rng.int(3)));
    if (rng.chance(0.3)) text = `${rng.pick([' ', '\n', ''])}${text}${rng.pick([' ', '\t', ''])}`;
    if (rng.chance(0.03)) text = damage(rng, text);
    out.push(text);
  }
  return out;
}

// ---- The toExpr subset -----------------------------------------------------------------------

/** Number literals of the subset: equal to stored values, negative. */
const SUBSET_NUMS = [
  '0',
  '1',
  '-1',
  '2.5',
  '10',
  '100',
  '-5',
  '0.1',
  '7',
  '007',
  '3.14159',
  '0.0000001',
  '1000000000000000000000',
];
/** Number literals with 16 and more significant digits: some survive as a JSON number, some do
 * not (`toExpr` refuses those). */
const SUBSET_LONG_NUMS = [
  '0.30000000000000004',
  '1234567890123456',
  '-1234567890123456',
  '12345678901234567',
  '1234567890.123456',
  '0.1234567890123456',
  '9007199254740992',
  '9007199254740993',
  '0.12345678901234567890',
];
/** Text literals of comparisons: equal to stored values, other case, quotes, the empty text. */
const SUBSET_TEXTS = [
  'alpha',
  'Alpha',
  'ALPHA beta',
  'beta',
  '50% off',
  'a_b',
  'Émile',
  'émile',
  ' spaced ',
  'say "hi"',
  'line\nbreak',
  '',
  'zz',
  'İstanbul',
  'ΟΔΟΣ',
];
/** Parts of `CONTAINS` and `STARTSWITH`: case, LIKE characters, accents, the empty part. */
const SUBSET_PARTS = [
  'al',
  'AL',
  'beta',
  '%',
  '_',
  'é',
  'É',
  '',
  ' ',
  'zz',
  '"',
  'mile',
  'line\n',
  'İs',
  'i̇s',
  'ΟΣ',
  'ος',
];

/** The forms of the subset for a field of one kind (docs/FORMULAS.md "toExpr"). */
const SUBSET_FORMS: Readonly<Record<Kind, readonly string[]>> = {
  text: ['=', '<>', '=:swap', '<>:swap', 'in', 'contains', 'startsWith', 'empty'],
  number: [...ORDER_OPS, ...ORDER_OPS.map((o) => `${o}:swap`), 'in', 'empty'],
  date: [...ORDER_OPS, ...ORDER_OPS.map((o) => `${o}:swap`), 'empty'],
  dateTime: [...ORDER_OPS, ...ORDER_OPS.map((o) => `${o}:swap`), 'empty'],
  boolean: ['bare', '=', '<>', '=:swap', '<>:swap', 'not', 'empty'],
  choice: ['=', '<>', '=:swap', '<>:swap', 'in', 'empty'],
  user: ['=', '<>', '=:swap', '<>:swap', 'empty'],
  record: ['empty'],
  money: ['empty'],
  list: ['empty'],
  duration: [],
};

type Pair = { field: GenField; form: string };

class SubsetGen {
  /** Every (kind, form) pair once, with the fields of that kind, visited in a shuffled cycle. */
  private readonly cycle: { fields: GenField[]; form: string }[];
  private next = 0;

  constructor(
    private readonly rng: Rng,
    fields: readonly GenField[],
  ) {
    const byKind = new Map<Kind, GenField[]>();
    for (const f of fields) byKind.set(kindOf(f.type), [...(byKind.get(kindOf(f.type)) ?? []), f]);
    const cycle = [...byKind].flatMap(([kind, list]) =>
      SUBSET_FORMS[kind].map((form) => ({ fields: list, form })),
    );
    this.cycle = rng.shuffle(cycle);
  }

  /** The next (kind, form) of the cycle on a random field of that kind: every form meets every
   * kind once per pass, whatever the formulas around it. */
  private nextPair(): Pair | undefined {
    const entry = this.cycle[this.next++ % Math.max(this.cycle.length, 1)];
    return entry === undefined
      ? undefined
      : { field: this.rng.pick(entry.fields), form: entry.form };
  }

  /** The value side of a comparison with a field of `kind`. */
  private value(field: GenField): G {
    const r = this.rng;
    switch (kindOf(field.type)) {
      case 'text':
        return atom(textLit(r.pick(SUBSET_TEXTS)));
      case 'number': {
        const n = r.pick(r.chance(0.15) ? SUBSET_LONG_NUMS : SUBSET_NUMS);
        return n.startsWith('-') ? { t: 'un', op: '-', a: atom(n.slice(1)) } : atom(n);
      }
      case 'date':
        return call('TODAY', []);
      case 'dateTime':
        return call('NOW', []);
      case 'boolean':
        return atom(r.pick(['TRUE', 'FALSE']));
      case 'user':
        return call('CURRENT_USER', []);
      case 'choice': {
        const opts = field.options ?? [];
        if (opts.length === 0) return atom(textLit(''));
        const o = r.pick(opts);
        return atom(textLit(r.pick([o.id, ...o.labels])));
      }
      default:
        return atom('BLANK');
    }
  }

  /** One comparison, test or bare field. */
  atom(): G {
    const pair = this.nextPair();
    if (pair === undefined) return atom('TRUE');
    const { field, form } = pair;
    const f = atom(field.name);
    switch (form) {
      case 'bare':
        return f;
      case 'not':
        return { t: 'un', op: 'NOT', a: f };
      case 'empty':
        return call('ISBLANK', [f]);
      case 'in': {
        const n = 1 + this.rng.int(3);
        return call('IN', [f, ...Array.from({ length: n }, () => this.value(field))]);
      }
      case 'contains':
      case 'startsWith':
        return call(form === 'contains' ? 'CONTAINS' : 'STARTSWITH', [
          f,
          atom(textLit(this.rng.pick(SUBSET_PARTS))),
        ]);
      default: {
        const [op, swap] = form.split(':') as [string, string | undefined];
        return swap === undefined ? bin(op, f, this.value(field)) : bin(op, this.value(field), f);
      }
    }
  }

  /** A boolean of up to `depth` levels of `AND`, `OR`, `NOT` (operators and calls). */
  cond(depth: number, top = true): G {
    const r = this.rng;
    if (depth <= 0 || r.chance(top ? 0.1 : 0.3)) return this.atom();
    const sub = () => this.cond(depth - 1, false);
    switch (r.int(6)) {
      case 0:
        return bin('AND', sub(), sub());
      case 1:
        return bin('OR', sub(), sub());
      case 2:
        return { t: 'un', op: 'NOT', a: sub() };
      case 3:
        return call('NOT', [sub()]);
      case 4:
        return call('AND', Array.from({ length: 1 + r.int(3) }, sub));
      default:
        return call('OR', Array.from({ length: 1 + r.int(3) }, sub));
    }
  }
}

/**
 * `count` boolean formulas of the `toExpr` subset over `fields`: the forms of `SUBSET_FORMS`
 * on every kind of field in a shuffled cycle, each on a random field of its kind.
 */
export function generateSubset(seed: number, count: number, fields: readonly GenField[]): string[] {
  const rng = new Rng(seed);
  const gen = new SubsetGen(rng, fields);
  const writer = new Writer(rng);
  return Array.from({ length: count }, () => writer.write(gen.cond(3)));
}

/** The forms `generateSubset` writes for a field of `kind` (`=`, `<:swap`, `in`, `empty`...). */
export function subsetForms(kind: Kind): readonly string[] {
  return SUBSET_FORMS[kind];
}

// ---- Rows ------------------------------------------------------------------------------------

const ROW_NUMBERS = [
  0, 1, -1, 2.5, 10, 100, -5, 0.1, 7, 3.25, 0.30000000000000004, 1234567890123456,
  -1234567890123456, 1234567890.123456, 0.1234567890123456, 9007199254740992, 1e21, 1e-7,
];
const ROW_TEXTS = [
  'alpha',
  'Alpha',
  'ALPHA beta',
  'beta',
  '50% off',
  'a_b',
  'Émile',
  'ÉMILE',
  ' spaced ',
  'say "hi"',
  'line\nbreak',
  'x',
  'İstanbul',
  'ΟΔΟΣ',
];
const ROW_DATES = ['2026-03-14', '2026-03-15', '2026-03-16', '2025-12-31', '2027-01-01'];
const ROW_DATE_TIMES = [
  GEN_NOW,
  '2026-03-15T10:29:59.999Z',
  '2026-03-15T10:30:00.001Z',
  '2026-03-14T23:00:00.000Z',
  '2026-03-16T00:00:00.000Z',
  '2025-01-01T00:00:00.000Z',
];
const ROW_AMOUNTS = [0, 1, 150, -250, 1050, 99999];
const ROW_CURRENCIES = ['EUR', 'USD', 'JPY'];

/** A stored value of a field (records.md section 2.2), or `undefined` for none. */
function storedValue(rng: Rng, field: GenField): unknown {
  const t = field.type;
  switch (kindOf(t)) {
    case 'text':
      return rng.pick(ROW_TEXTS);
    case 'number':
      return rng.pick(ROW_NUMBERS);
    case 'money':
      return { amount: rng.pick(ROW_AMOUNTS), currency: rng.pick(ROW_CURRENCIES) };
    case 'boolean':
      return rng.chance(0.5);
    case 'date':
      return rng.pick(ROW_DATES);
    case 'dateTime':
      return rng.pick(ROW_DATE_TIMES);
    case 'user':
    case 'record':
      return rng.pick(GEN_IDS);
    case 'choice': {
      const opts = field.options ?? [];
      return opts.length === 0 ? undefined : rng.pick(opts).id;
    }
    case 'list': {
      const inner = (t as { list: FType }).list;
      const pool =
        typeof inner === 'object' && 'choice' in inner
          ? (field.options ?? []).map((o) => o.id)
          : [...GEN_IDS];
      const picked = rng.shuffle(pool).slice(0, 1 + rng.int(Math.max(pool.length, 1)));
      return picked.length === 0 ? undefined : picked;
    }
    default:
      return undefined;
  }
}

/**
 * `count` rows of stored values keyed by field name; about a quarter of the values are absent
 * (empty). Durations have no stored form and stay absent.
 */
export function generateRows(
  seed: number,
  count: number,
  fields: readonly GenField[],
): Record<string, unknown>[] {
  const rng = new Rng(seed);
  return Array.from({ length: count }, () => {
    const row: Record<string, unknown> = {};
    for (const f of fields) {
      if (rng.chance(0.25)) continue;
      const v = storedValue(rng, f);
      if (v !== undefined)
        Object.defineProperty(row, f.name, { value: v, enumerable: true, writable: true });
    }
    return row;
  });
}
