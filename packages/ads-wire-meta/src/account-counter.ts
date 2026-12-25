// What an account has spent by Meta's own count, also when it has no limit. `getAccount` tells the
// count only beside a limit, but every limit is worked out from it, the first one too. Meta on
// `amount_spent`: "with respect to `spend_cap`. Or total amount in the absence of `spend_cap`."
import { idOf, part, readText, roundedDown, wholeNumber } from './answers.ts';
import { member, readAnswer, refused } from './errors.ts';
import { checkDigits, fromMeta, unlessWrongCurrency } from './money.ts';
import { actPath, getRequest } from './request.ts';
import { currencyUnit } from './tables.ts';
import type { WireContext, WireOperation } from './wire.ts';

export interface MetaAccountCounter {
  /** What Meta counts as spent, rounded down. */
  counterMinor: number;
  /** null: no limit stands there. */
  limitMinor: number | null;
}

/**
 * Null when the amounts are in another currency than asked for, or in one Meta does not list. Rounded
 * down where Meta counts finer than we do: a count that is too low takes more off the next limit, one
 * that is too high would let a rest of up to one unit out. (`getAccount` rounds what was spent up.)
 */
function readCounter(ctx: WireContext, json: unknown): MetaAccountCounter | null {
  if (idOf(member(json, 'account_id')) !== ctx.accountId) {
    throw new Error('account_id is not that of the account asked');
  }
  const { currency, currencyDigits } = ctx;
  checkDigits(ctx);
  const theirs = readText(json, 'currency');
  if (!/^[A-Z]{3}$/.test(theirs)) throw new Error('currency is none');
  if (theirs !== currency || currencyUnit(currency) === null) return null;
  const amountOf = (name: string): number => {
    const value = member(json, name);
    const minor = roundedDown((rounding) => fromMeta(value, currency, currencyDigits, rounding));
    if (minor === null) throw new Error(`${name} is no amount`);
    return minor;
  };
  const limit = part(json, 'spend_cap');
  return {
    counterMinor: amountOf('amount_spent'),
    limitMinor: limit === undefined || wholeNumber(limit) === 0 ? null : amountOf('spend_cap'),
  };
}

export const readAccountCounter: WireOperation<Record<string, never>, MetaAccountCounter> = {
  effect: 'read',
  build: (ctx) => {
    checkDigits(ctx);
    return getRequest(actPath(ctx.accountId), {
      fields: 'account_id,currency,spend_cap,amount_spent',
    });
  },
  parse: (ctx, _input, response) => {
    const answer = unlessWrongCurrency(
      ctx,
      readAnswer(response, (json) => readCounter(ctx, json)),
    );
    if (!answer.ok) return answer;
    const { value } = answer;
    if (value !== null) return { ok: true, value };
    const why =
      'the account has another currency than the one asked for, or one Meta does not list';
    return { ok: false, error: refused('bad_currency', why) };
  },
};
