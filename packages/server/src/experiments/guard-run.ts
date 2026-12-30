// One act through the guard (design part 43, 5.6 and 7.3), for both homes. Every rule is asked of
// @erp/experiment-rules: this file reads what the rules want to know, asks them, and does what they
// say. Whatever goes wrong ends at the version in use, and for an act with money (`fresh`) at nothing.
import {
  checkFacts,
  chooseVersion,
  type Facts,
  type GuardAnswer,
  type GuardInput,
  heldTo,
  type LimitAnswer,
  type StaffLimits,
} from '@erp/experiment-rules';
import type { Json, OpenTest, PageAnswer, VersionKey } from '@erp/experiments';
import { DeadlineError, withinDeadline } from '../deadline.ts';
import { clockNow, KEPT_MS, type ReadOpts, reportFailed } from './kept.ts';
import { type Reader, type TestKind, testKind } from './kinds.ts';
import type { OpenTests } from './open.ts';
import { limitsKept, policyFrom, policyOf } from './policy.ts';
import { droppedOf } from './row.ts';
import { takesUnitsUntil } from './tenant-units.ts';
import { reportTouch, type Touch } from './touch.ts';

/** All that one ask loads has to be there after this long, by the real clock. */
export const ANSWER_MS = 1_500;
/**
 * The last part of that time is for the version in use alone, so that a list, a draw or a challenger
 * that hangs does not take it away too. With `fresh` nothing is given then, so nothing is kept back.
 */
const FOR_OLD_MS = 400;
/** Draw, the facts of the version that is due, those of the one after it: the fourth time all is there. */
const ROUNDS = 4;

const NAME = 'experiments.arm';

/** Which version does the act. */
export interface Arm {
  /** For the server that notes or measures; no visitor may hear it. */
  testId: string | null;
  version: VersionKey | 'none';
  ref: string | null;
  content: Json;
  /** The version the unit belongs to in the figures, which is not always the one given. */
  counts: VersionKey | null;
  why: GuardAnswer['why'];
}

export interface GuardAsk {
  kind: string;
  subject: string;
  act: string;
  /** What the caller knows of the act; the kind makes the facts of it. */
  facts?: Json;
  /** Read test, switch and list now; what cannot be read then gives nothing. */
  fresh?: boolean;
}

/** What a home of tests gives the guard. Every member may fail or hang. */
export interface GuardHome {
  read: Reader;
  tests(opts: ReadOpts): Promise<OpenTests>;
  /** A switch of the home besides that of `policyOf`. */
  switchedOff?(opts: ReadOpts): Promise<{ off: boolean; readonly readAt?: string }>;
  /** Whether somebody is known who can take part. Asked only while a test is open. */
  takesPart(opts: ReadOpts): Promise<{ takesPart: boolean; readonly readAt?: string }>;
  /** The version the unit has in the test, noted before this ends. Null: it has none and gets none. */
  draw(test: OpenTest, now: Date): Promise<VersionKey | null>;
  /** Reports a refusal; without it `reportTouch` does, each time. */
  report?(touch: Touch, now: Date): Promise<unknown>;
}

type Refusal = Extract<LimitAnswer, { ok: false }>;
type Version = { ref: string; content: Json };

/** What the rules asked for and nobody loaded yet: the draw, or whether a version keeps the limits. */
class Missing {
  constructor(readonly what: 'draw' | VersionKey) {}
}

/** What the guard is asked with. */
interface Seen {
  open: GuardInput['open'];
  /** Null: none is open, or nobody could say. */
  test: OpenTest | null;
  limits: StaffLimits;
  off: boolean;
  takesPart: boolean;
  /** The begin of the oldest read; `''` when something could not be read, and the rules pause the test. */
  readAt: string;
}

/** Nobody could say which test is open: one the rules pause. */
const UNREAD: GuardInput['open'] = {
  state: 'running',
  winner: null,
  returnWanted: false,
  dropped: [],
  watchedUntil: '',
  limitsRev: -1,
};

