// Hostile names through the record adapter (T07BS16; docs/design/part-07.md section 5, T07D cases
// 7 and 8): a `SchemaView` whose field keys, field ids and type keys are `constructor`,
// `__proto__`, `prototype`, `toString`, `hasOwnProperty`, through `formulaEnv`, `rowContext` and
// `planFormula`. Each name is a field, a variable, an option or a reverse relation exactly when
// the schema says so, never a member of a prototype; no prototype or global gains a member.
// Inputs that call eval live in packages/formula/test/fixtures/hostile.json (the no-eval
// check scans .ts files, strings included).
import type { EvalContext, FValue, Plan } from '@erp/formula';
import { dec, evaluatePlan } from '@erp/formula/eval';
import { describe, expect, it } from 'vitest';
import type { FieldDef, RecordRow, RecordTypeDef, SchemaView } from '../../src/contract.ts';
import { type FormulaBase, formulaEnv, rowContext } from '../../src/formula/index.ts';
import { type FormulaPurpose, planFormula } from '../../src/formula/server.ts';

const f = (id: string, key: string, type: string, more: Partial<FieldDef> = {}): FieldDef =>
  ({ id, key, type, ...more }) as FieldDef;

const C = 'type-c';
const P = 'type-p';
const Q = 'type-q';
const PLAIN = 'type-plain';

const schema: SchemaView = {
  types: [
    {
      id: C,
      key: 'constructor',
      storage: 'json',
      fields: [
        f('constructor', 'constructor', 'text'),
        f('__proto__', '__proto__', 'number'),
        f('prototype', 'prototype', 'choice', {
          options: [{ id: 'constructor' }, { id: '__proto__' }],
        }),
        f('toString', 'toString', 'text'),
        f('hasOwnProperty', 'hasOwnProperty', 'text'),
        f('valueOf', 'link', 'reference', { targetTypeId: PLAIN }),
      ],
    },
    {
      id: P,
      key: '__proto__',
      storage: 'json',
      fields: [
        f('p-plain', 'plain', 'reference', { targetTypeId: PLAIN }),
        f('p-amount', 'amount', 'number'),
      ],
    },
    {
      id: Q,
      key: 'prototype',
      storage: 'json',
      fields: [
        f('q-a', 'a', 'reference', { targetTypeId: PLAIN }),
        f('q-b', 'b', 'reference', { targetTypeId: PLAIN }),
      ],
    },
    { id: PLAIN, key: 'plain', storage: 'json', fields: [f('t-title', 'title', 'text')] },
  ],
};

const typeOf = (id: string): RecordTypeDef =>
  schema.types.find((t) => t.id === id) as RecordTypeDef;

const HOSTILE = ['constructor', '__proto__', 'prototype', 'toString', 'hasOwnProperty'] as const;

/** A row whose values are parsed JSON, so a `__proto__` key is an own member. */
function rowOf(typeId: string, valuesJson: string): RecordRow {
  return {
    id: 'rec-1',
    typeId,
    ownerId: null,
    createdAt: '2026-03-01T00:00:00.000Z',
    createdBy: null,
    updatedAt: '2026-03-01T00:00:00.000Z',
    updatedBy: null,
    version: 1,
    values: JSON.parse(valuesJson) as RecordRow['values'],
  };
}

const base: FormulaBase = {
  now: new Date('2026-03-15T10:30:00.000Z'),
  today: '2026-03-15',
  timeZone: 'Europe/Paris',
  userId: null,
  currencyDigits: () => 2,
  deadlineMs: 1e9,
};

const ROW_C = rowOf(
  C,
  '{"constructor": "c", "__proto__": 41, "prototype": "constructor", "toString": "t", "hasOwnProperty": "h"}',
);

function planned(typeId: string, src: string, purpose: FormulaPurpose = 'value'): Plan {
  const r = planFormula(schema, typeId, src, purpose);
  if (!r.ok) throw new Error(`${src}: ${JSON.stringify(r.issues)}`);
  return r.plan;
}

function issueOf(typeId: string, src: string, purpose: FormulaPurpose = 'value'): string {
  const r = planFormula(schema, typeId, src, purpose);
  if (r.ok) throw new Error(`${src} was accepted`);
  expect(r.issues).toHaveLength(1);
  return (r.issues[0] as { code: string }).code;
}

function hostMembers(): Record<string, string[]> {
  const names = (o: object) => Reflect.ownKeys(o).map(String).sort();
  return {
    object: names(Object.prototype),
    function: names(Function.prototype),
    array: names(Array.prototype),
    global: names(globalThis),
  };
}

