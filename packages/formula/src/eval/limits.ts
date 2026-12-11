// Counted limits of an evaluation (docs/FORMULAS.md "Limits", "Steps", "Size", "Time", "Overflow";
// design 2.17). Counting is the same in browser and server; the clock is the second line, read
// only every `checkEvery` steps. A limit ends the evaluation by throwing the private `EvalStop`,
// which only `evaluatePlan` catches.
import { FORMULA_LIMITS, type FormulaErrorCode, type FValue } from '../types.ts';
import { checkRange, isValueError } from '../values/decimal.ts';
import { charCount, checkTextSize } from '../values/text.ts';

/** The sentinel that unwinds an evaluation stopped by a limit or a value error. */
export class EvalStop {
  constructor(readonly code: FormulaErrorCode) {}
}

/** Ends the evaluation with `code`. */
export function stop(code: FormulaErrorCode): never {
  throw new EvalStop(code);
}

/** Steps and the clock of one evaluation. */
export class Meter {
  private steps = 0;
  private nextCheck: number = FORMULA_LIMITS.checkEvery;
  private readonly start: number;

  /**
   * `clock` is the time source in milliseconds; without it (production) the meter reads
   * `performance.now()` at each check. A test passes its own clock to make the time check
   * deterministic (`EvalContext.clock`).
   */
  constructor(
    private readonly deadlineMs: number,
    private readonly clock?: () => number,
  ) {
    this.start = this.now();
  }

  private now(): number {
    return this.clock === undefined ? performance.now() : this.clock();
  }

  /** The steps counted so far. */
  get count(): number {
    return this.steps;
  }

  /**
   * Counts `n` steps (one per node evaluated, one per list element read or produced). Over
   * `stepsMax` is `limit_steps`; each time the count reaches the next multiple of `checkEvery` the
   * clock is read, and an elapsed time of at least the deadline is `limit_time`.
   */
  step(n = 1): void {
    if (typeof n !== 'number' || !(n >= 0) || n % 1 !== 0) {
      throw new RangeError(`a formula step count must be a whole number >= 0, not ${String(n)}`);
    }
    this.steps += n;
    if (this.steps > FORMULA_LIMITS.stepsMax) stop('limit_steps');
    if (this.steps >= this.nextCheck) {
      const every = FORMULA_LIMITS.checkEvery;
      this.nextCheck = this.steps - (this.steps % every) + every;
      if (this.now() - this.start >= this.deadlineMs) stop('limit_time');
    }
  }
}

/** `limit_size` for a text over `textResultMax` characters or a list over `listMax` elements. */
export function checkSize(value: FValue | null): void {
  if (typeof value === 'string') {
    // A text of at most `textResultMax` UTF-16 units has at most that many characters.
    if (value.length > FORMULA_LIMITS.textResultMax && checkTextSize(charCount(value))) {
      stop('limit_size');
    }
  } else if (Array.isArray(value)) {
    if (value.length > FORMULA_LIMITS.listMax) stop('limit_size');
  }
}

/**
 * The checks of every value an operator or a function produces: its size, and for a number, a
 * money amount or a duration its range (`overflow`, |x| >= 10^30).
 */
export function checkProduced(value: FValue | null): void {
  if (value === null || typeof value !== 'object') {
    checkSize(value);
    return;
  }
  if (Array.isArray(value)) {
    checkSize(value);
    return;
  }
  const amount = Object.hasOwn(value, 'amount')
    ? (value as { amount: FValue }).amount
    : Object.hasOwn(value, 'ms')
      ? (value as { ms: FValue }).ms
      : value;
  if (isValueError(checkRange(amount as Parameters<typeof checkRange>[0]))) stop('overflow');
}
