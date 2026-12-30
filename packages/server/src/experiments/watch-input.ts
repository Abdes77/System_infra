// The watch of a test (design part 43, 5.6 and 7.6), as both homes do it: what it asks the rules with,
// from rows that a home read, and one look at a test, whose move the home makes (`WatchMoves`). The
// rules themselves are in @erp/experiment-rules: which refusals count says `refusalsToJudge`, what
// happens next `nextMove`.
import {
  type LimitSpec,
  type Mode,
  type MoveInput,
  mayFinish,
  type Move as NextMove,
  nextMove,
  type Origin,
  refusalsToJudge,
  type StaffLimits,
  type Verdict,
} from '@erp/experiment-rules';
import type { VersionKey } from '@erp/experiments';
import type { By } from './by.ts';
import { ExperimentError, hasMovedOn } from './errors.ts';
import type { TestKind } from './kinds.ts';
import { type MoveEvent, watchNote } from './moves.ts';
import type { Policy } from './policy.ts';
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

type Note = Parameters<typeof watchNote>[1];

/** The events that are compared with each other: a new note says something else than the newest of them. */
const LIKE: Readonly<Record<Note, readonly string[]>> = {
  off: ['off', 'on'],
  on: ['off', 'on'],
  worse: ['worse'],
};
/** The events the watch decides by. */
export const WATCHED_EVENTS: readonly string[] = ['waits', ...LIKE.off, ...LIKE.worse];
export const eventsLike = (event: Note): readonly string[] => LIKE[event];

/** An event with the code in its detail. */
export type CodedEvent = NotedEvent & { code: string | null };

/** What the watch knows of an open test beside its row. */
export interface Watched {
  /** The apply that stands. */
  apply: { id: string; by: By['origin']; winner: VersionKey } | null;
  /** Those of `WATCHED_EVENTS`, in the order `at, id`. */
  events: readonly CodedEvent[];
  /** As `moveInputOf` takes them. */
  touches: readonly CountedTouch[];
  units: Readonly<Partial<Record<VersionKey, number>>>;
}

/**
 * The note as it is written, or null when `last`, the newest of `eventsLike(event)`, says the same
 * already. Two looks may run at once, so `row` is locked and `last` is read under that lock.
 */
export function noteAfter(
  row: TestRow,
  last: CodedEvent | undefined,
  { event, detail, seen }: { event: Note; detail: MoveEvent['detail']; seen: number },
  now: Date,
): MoveEvent | null {
  // Never before the note it follows, whose clock may have been ahead.
  const at = new Date(Math.max(now.getTime(), last ? Date.parse(last.at) : 0));
  const noted = watchNote(row, event, detail, at, seen);
  return last?.event === event && last.code === (detail.code ?? null) ? null : noted;
}

/**
 * How a home reads and makes what a look asks for. Every move is a transaction of its own with the
 * `rev` of `test`, by the watch, and an apply by the AI.
 */
export interface WatchMoves {
  /** The figures as of `now`, in a time that this home can wait. */
  verdict(test: TestRow, now: Date): Promise<Verdict | null>;
  /** Writes what `noteAfter` answers. */
  note(test: TestRow, event: Note, detail: MoveEvent['detail'], now: Date): Promise<unknown>;
  drop(test: TestRow, out: { version: VersionKey; code: string }, now: Date): Promise<unknown>;
  waitForStaff(test: TestRow, winner: VersionKey, now: Date): Promise<unknown>;
  apply(test: TestRow, winner: VersionKey, now: Date): Promise<unknown>;
  /**
   * An apply was refused with `changed_since`. When that is because somebody changed what is in use
   * during the test, the test is over: `stopped`, code `changed_since`. False: `a` is still in use, so
   * the test itself moved; when both happened the end is refused, by the `rev`.
   */
  endOverChange(kind: TestKind, test: TestRow, now: Date): Promise<boolean>;
  /**
   * Puts the version before the winner back and ends the test as `returned`. When something else is in
   * use by now that stays, the record says that the undo was refused, and the test ends as `stopped`:
   * else every look would try again, and `a`, which may be in use no more, would go on being given.
   */
  bringBack(test: TestRow, applyId: string, code: string, now: Date): Promise<unknown>;
  end(test: TestRow, as: Extract<NextMove, { do: 'end' }>['as'], now: Date): Promise<unknown>;
}

