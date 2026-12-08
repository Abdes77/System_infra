// @vitest-environment node
// The logic, text, number and money functions (docs/FORMULAS.md "Logic functions", "Text
// functions", "Number functions", "Money functions"; design 4.3): edges beyond the corpus, the
// argument counts their type rules refuse, the size checks made before building, and the flags
// and catalog keys of the registry.
import { describe, expect, it, vi } from 'vitest';
import { checkFormula } from '../src/check/index.ts';
import { evaluatePlan } from '../src/eval/index.ts';
import { functionList, lookupFunction } from '../src/functions/index.ts';
import { parseFormula } from '../src/parse/index.ts';
import type {
  CheckOptions,
  Decimal,
  EvalContext,
  EvalResult,
  FnRuntime,
  FormulaIssue,
  FType,
  FunctionDef,
  FValue,
} from '../src/types.ts';
import { dec, plain } from '../src/values/decimal.ts';
import { currencyDigits, DEFAULT_CONTEXT, FUNCTION_NAMES } from './corpus-format.ts';
import { envFromJson } from './env-from-json.ts';

type Value = FValue | null;

const env = envFromJson('deal');

/** A deal record by field name. */
function contextOf(record: Record<string, Value>): EvalContext {
  const byId = new Map<string, Value>();
  for (const [name, v] of Object.entries(record)) {
    const info = env.field(name);
    if (info === undefined) throw new Error(`no field ${name}`);
    byId.set(info.id, v);
  }
  return {
    field: (id) => byId.get(id) ?? null,
    now: new Date(DEFAULT_CONTEXT.now),
    today: DEFAULT_CONTEXT.today,
    timeZone: DEFAULT_CONTEXT.timeZone,
    userId: DEFAULT_CONTEXT.userId,
    currencyDigits,
  };
}

function check(formula: string, opts: CheckOptions = {}) {
  const parsed = parseFormula(formula);
  if (!parsed.ok) throw new Error(`${formula}: ${JSON.stringify(parsed.issues)}`);
  return checkFormula(parsed.ast, env, { ...opts, textLength: formula.length });
}

/** Evaluates a formula over the `deal` env. */
function run(formula: string, record: Record<string, Value> = {}): EvalResult & { type: FType } {
  const checked = check(formula);
  if (!checked.ok) throw new Error(`${formula}: ${JSON.stringify(checked.issues)}`);
  return { ...evaluatePlan(checked.plan, contextOf(record)), type: checked.plan.type };
}

/** The one issue of a formula that does not check. */
function issue(formula: string, opts: CheckOptions = {}): FormulaIssue & { span: string } {
  const checked = check(formula, opts);
  if (checked.ok) throw new Error(`${formula} checked`);
  const i = checked.issues[0] as FormulaIssue;
  return { ...i, span: formula.slice(i.from, i.to) };
}

/** The value of a formula as plain text for numbers and `amount CODE` for money. */
function show(formula: string, record: Record<string, Value> = {}): string | null {
  const r = run(formula, record);
  if (r.error !== undefined) return `error ${r.error}`;
  const v = r.value;
  if (v === null) return null;
  if (typeof v === 'string') return JSON.stringify(v);
  if (typeof v === 'boolean') return v ? 'TRUE' : 'FALSE';
  if (Array.isArray(v)) return JSON.stringify(v);
  if (Object.hasOwn(v, 'currency')) {
    const m = v as { amount: Decimal; currency: string };
    return `${plain(m.amount)} ${m.currency}`;
  }
  return plain(v as Decimal);
}

const money = (amount: string, currency: string) => ({ amount: dec(amount), currency });
const def = (name: string): FunctionDef => {
  const d = lookupFunction(name);
  if (d === undefined) throw new Error(`${name} is not registered`);
  return d;
};

const STEP_NAMES = [
  'IF',
  'IFS',
  'SWITCH',
  'AND',
  'OR',
  'NOT',
  'ISBLANK',
  'IFBLANK',
  'IN',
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
  'MONEY',
  'AMOUNT',
  'CURRENCY',
];

const VOLATILE_NAMES = ['NOW', 'TODAY', 'CURRENT_USER'];

