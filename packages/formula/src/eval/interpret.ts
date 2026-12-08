// The interpreter (docs/FORMULAS.md "Evaluation", "Errors", "Empty values", "Operators",
// "Limits"; design 2.16 to 2.18). It walks a plan, which is data: nothing in it becomes code.
// Functions are found by `Map` lookup in the registry, fields and variables come through the
// context's functions, and no property of a host object is read by a name from a formula
// (variables are read with `Object.hasOwn`). Synchronous and pure for a given context.

import { lookupFunction } from '../functions/registry.ts';
import { rollupKey } from '../keys.ts';
import type {
  BinOp,
  Decimal,
  EvalContext,
  EvalResult,
  FnRuntime,
  FType,
  FValue,
  Node,
  Plan,
} from '../types.ts';
import { FORMULA_LIMITS } from '../types.ts';
import {
  addDurationToDate,
  addDurationToDateTime,
  subDates,
  subDateTimes,
} from '../values/dates.ts';
import {
  add,
  checkRange,
  cmp,
  dec,
  div,
  isValueError,
  mul,
  neg,
  sub,
  type ValueError,
} from '../values/decimal.ts';
import {
  addDuration,
  cmpDuration,
  type Duration,
  divDuration,
  mulDuration,
  negDuration,
  subDuration,
} from '../values/duration.ts';
import {
  addMoney,
  cmpMoney,
  divMoney,
  divMoneyByMoney,
  eqMoney,
  type Money,
  mulMoney,
  negMoney,
  subMoney,
} from '../values/money.ts';
import { charCount, checkTextSize, toText } from '../values/text.ts';
import { checkProduced, checkSize, EvalStop, Meter, stop } from './limits.ts';

type Value = FValue | null;
type Kind = 'text' | 'boolean' | 'number' | 'money' | 'duration' | 'list';
type CallNode = Extract<Node, { k: 'call' }>;

/** What a value is, by its shape (types are checked before evaluation). Text, dates, date-times
 * and ids are strings. */
function kindOf(v: FValue): Kind {
  if (typeof v === 'string') return 'text';
  if (typeof v === 'boolean') return 'boolean';
  if (Array.isArray(v)) return 'list';
  if (Object.hasOwn(v, 'currency')) return 'money';
  if (Object.hasOwn(v, 'ms')) return 'duration';
  return 'number';
}

/** The empty text and the empty list are the empty value. */
function normal(v: Value | undefined): Value {
  if (v === undefined || v === '') return null;
  if (Array.isArray(v) && v.length === 0) return null;
  return v;
}

/** A value of the value layer, or the end of the evaluation with its error. */
function ok<T>(r: T | ValueError): T {
  if (isValueError(r)) stop(r.error);
  return r as T;
}

/** A date-time is stored as an ISO instant (with a `T`); a date as `YYYY-MM-DD`. */
const isDateTimeText = (s: string): boolean => s.includes('T');

function bug(what: string): never {
  throw new TypeError(`formula plan: ${what}`);
}

/** The text form a value of its own kind writes (`&`). */
const TEXT_TYPE: Record<Exclude<Kind, 'list'>, FType> = {
  text: 'text',
  boolean: 'boolean',
  number: 'number',
  money: 'money',
  duration: 'duration',
};

class Interpreter {
  constructor(
    private readonly ctx: EvalContext,
    private readonly meter: Meter,
  ) {}

  run(node: Node): Value {
    this.meter.step();
    switch (node.k) {
      case 'num':
        return ok(checkRange(dec(node.v)));
      case 'text':
        return normal(node.v);
      case 'bool':
        return node.v === true;
      case 'blank':
        return null;
      case 'field':
        if (node.via === undefined) return normal(this.ctx.field(node.id));
        return this.ctx.via === undefined ? null : normal(this.ctx.via([...node.via], node.id));
      case 'var':
        return this.variable(node.name, node.fieldId);
      case 'option':
        return node.id;
      case 'rollup':
        return this.ctx.rollup === undefined ? null : normal(this.ctx.rollup(rollupKey(node)));
      case 'un':
        return this.unary(node.op, node.a);
      case 'bin':
        return this.binary(node.op, node.l, node.r);
      case 'call':
        return this.call(node);
      default:
        return bug(`a "${(node as { k: string }).k}" node cannot be evaluated`);
    }
  }

