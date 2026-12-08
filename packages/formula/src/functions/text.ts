// Text functions (docs/FORMULAS.md "Text functions", "Values and text forms", "Size"; design
// 4.3): `CONCAT`, `LEN`, `LOWER`, `UPPER`, `TRIM`, `LEFT`, `RIGHT`, `MID`, `CONTAINS`,
// `STARTSWITH`, `ENDSWITH`, `REPLACE`, `PAD`, `TEXT`, `VALUE`, `LABEL`. Characters are Unicode
// code points. A function that may build a long text (`CONCAT`, `PAD`, `REPLACE`) checks the
// size before it builds it.
import { type Decimal, type FnRuntime, FORMULA_LIMITS, type FType } from '../types.ts';
import { decFromInt, parseNumberText } from '../values/convert.ts';
import { isValueError, type ValueError } from '../values/decimal.ts';
import { charCount, checkTextSize, toText } from '../values/text.ts';
import {
  countOk,
  isChoiceType,
  mismatch,
  type TypeResult,
  VARIADIC,
  type Value,
  WRONG_ARGUMENTS,
} from './logic.ts';
import { countArg, wholeArg } from './number.ts';
import { defineFunction } from './registry.ts';

const LIMIT_SIZE: ValueError = { error: 'limit_size' };

/** A type rule: exactly the parameter types `want` (in order, `min` of them required), giving
 * `result`. */
function params(want: FType[], min: number, result: FType) {
  return (args: FType[]): TypeResult => {
    if (!countOk(args.length, min, want.length)) return WRONG_ARGUMENTS;
    for (let i = 0; i < args.length; i++) if (args[i] !== want[i]) return mismatch(i);
    return result;
  };
}

/** The text form of argument `i`; a list counts one step per element. */
function textForm(v: Value, i: number, rt: FnRuntime): string | ValueError {
  if (Array.isArray(v)) rt.step(v.length);
  const type = rt.argTypes[i] ?? 'text';
  return toText(v, type, (code) => rt.ctx.currencyDigits(code));
}

/** The code points of a text. */
const chars = (s: string): string[] => Array.from(s);

// ---- CONCAT, LEN, LOWER, UPPER, TRIM -------------------------------------------------------

defineFunction({
  name: 'CONCAT',
  params: ['value1', 'value2'],
  returns: 'text',
  minArgs: 1,
  maxArgs: VARIADIC,
  typeOf(args) {
    return countOk(args.length, 1, VARIADIC) ? 'text' : WRONG_ARGUMENTS;
  },
  run(args, rt) {
    const parts: string[] = [];
    let size = 0;
    for (const [i, v] of (args as Value[]).entries()) {
      const t = textForm(v, i, rt);
      if (isValueError(t)) return t;
      size += charCount(t);
      if (checkTextSize(size)) return LIMIT_SIZE;
      parts.push(t);
    }
    return parts.join('');
  },
});

defineFunction({
  name: 'LEN',
  params: ['text'],
  returns: 'number',
  minArgs: 1,
  maxArgs: 1,
  typeOf: params(['text'], 1, 'number'),
  run(args) {
    const t = (args as Value[])[0] ?? null;
    return decFromInt(t === null ? 0 : charCount(t as string));
  },
});

function textToText(name: string, f: (s: string) => string): void {
  defineFunction({
    name,
    params: ['text'],
    returns: 'text',
    minArgs: 1,
    maxArgs: 1,
    typeOf: params(['text'], 1, 'text'),
    run(args) {
      const t = (args as Value[])[0] ?? null;
      return t === null ? null : f(t as string);
    },
  });
}

textToText('LOWER', (s) => s.toLowerCase());
textToText('UPPER', (s) => s.toUpperCase());
textToText('TRIM', (s) => s.trim());

// ---- LEFT, RIGHT, MID ----------------------------------------------------------------------

function cutFunction(name: 'LEFT' | 'RIGHT'): void {
  defineFunction({
    name,
    params: ['text', 'count'],
    returns: 'text',
    minArgs: 2,
    maxArgs: 2,
    typeOf: params(['text', 'number'], 2, 'text'),
    run(args) {
      const a = args as Value[];
      if (a.includes(null)) return null;
      const n = countArg(a[1] as Decimal, 0);
      if (isValueError(n)) return n;
      const cs = chars(a[0] as string);
      if (n >= cs.length) return a[0] as string;
      return (name === 'LEFT' ? cs.slice(0, n) : cs.slice(cs.length - n)).join('');
    },
  });
}

cutFunction('LEFT');
cutFunction('RIGHT');

defineFunction({
  name: 'MID',
  params: ['text', 'start', 'count'],
  returns: 'text',
  minArgs: 3,
  maxArgs: 3,
  typeOf: params(['text', 'number', 'number'], 3, 'text'),
  run(args) {
    const a = args as Value[];
    if (a.includes(null)) return null;
    const start = countArg(a[1] as Decimal, 1);
    if (isValueError(start)) return start;
    const n = countArg(a[2] as Decimal, 0);
    if (isValueError(n)) return n;
    const cs = chars(a[0] as string);
    if (start > cs.length) return null;
    return cs.slice(start - 1, start - 1 + n).join('');
  },
});

