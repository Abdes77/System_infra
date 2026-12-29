// What every simulation gets: the functions of the package as one object, and beside them the one
// measure of design 5.4 that the caller makes and not the package. A planted fault (`faults.mjs`)
// is a copy of this object with one function replaced.
import * as automations from '../../../packages/automations/src/index.ts';

export const kernel = {
  ...automations,
  /** The worst 10 minutes of the days that count (design 5.4): what `burstLeast` gets as `highest`.
   * A day is `{ highest, mean }`: its worst 10 minutes and its mean 10 minutes with traffic. */
  highestOfDays: (days) => days.reduce((most, day) => Math.max(most, day.highest), 0),
};