/** Makes the move the rules answered; answers what was done. */
async function carryOut(
  home: WatchMoves,
  next: NextMove,
  kind: TestKind,
  test: TestRow,
  { apply }: Watched,
  now: Date,
): Promise<NextMove['do']> {
  switch (next.do) {
    case 'stay':
      break;
    case 'drop':
      await home.drop(test, { version: next.key, code: next.code }, now);
      break;
    case 'wait_for_staff':
      await home.waitForStaff(test, next.winner, now);
      break;
    case 'apply':
      try {
        await home.apply(test, next.winner, now);
      } catch (error) {
        const isChanged = error instanceof ExperimentError && error.code === 'changed_since';
        if (isChanged && (await home.endOverChange(kind, test, now))) return 'end';
        throw error;
      }
      break;
    case 'return':
      if (apply === null) throw new ExperimentError('no_apply');
      await home.bringBack(test, apply.id, next.code, now);
      break;
    case 'warn':
      await home.note(test, 'worse', { version: apply?.winner ?? null, code: next.code }, now);
      break;
    case 'end':
      await home.end(test, next.as, now);
  }
  return next.do;
}

/** What a look goes by. `offCode`: why testing is off when no switch of staff says so; the note keeps it. */
type Looking = Pick<Policy, 'mode' | 'limits' | 'off'> & { offCode?: string | null };

/** What became of one look at a test. `isLost`: somebody else moved it since it was read. */
export interface Looked {
  did: NextMove['do'];
  isLost: boolean;
}

/** An apply is refused so when the figures or the mode changed since the watch read them. */
const DECIDED_ANEW: readonly string[] = ['no_winner', 'leads_differ', 'staff_first'];
/** The reason of an apply that the watch makes for the AI. */
export const BY_FIGURES = 'winner_by_figures';
/** How a test ends whose winner cannot come into use, because somebody changed what is in use. */
export const CHANGED_MEANWHILE = { outcome: 'stopped', code: 'changed_since' } as const;

/**
 * One look at an open test that the engine watches, by what was read of it before. A move that lost to
 * somebody else, or whose figures or mode changed since, writes nothing: the next look decides anew.
 */
export async function lookAtTest(
  home: WatchMoves,
  kind: TestKind,
  test: TestRow,
  watched: Watched,
  { mode, limits, off, offCode }: Looking,
  now: Date,
): Promise<Looked> {
  try {
    // Before anything that may fail, so that the time without testing is known to one look.
    const changed = switchNoteOf(watched.events, off);
    if (changed !== null) {
      const why: MoveEvent['detail'] = changed === 'off' && offCode ? { code: offCode } : {};
      await home.note(test, changed, why, now);
    }
    // A return that is wanted hangs on no figure, so none may hold it up.
    const verdict = test.returnWanted === null ? await home.verdict(test, now) : null;
    const next = nextMove(
      moveInputOf({
        ...{ test, verdict, mode, limits, off, applied: watched.apply, now },
        ...{ events: watched.events, touches: watched.touches, units: watched.units },
        limitsOfKind: kind.limits,
      }),
    );
    // The end of the watch leaves the winner in use for good. The next check of the list allows it, or wants it back.
    const isEndInUse = next.do === 'end' && next.as === 'applied';
    if (isEndInUse && !mayFinish({ checkedRev: test.limitsRev, listRev: limits.rev })) {
      return { did: 'stay', isLost: false };
    }
    return { did: await carryOut(home, next, kind, test, watched, now), isLost: false };
  } catch (error) {
    if (hasMovedOn(error)) return { did: 'stay', isLost: true };
    if (error instanceof ExperimentError && DECIDED_ANEW.includes(error.code)) {
      return { did: 'stay', isLost: false };
    }
    throw error;
  }
}