// ---- CONTAINS, STARTSWITH, ENDSWITH, REPLACE -----------------------------------------------

function matchFunction(name: string, test: (text: string, part: string) => boolean): void {
  defineFunction({
    name,
    params: ['text', 'part'],
    returns: 'boolean',
    minArgs: 2,
    maxArgs: 2,
    typeOf: params(['text', 'text'], 2, 'boolean'),
    run(args) {
      const [t, p] = args as Value[];
      if (t === undefined || t === null) return false;
      if (p === undefined || p === null) return true;
      return test((t as string).toLowerCase(), (p as string).toLowerCase());
    },
  });
}

matchFunction('CONTAINS', (t, p) => t.includes(p));
matchFunction('STARTSWITH', (t, p) => t.startsWith(p));
matchFunction('ENDSWITH', (t, p) => t.endsWith(p));

defineFunction({
  name: 'REPLACE',
  params: ['text', 'find', 'with'],
  returns: 'text',
  minArgs: 3,
  maxArgs: 3,
  typeOf: params(['text', 'text', 'text'], 3, 'text'),
  run(args) {
    const [t, f, w] = args as Value[];
    if (t === undefined || t === null) return null;
    const text = t as string;
    if (f === undefined || f === null) return text;
    const find = f as string;
    // An empty find would never move on; the interpreter never passes one (empty is null).
    if (find.length === 0) return text;
    const by = w === undefined || w === null ? '' : (w as string);
    let hits = 0;
    for (let at = text.indexOf(find); at >= 0; at = text.indexOf(find, at + find.length)) hits++;
    if (hits === 0) return text;
    const size = charCount(text) + hits * (charCount(by) - charCount(find));
    if (checkTextSize(size)) return LIMIT_SIZE;
    return text.split(find).join(by);
  },
});

// ---- PAD, TEXT, VALUE, LABEL ---------------------------------------------------------------

defineFunction({
  name: 'PAD',
  params: ['value', 'width', 'fill'],
  returns: 'text',
  minArgs: 2,
  maxArgs: 3,
  typeOf(args) {
    if (!countOk(args.length, 2, 3)) return WRONG_ARGUMENTS;
    if (args[1] !== 'number') return mismatch(1);
    if (args.length === 3 && args[2] !== 'text') return mismatch(2);
    return 'text';
  },
  run(args, rt) {
    const a = args as Value[];
    if (a.includes(null)) return null;
    const width = countArg(a[1] as Decimal, 0);
    if (isValueError(width)) return width;
    // Refused before anything is built.
    if (width > FORMULA_LIMITS.textResultMax) return LIMIT_SIZE;
    const text = textForm(a[0] as Value, 0, rt);
    if (isValueError(text)) return text;
    const have = charCount(text);
    if (have >= width) return text;
    const fill = chars(a.length === 3 ? (a[2] as string) : ' ');
    const missing = width - have;
    const pad: string[] = [];
    for (let i = 0; i < missing; i++) pad.push(fill[i % fill.length] as string);
    return pad.join('') + text;
  },
});

defineFunction({
  name: 'TEXT',
  params: ['value', 'digits'],
  returns: 'text',
  minArgs: 1,
  maxArgs: 2,
  typeOf(args) {
    if (!countOk(args.length, 1, 2)) return WRONG_ARGUMENTS;
    if (args.length === 2 && args[1] !== 'number') return mismatch(1);
    return 'text';
  },
  run(args, rt) {
    const a = args as Value[];
    if (a.includes(null)) return null;
    let places: number | undefined;
    if (a.length === 2) {
      const d = wholeArg(a[1] as Decimal, 0, 20);
      if (isValueError(d)) return d;
      places = d;
    }
    const v = a[0] as Value;
    if (Array.isArray(v)) rt.step(v.length);
    const type = rt.argTypes[0] ?? 'text';
    return toText(v, type, (code) => rt.ctx.currencyDigits(code), places);
  },
});

defineFunction({
  name: 'VALUE',
  params: ['text'],
  returns: 'number',
  minArgs: 1,
  maxArgs: 1,
  typeOf: params(['text'], 1, 'number'),
  run(args) {
    const t = (args as Value[])[0] ?? null;
    return t === null ? null : parseNumberText(t as string);
  },
});

defineFunction({
  name: 'LABEL',
  params: ['choice'],
  returns: 'text',
  label: true,
  minArgs: 1,
  maxArgs: 1,
  typeOf(args) {
    if (!countOk(args.length, 1, 1)) return WRONG_ARGUMENTS;
    const t = args[0] as FType;
    return isChoiceType(t) ? 'text' : mismatch(0);
  },
  run(args) {
    // After the choice, the checker appended the option id and label pairs of its field.
    const a = args as Value[];
    const v = a[0] ?? null;
    if (v === null) return null;
    for (let i = 1; i + 1 < a.length; i += 2) {
      if (a[i] === v) return a[i + 1] ?? v;
    }
    return v;
  },
});
