// Date functions (docs/FORMULAS.md "Date functions", "Dates, date-times and durations", "Time
// zones"; design 4.3): `DATE`, `DATETIME`, `YEAR`, `MONTH`, `DAY`, `WEEKDAY`, `HOUR`, `MINUTE`,
// `DAYS`, `HOURS`, `MINUTES`, `ADDMONTHS`, `STARTOFMONTH`, `ENDOFMONTH`, `DATEDIFF`. Local parts of
// a date-time always come from `Intl.DateTimeFormat` with an explicit zone (the zone argument,
// else `ctx.timeZone`, through `values/dates.ts`); the machine's zone never matters. Dates and
// date-times are both strings at run time, so a function tells them apart by `rt.argTypes`.
import type { Decimal, FnRuntime, FType, FunctionDef } from '../types.ts';
import { decFromInt, truncToInt } from '../values/convert.ts';
import {
  addMonths,
  addMonthsDateTime,
  checkDate,
  dateDiff,
  endOfMonth,
  fromLocal,
  isTimeZone,
  type LocalParts,
  localDate,
  localParts,
  makeDate,
  parseDate,
  parseDateTimeText,
  startOfMonth,
  weekday,
} from '../values/dates.ts';
import { isInteger, isValueError, type ValueError } from '../values/decimal.ts';
import {
  type Duration,
  fromDays,
  fromHours,
  fromMinutes,
  toDays,
  toHours,
  toMinutes,
} from '../values/duration.ts';
import { countOk, mismatch, type TypeResult, type Value, WRONG_ARGUMENTS } from './logic.ts';
import { defineFunction } from './registry.ts';

const BAD_DATE: ValueError = { error: 'bad_date' };
const BAD_NUMBER: ValueError = { error: 'bad_number' };

const isDay = (t: FType | undefined): boolean => t === 'date' || t === 'dateTime';

/** A whole-number argument of a date function: a fraction is `bad_number`; a whole number too
 * large for any date (no JavaScript safe integer) is `bad_date`, the range rule of dates. */
function wholeForDate(d: Decimal): number | ValueError {
  if (!isInteger(d)) return BAD_NUMBER;
  const n = truncToInt(d);
  return n === undefined ? BAD_DATE : n;
}

/** The zone a function reads: its argument at `i` when given, else `ctx.timeZone`. An empty
 * zone argument is `null` (an empty argument gives an empty result); an unknown zone is
 * `bad_date`. */
function zoneArg(args: Value[], i: number, rt: FnRuntime): string | null | ValueError {
  if (args.length <= i) return isTimeZone(rt.ctx.timeZone) ? rt.ctx.timeZone : BAD_DATE;
  const z = args[i] ?? null;
  if (z === null) return null;
  return isTimeZone(z as string) ? (z as string) : BAD_DATE;
}

/** The calendar day of a date or of a date-time's local date in `zone`. */
function dayOf(v: string, type: FType | undefined, zone: string): string | ValueError {
  return type === 'dateTime' ? localDate(v, zone) : checkDate(v);
}

/** Type rule of `f(d [, zone])`: `d` one of `accept`, `zone` text. */
function dayAndZone(accept: (t: FType | undefined) => boolean, result: FType) {
  return (args: FType[]): TypeResult => {
    if (!countOk(args.length, 1, 2)) return WRONG_ARGUMENTS;
    if (!accept(args[0])) return mismatch(0);
    if (args.length === 2 && args[1] !== 'text') return mismatch(1);
    return result;
  };
}

