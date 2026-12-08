// @vitest-environment node
// `evaluatePlan` against docs/FORMULAS.md "Evaluation", "Errors", "Empty values", "Operators",
// "Overflow" and "Names": empty operands of every operator, the value errors, `via`, variables
// (own members only) and the value helpers of the `@erp/formula/eval` entry. Functions this file
// needs are test-only and named outside `FUNCTION_NAMES` (`EV_*`).
import { describe, expect, it, vi } from 'vitest';
import { checkFormula } from '../src/check/index.ts';
import {
  checkRange,
  dec,
  evaluatePlan,
  fromJsNumber,
  fromMinor,
  plain,
  roundMoney,
  toJsNumber,
  toMinor,
  toStoredNumber,
} from '../src/eval/index.ts';
import { defineFunction } from '../src/functions/index.ts';
import { parseFormula } from '../src/parse/index.ts';
import type { EvalContext, FValue, Node, Plan } from '../src/types.ts';
import { FUNCTION_NAMES } from './corpus-format.ts';
import { envFromJson } from './env-from-json.ts';

const id = (n: string) => `0190a5e2-0000-7000-8000-000000000${n}`;
const F = {
  title: id('101'),
  notes: id('102'),
  quantity: id('106'),
  discount: id('107'),
  unitPrice: id('108'),
  budget: id('109'),
  active: id('110'),
  closeDate: id('111'),
  dueDate: id('112'),
  startsAt: id('113'),
  endsAt: id('114'),
  stage: id('115'),
  tags: id('117'),
  customer: id('118'),
  partners: id('120'),
  custRegion: id('206'),
  regionName: id('301'),
};

type Rec = Record<string, FValue | null>;

function planOf(src: string): Plan {
  const parsed = parseFormula(src);
  if (!parsed.ok) throw new Error(`${src}: ${JSON.stringify(parsed.issues)}`);
  const checked = checkFormula(parsed.ast, envFromJson('deal'));
  if (!checked.ok) throw new Error(`${src}: ${JSON.stringify(checked.issues)}`);
  return checked.plan;
}

function ctxOf(record: Rec = {}, extra: Partial<EvalContext> = {}): EvalContext {
  return {
    field: (f) => (Object.hasOwn(record, f) ? (record[f] as FValue | null) : null),
    now: new Date('2026-03-15T10:30:00.000Z'),
    today: '2026-03-15',
    timeZone: 'Europe/Paris',
    userId: null,
    currencyDigits: (code) => (code === 'JPY' ? 0 : 2),
    ...extra,
  };
}

const ev = (src: string, record: Rec = {}, extra: Partial<EvalContext> = {}) =>
  evaluatePlan(planOf(src), ctxOf(record, extra));
const value = (src: string, record: Rec = {}, extra: Partial<EvalContext> = {}) => {
  const r = ev(src, record, extra);
  expect(r.error, src).toBeUndefined();
  return r.value;
};
const eur = (s: string) => ({ amount: dec(s), currency: 'EUR' });
const usd = (s: string) => ({ amount: dec(s), currency: 'USD' });
const ms = (s: string) => ({ ms: dec(s) });

/** A plan around a hand-built tree. */
const planAround = (ast: Node): Plan => ({
  v: 1,
  ast,
  type: 'text',
  deps: [],
  needs: [],
  volatile: false,
  cross: false,
  nodes: 1,
});