describe('the registry of this step', () => {
  it('registers every function of the step', () => {
    expect(STEP_NAMES.filter((n) => lookupFunction(n) === undefined)).toEqual([]);
  });

  it('lists only names of FUNCTION_NAMES, each with its catalog key', () => {
    const names: readonly string[] = FUNCTION_NAMES;
    for (const f of functionList()) {
      expect(names, f.name).toContain(f.name);
      expect(f.docKey).toBe(`formula:fn.${f.name}`);
      // The volatile functions of design 4.3 (`NOW`, `TODAY`, `CURRENT_USER`) take no argument
      // and are the only volatile ones; every other function names its parameters.
      const volatile = VOLATILE_NAMES.includes(f.name);
      if (volatile) expect(f.params, f.name).toEqual([]);
      else expect(f.params.length, f.name).toBeGreaterThan(0);
      expect(f.returns, f.name).not.toBe('');
      expect(f.volatile, f.name).toBe(volatile);
    }
  });

  it('sets the flags of design 4.3', () => {
    const lazy = STEP_NAMES.filter((n) => def(n).lazy === true);
    expect(lazy.sort()).toEqual(['AND', 'IF', 'IFBLANK', 'IFS', 'OR', 'SWITCH']);
    const rounds = STEP_NAMES.filter((n) => def(n).money === 'rounds');
    expect(rounds.sort()).toEqual(['ROUND', 'ROUNDDOWN', 'ROUNDUP']);
    const keeps = STEP_NAMES.filter((n) => def(n).money === 'keeps');
    expect(keeps.sort()).toEqual(['IF', 'IFBLANK', 'MAX', 'MIN']);
    expect(STEP_NAMES.filter((n) => def(n).options !== undefined)).toEqual(['SWITCH', 'IN']);
    expect(def('SWITCH').options).toBe('switch');
    expect(def('IN').options).toBe('in');
    expect(STEP_NAMES.filter((n) => def(n).label === true)).toEqual(['LABEL']);
    expect(STEP_NAMES.filter((n) => def(n).volatile === true)).toEqual([]);
  });

  it('refuses a wrong count in every type rule, below and above the range', () => {
    for (const name of STEP_NAMES) {
      const d = def(name);
      const below = Array.from({ length: d.minArgs - 1 }, (): FType => 'number');
      expect(d.typeOf(below), `${name} below`).toEqual({ code: 'wrong_arguments' });
      const above = Array.from({ length: d.maxArgs + 1 }, (): FType => 'number');
      expect(d.typeOf(above), `${name} above`).toEqual({ code: 'wrong_arguments' });
    }
  });
});

describe('logic functions', () => {
  it('IF: empty condition is false; two arguments give empty; lists in branches', () => {
    expect(show('IF(active, 1, 2)')).toBe('2');
    expect(show('IF(active, 1)', { active: false })).toBe(null);
    expect(run('IF(active, tags, tags)', { active: true, tags: ['vip'] }).value).toEqual(['vip']);
    expect(issue('IF(TRUE, budget, quantity)').span).toBe('quantity');
  });

  it('IFS: the default is the odd last argument; a condition of an unused pair is not read', () => {
    expect(show('IFS(FALSE, 1, TRUE, 2, 3)')).toBe('2');
    expect(show('IFS(FALSE, 1, FALSE, 2, 3)')).toBe('3');
    expect(show('IFS(TRUE, 1, 1 / 0 > 0, 2)')).toBe('1');
    expect(issue('IFS(TRUE, 1, 2, 3)').span).toBe('2');
  });

  it('SWITCH: an empty value matches nothing, an empty case is skipped', () => {
    expect(show('SWITCH(quantity, 1, "one", "other")')).toBe('"other"');
    expect(show('SWITCH(quantity, BLANK, "none", 1, "one")', { quantity: dec('1') })).toBe('"one"');
    expect(show('SWITCH(budget, MONEY(5, "EUR"), "five")', { budget: money('5.00', 'EUR') })).toBe(
      '"five"',
    );
    expect(show('SWITCH(budget, MONEY(5, "USD"), "five")', { budget: money('5', 'EUR') })).toBe(
      null,
    );
    expect(issue('SWITCH(tags, "vip", 1)').code).toBe('type_mismatch');
  });

  it('AND, OR, NOT: empties read as false, evaluation stops at the deciding argument', () => {
    expect(show('AND(active, 1 / 0 > 0)')).toBe('FALSE');
    expect(show('OR(active, TRUE)')).toBe('TRUE');
    expect(show('NOT(BLANK)')).toBe('TRUE');
    expect(show('AND(TRUE, TRUE, TRUE)')).toBe('TRUE');
    expect(show('AND(TRUE, 1 / 0 > 0)')).toBe('error div_zero');
  });

  it('ISBLANK and IFBLANK: zero and FALSE are values; IFBLANK keeps a list', () => {
    expect(show('ISBLANK(active)', { active: false })).toBe('FALSE');
    expect(show('ISBLANK(BLANK)')).toBe('TRUE');
    expect(show('IFBLANK(quantity, 7)', { quantity: dec('0') })).toBe('0');
    expect(run('IFBLANK(tags, tags)', { tags: ['new'] }).value).toEqual(['new']);
    expect(show('IFBLANK(title, BLANK)')).toBe(null);
  });

  it('IN: an empty first argument is false, empties skipped, money by value and currency', () => {
    expect(show('IN(quantity, 1, BLANK)')).toBe('FALSE');
    expect(show('IN(quantity, BLANK, 1.0)', { quantity: dec('1') })).toBe('TRUE');
    expect(show('IN(budget, MONEY(1, "USD"))', { budget: money('1', 'EUR') })).toBe('FALSE');
    expect(issue('IN(tags, 1)').code).toBe('type_mismatch');
  });

  it('IN over a list counts one step per element walked', () => {
    const steps = vi.fn();
    const rt: FnRuntime = {
      ctx: contextOf({}),
      argTypes: [{ list: { choice: 'f' } }, { choice: 'f' }],
      resultType: 'boolean',
      step: steps,
    };
    expect(def('IN').run([['a', 'b', 'c'], 'c'], rt)).toBe(true);
    expect(steps).toHaveBeenCalledTimes(3);
  });
});

