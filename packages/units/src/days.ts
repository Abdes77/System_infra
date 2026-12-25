// Days as text, `YYYY-MM-DD`. The signatures are final (TIP9S01); TIP9S04 writes the rules.
import { pending } from './pending.ts';

/** Whether `text` is a day that exists. */
export function isDay(text: string): boolean {
  return pending('TIP9S04', text);
}

/** Whole days from one day to the other. `UnitRefusal`: `day_invalid`. */
export function daysBetween(from: string, to: string): number {
  return pending('TIP9S04', from, to);
}