/** The row may hold null where the rules want a text and a number: what stands for it pauses. */
const openOf = (test: OpenTest): GuardInput['open'] => ({
  state: test.state,
  winner: test.winner,
  returnWanted: test.returnWanted !== null,
  dropped: droppedOf(test.versions),
  watchedUntil: test.watchedUntil ?? '',
  limitsRev: test.limitsRev ?? -1,
});

const nothing = (why: Arm['why'], testId: string | null = null): Arm => ({
  testId,
  version: 'none',
  ref: null,
  content: null,
  counts: null,
  why,
});

/** Reads test, list and switch at once, then whether the caller takes part. With `fresh` a failure is thrown. */
async function look(
  kind: TestKind,
  subject: string,
  home: GuardHome,
  opts: () => ReadOpts,
): Promise<Seen> {
  const tried = <T>(read: Promise<T>): Promise<T | null> =>
    opts().fresh ? read : read.catch(() => null);
  const [tests, policy, listed, own] = await Promise.all([
    // The kind that watches itself decides about its tests alone: here only its version in use counts.
    kind.watchedBy === 'kind' ? [] : tried(home.tests(opts())),
    tried(policyOf(kind.key, opts())),
    // One read with the line above. With `fresh` nothing is given when that one fails.
    opts().fresh ? null : limitsKept(kind.key, opts()).catch(() => null),
    home.switchedOff ? tried(home.switchedOff(opts())) : { off: false, readAt: undefined },
  ]);
  const test = tests?.find((t) => t.kind === kind.key && t.subject === subject) ?? null;
  const part = test ? await tried(home.takesPart(opts())) : { takesPart: false };
  const reads: ({ readAt?: string } | null)[] = [tests as OpenTests | null, policy, own, part];
  const begun = reads.flatMap((read) => read?.readAt ?? []);
  return {
    open: tests ? test && openOf(test) : UNREAD,
    test,
    // A list that was read holds, whatever else is missing; without one only the limits of the code do.
    limits: policy?.limits ?? listed ?? policyFrom(kind.key, [], []).limits,
    off: (policy?.off || own?.off) ?? false,
    takesPart: part?.takesPart ?? false,
    readAt: reads.includes(null) ? '' : (begun.sort()[0] ?? ''),
  };
}

/** The versions an act can be done with; empty when nothing is in use. */
async function versionsOf(
  kind: TestKind,
  subject: string,
  test: OpenTest | null,
  read: Reader,
): Promise<ReadonlyMap<VersionKey, Version>> {
  if (test) return new Map(test.versions.map((version) => [version.key, version]));
  const current = await kind.current(read, subject);
  return new Map(current ? [['a', current]] : []);
}

/** For whom the rules are asked. */
interface Who {
  off: boolean;
  takesPart: boolean;
  /** The version of the unit; left out while nobody drew it, and set by the draw. */
  drawn?: VersionKey | null;
}

/** What one ask has read, and the rules asked with it. */
interface Opened {
  seen: Seen;
  /** The versions an act can be done with; empty when nothing is in use. */
  versions: ReadonlyMap<VersionKey, Version>;
  /** The begin of the oldest read as it is now: `''` once something could not be read. */
  readAt(): string;
  choose(who: Who): Promise<GuardAnswer>;
  report(key: VersionKey): Promise<void>;
}