describe('empty operands (docs/FORMULAS.md "Empty values")', () => {
  const full: Rec = {
    [F.quantity]: dec('5'),
    [F.budget]: eur('10'),
    [F.title]: 'abc',
    [F.closeDate]: '2026-03-15',
    [F.startsAt]: '2026-03-15T10:00:00.000Z',
    [F.active]: true,
  };

  it('=, <, <=, >, >= give false with an empty operand on either side', () => {
    for (const op of ['=', '<', '<=', '>', '>=']) {
      for (const src of [
        `discount ${op} quantity`,
        `quantity ${op} discount`,
        `notes ${op} title`,
        `title ${op} notes`,
        `budget ${op} unit_price`,
        `unit_price ${op} budget`,
        `close_date ${op} due_date`,
        `due_date ${op} close_date`,
        `starts_at ${op} ends_at`,
        `ends_at ${op} starts_at`,
      ]) {
        expect(value(src, {}), src).toBe(false);
        expect(value(src, full), `${src} with one side set`).toBe(false);
      }
    }
    for (const op of ['=', '<', '<=', '>', '>=']) {
      expect(value(`1 ${op} BLANK`), op).toBe(false);
    }
    expect(value('BLANK = BLANK')).toBe(false);
    expect(value('quantity = quantity')).toBe(false);
  });

  it('<> is exactly NOT (=): true with an empty operand', () => {
    for (const src of ['quantity <> 1', '1 <> quantity', 'title <> "x"', 'stage <> "Won"']) {
      expect(value(src), src).toBe(true);
    }
    expect(value('BLANK <> BLANK')).toBe(true);
    expect(value('quantity <> 5', { [F.quantity]: dec('5') })).toBe(false);
  });

  it('AND, OR and NOT read empty as false', () => {
    expect(value('active AND TRUE')).toBe(false);
    expect(value('TRUE AND active')).toBe(false);
    expect(value('active OR FALSE')).toBe(false);
    expect(value('FALSE OR active')).toBe(false);
    expect(value('active OR TRUE')).toBe(true);
    expect(value('NOT active')).toBe(true);
    expect(value('NOT BLANK')).toBe(true);
    expect(value('active')).toBeNull();
    expect(value('active = FALSE')).toBe(false);
  });

  it('+, -, *, / and unary - give empty without computing', () => {
    for (const src of [
      'quantity + 1',
      '1 - quantity',
      'quantity * 2',
      '2 / quantity',
      'quantity / 0',
      '-quantity',
      'budget + budget',
      'budget * 2',
      '-budget',
      'budget / budget',
      'close_date - due_date',
      'starts_at - ends_at',
      'close_date + (ends_at - starts_at)',
      '(ends_at - starts_at) * 2',
      '-(ends_at - starts_at)',
      'BLANK * BLANK',
    ]) {
      expect(value(src), src).toBeNull();
    }
    expect(value('quantity / 0', { [F.discount]: dec('1') })).toBeNull();
  });

  it('& reads empty as no text, and an empty result is empty', () => {
    expect(value('title & "x"')).toBe('x');
    expect(value('"x" & title')).toBe('x');
    expect(value('title & title')).toBeNull();
    expect(value('title & ""')).toBeNull();
    expect(value('""')).toBeNull();
    expect(value('tags & ""', { [F.tags]: [] })).toBeNull();
  });

  it('evaluates operands before empty decides', () => {
    expect(ev('BLANK + 1 / 0')).toEqual({ value: null, error: 'div_zero' });
    expect(ev('1 / 0 = BLANK')).toEqual({ value: null, error: 'div_zero' });
  });

  it('zero, FALSE and an amount of 0 are values', () => {
    expect(value('quantity + 1', { [F.quantity]: dec('0') })).toEqual(dec('1'));
    expect(value('active = FALSE', { [F.active]: false })).toBe(true);
    expect(value('budget + budget', { [F.budget]: eur('0') })).toEqual(eur('0'));
  });
});

