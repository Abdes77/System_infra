// The next move: what the tick does with an open test (rules section 9, Q43.709). Only a clean winner, in the mode
// that allows it, is applied without staff.
import { binomialTail } from './binomial.ts';
import { fail, isAmount, isCount } from './check.ts';
import { MIN_REFUSALS, REFUSAL_RATIO, TOUCH_ERROR, WAIT_DAYS, WATCH_DAYS } from './constants.ts';
import type { Key, Move, MoveInput, Verdict } from './contract.ts';

type Refusals = MoveInput['refusals'];

const DAY_MS = 86_400_000;

const CHALLENGERS: readonly Key[] = ['b', 'c', 'd'];

/**
 * The chance can be 0.001 exactly (3 refusals to none with a tenth of the acts), and "at most 0.001" is then a touch;
 * this much more keeps rounding from deciding it.
 */
const TOUCH_CHANCE = TOUCH_ERROR * (1 + 1e-9);

const rowOf = (refusals: Refusals, code: string, key: Key) =>
  refusals.find((row) => row.code === code && row.key === key);

/** Milliseconds the present state lasts, without the time it was switched off. */
function elapsedMs({ now, since, offMs }: MoveInput): number {
  const end = Date.parse(now);
  const start = Date.parse(since);
  if (Number.isNaN(end)) fail('nextMove', 'now');
  if (Number.isNaN(start)) fail('nextMove', 'since');
  if (!isAmount(offMs)) fail('nextMove', 'offMs');
  return end - start - offMs;
}

/**
 * A row that contradicts itself or the others is refused. Without a row of `a` nothing can be compared: a store that
 * keeps only refusals would switch the rule off unseen [S24]. Two rows of one version and code would each look small.
 */
function checkRefusals(refusals: Refusals): void {
  for (const [i, row] of refusals.entries()) {
    if (!isCount(row.refused)) fail('nextMove', `refusals[${i}].refused`);
    if (!isCount(row.acts)) fail('nextMove', `refusals[${i}].acts`);
    if (rowOf(refusals, row.code, row.key) !== row) fail('nextMove', `refusals[${i}] (repeated)`);
    if (!rowOf(refusals, row.code, 'a')) fail('nextMove', `refusals[${i}] (no row of a)`);
  }
}

/** The code of the first limit by which `key` is refused so much more often than `a` that it is no accident, or null. */
function touchedCode(refusals: Refusals, key: Key): string | null {
  const touched = refusals.find((row) => {
    const base = row.key === key && rowOf(refusals, row.code, 'a');
    if (!base) return false;
    const { refused } = row;
    // Where units are counted, one unit may be refused often [S24].
    const acts = Math.max(row.acts, refused);
    const baseActs = Math.max(base.acts, base.refused);
    return (
      refused >= MIN_REFUSALS &&
      refused * baseActs >= REFUSAL_RATIO * base.refused * acts &&
      binomialTail(refused + base.refused, acts / (acts + baseActs), refused) <= TOUCH_CHANCE
    );
  });
  return touched?.code ?? null;
}

/** Line 4: the winner is in use. */
function whileWatching(input: MoveInput, elapsed: number): Move {
  const { applied, refusals, verdict } = input;
  if (!applied) return fail('nextMove', 'applied');
  const touched = touchedCode(refusals, applied.winner);
  if (touched !== null) return { do: 'return', code: touched };
  const worse = worseCode(verdict, applied.winner);
  if (worse !== null && applied.by !== 'staff') return { do: 'return', code: worse };
  // Before the warning, which would else keep the test open for ever [S21].
  if (elapsed >= WATCH_DAYS * DAY_MS) return { do: 'end', as: 'applied' };
  return worse === null ? { do: 'stay' } : { do: 'warn', code: worse };
}

/** Why the verdict speaks against the winner in use, or null. */
function worseCode(verdict: Verdict | null, winner: Key): string | null {
  if (verdict?.state === 'broken') return 'broken_split';
  const drop = verdict?.drop.find(({ key }) => key === winner);
  return drop ? `worse:${drop.goal}` : null;
}

/** Line 5: units are drawn. */
function whileRunning(input: MoveInput): Move {
  const { verdict, dropped, refusals } = input;
  const state = verdict?.state;
  if (state === 'broken' || state === 'no_better') return { do: 'end', as: state };
  for (const key of CHALLENGERS) {
    const code = dropped.includes(key) ? null : touchedCode(refusals, key);
    if (code !== null) return { do: 'drop', key, code };
  }
  if (verdict === null) return { do: 'stay' };
  // One drop per call; the next call, with `dropped` grown, gets the next one.
  const worse = verdict.drop.find(({ key }) => !dropped.includes(key));
  if (worse) return { do: 'drop', key: worse.key, code: `worse:${worse.goal}` };
  if (state === 'winner') return withWinner(input, verdict);
  return state === 'no_difference' || state === 'undecided'
    ? { do: 'end', as: state }
    : { do: 'stay' };
}

/** Line 5 d. */
function withWinner(input: MoveInput, { winner, leadsDiffer }: Verdict): Move {
  if (winner === null || !CHALLENGERS.includes(winner)) return fail('nextMove', 'verdict.winner');
  // The verdict is older than the drop [S23].
  if (input.dropped.includes(winner)) return { do: 'stay' };
  // Each said as what must hold: a stored verdict that lacks `leadsDiffer` goes to staff.
  const mayApply =
    input.mode === 'ai_applies' && input.limitsComplete === true && leadsDiffer === false;
  return { do: mayApply ? 'apply' : 'wait_for_staff', winner };
}

/** What the tick does now. One move per call. */
export function nextMove(input: MoveInput): Move {
  // Before any other member is looked at, so that a bad figure never holds up an undo [S30].
  if (input.returnCode !== null) return { do: 'return', code: input.returnCode };
  const elapsed = elapsedMs(input);
  checkRefusals(input.refusals);
  if (input.off !== false) return { do: 'stay' };
  if (input.state === 'watching') return whileWatching(input, elapsed);
  if (input.state === 'running') return whileRunning(input);
  if (input.state !== 'waits') return fail('nextMove', 'state');
  // It waits for staff: nothing but time moves it, also not a changed mode.
  return elapsed >= WAIT_DAYS * DAY_MS ? { do: 'end', as: 'declined' } : { do: 'stay' };
}