async function openAsk(kind: TestKind, ask: GuardAsk, home: GuardHome): Promise<Opened> {
  const { subject, act, fresh = false } = ask;
  const { read } = home;
  const begun = performance.now();
  const left = () => Math.max(0, ANSWER_MS - (performance.now() - begun));
  /** For everything but the version in use. */
  const leftForOthers = () => (fresh ? left() : Math.max(0, left() - FOR_OLD_MS));

  const seen = await look(kind, subject, home, () => ({ fresh, withinMs: leftForOthers() }));
  const { open, test, limits } = seen;
  const versions = await withinDeadline(versionsOf(kind, subject, test, read), left());

  let { readAt } = seen;
  const checked = new Map<VersionKey, LimitAnswer>();

  /** Loads the one thing. Without `fresh` one that fails pauses the test, so that the rules give `a`. */
  const load = async (what: Missing['what'], who: Who): Promise<void> => {
    if (what === 'draw') {
      try {
        const draw = home.draw(test as OpenTest, new Date(clockNow()));
        who.drawn = await withinDeadline(draw, leftForOthers());
      } catch (error) {
        if (fresh) throw error;
        reportFailed(error, NAME, `a unit of the test ${test?.id} not drawn`);
        readAt = '';
      }
      return;
    }
    const factsOf = async () => {
      const version = versions.get(what);
      return version && kind.facts(read, version, act, ask.facts ?? null);
    };
    let facts: Facts = {};
    try {
      const time = what === 'a' ? left() : leftForOthers();
      facts = (await withinDeadline(factsOf(), time)) ?? {};
    } catch (error) {
      // A kind that throws knows no fact, which refuses. One that is late was not read.
      if (error instanceof DeadlineError) {
        if (fresh || what === 'a') throw error;
        reportFailed(error, NAME, `the facts of the kind "${kind.key}" not read`);
        readAt = '';
        return;
      }
    }
    checked.set(what, checkFacts(kind.limits, limits, act, facts, heldTo(test, what)));
  };

  /**
   * The answer of the rules with the time as it is now. They cannot wait: what they ask for and is
   * not there yet stops them, is loaded, and they are asked again. So nobody is drawn or noted
   * unless they reach the draw.
   */
  const choose = async (who: Who): Promise<GuardAnswer> => {
    for (let round = 0; round < ROUNDS; round += 1) {
      try {
        return chooseVersion({
          open,
          now: new Date(clockNow()).toISOString(),
          readAt,
          off: who.off,
          takesPart: who.takesPart,
          limitsRev: limits.rev,
          draw: () => {
            if (who.drawn === undefined) throw new Missing('draw');
            return who.drawn;
          },
          check: (key) => {
            const answer = checked.get(key);
            if (!answer) throw new Missing(key);
            return answer;
          },
        });
      } catch (missing) {
        if (!(missing instanceof Missing)) throw missing;
        await load(missing.what, who);
      }
    }
    throw new Error('the guard asked for more than one act has');
  };

  /** Never throws: a report that fails changes nothing in the answer. */
  const report = async (key: VersionKey): Promise<void> => {
    try {
      const touch = { kind: kind.key, test, key, answer: checked.get(key) as Refusal };
      const now = new Date(clockNow());
      const reported = home.report ? home.report(touch, now) : reportTouch(read, touch, now);
      await withinDeadline(reported, left());
    } catch (error) {
      reportFailed(error, NAME, `a touch of the kind "${kind.key}" not counted`);
    }
  };

  return { seen, versions, readAt: () => readAt, choose, report };
}

async function run(kind: TestKind, ask: GuardAsk, home: GuardHome): Promise<Arm> {
  const { seen, versions, choose, report } = await openAsk(kind, ask, home);
  const testId = seen.test?.id ?? null;
  if (versions.size === 0) return nothing(seen.open ? 'paused' : 'no_test');

  // One for the whole ask, so that the unit is drawn once.
  const who: Who = { off: seen.off, takesPart: seen.takesPart };
  let answer = await choose(who);
  if (answer.touch) {
    // Nothing was given, so `a` was refused too: staff are warned by its touches. So they are when the
    // watched winner acts in its place.
    const refused = new Set([answer.touch.key, ...(answer.give === 'none' ? ['a' as const] : [])]);
    await Promise.all([...refused].map(report));
    // The report took its time, and what was read may be too old by now.
    answer = await choose(who);
  }
  const { give, counts, why } = answer;
  const given = give === 'none' ? undefined : versions.get(give);
  return {
    testId,
    version: give,
    ref: given?.ref ?? null,
    content: given?.content ?? null,
    counts,
    why,
  };
}