describe('operators', () => {
  it('computes numbers exactly, dividing to 20 places', () => {
    expect(plain(value('2 / 3') as never)).toBe('0.66666666666666666667');
    expect(plain(value('-2 / 3') as never)).toBe('-0.66666666666666666667');
    expect(value('0.1 + 0.2')).toEqual(dec('0.3'));
    expect(plain(value('0.000000000000000000005 * 1') as never)).toBe('0.000000000000000000005');
  });

  it('follows the arithmetic table for money, dates and durations', () => {
    const rec: Rec = {
      [F.budget]: eur('10.50'),
      [F.unitPrice]: eur('2'),
      [F.closeDate]: '2026-03-31',
      [F.dueDate]: '2026-03-01',
      [F.startsAt]: '2026-03-15T09:00:00.000Z',
      [F.endsAt]: '2026-03-16T21:00:00.000Z',
      [F.quantity]: dec('3'),
    };
    expect(value('budget + unit_price', rec)).toEqual(eur('12.5'));
    expect(value('budget - unit_price', rec)).toEqual(eur('8.5'));
    expect(value('budget * quantity', rec)).toEqual(eur('31.5'));
    expect(value('quantity * budget', rec)).toEqual(eur('31.5'));
    expect(value('budget / 2', rec)).toEqual(eur('5.25'));
    expect(value('budget / unit_price', rec)).toEqual(dec('5.25'));
    expect(value('-budget', rec)).toEqual(eur('-10.5'));
    expect(value('close_date - due_date', rec)).toEqual(ms('2592000000'));
    expect(value('ends_at - starts_at', rec)).toEqual(ms('129600000'));
    expect(value('due_date + (ends_at - starts_at)', rec)).toBe('2026-03-02');
    expect(value('due_date - (ends_at - starts_at)', rec)).toBe('2026-02-28');
    expect(value('starts_at + (ends_at - starts_at)', rec)).toBe('2026-03-16T21:00:00.000Z');
    expect(value('starts_at - (ends_at - starts_at) * 2', rec)).toBe('2026-03-12T09:00:00.000Z');
    expect(value('(ends_at - starts_at) / 2 + (ends_at - starts_at)', rec)).toEqual(
      ms('194400000'),
    );
    expect(value('(ends_at - starts_at) - (ends_at - starts_at)', rec)).toEqual(ms('0'));
    expect(value('-(ends_at - starts_at)', rec)).toEqual(ms('-129600000'));
    expect(value('budget & " / " & (ends_at - starts_at) & " / " & TRUE', rec)).toBe(
      '10.50 EUR / 36:00:00 / TRUE',
    );
  });

  it('compares by value and by order', () => {
    const rec: Rec = { [F.quantity]: dec('1.0'), [F.budget]: eur('10'), [F.unitPrice]: usd('5') };
    expect(value('quantity = 1', rec)).toBe(true);
    expect(value('"B" < "a"')).toBe(true);
    expect(value('budget > budget', rec)).toBe(false);
    expect(value('budget >= budget', rec)).toBe(true);
    expect(value('budget = unit_price', rec)).toBe(false);
    expect(value('budget <> unit_price', rec)).toBe(true);
    for (const op of ['<', '<=', '>', '>=']) {
      expect(value(`budget ${op} unit_price`, rec), op).toBe(false);
    }
    expect(value('stage = "Won"', { [F.stage]: 'won' })).toBe(true);
    expect(value('stage = "Lost"', { [F.stage]: 'won' })).toBe(false);
  });

  it('stops AND and OR when the first operand decides', () => {
    expect(ev('TRUE OR 1 / 0 > 0')).toEqual({ value: true });
    expect(ev('FALSE AND 1 / 0 > 0')).toEqual({ value: false });
    expect(ev('active AND 1 / 0 > 0')).toEqual({ value: false });
    expect(ev('FALSE OR 1 / 0 > 0')).toEqual({ value: null, error: 'div_zero' });
  });

  it('reads a list in & element by element', () => {
    expect(value('tags & ""', { [F.tags]: ['vip', 'new'] })).toBe('vip, new');
  });
});

describe('value errors (docs/FORMULAS.md "Errors")', () => {
  const mixed: Rec = { [F.budget]: eur('10'), [F.unitPrice]: usd('5') };

  it('currency_mix for two currencies in +, - and money / money, never in a comparison', () => {
    for (const src of ['budget + unit_price', 'budget - unit_price', 'budget / unit_price']) {
      expect(ev(src, mixed), src).toEqual({ value: null, error: 'currency_mix' });
    }
    expect(ev('budget + unit_price = budget OR TRUE', mixed)).toEqual({
      value: null,
      error: 'currency_mix',
    });
    expect(ev('budget < unit_price', mixed)).toEqual({ value: false });
  });

  it('div_zero for a zero divisor of a number, money or duration', () => {
    const rec: Rec = {
      [F.quantity]: dec('5'),
      [F.budget]: eur('10'),
      [F.startsAt]: '2026-03-15T09:00:00.000Z',
      [F.endsAt]: '2026-03-15T10:00:00.000Z',
    };
    for (const src of [
      'quantity / 0',
      'quantity / (quantity - 5)',
      'budget / 0',
      'budget / (budget - budget)',
      '(ends_at - starts_at) / 0',
    ]) {
      expect(ev(src, rec), src).toEqual({ value: null, error: 'div_zero' });
    }
  });

  it('overflow of an intermediate value, a literal, money and a duration', () => {
    expect(ev('1000000000000000 * 1000000000000000 / 10')).toEqual({
      value: null,
      error: 'overflow',
    });
    expect(value('100000000000000 * 1000000000000000 / 10')).toEqual(dec('1e28'));
    expect(ev('1000000000000000000000000000000 * 0')).toEqual({ value: null, error: 'overflow' });
    expect(ev('999999999999999999999999999999 + 1')).toEqual({ value: null, error: 'overflow' });
    expect(
      ev('budget * 1000000000000000 * 1000000000000000 * 0', { [F.budget]: eur('1') }),
    ).toEqual({ value: null, error: 'overflow' });
    const rec: Rec = {
      [F.startsAt]: '2026-03-15T09:00:00.000Z',
      [F.endsAt]: '2026-03-15T10:00:00.000Z',
    };
    expect(
      ev(
        '(ends_at - starts_at) * 1000000000000000 * 1000000000000000 * 0 = ends_at - ends_at',
        rec,
      ),
    ).toEqual({ value: null, error: 'overflow' });
  });

  it('bad_date for a date moved outside year 1 to 9999', () => {
    const rec: Rec = {
      [F.closeDate]: '9999-12-31',
      [F.dueDate]: '2026-03-14',
      [F.startsAt]: '2026-03-15T00:00:00.000Z',
      [F.endsAt]: '2026-03-16T00:00:00.000Z',
    };
    expect(ev('close_date + (ends_at - starts_at)', rec)).toEqual({
      value: null,
      error: 'bad_date',
    });
  });
});