describe('formulaEnv with hostile names', () => {
  it('answers a field whose key is a hostile name, and nothing for a name the type lacks', () => {
    const env = formulaEnv(schema, C);
    expect(env.field('constructor')).toMatchObject({ id: 'constructor', type: 'text' });
    expect(env.field('__proto__')).toMatchObject({ id: '__proto__', type: 'number' });
    expect(env.field('prototype')).toMatchObject({
      id: 'prototype',
      type: { choice: 'prototype' },
      options: [
        { id: 'constructor', labels: [] },
        { id: '__proto__', labels: [] },
      ],
    });
    expect(env.field('toString')).toMatchObject({ id: 'toString', type: 'text' });
    expect(env.field('hasOwnProperty')).toMatchObject({ id: 'hasOwnProperty', type: 'text' });
    // `valueOf` is a field id, not a key.
    expect(env.field('valueOf')).toBeUndefined();
    expect(env.field('link')).toMatchObject({ id: 'valueOf', type: { record: PLAIN } });

    const plain = formulaEnv(schema, PLAIN);
    for (const name of [...HOSTILE, 'valueOf', '__defineGetter__', 'isPrototypeOf']) {
      expect(plain.field(name), name).toBeUndefined();
      expect(plain.variable(name), name).toBeUndefined();
    }
  });

  it('answers reverse relations named by hostile type keys', () => {
    const plain = formulaEnv(schema, PLAIN);
    expect(plain.reverse('constructor')).toMatchObject({ typeId: C, fieldId: 'valueOf' });
    expect(plain.reverse('__proto__')).toMatchObject({ typeId: P, fieldId: 'p-plain' });
    expect(plain.reverse('prototype')).toBeUndefined();
    expect(plain.reverse('prototype_by_a')).toMatchObject({ typeId: Q, fieldId: 'q-a' });
    expect(plain.reverse('prototype_by_b')).toMatchObject({ typeId: Q, fieldId: 'q-b' });
    for (const name of ['toString', 'hasOwnProperty', 'valueOf']) {
      expect(plain.reverse(name), name).toBeUndefined();
    }
    // A field key answers before a reverse name: `constructor` of type C is its field.
    expect(formulaEnv(schema, C).reverse('constructor')).toBeUndefined();
  });

  it('takes variables with hostile names as own members only', () => {
    const vars = JSON.parse('{"__proto__": "number", "constructor": "text"}') as Record<
      string,
      'number' | 'text'
    >;
    expect(Object.hasOwn(vars, '__proto__')).toBe(true);
    const env = formulaEnv(schema, PLAIN, { vars });
    expect(env.variable('__proto__')).toBe('number');
    expect(env.variable('constructor')).toBe('text');
    for (const name of ['prototype', 'toString', 'hasOwnProperty', 'valueOf']) {
      expect(env.variable(name), name).toBeUndefined();
    }
    // A variable answers before a reverse name.
    expect(env.reverse('__proto__')).toBeUndefined();
    expect(env.reverse('constructor')).toBeUndefined();
    // A variable's record type that is not in the schema throws, whatever its name.
    expect(() =>
      formulaEnv(schema, PLAIN, { vars: { constructor: { record: '__proto__' } } }),
    ).toThrow(/no record type __proto__/);
  });

  it('hides a field whose id is a hostile name', () => {
    const env = formulaEnv(schema, C, {
      hidden: (_t, id) => id === '__proto__' || id === 'constructor',
    });
    expect(env.field('__proto__')).toBeUndefined();
    expect(env.field('constructor')).toBeUndefined();
    expect(env.field('toString')).toMatchObject({ id: 'toString' });
  });
});

describe('rowContext with hostile names', () => {
  it('reads a field id that is a hostile name from the row by own members only', () => {
    const ctx = rowContext(typeOf(C), ROW_C, base);
    expect(ctx.field('constructor')).toBe('c');
    expect(ctx.field('__proto__')).toEqual(dec('41'));
    expect(ctx.field('prototype')).toBe('constructor');
    expect(ctx.field('toString')).toBe('t');
    expect(ctx.field('hasOwnProperty')).toBe('h');
    expect(ctx.field('id')).toBe('rec-1');

    const empty = rowContext(typeOf(C), rowOf(C, '{}'), base);
    for (const id of [...HOSTILE, 'valueOf']) expect(empty.field(id), id).toBeNull();
    const plain = rowContext(typeOf(PLAIN), rowOf(PLAIN, '{"constructor": "x"}'), base);
    // A value under an id the type does not have is not read.
    for (const id of [...HOSTILE, 'valueOf', '__defineGetter__']) {
      expect(plain.field(id), id).toBeNull();
    }
  });
});

