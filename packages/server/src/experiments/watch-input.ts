// What the watch of a test asks the rules with (design part 43, 5.6 and 7.6), from rows that a home
// read; pure, and the same for both homes. The rules themselves are in @erp/experiment-rules: which
// refusals count says `refusalsToJudge`, what happens next `nextMove`.
import {
  type LimitSpec,
  type Mode,
  type MoveInput,
  type Origin,
  refusalsToJudge,
  type StaffLimits,
  type Verdict,
} from '@erp/experiment-rules';
import type { VersionKey } from '@erp/experiments';
import { ExperimentError } from './errors.ts';
import { droppedOf, isOpen, type TestRow } from './row.ts';

/** An event of the test, as it is stored. `at`: ISO, UTC. */
export interface NotedEvent {
  event: string;
  at: string;
}

/** How often a limit refused an act of a version since the day on which the state began. */
export interface CountedTouch {
  version: VersionKey;
  code: string;
  refused: number;
}

/**
 * When the present state of an open test began; null when the rows do not say it. `events` in the order
 * `at, id`. `day` is the UTC day of it, from which on touches and units are counted: touches are kept by
 * day.
 */
export function stateSince(
  { state, startedAt, watchFrom }: Pick<TestRow, 'state' | 'startedAt' | 'watchFrom'>,
  events: readonly NotedEvent[],
): { at: string; day: string } | null {
  const waits = () => events.findLast(({ event }) => event === 'waits')?.at ?? null;
  const at = state === 'waits' ? waits() : state === 'watching' ? watchFrom : startedAt;
  return at === null ? null : { at, day: at.slice(0, 10) };
}

/**
 * Nobody keeps the history of a switch, so the watch writes down each change it sees: `off` or `on`
 * when that is not what its last note says, else null. A test nobody wrote about was on.
 */
export function switchNoteOf(events: readonly NotedEvent[], off: boolean): 'off' | 'on' | null {
  const last = events.findLast(({ event }) => event === 'off' || event === 'on')?.event ?? 'on';
  const now = off === false ? 'on' : 'off';
  return now === last ? null : now;
}

/** How long it was switched off between two moments, by the notes of the watch: exact to one tick. */
function offMsOf(events: readonly NotedEvent[], since: number, now: number): number {
  const within = (at: number) => Math.min(Math.max(at, since), now);
  let sum = 0;
  let offAt: number | null = null;
  for (const { event, at } of events) {
    if (event === 'off') offAt ??= Date.parse(at);
    if (event === 'on' && offAt !== null) {
      sum += Math.max(0, within(Date.parse(at)) - within(offAt));
      offAt = null;
    }
  }
  return offAt === null ? sum : sum + now - within(offAt);
}

/** Acts are not counted, so the units of a version stand for them. Every code has a row of `a`. */
function refusalRows(
  counted: readonly CountedTouch[],
  units: Readonly<Partial<Record<VersionKey, number>>>,
): MoveInput['refusals'] {
  const row = (code: string, key: VersionKey, refused: number) => ({
    ...{ code, key, refused },
    acts: units[key] ?? 0,
  });
  const codesOfA = new Set(
    counted.filter(({ version }) => version === 'a').map(({ code }) => code),
  );
  const missing = [...new Set(counted.map(({ code }) => code))].filter((c) => !codesOfA.has(c));
  return [
    ...counted.map(({ version, code, refused }) => row(code, version, refused)),
    ...missing.map((code) => row(code, 'a', 0)),
  ];
}

/**
 * Everything `nextMove` wants of an open test. `applied`: its apply that stands. `touches`: a row for
 * each version and code, and `units` those noted, both since the day `stateSince` names; `units` may be
 * empty when `refusalsToJudge` answers no touch. `events` in the order `at, id`. `limitsOfKind`: the kind's own limits.
 */
export function moveInputOf(input: {
  test: TestRow;
  verdict: Verdict | null;
  mode: Mode;
  limits: StaffLimits;
  off: boolean;
  applied: { by: Origin; winner: VersionKey } | null;
  touches: readonly CountedTouch[];
  units: Readonly<Partial<Record<VersionKey, number>>>;
  events: readonly NotedEvent[];
  limitsOfKind: readonly LimitSpec[];
  now: Date;
}): MoveInput {
  const { test, verdict, mode, limits, off, applied, events, now } = input;
  const { state } = test;
  if (!isOpen(state)) throw new ExperimentError('wrong_state');
  // `nextMove` refuses a state without a beginning, but for a return that is wanted.
  const since = stateSince(test, events)?.at ?? '';
  return {
    state,
    verdict,
    mode,
    limitsComplete: limits.complete,
    applied:
      state === 'watching' && applied !== null
        ? // The watch puts a version into use for the AI alone.
          { by: applied.by === 'watch' ? 'ai' : applied.by, winner: applied.winner }
        : null,
    dropped: droppedOf(test.versions),
    returnCode: test.returnWanted,
    refusals: refusalRows(refusalsToJudge(input.limitsOfKind, input.touches), input.units),
    off,
    now: now.toISOString(),
    since,
    offMs: since === '' ? 0 : offMsOf(events, Date.parse(since), now.getTime()),
  };
}
