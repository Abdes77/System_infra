// The rules that both homes and the staff side ask beside the guard (design part 43, steps of track TAB3): the mode
// in force, the form of a staff list, the engine's own two limits, what a touch does and who may put a version into
// use. As everywhere in the package, every doubt refuses: what must hold is said, so that a missing member refuses.
import { fail, isCount, isKey } from './check.ts';
import { MIN_REFUSALS } from './constants.ts';
import type {
  Facts,
  FactValue,
  GoalRules,
  Key,
  LimitAnswer,
  LimitSpec,
  Mode,
  Origin,
  StaffLimits,
  Verdict,
} from './contract.ts';
import { checkFacts, isOfType, type StaffSpec, staffLimit } from './limits.ts';

type StaffValue = StaffSpec['value'];
type Refusal = Extract<LimitAnswer, { ok: false }>;

const isMode = (value: unknown): value is Mode => value === 'staff_first' || value === 'ai_applies';

const isChallenger = (value: unknown): value is Key => isKey(value) && value !== 'a';

/** The kind's own stored mode, else its family's, else the default; `staff_first` while the list is not complete, whatever is stored. */
export function modeInForce(input: {
  own: Mode | null;
  family: Mode | null;
  isAutomation: boolean;
  complete: boolean;
}): Mode {
  const { own, family, isAutomation, complete } = input;
  if (complete !== true) return 'staff_first';
  if (isMode(own)) return own;
  if (isMode(family)) return family;
  return isAutomation === true ? 'ai_applies' : 'staff_first';
}

const CURRENCY = /^[A-Z]{3}$/;

/**
 * Whether staff write a value of `spec` under `key`; a limit fixed in code takes none. `staffLimit` says which key is
 * read, so that a key that is accepted here is the one the checks look for.
 */
function takes(spec: LimitSpec, key: string): spec is StaffSpec {
  if ('fixed' in spec.value) return false;
  const currency = key.slice(-3);
  if (spec.value.per === 'currency' && !CURRENCY.test(currency)) return false;
  return staffLimit(spec as StaffSpec, {}, currency).key === key;
}

/** What is wrong with `value` for this limit, or null. A bound that cannot be compared with refuses. */
function faultOf({ type, min, max }: StaffValue, value: unknown): string | null {
  if (!isOfType(type, value)) return 'wrong_type';
  if (typeof value !== 'number') return null;
  if (min !== undefined && !(value >= min)) return 'below_min';
  if (max !== undefined && !(value <= max)) return 'above_max';
  return null;
}

/**
 * What is wrong with values staff want to save: `unknown_code`, `wrong_type`, `below_min`, `above_max`. The path is
 * the key; one fault per key. A value has to fit every limit that shares its code.
 */
export function valueFaults(
  specs: readonly LimitSpec[],
  values: Readonly<Record<string, FactValue>>,
): { path: string; code: string }[] {
  // Anything but an object has no keys of its own and would look like a list without faults.
  if (typeof values !== 'object' || values === null || Array.isArray(values)) {
    fail('valueFaults', 'values');
  }
  return Object.keys(values).flatMap((path) => {
    const named = specs.filter((spec): spec is StaffSpec => takes(spec, path));
    if (named.length === 0) return [{ path, code: 'unknown_code' }];
    for (const spec of named) {
      const code = faultOf(spec.value, values[path]);
      if (code !== null) return [{ path, code }];
    }
    return [];
  });
}

const engineLimit = (
  code: string,
  act: string,
  fact: string,
  max: number,
  suggested: number,
): LimitSpec =>
  Object.freeze({
    code,
    kind: 'most' as const,
    act,
    fact,
    op: 'at_most' as const,
    value: Object.freeze({
      staff: true as const,
      type: 'number' as const,
      min: 1,
      max,
      suggested,
    }),
  });

/** The two limits the engine puts on every kind it watches itself, for a test of the AI. */
export const ENGINE_LIMITS: readonly LimitSpec[] = Object.freeze([
  // The challengers' share of a stage, in parts of 10,000.
  engineLimit('test_share_most', 'test.stage', 'challengersShare', 5_000, 2_000),
  // The open tests, the new one counted.
  engineLimit('tests_at_once_most', 'test.start', 'openTests', 100, 3),
]);