describe('names: fields, via and variables', () => {
  it('reads own fields through ctx.field', () => {
    const field = vi.fn((f: string) => (f === F.quantity ? dec('4') : null));
    expect(evaluatePlan(planOf('quantity * 2'), { ...ctxOf(), field })).toEqual({
      value: dec('8'),
    });
    expect(field).toHaveBeenCalledWith(F.quantity);
  });

  it('reads a path through ctx.via with the reference ids, empty without ctx.via', () => {
    const via = vi.fn((path: string[], fieldId: string) =>
      fieldId === F.regionName ? `${path.join('>')}:north` : null,
    );
    const rec: Rec = { [F.customer]: '0190a5e4-0000-7000-8000-0000000000c1' };
    expect(value('customer.region.name', rec, { via })).toBe(`${F.customer}>${F.custRegion}:north`);
    expect(via).toHaveBeenCalledWith([F.customer, F.custRegion], F.regionName);
    expect(value('customer.region.name', rec)).toBeNull();
    expect(value('customer.region.name & "!"', rec)).toBe('!');
  });

  it('reads value variables and calls record variables with the field id', () => {
    const old = vi.fn((f: string) => (f === F.stage ? 'won' : null));
    const vars = { threshold: dec('10'), old };
    expect(value('quantity > threshold', { [F.quantity]: dec('12') }, { vars })).toBe(true);
    expect(value('old.stage = "Won"', {}, { vars })).toBe(true);
    expect(old).toHaveBeenCalledWith(F.stage);
    expect(value('old.title', {}, { vars })).toBeNull();
    expect(value('threshold', {})).toBeNull();
    expect(value('threshold', {}, { vars: {} })).toBeNull();
  });

  it('reads only own members of ctx.vars: __proto__, constructor, toString', () => {
    const names = ['__proto__', 'constructor', 'toString', 'hasOwnProperty', 'valueOf'];
    const read = (name: string, vars: EvalContext['vars'], fieldId?: string) =>
      evaluatePlan(
        planAround(fieldId === undefined ? { k: 'var', name } : { k: 'var', name, fieldId }),
        ctxOf({}, vars === undefined ? {} : { vars }),
      );
    for (const name of names) {
      expect(read(name, {}), name).toEqual({ value: null });
      expect(read(name, {}, 'f1'), name).toEqual({ value: null });
      expect(read(name, Object.create(null)), name).toEqual({ value: null });
      expect(read(name, undefined), name).toEqual({ value: null });
    }
    const own = JSON.parse('{"__proto__": "p", "constructor": "c", "toString": "t"}') as Record<
      string,
      FValue
    >;
    expect(read('__proto__', own)).toEqual({ value: 'p' });
    expect(read('constructor', own)).toEqual({ value: 'c' });
    expect(read('toString', own)).toEqual({ value: 't' });
    expect(read('valueOf', own)).toEqual({ value: null });
    const fns: EvalContext['vars'] = {};
    Object.defineProperty(fns, 'constructor', {
      value: (f: string) => `field ${f}`,
      enumerable: true,
    });
    Object.defineProperty(fns, 'toString', { value: (f: string) => `ts ${f}`, enumerable: true });
    expect(read('constructor', fns, 'f1')).toEqual({ value: 'field f1' });
    expect(read('toString', fns, 'f2')).toEqual({ value: 'ts f2' });
    expect(read('toString', fns)).toEqual({ value: null });
  });

  it('gives an option node its id and a rollup the value of ctx.rollup under its key', () => {
    expect(evaluatePlan(planAround({ k: 'option', fieldId: F.stage, id: 'won' }), ctxOf())).toEqual(
      { value: 'won' },
    );
    const plan = planOf('COUNT(task) + 1');
    const need = plan.needs[0];
    expect(need?.k).toBe('rollup');
    const rollup = vi.fn((key: string) =>
      need?.k === 'rollup' && key === need.key ? dec('4') : null,
    );
    expect(evaluatePlan(plan, { ...ctxOf(), rollup })).toEqual({ value: dec('5') });
    expect(evaluatePlan(plan, ctxOf())).toEqual({ value: null });
  });
});

