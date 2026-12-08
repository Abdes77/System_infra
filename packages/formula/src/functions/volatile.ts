// Volatile functions (docs/FORMULAS.md "Volatile functions", "Time zones"; design 4.3): `NOW`,
// `TODAY`, `CURRENT_USER`. Each reads the evaluation context only (`ctx.now`, `ctx.today`,
// `ctx.userId`), never the machine's clock or zone; `volatile: true` makes the plan volatile and
// needs `allow.volatile`.
import type { FunctionDef } from '../types.ts';
import { checkDate, msToDateTime } from '../values/dates.ts';
import { countOk, WRONG_ARGUMENTS } from './logic.ts';
import { defineFunction } from './registry.ts';

function noArguments(
  name: string,
  result: 'dateTime' | 'date' | 'user',
  run: FunctionDef['run'],
): FunctionDef {
  return {
    name,
    params: [],
    returns: result,
    volatile: true,
    minArgs: 0,
    maxArgs: 0,
    typeOf: (args) => (countOk(args.length, 0, 0) ? result : WRONG_ARGUMENTS),
    run,
  };
}

/** `ctx.now` as a date-time (ISO in UTC); an invalid `Date` or one outside the valid range is
 * `bad_date`. */
defineFunction(
  noArguments('NOW', 'dateTime', (_args, rt) => {
    const ms = rt.ctx.now.getTime();
    return Number.isSafeInteger(ms) ? msToDateTime(ms) : { error: 'bad_date' };
  }),
);

/** `ctx.today` as a date, the same day the condition format's `today` has. */
defineFunction(noArguments('TODAY', 'date', (_args, rt) => checkDate(rt.ctx.today)));

/** `ctx.userId` as a user; empty when nobody is signed in. */
defineFunction(noArguments('CURRENT_USER', 'user', (_args, rt) => rt.ctx.userId));