/** Runs `f(d [, zone])` on the calendar day of `d` (a date, or a date-time's local date). */
function onDay(
  name: string,
  result: 'number' | 'date',
  fn: (day: string) => Decimal | string | ValueError,
): FunctionDef {
  return {
    name,
    params: ['date', 'zone'],
    returns: result,
    minArgs: 1,
    maxArgs: 2,
    typeOf: dayAndZone(isDay, result),
    run(args, rt) {
      const a = args as Value[];
      if (a.includes(null)) return null;
      // A date reads no local time: `ctx.timeZone` is not consulted, but a zone argument given
      // is still checked (docs/DECISIONS.md, T07BS10).
      const isDateTime = rt.argTypes[0] === 'dateTime';
      const zone = isDateTime || a.length > 1 ? zoneArg(a, 1, rt) : 'UTC';
      if (zone === null || isValueError(zone)) return zone;
      const day = dayOf(a[0] as string, rt.argTypes[0], zone);
      return isValueError(day) ? day : fn(day);
    },
  };
}

/** Runs `f(date_time [, zone])` on the local parts of the instant in the zone. */
function onLocalTime(name: string, part: (p: LocalParts) => number): FunctionDef {
  return {
    name,
    params: ['date_time', 'zone'],
    returns: 'number',
    minArgs: 1,
    maxArgs: 2,
    typeOf: dayAndZone((t) => t === 'dateTime', 'number'),
    run(args, rt) {
      const a = args as Value[];
      if (a.includes(null)) return null;
      const zone = zoneArg(a, 1, rt);
      if (zone === null || isValueError(zone)) return zone;
      const p = localParts(a[0] as string, zone);
      return isValueError(p) ? p : decFromInt(part(p));
    },
  };
}

// ---- DATE, DATETIME ------------------------------------------------------------------------

defineFunction({
  name: 'DATE',
  params: ['year', 'month', 'day'],
  returns: 'date',
  minArgs: 1,
  maxArgs: 3,
  typeOf(args) {
    if (!countOk(args.length, 1, 3)) return WRONG_ARGUMENTS;
    if (args.length === 3) {
      const bad = args.findIndex((t) => t !== 'number');
      return bad === -1 ? 'date' : mismatch(bad);
    }
    if (args.length === 1)
      return args[0] === 'text' || args[0] === 'dateTime' ? 'date' : mismatch(0);
    // Two arguments: `DATE(date_time, zone)` only.
    if (args[0] === 'number') return WRONG_ARGUMENTS;
    if (args[0] !== 'dateTime') return mismatch(0);
    return args[1] === 'text' ? 'date' : mismatch(1);
  },
  run(args, rt) {
    const a = args as Value[];
    if (a.includes(null)) return null;
    if (a.length === 3) {
      const parts: number[] = [];
      for (const v of a) {
        const n = wholeForDate(v as Decimal);
        if (isValueError(n)) return n;
        parts.push(n);
      }
      return makeDate(parts[0] as number, parts[1] as number, parts[2] as number);
    }
    if (rt.argTypes[0] === 'text') return checkDate(a[0] as string);
    const zone = zoneArg(a, 1, rt);
    if (zone === null || isValueError(zone)) return zone;
    return localDate(a[0] as string, zone);
  },
});

defineFunction({
  name: 'DATETIME',
  params: ['date', 'hour', 'minute', 'zone'],
  returns: 'dateTime',
  minArgs: 1,
  maxArgs: 4,
  typeOf(args) {
    if (args.length === 1) return args[0] === 'text' ? 'dateTime' : mismatch(0);
    if (!countOk(args.length, 3, 4)) return WRONG_ARGUMENTS;
    if (args[0] !== 'date') return mismatch(0);
    if (args[1] !== 'number') return mismatch(1);
    if (args[2] !== 'number') return mismatch(2);
    if (args.length === 4 && args[3] !== 'text') return mismatch(3);
    return 'dateTime';
  },
  run(args, rt) {
    const a = args as Value[];
    if (a.includes(null)) return null;
    if (a.length === 1) return parseDateTimeText(a[0] as string);
    const hour = wholeForDate(a[1] as Decimal);
    if (isValueError(hour)) return hour;
    const minute = wholeForDate(a[2] as Decimal);
    if (isValueError(minute)) return minute;
    const zone = zoneArg(a, 3, rt);
    if (zone === null || isValueError(zone)) return zone;
    return fromLocal(a[0] as string, hour, minute, zone);
  },
});