  /** `ctx.vars` read with `Object.hasOwn`; a function member is called with the field id. */
  private variable(name: string, fieldId: string | undefined): Value {
    const vars = this.ctx.vars;
    if (vars === undefined || vars === null || !Object.hasOwn(vars, name)) return null;
    const v = vars[name];
    if (typeof v === 'function') return fieldId === undefined ? null : normal(v(fieldId));
    return fieldId === undefined ? normal(v) : null;
  }

  private unary(op: '-' | 'not', a: Node): Value {
    const x = this.run(a);
    if (op === 'not') return x !== true;
    if (x === null) return null;
    switch (kindOf(x)) {
      case 'number':
        return neg(x as Decimal);
      case 'money':
        return negMoney(x as Money);
      case 'duration':
        return negDuration(x as Duration);
      default:
        return bug('unary - of a value that is no number, money or duration');
    }
  }

  private binary(op: BinOp, l: Node, r: Node): Value {
    if (op === 'and') return this.run(l) === true ? this.run(r) === true : false;
    if (op === 'or') return this.run(l) === true ? true : this.run(r) === true;
    const a = this.run(l);
    const b = this.run(r);
    switch (op) {
      case '=':
        return equal(a, b);
      case '<>':
        return !equal(a, b);
      case '<':
        return order(a, b, (c) => c < 0);
      case '<=':
        return order(a, b, (c) => c <= 0);
      case '>':
        return order(a, b, (c) => c > 0);
      case '>=':
        return order(a, b, (c) => c >= 0);
      case '&':
        return this.join(a, b);
      default: {
        if (a === null || b === null) return null;
        const v = arithmetic(op, a, b);
        checkProduced(v);
        return v;
      }
    }
  }

  /** `&`: the text forms of both, empty read as no text; a list reads each element (a step
   * each). The size is checked before the text is built; a result `""` is empty. */
  private join(a: Value, b: Value): Value {
    const x = this.textForm(a);
    const y = this.textForm(b);
    if (checkTextSize(charCount(x) + charCount(y))) stop('limit_size');
    return normal(x + y);
  }

  private textForm(v: Value): string {
    if (v === null) return '';
    const digits = (code: string) => this.ctx.currencyDigits(code);
    if (!Array.isArray(v))
      return ok(toText(v, TEXT_TYPE[kindOf(v) as Exclude<Kind, 'list'>], digits));
    let out = '';
    let chars = 0;
    for (const [i, el] of v.entries()) {
      this.meter.step();
      const t = el === null || Array.isArray(el) ? '' : this.textForm(el);
      const sep = i === 0 ? '' : ', ';
      const n = charCount(t);
      if (checkTextSize(chars + sep.length + n)) stop('limit_size');
      out += sep + t;
      chars += sep.length + n;
    }
    return out;
  }

  /** A call of a registered function: values, or memoised thunks for a lazy one. A returned
   * `{ error }` ends the evaluation; a produced value passes the size and range checks (a value
   * handed through unchanged from an argument was not produced by the call). */
  private call(node: CallNode): Value {
    const def = lookupFunction(node.fn);
    if (def === undefined) return bug(`the function ${node.fn} is not registered`);
    if (node.argTypes === undefined || node.type === undefined) {
      return bug(`the call of ${node.fn} carries no types`);
    }
    const inputs: Value[] = [];
    let args: Value[] | (() => Value)[];
    if (def.lazy === true) {
      args = node.args.map((arg) => {
        let done = false;
        let memo: Value = null;
        return () => {
          if (!done) {
            memo = this.run(arg);
            done = true;
            inputs.push(memo);
          }
          return memo;
        };
      });
    } else {
      args = node.args.map((arg) => this.run(arg));
      inputs.push(...args);
    }
    const meter = this.meter;
    const rt: FnRuntime = {
      ctx: this.ctx,
      argTypes: [...node.argTypes],
      resultType: node.type,
      step(n?: number) {
        meter.step(n);
      },
    };
    const out = def.run(args, rt);
    if (isValueError(out)) stop(out.error);
    const v = normal(out as Value);
    if (v !== null && !inputs.includes(v)) checkProduced(v);
    return v;
  }
}