describe('text functions', () => {
  it('CONCAT: lists by their text form, money by its digits, too long refused', () => {
    expect(show('CONCAT(MONEY(5, "JPY"), "/", MONEY(5, "KWD"))')).toBe('"5 JPY/5.000 KWD"');
    expect(show('CONCAT(1.50, TRUE)')).toBe('"1.5TRUE"');
    const long = 'x'.repeat(6000);
    expect(show('CONCAT(notes, notes)', { notes: long })).toBe('error limit_size');
  });

  it('LEN, LOWER, UPPER, TRIM on empty and special text', () => {
    expect(show('LEN("")')).toBe('0');
    expect(show('LEN("👍🏽")')).toBe('2');
    expect(show('LOWER("İ")')).toBe(JSON.stringify('İ'.toLowerCase()));
    expect(show('UPPER("")')).toBe(null);
    expect(show('TRIM("\t a \n")')).toBe('"a"');
  });

  it('LEFT, RIGHT and MID beyond the text', () => {
    expect(show('LEFT("abc", 1000000000000000000000)')).toBe('"abc"');
    expect(show('RIGHT("abc", 3)')).toBe('"abc"');
    expect(show('RIGHT("abc", 0)')).toBe(null);
    expect(show('RIGHT("abc", -1)')).toBe('error bad_number');
    expect(show('MID("abc", 3, 5)')).toBe('"c"');
    expect(show('MID("abc", 4, 1)')).toBe(null);
    expect(show('MID("abc", 1, 0)')).toBe(null);
    expect(show('MID("a😀b", 2, 1)')).toBe('"😀"');
    expect(show('MID("abc", 1, -1)')).toBe('error bad_number');
    expect(show('MID("abc", 1.5, 1)')).toBe('error bad_number');
    expect(show('MID(BLANK, 0, 1)')).toBe(null);
  });

  it('CONTAINS, STARTSWITH, ENDSWITH ignore case; an empty part is true', () => {
    expect(show('CONTAINS("Straße", "SS")')).toBe('FALSE');
    expect(show('STARTSWITH("Abc", BLANK)')).toBe('TRUE');
    expect(show('ENDSWITH(title, BLANK)')).toBe('FALSE');
    expect(show('ENDSWITH("ABC", "bc")')).toBe('TRUE');
  });

  it('REPLACE: an empty text, a growing result checked before it is built', () => {
    expect(show('REPLACE(BLANK, "a", "b")')).toBe(null);
    expect(show('REPLACE("abab", "ab", "x")')).toBe('"xx"');
    expect(show('REPLACE("a.b", ".", "..")')).toBe('"a..b"');
    const many = 'a'.repeat(5001);
    expect(show('REPLACE(notes, "a", "bb")', { notes: many })).toBe('error limit_size');
    expect(show('REPLACE(notes, "a", "bb")', { notes: 'a'.repeat(5000) })).toBe(
      JSON.stringify('b'.repeat(10000)),
    );
  });

  it('PAD widths: 0, exact, longer fills, code points, 10,000 and 10,001', () => {
    expect(show('PAD("abc", 0)')).toBe('"abc"');
    expect(show('PAD("abc", 3)')).toBe('"abc"');
    expect(show('PAD("1", 6, "xyz")')).toBe('"xyzxy1"');
    expect(show('PAD("1", 3, "😀")')).toBe('"😀😀1"');
    expect(show('PAD(TRUE, 6, "-")')).toBe('"--TRUE"');
    expect(show('PAD(1, 10000, "0")')).toBe(JSON.stringify(`${'0'.repeat(9999)}1`));
    expect(show('PAD("a", 10001)')).toBe('error limit_size');
    expect(show('PAD("a", -1)')).toBe('error bad_number');
    expect(show('PAD("a", 3, "")')).toBe(null);
  });

  it('PAD to 10,001 characters gives limit_size before the text form is built', () => {
    const digits = vi.fn(() => 2);
    const steps = vi.fn();
    const rt: FnRuntime = {
      ctx: { ...contextOf({}), currencyDigits: digits },
      argTypes: [{ list: 'money' }, 'number'],
      resultType: 'text',
      step: steps,
    };
    const list = [money('1', 'EUR'), money('2', 'EUR')];
    expect(def('PAD').run([list, dec('10001')], rt)).toEqual({ error: 'limit_size' });
    expect(digits).not.toHaveBeenCalled();
    expect(steps).not.toHaveBeenCalled();
  });

  it('TEXT: digits 0 and 20, money digits, empty digits', () => {
    expect(show('TEXT(1.5, 0)')).toBe('"2"');
    expect(show('TEXT(1, 20)')).toBe(JSON.stringify(`1.${'0'.repeat(20)}`));
    expect(show('TEXT(MONEY(1, "JPY"))')).toBe('"1 JPY"');
    expect(show('TEXT(1, -1)')).toBe('error bad_number');
    expect(show('TEXT(1, quantity)')).toBe(null);
    expect(show('TEXT("abc", 2)')).toBe('"abc"');
  });

  it('VALUE: bad text is bad_number; spaces trimmed; huge numbers overflow', () => {
    expect(show('VALUE("abc")')).toBe('error bad_number');
    expect(show('VALUE("1.")')).toBe('error bad_number');
    expect(show('VALUE(".5")')).toBe('error bad_number');
    expect(show('VALUE("  007 ")')).toBe('7');
    expect(show(`VALUE("1${'0'.repeat(30)}")`)).toBe('error overflow');
  });

  it('LABEL: an option missing from the field gives its id', () => {
    const rt: FnRuntime = {
      ctx: contextOf({}),
      argTypes: [{ choice: 'f' }, 'text', 'text'],
      resultType: 'text',
      step: () => {},
    };
    expect(def('LABEL').run(['gone', 'won', 'Won'], rt)).toBe('gone');
    expect(def('LABEL').run(['won', 'won', 'Won'], rt)).toBe('Won');
    expect(issue('LABEL(BLANK)').code).toBe('type_mismatch');
  });
});