// ---- YEAR, MONTH, DAY, WEEKDAY, HOUR, MINUTE -----------------------------------------------

/** A part of a valid day `YYYY-MM-DD` as a number. */
function dayPart(part: 'y' | 'm' | 'd') {
  return (day: string): Decimal | ValueError => {
    const p = parseDate(day);
    return p === undefined ? BAD_DATE : decFromInt(p[part]);
  };
}

defineFunction(onDay('YEAR', 'number', dayPart('y')));
defineFunction(onDay('MONTH', 'number', dayPart('m')));
defineFunction(onDay('DAY', 'number', dayPart('d')));
defineFunction(
  onDay('WEEKDAY', 'number', (day) => {
    const w = weekday(day);
    return isValueError(w) ? w : decFromInt(w);
  }),
);
defineFunction(onLocalTime('HOUR', (p) => p.hour));
defineFunction(onLocalTime('MINUTE', (p) => p.minute));

// ---- DAYS, HOURS, MINUTES ------------------------------------------------------------------

function durationFunction(
  name: string,
  make: (n: Decimal) => Duration | ValueError,
  measure: (d: Duration) => Decimal | ValueError,
): FunctionDef {
  return {
    name,
    params: ['value'],
    returns: 'duration for a number, number for a duration',
    minArgs: 1,
    maxArgs: 1,
    typeOf(args) {
      if (!countOk(args.length, 1, 1)) return WRONG_ARGUMENTS;
      if (args[0] === 'number') return 'duration';
      if (args[0] === 'duration') return 'number';
      return mismatch(0);
    },
    run(args, rt) {
      const x = (args as Value[])[0] ?? null;
      if (x === null) return null;
      return rt.argTypes[0] === 'duration' ? measure(x as Duration) : make(x as Decimal);
    },
  };
}

defineFunction(durationFunction('DAYS', fromDays, toDays));
defineFunction(durationFunction('HOURS', fromHours, toHours));
defineFunction(durationFunction('MINUTES', fromMinutes, toMinutes));

// ---- ADDMONTHS, STARTOFMONTH, ENDOFMONTH ---------------------------------------------------

defineFunction({
  name: 'ADDMONTHS',
  params: ['date', 'months'],
  returns: 'the type of date',
  minArgs: 2,
  maxArgs: 2,
  typeOf(args) {
    if (!countOk(args.length, 2, 2)) return WRONG_ARGUMENTS;
    if (!isDay(args[0])) return mismatch(0);
    if (args[1] !== 'number') return mismatch(1);
    return args[0] as FType;
  },
  run(args, rt) {
    const a = args as Value[];
    if (a.includes(null)) return null;
    const n = wholeForDate(a[1] as Decimal);
    if (isValueError(n)) return n;
    const d = a[0] as string;
    if (rt.argTypes[0] !== 'dateTime') return addMonths(d, n);
    return isTimeZone(rt.ctx.timeZone) ? addMonthsDateTime(d, n, rt.ctx.timeZone) : BAD_DATE;
  },
});

defineFunction(onDay('STARTOFMONTH', 'date', startOfMonth));
defineFunction(onDay('ENDOFMONTH', 'date', endOfMonth));

// ---- DATEDIFF ------------------------------------------------------------------------------

defineFunction({
  name: 'DATEDIFF',
  params: ['start', 'end', 'unit'],
  returns: 'number',
  minArgs: 3,
  maxArgs: 3,
  typeOf(args) {
    if (!countOk(args.length, 3, 3)) return WRONG_ARGUMENTS;
    if (!isDay(args[0])) return mismatch(0);
    if (args[1] !== args[0]) return mismatch(1);
    if (args[2] !== 'text') return mismatch(2);
    return 'number';
  },
  run(args, rt) {
    const a = args as Value[];
    if (a.includes(null)) return null;
    return dateDiff(a[0] as string, a[1] as string, a[2] as string, rt.ctx.timeZone);
  },
});
