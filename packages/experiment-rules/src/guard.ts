// The guard: which version an act is done with, and in which version the unit counts (rules section 8, Q43.708).
// Whatever is unknown, late, dropped or refused ends at the old version `a`. That holds too for a member that is
// missing or of another type than the contract says: a switch lets a challenger through only when it says `false`.
import { isCount, isKey } from './check.ts';
import { MAX_READ_AGE_MS } from './constants.ts';
import type { GuardAnswer, GuardInput, Key } from './contract.ts';

/** What the lines of the table ask for, before the limits are looked at. */
type Wanted = { key: Key; why: GuardAnswer['why']; counts: Key | null };

const STATES: readonly unknown[] = ['running', 'waits', 'watching'];

/**
 * Whether what was read may still be relied on: the watch goes on, the limits are the ones the test was watched
 * with, and the reading is fresh. Said as what must hold, so that a time that cannot be read (`NaN`) pauses.
 */
function isWatched(open: NonNullable<GuardInput['open']>, input: GuardInput): boolean {
  const now = Date.parse(input.now);
  return (
    STATES.includes(open.state) &&
    now < Date.parse(open.watchedUntil) &&
    // Two that are both missing are equal too.
    isCount(input.limitsRev) &&
    input.limitsRev === open.limitsRev &&
    Math.abs(now - Date.parse(input.readAt)) <= MAX_READ_AGE_MS
  );
}

/** Lines 1 to 6: the first that fits. No line gives a version out: `chooseVersion` does, after the check. */
function wantedVersion(input: GuardInput): Wanted {
  const { open } = input;
  if (!open) return { key: 'a', why: 'no_test', counts: null };
  if (input.off !== false) return { key: 'a', why: 'off', counts: null };
  if (open.returnWanted !== false) return { key: 'a', why: 'returning', counts: null };
  if (!isWatched(open, input)) return { key: 'a', why: 'paused', counts: null };
  const drawn = input.takesPart === true ? input.draw() : null;
  if (!isKey(drawn)) {
    const { state, winner, dropped } = open;
    const isInUse = state === 'watching' && isKey(winner) && !dropped.includes(winner);
    return { key: isInUse ? winner : 'a', why: 'not_taking_part', counts: null };
  }
  if (open.dropped.includes(drawn)) return { key: 'a', why: 'dropped', counts: drawn };
  return { key: drawn, why: 'drawn', counts: drawn };
}

/**
 * The version for one act. Every line of the table comes out of `wantedVersion` and passes the one check here, so no
 * line, also one added later, can give out a version that was not asked for. The check is asked at most twice.
 */
export function chooseVersion(input: GuardInput): GuardAnswer {
  const { key, why, counts } = wantedVersion(input);
  const answer = input.check(key);
  if (answer.ok === true) return { give: key, counts, why, touch: null };
  // The first refusal is the one that is reported, also when `a` is refused after it.
  const touch = { key, code: answer.code };
  if (key !== 'a' && input.check('a').ok === true)
    return { give: 'a', counts, why: 'refused', touch };
  return { give: 'none', counts, why: 'none_allowed', touch };
}