describe('planFormula with hostile names', () => {
  const evalOn = (plan: Plan, row: RecordRow, type = C): EvalContext & { result?: unknown } => {
    const ctx = rowContext(typeOf(type), row, base);
    return Object.assign(ctx, { result: evaluatePlan(plan, ctx) });
  };

  it('plans and evaluates fields, options and paths named by hostile names', () => {
    const before = hostMembers();
    const cases: [string, FormulaPurpose, FValue | null][] = [
      ['constructor & "!"', 'value', 'c!'],
      ['__proto__ + 1', 'value', dec('42')],
      ['prototype = "constructor"', 'showWhen', true],
      ['prototype = "__proto__"', 'showWhen', false],
      ['IN(prototype, "__proto__", "constructor")', 'condition', true],
      ['LEN("constructor") + LEN("__proto__")', 'value', dec('20')],
      ['constructor & "<script>alert(1)</script>"', 'value', 'c<script>alert(1)</script>'],
      ['constructor & "\'; DROP TABLE records; --"', 'value', "c'; DROP TABLE records; --"],
      // biome-ignore lint/suspicious/noTemplateCurlyInString: a placeholder inside formula text is data
      ['"${constructor}" & "alert(1)"', 'value', '${constructor}alert(1)'],
      // No `via` in a row context: a path reads empty.
      ['link.title', 'value', null],
    ];
    let counted = 0;
    for (const [src, purpose, want] of cases) {
      const plan = planned(C, src, purpose);
      expect(evalOn(plan, ROW_C).result, src).toEqual({ value: want });
      counted++;
    }
    expect(counted).toBe(cases.length);
    // The plan's operator table keeps a field id `__proto__` as an own member.
    const plan = planned(C, '__proto__ > 1 AND constructor = "c"', 'condition');
    expect(plan.deps).toEqual(['__proto__', 'constructor']);
    expect(Object.hasOwn(plan.filterOps ?? {}, '__proto__')).toBe(true);
    expect(Object.getPrototypeOf(plan.filterOps)).toBe(Object.prototype);
    expect(hostMembers()).toEqual(before);
  });

  it('plans rollups over reverse relations named by hostile type keys', () => {
    const count = planned(PLAIN, 'COUNT(constructor)', 'computed');
    expect(count.needs).toMatchObject([
      { k: 'rollup', fn: 'COUNT', typeId: C, fieldId: 'valueOf' },
    ]);
    const sum = planned(PLAIN, 'SUM(__proto__.amount)', 'computed');
    expect(sum.needs).toMatchObject([
      { k: 'rollup', fn: 'SUM', typeId: P, fieldId: 'p-plain', measure: 'p-amount' },
    ]);
    const where = planned(PLAIN, 'COUNT(constructor WHERE constructor = "x")', 'computed');
    expect(where.needs).toMatchObject([
      {
        k: 'rollup',
        typeId: C,
        where: { root: { op: 'eq', left: { field: 'constructor' } } },
      },
    ]);
    // A rollup's value is asked for under its key; nothing else is read.
    const keys: string[] = [];
    const ctx = rowContext(typeOf(PLAIN), rowOf(PLAIN, '{}'), base);
    ctx.rollup = (key) => {
      keys.push(key);
      return dec('3');
    };
    expect(evaluatePlan(count, ctx)).toEqual({ value: dec('3') });
    expect(keys).toEqual([count.needs[0]?.k === 'rollup' ? count.needs[0].key : '']);
  });

  it('refuses hostile names the schema does not give with their issue', () => {
    const cases: [string, string, string][] = [
      [PLAIN, 'constructor', 'unknown_name'],
      [PLAIN, '__proto__', 'unknown_name'],
      [PLAIN, 'prototype', 'unknown_name'],
      [PLAIN, 'toString', 'syntax'],
      [PLAIN, 'hasOwnProperty', 'syntax'],
      [PLAIN, 'title.constructor', 'unknown_name'],
      [PLAIN, 'COUNT(toString)', 'syntax'],
      [PLAIN, 'COUNT(prototype)', 'unknown_name'],
      [PLAIN, 'SUM(__proto__.constructor)', 'unknown_name'],
      [C, 'link.constructor', 'unknown_name'],
      [C, 'link.__proto__', 'unknown_name'],
      [C, '__proto__.constructor', 'unknown_name'],
      [C, 'prototype = "toString"', 'unknown_option'],
      [C, 'prototype = "valueOf"', 'unknown_option'],
      [C, 'CONSTRUCTOR()', 'unknown_function'],
      [C, 'TOSTRING(constructor)', 'unknown_function'],
      [C, 'VALUEOF()', 'unknown_function'],
      [C, 'alert("1")', 'syntax'],
      [C, 'constructor["x"]', 'syntax'],
    ];
    let counted = 0;
    for (const [typeId, src, code] of cases) {
      // `computed` allows paths and rollups, so each issue is about the name.
      expect(issueOf(typeId, src, 'computed'), src).toBe(code);
      counted++;
    }
    expect(counted).toBe(cases.length);
  });
});