const isNotTheAi = (who: unknown): boolean => who === 'staff' || who === 'kind' || who === 'watch';

/**
 * Whether `ENGINE_LIMITS` hold for the start or a new stage of a test: the engine watches it, and the AI wrote it
 * down or moves it now. Said as who is let off: a kind that watches itself, and a test that neither was written
 * nor is moved by the AI. An origin nobody knows is held to them.
 */
export function engineLimitsHold(input: {
  watchedBy: 'engine' | 'kind';
  /** Who wrote the test down, as it is stored. */
  origin: Origin;
  /** Who starts it or begins the stage. */
  by: Origin;
}): boolean {
  const { watchedBy, origin, by } = input;
  if (watchedBy === 'kind') return false;
  return !(isNotTheAi(origin) && isNotTheAi(by));
}

/** The values with 2,000 (20 %) and 3 where staff wrote none. For the check of a start or a stage only, never for `limitsComplete`. */
export function withEngineValues(limits: StaffLimits): StaffLimits {
  // A list that is not there would else become the defaults, which may be wider than what staff wrote.
  if (typeof limits.values !== 'object' || limits.values === null || Array.isArray(limits.values)) {
    fail('withEngineValues', 'values');
  }
  const defaults = Object.fromEntries(
    ENGINE_LIMITS.map((spec) => [spec.code, (spec.value as StaffValue).suggested as FactValue]),
  );
  return { ...limits, values: { ...defaults, ...limits.values } };
}

/** An open test as `touchEffect` and `recheckEffect` see it. */
interface CheckedTest {
  state: 'running' | 'waits' | 'watching';
  watchedBy: 'engine' | 'kind';
  winner: Key | null;
  dropped: readonly Key[];
}

/**
 * What a refused act of version `key` does to an open test besides being counted. A test that waits is taken as one
 * that runs.
 */
export function touchEffect(
  test: CheckedTest,
  key: Key,
  kind: Refusal['kind'],
): 'count' | 'drop' | 'return' {
  if (kind !== 'never' || test.watchedBy !== 'engine' || !isChallenger(key)) return 'count';
  if (test.state === 'watching') return key === test.winner ? 'return' : 'count';
  if (test.state !== 'running' && test.state !== 'waits') return 'count';
  // Without a list nothing says that the version is out already.
  return Array.isArray(test.dropped) && test.dropped.includes(key) ? 'count' : 'drop';
}

const isWatchedWinner = (test: Pick<CheckedTest, 'state' | 'winner'>, key: Key): boolean =>
  test.state === 'watching' && isChallenger(key) && key === test.winner;

/**
 * What `checkFacts` does for this version with a staff limit without a value: a version in use (`a`, a watched
 * winner) is not held to it, any other one is unless the test was started without the value. Null: no test is open.
 */
export function heldTo(
  test: (Pick<CheckedTest, 'state' | 'winner'> & { waived: readonly string[] }) | null,
  key: Key,
): 'skip' | { waived: readonly string[] } {
  if (key === 'a' || (test && isWatchedWinner(test, key))) return 'skip';
  return { waived: test?.waived ?? [] };
}

/**
 * What the list of the staff, as it is now, does to version `key` of an open test, by the facts of one act. Null: the
 * version stays as it is. Unlike a touch a `most` limit moves the test too: every act of the version would be refused.
 * A missing fact or value moves nothing. The version in use (`a`, a watched winner) is not held to a value nobody set;
 * a broken `a` is only counted, because there is nothing to go back to.
 */
export function recheckEffect(
  test: CheckedTest & { waived: readonly string[] },
  key: Key,
  specs: readonly LimitSpec[],
  limits: StaffLimits,
  act: string,
  facts: Facts,
): { effect: 'count' | 'drop' | 'return'; answer: Refusal } | null {
  if (test.watchedBy !== 'engine' || !isKey(key)) return null;
  if (Array.isArray(test.dropped) && test.dropped.includes(key)) return null;
  const answer = checkFacts(specs, limits, act, facts, heldTo(test, key));
  if (answer.ok || (answer.kind !== 'never' && answer.kind !== 'most')) return null;
  const effect = key === 'a' ? 'count' : isWatchedWinner(test, key) ? 'return' : 'drop';
  return { effect, answer };
}

