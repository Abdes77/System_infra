// The guard: which version an act is done with, and in which version the unit counts (rules section 8, Q43.708).
// Whatever is unknown, late, dropped or refused ends at the old version `a`. That holds too for a member that is
// missing or of another type than the contract says: a switch lets a challenger through only when it says `false`.
import { isCount, isKey } from './check.ts';
import { MAX_READ_AGE_MS } from './constants.ts';
import type { GuardAnswer, GuardInput, Key } from './contract.ts';

/**
 * What the lines of the table ask for, before the limits are looked at. `winner`: the watched one that is in use, when
 * the test may give it now.
 */
type Wanted = {
  key: Key;
  why: GuardAnswer['why'];
  counts: Key | null;
  winner: Key | null;
};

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
  const old = { key: 'a', counts: null, winner: null } as const;
  if (!open) return { ...old, why: 'no_test' };
  if (input.off !== false) return { ...old, why: 'off' };
  if (open.returnWanted !== false) return { ...old, why: 'returning' };
  if (!isWatched(open, input)) return { ...old, why: 'paused' };
  const { state, dropped } = open;
  const isInUse = state === 'watching' && isKey(open.winner) && !dropped.includes(open.winner);
  const winner = isInUse ? open.winner : null;
  const drawn = input.takesPart === true ? input.draw() : null;
  if (!isKey(drawn)) return { key: winner ?? 'a', why: 'not_taking_part', counts: null, winner };
  if (dropped.includes(drawn)) return { key: 'a', why: 'dropped', counts: drawn, winner };
  return { key: drawn, why: 'drawn', counts: drawn, winner };
}

/**
 * The version for one act. Every line of the table comes out of `wantedVersion` and passes the one check here, so no
 * line, also one added later, can give out a version that was not asked for. The check is asked at most twice: a version
 * that is refused gives way to `a`, and `a` to the watched winner in use.
 */
export function chooseVersion(input: GuardInput): GuardAnswer {
  const { key, why, counts, winner } = wantedVersion(input);
  const answer = input.check(key);
  if (answer.ok === true) return { give: key, counts, why, touch: null };
  // The first refusal is the one that is reported, also when the other version is refused after it.
  const touch = { key, code: answer.code };
  const other = key === 'a' ? winner : 'a';
  if (other !== null && input.check(other).ok === true)
    return { give: other, counts, why: 'refused', touch };
  return { give: 'none', counts, why: 'none_allowed', touch };
}