/** What a page may give that draws by itself: the rules are asked once as each version's unit. */
async function runForPage(kind: TestKind, ask: GuardAsk, home: GuardHome): Promise<PageAnswer> {
  const { seen, versions, readAt, choose, report } = await openAsk(kind, ask, home);
  const { test } = seen;
  // The rules look at a test only, and a test nobody takes part in is switched off.
  const who = { off: seen.off || !seen.takesPart, takesPart: true };
  const answers = async () => {
    const found = new Map<VersionKey, GuardAnswer>();
    for (const key of versions.keys()) found.set(key, await choose({ ...who, drawn: key }));
    return found;
  };

  const refused = new Set([...(await answers()).values()].flatMap(({ touch }) => touch?.key ?? []));
  await Promise.all([...refused].map(report));
  // Again at one time: the facts and the reports took theirs, and what was read may be too old by now.
  const last = await answers();
  const inUse = await choose({ ...who, takesPart: false });

  const mayGive = (key: VersionKey) => last.get(key)?.give === key;
  // Without `a` only the watched winner goes on, and `pageArm` gives it to the units of the others too.
  const allowed = [...versions].flatMap(([version, { ref, content }]) =>
    mayGive(version) && (mayGive('a') || inUse.give === version) ? { version, ref, content } : [],
  );
  // Where not even the unit of `a` counts, nobody is drawn.
  const drawnIn = last.get('a')?.counts ? test : null;
  const begun = readAt();
  const ends = begun === '' ? clockNow() : Date.parse(begun) + KEPT_MS;
  // The confirmation of the watch may end before: from that very moment on the server gives `a` too.
  const watched = drawnIn ? Date.parse(drawnIn.watchedUntil ?? '') - 1 : Number.POSITIVE_INFINITY;
  return {
    testId: test?.id ?? null,
    allowed,
    stages: drawnIn?.stages ?? [],
    // The version the rules came to, also when a limit refused it.
    current: inUse.touch?.key ?? (inUse.give === 'none' ? 'a' : inUse.give),
    newUnitsUntil: drawnIn && takesUnitsUntil(drawnIn),
    validUntil: new Date(Math.min(ends, watched)).toISOString(),
  };
}

/** The kind of the ask, or null with a report: nobody here can say what is in use, nor what it may do. */
function kindOf(ask: GuardAsk, home: GuardHome): TestKind | null {
  const kind = testKind(ask.kind);
  if (kind?.scope === home.read.scope) return kind;
  const what = `an act of the kind "${ask.kind}" refused, this process does not know it`;
  reportFailed(new Error(), `${NAME}:unknown_kind:${ask.kind}`, what);
  return null;
}

/**
 * Which version may do this act. It answers within `ANSWER_MS` and a moment, and never rejects:
 * what cannot be read ends at the version in use or, with `fresh`, at `none`. A refusal is reported
 * before the answer. It opens changes of its own: never call it inside an open transaction.
 */
export async function runGuard(ask: GuardAsk, home: GuardHome): Promise<Arm> {
  const kind = kindOf(ask, home);
  if (!kind) return nothing('none_allowed');
  try {
    return await run(kind, ask, home);
  } catch (error) {
    reportFailed(error, NAME, `an act of the kind "${kind.key}" given nothing`);
    return nothing('paused');
  }
}

/**
 * The versions this act may be done with until `validUntil`, for a page that draws among them with
 * `pageArm`. As `runGuard` it answers in time, never rejects, reports a refusal before the answer and
 * is never called inside an open transaction. Where nothing may be given `allowed` is empty.
 */
export async function runGuardForPage(ask: GuardAsk, home: GuardHome): Promise<PageAnswer> {
  const kind = kindOf(ask, home);
  try {
    if (kind) return await runForPage(kind, ask, home);
  } catch (error) {
    reportFailed(error, NAME, `a page of the kind "${ask.kind}" given nothing`);
  }
  return {
    testId: null,
    allowed: [],
    stages: [],
    current: 'a',
    newUnitsUntil: null,
    validUntil: new Date(clockNow()).toISOString(),
  };
}