/** Whether `code` is what a `most` limit of the kind is refused with; one per currency names the currency. */
const isOfMostLimit = (specs: readonly LimitSpec[], code: string): boolean =>
  specs.some((spec) => {
    if (spec.kind !== 'most') return false;
    const isPerCurrency = 'staff' in spec.value && spec.value.per === 'currency';
    return isPerCurrency ? takes(spec, code) : spec.code === code;
  });

/**
 * What of the counted touches of a test `nextMove` has to judge as refusals: those of `most` limits, a row for each
 * version and code. Empty while no version was refused often enough for the rule to speak, so that nobody counts acts
 * for nothing. `specs`: the kind's own limits.
 */
export function refusalsToJudge<T extends { code: string; refused: number }>(
  specs: readonly LimitSpec[],
  touches: readonly T[],
): T[] {
  const counted = touches.filter(({ code }) => isOfMostLimit(specs, code));
  // Said as what is too few: a count that is no number goes on, and `nextMove` refuses it.
  return counted.every(({ refused }) => refused < MIN_REFUSALS) ? [] : counted;
}

/** Whether the verdict has a list of drops that can be read and does not name `version`. A hole cannot be read. */
function isNotDropped(verdict: Verdict | null, version: Key): boolean {
  const drop = verdict?.drop;
  return (
    Array.isArray(drop) &&
    Array.from(drop as Verdict['drop']).every((row) => isKey(row?.key) && row.key !== version)
  );
}

/**
 * Whether an open test is left to staff: its winner waits for them, whatever the mode says by now, or it is in use.
 * Only a test that runs may be given a winner by anybody `applyRefusal` lets do it.
 */
export function leftToStaff(input: { state: CheckedTest['state']; by: Origin }): boolean {
  return input.state !== 'running' && input.by !== 'staff';
}

/**
 * Whether the watch of a winner may end with it in use: only when the versions were checked against the list as it is
 * now. Nobody takes the winner back afterwards. `checkedRev`: the revision that stands on the test, null for none.
 */
export function mayFinish(input: { checkedRev: number | null; listRev: number }): boolean {
  const { checkedRev, listRev } = input;
  return isCount(listRev) && checkedRev === listRev;
}

/** May this origin put a version into use? Null: yes. */
export function applyRefusal(input: {
  by: Origin;
  mode: Mode;
  complete: boolean;
  /** Null: without a test. */
  version: Key | null;
  /** The newest one the server holds; null: there is none. */
  verdict: Verdict | null;
  measure: GoalRules['measure'];
  /** Who watches the test. Left out, a `kind` speaks for a test that it watches itself. */
  watchedBy?: CheckedTest['watchedBy'];
}): null | 'staff_only' | 'staff_first' | 'no_winner' | 'leads_differ' {
  const { by, mode, complete, version, verdict, measure } = input;
  if (by === 'staff') return null;
  // An origin that is none of the four is not staff either.
  const isKnown = by === 'ai' || by === 'kind' || by === 'watch';
  if (!isKnown || !isKey(version)) return 'staff_only';
  if (!(mode === 'ai_applies' && complete === true)) return 'staff_first';
  if (verdict !== null && !isNotDropped(verdict, version)) return 'no_winner';
  // A kind that watches itself with such a goal may have no verdict of the engine; nothing else may.
  const isItsOwn = by === 'kind' && (input.watchedBy ?? 'kind') === 'kind';
  const watchesItself = isItsOwn && (measure === 'share' || measure === 'rate');
  const isWinner = verdict?.state === 'winner' && verdict.winner === version;
  if (!watchesItself && !isWinner) return 'no_winner';
  return verdict === null || verdict?.leadsDiffer === false ? null : 'leads_differ';
}