/** `=`: two values of one type, compared by value; an empty operand gives false. */
function equal(a: Value, b: Value): boolean {
  if (a === null || b === null) return false;
  const k = kindOf(a);
  if (k !== kindOf(b)) return bug(`= of a ${k} and a ${kindOf(b)}`);
  switch (k) {
    case 'text':
    case 'boolean':
      return a === b;
    case 'number':
      return cmp(a as Decimal, b as Decimal) === 0;
    case 'money':
      return eqMoney(a as Money, b as Money);
    case 'duration':
      return cmpDuration(a as Duration, b as Duration) === 0;
    default:
      return bug('= of two lists');
  }
}

/** `<`, `<=`, `>`, `>=`: false with an empty operand or money in two currencies. Text, dates and
 * date-times (stored ISO forms) order by UTF-16 code units. */
function order(a: Value, b: Value, test: (c: number) => boolean): boolean {
  if (a === null || b === null) return false;
  const k = kindOf(a);
  if (k !== kindOf(b)) return bug(`an order of a ${k} and a ${kindOf(b)}`);
  let c: number | undefined;
  switch (k) {
    case 'text':
      c = (a as string) < (b as string) ? -1 : (a as string) > (b as string) ? 1 : 0;
      break;
    case 'number':
      c = cmp(a as Decimal, b as Decimal);
      break;
    case 'money':
      c = cmpMoney(a as Money, b as Money);
      break;
    case 'duration':
      c = cmpDuration(a as Duration, b as Duration);
      break;
    default:
      return bug(`an order of ${k} values`);
  }
  return c !== undefined && test(c);
}

/** `+`, `-`, `*`, `/` of two values (the table of docs/FORMULAS.md "Arithmetic"). */
function arithmetic(op: BinOp, a: FValue, b: FValue): FValue {
  const ka = kindOf(a);
  const kb = kindOf(b);
  const pair = `${ka} ${op} ${kb}`;
  switch (pair) {
    case 'number + number':
      return add(a as Decimal, b as Decimal);
    case 'number - number':
      return sub(a as Decimal, b as Decimal);
    case 'number * number':
      return mul(a as Decimal, b as Decimal);
    case 'number / number':
      return ok(div(a as Decimal, b as Decimal));
    case 'money + money':
      return ok(addMoney(a as Money, b as Money));
    case 'money - money':
      return ok(subMoney(a as Money, b as Money));
    case 'money * number':
      return ok(mulMoney(a as Money, b as Decimal));
    case 'number * money':
      return ok(mulMoney(b as Money, a as Decimal));
    case 'money / number':
      return ok(divMoney(a as Money, b as Decimal));
    case 'money / money':
      return ok(divMoneyByMoney(a as Money, b as Money));
    case 'duration + duration':
      return ok(addDuration(a as Duration, b as Duration));
    case 'duration - duration':
      return ok(subDuration(a as Duration, b as Duration));
    case 'duration * number':
      return ok(mulDuration(a as Duration, b as Decimal));
    case 'number * duration':
      return ok(mulDuration(b as Duration, a as Decimal));
    case 'duration / number':
      return ok(divDuration(a as Duration, b as Decimal));
    case 'text + duration':
    case 'text - duration': {
      const s = a as string;
      const sign = op === '+' ? 1 : -1;
      return isDateTimeText(s)
        ? ok(addDurationToDateTime(s, b as Duration, sign))
        : ok(addDurationToDate(s, b as Duration, sign));
    }
    case 'text - text': {
      const x = a as string;
      const y = b as string;
      return isDateTimeText(x) || isDateTimeText(y) ? ok(subDateTimes(x, y)) : ok(subDates(x, y));
    }
    default:
      return bug(`no rule for ${pair}`);
  }
}

/**
 * Evaluates a plan. Returns `{ value }`, or `{ value: null, error }` for a value error or a
 * limit. Never throws for either; any other exception is a bug in the plan or a function.
 */
export function evaluatePlan(plan: Plan, ctx: EvalContext): EvalResult {
  const meter = new Meter(ctx.deadlineMs ?? FORMULA_LIMITS.deadlineServerMs);
  try {
    const value = new Interpreter(ctx, meter).run(plan.ast);
    checkSize(value);
    return { value };
  } catch (e) {
    if (e instanceof EvalStop) return { value: null, error: e.code };
    throw e;
  }
}