describe('number functions', () => {
  it('ROUND, ROUNDUP, ROUNDDOWN: half away from zero, negative digits, range of digits', () => {
    expect(show('ROUND(-2.5)')).toBe('-3');
    expect(show('ROUND(-0.4)')).toBe('0');
    expect(show('ROUND(0.5)')).toBe('1');
    expect(show('ROUND(-1.235, 2)')).toBe('-1.24');
    expect(show('ROUND(5, -1)')).toBe('10');
    expect(show('ROUNDUP(0.001, 2)')).toBe('0.01');
    expect(show('ROUNDDOWN(-0.009, 2)')).toBe('0');
    expect(show('ROUND(1, -20)')).toBe('0');
    expect(show('ROUND(1, -21)')).toBe('error bad_number');
  });

  it('rounds money to the currency digits: JPY 0, KWD 3, never more than the currency has', () => {
    expect(show('ROUND(MONEY(2.5, "JPY"))')).toBe('3 JPY');
    expect(show('ROUNDDOWN(MONEY(-2.5, "JPY"))')).toBe('-2 JPY');
    expect(show('ROUND(MONEY(1.0005, "KWD"))')).toBe('1.001 KWD');
    expect(show('ROUNDUP(MONEY(1.0001, "KWD"))')).toBe('1.001 KWD');
    expect(show('ROUND(MONEY(1.23456, "KWD"), 5)')).toBe('1.235 KWD');
    expect(show('ROUND(MONEY(1234.5, "JPY"), -2)')).toBe('1200 JPY');
    expect(show('ROUND(MONEY(1.005, "XYZ"))')).toBe('1.01 XYZ');
    expect(check('ROUND(budget * 1.5)', { moneyRound: true }).ok).toBe(true);
  });

  it('ABS and SIGN of money and of empty', () => {
    expect(show('ABS(MONEY(-1.5, "EUR"))')).toBe('1.5 EUR');
    expect(show('SIGN(MONEY(-1.5, "EUR"))')).toBe('-1');
    expect(show('SIGN(-0)')).toBe('0');
    expect(show('ABS(budget)')).toBe(null);
    expect(issue('ABS(budget)', { moneyRound: true }).code).toBe('money_needs_round');
  });

  it('MIN and MAX: empties skipped, none left empty, one argument, ties', () => {
    expect(show('MIN(BLANK, quantity)')).toBe(null);
    expect(show('MAX(7)')).toBe('7');
    expect(show('MAX(1, 1.0)')).toBe('1');
    expect(show('MAX(quantity, -1)')).toBe('-1');
    expect(show('MIN(budget, MONEY(2, "EUR"))')).toBe('2 EUR');
    expect(show('MAX(budget, unit_price)', { budget: money('1', 'EUR') })).toBe('1 EUR');
    expect(issue('MIN(1, budget)').span).toBe('budget');
  });

  it('FLOOR and CEILING: negative values, decimal steps, step zero or empty', () => {
    expect(show('FLOOR(-7.5, 2)')).toBe('-8');
    expect(show('CEILING(-7.5, 2)')).toBe('-6');
    expect(show('FLOOR(1.29, 0.1)')).toBe('1.2');
    expect(show('CEILING(15, 5)')).toBe('15');
    expect(show('FLOOR(-0.5)')).toBe('-1');
    expect(show('CEILING(-0.5)')).toBe('0');
    expect(show('CEILING(1, 0)')).toBe('error bad_number');
    expect(show('FLOOR(1, quantity)')).toBe(null);
    expect(issue('FLOOR(budget)').span).toBe('budget');
  });

  it('MOD: exact decimals, the sign of the divisor, zero remainders', () => {
    expect(show('MOD(-7, -3)')).toBe('-1');
    expect(show('MOD(6, -3)')).toBe('0');
    expect(show('MOD(0.3, 0.1)')).toBe('0');
    expect(show('MOD(-0.5, 2)')).toBe('1.5');
    expect(show('MOD(BLANK, 0)')).toBe(null);
  });

  it('POWER: exponent 0 to 100 only, overflow on the way', () => {
    expect(show('POWER(2, 101)')).toBe('error bad_number');
    expect(show('POWER(1, 100)')).toBe('1');
    expect(show('POWER(-1, 99)')).toBe('-1');
    expect(show('POWER(0.1, 3)')).toBe('0.001');
    expect(show('POWER(5, 0)')).toBe('1');
    expect(show('POWER(1000000000000000, 2)')).toBe('error overflow');
    expect(show('POWER(2, quantity)')).toBe(null);
  });
});

describe('money functions', () => {
  it('MONEY: a bad currency is bad_number; the amount is kept unrounded', () => {
    for (const code of ['eur', 'EURO', 'EU', 'E1R', ' EUR', '€']) {
      expect(show(`MONEY(1, "${code}")`), code).toBe('error bad_number');
    }
    expect(show('MONEY(1.23456, "JPY")')).toBe('1.23456 JPY');
    expect(show('MONEY(-0.5, "XYZ")')).toBe('-0.5 XYZ');
    expect(show('MONEY(BLANK, "eur")')).toBe(null);
  });

  it('AMOUNT and CURRENCY', () => {
    expect(show('AMOUNT(MONEY(1.5, "KWD"))')).toBe('1.5');
    expect(show('CURRENCY(MONEY(1, "KWD"))')).toBe('"KWD"');
    expect(show('AMOUNT(unit_price)')).toBe(null);
    expect(issue('CURRENCY(1)').span).toBe('1');
  });
});
