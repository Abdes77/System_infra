// Money functions (docs/FORMULAS.md "Money functions", "Money"; design 4.3): `MONEY`, `AMOUNT`,
// `CURRENCY`. `MONEY` never rounds; a code that is not three capital letters is `bad_number`.
import type { Decimal } from '../types.ts';
import { CURRENCY_CODE, type Money } from '../values/money.ts';
import { countOk, mismatch, type Value, WRONG_ARGUMENTS } from './logic.ts';
import { defineFunction } from './registry.ts';

defineFunction({
  name: 'MONEY',
  params: ['amount', 'currency'],
  returns: 'money',
  minArgs: 2,
  maxArgs: 2,
  typeOf(args) {
    if (!countOk(args.length, 2, 2)) return WRONG_ARGUMENTS;
    if (args[0] !== 'number') return mismatch(0);
    if (args[1] !== 'text') return mismatch(1);
    return 'money';
  },
  run(args) {
    const [amount, currency] = args as Value[];
    if (amount === undefined || amount === null || currency === undefined || currency === null) {
      return null;
    }
    const code = currency as string;
    if (!CURRENCY_CODE.test(code)) return { error: 'bad_number' };
    return { amount: amount as Decimal, currency: code };
  },
});

defineFunction({
  name: 'AMOUNT',
  params: ['money'],
  returns: 'number',
  minArgs: 1,
  maxArgs: 1,
  typeOf(args) {
    if (!countOk(args.length, 1, 1)) return WRONG_ARGUMENTS;
    return args[0] === 'money' ? 'number' : mismatch(0);
  },
  run(args) {
    const m = (args as Value[])[0] ?? null;
    return m === null ? null : (m as Money).amount;
  },
});

defineFunction({
  name: 'CURRENCY',
  params: ['money'],
  returns: 'text',
  minArgs: 1,
  maxArgs: 1,
  typeOf(args) {
    if (!countOk(args.length, 1, 1)) return WRONG_ARGUMENTS;
    return args[0] === 'money' ? 'text' : mismatch(0);
  },
  run(args) {
    const m = (args as Value[])[0] ?? null;
    return m === null ? null : (m as Money).currency;
  },
});