describe('calls', () => {
  defineFunction({
    name: 'EV_FAIL',
    params: ['x'],
    returns: 'number',
    minArgs: 1,
    maxArgs: 1,
    typeOf: () => 'number',
    run: () => ({ error: 'bad_number' }),
  });
  /** Lazy: evaluates only the branch its condition picks. */
  defineFunction({
    name: 'EV_PICK',
    params: ['condition', 'then', 'else'],
    returns: 'number',
    lazy: true,
    minArgs: 3,
    maxArgs: 3,
    typeOf: () => 'number',
    run: (args) => {
      const [c, a, b] = args as (() => FValue | null)[];
      return (c as () => FValue | null)() === true
        ? (a as () => FValue | null)()
        : (b as () => FValue | null)();
    },
  });
  defineFunction({
    name: 'EV_TYPES',
    params: ['x'],
    returns: 'text',
    minArgs: 1,
    maxArgs: 1,
    typeOf: () => 'text',
    run: (args, rt) =>
      `${JSON.stringify(rt.argTypes)} ${JSON.stringify(rt.resultType)} ${args.length}`,
  });
  defineFunction({
    name: 'EV_BIG',
    params: [],
    returns: 'number',
    minArgs: 0,
    maxArgs: 0,
    typeOf: () => 'number',
    run: () => dec('1e30'),
  });

  it('uses names outside FUNCTION_NAMES', () => {
    const names: readonly string[] = FUNCTION_NAMES;
    for (const n of ['EV_FAIL', 'EV_PICK', 'EV_TYPES', 'EV_BIG']) expect(names).not.toContain(n);
  });

  it('ends the evaluation with the error a function returns', () => {
    expect(ev('EV_FAIL(1) = BLANK OR TRUE')).toEqual({ value: null, error: 'bad_number' });
  });

  it('gives a lazy function thunks, evaluating only what it reads', () => {
    expect(ev('EV_PICK(TRUE, 1, 1 / 0)')).toEqual({ value: dec('1') });
    expect(ev('EV_PICK(FALSE, 1, 1 / 0)')).toEqual({ value: null, error: 'div_zero' });
  });

  it('passes the checked argument and result types', () => {
    expect(value('EV_TYPES(quantity)')).toBe('["number"] "text" 1');
  });

  it('checks the range of a value a function produces', () => {
    expect(ev('EV_BIG() * 0')).toEqual({ value: null, error: 'overflow' });
  });

  it('throws for a plan naming a function the registry does not have (a bug, not a value error)', () => {
    const ast: Node = { k: 'call', fn: 'EV_NONE', args: [], argTypes: [], type: 'number' };
    expect(() => evaluatePlan(planAround(ast), ctxOf())).toThrow(/EV_NONE/);
  });
});

describe('plans are data', () => {
  it('gives the same result for a JSON copy of the plan', () => {
    const rec: Rec = { [F.quantity]: dec('3'), [F.budget]: eur('2.5'), [F.title]: 'x' };
    for (const src of ['budget * quantity & title', 'quantity / 4 > 0.5 AND title = "x"']) {
      const plan = planOf(src);
      const copy = JSON.parse(JSON.stringify(plan)) as Plan;
      expect(evaluatePlan(copy, ctxOf(rec))).toEqual(evaluatePlan(plan, ctxOf(rec)));
    }
  });

  it('does not change the plan', () => {
    const plan = planOf('customer.region.name & quantity');
    const before = JSON.stringify(plan);
    const via = (path: string[]) => {
      path.push('x');
      return 'n';
    };
    evaluatePlan(plan, ctxOf({}, { via }));
    expect(JSON.stringify(plan)).toBe(before);
  });
});

describe('the value helpers of @erp/formula/eval', () => {
  it('exports the nine helpers the record adapter needs', () => {
    expect(plain(dec('1.50'))).toBe('1.5');
    expect(checkRange(dec('1e30'))).toEqual({ error: 'overflow' });
    expect(checkRange(dec('5'))).toEqual(dec('5'));
    expect(fromJsNumber(0.1)).toEqual(dec('0.1'));
    expect(fromJsNumber(Number.NaN)).toEqual({ error: 'bad_number' });
    expect(toJsNumber(dec('2.5'))).toBe(2.5);
    expect(toStoredNumber(dec('0.1234567890123456789'))).toBe(0.123456789012346);
    expect(toMinor(eur('10.50'), 2)).toBe(1050);
    expect(toMinor(eur('10.505'), 2)).toBeUndefined();
    expect(fromMinor(1050, 'EUR', 2)).toEqual(eur('10.5'));
    expect(roundMoney(eur('15.375'), 2)).toEqual(eur('15.38'));
  });
});
