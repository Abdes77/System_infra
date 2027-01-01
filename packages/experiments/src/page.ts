// What a page does that is made or kept near the visitor (design part 43, 7.3 and 10.4). It asks the
// server which versions may be given for the next 10 seconds and draws among them itself, here.
import { drawArm } from './draw.ts';
import type { Draw, Json, OpenTest, Stage, VersionKey } from './types.ts';

export interface TestUnit {
  unit: string;
  /** The stage of this very test the unit was drawn in, when its keeper kept one: a known unit. */
  stage?: number | undefined;
}

/**
 * The version of a unit: drawn in the stage it kept, while the test has that stage; else in the
 * newest one, but only while the test takes new units. Null: the unit has none and gets none.
 */
export function drawTestUnit(
  test: Pick<OpenTest, 'id' | 'stages'>,
  { unit, stage }: TestUnit,
  takesNew: boolean,
): Draw | null {
  if (stage !== undefined && test.stages.some(({ no }) => no === stage)) {
    return drawArm(test, unit, stage);
  }
  return takesNew ? drawArm(test, unit) : null;
}

/** What the server says to such a page (`tenantArmsFor`). */
export interface PageAnswer {
  /** For the draw, and for the server that notes the unit: IT MUST NOT REACH THE VISITOR. */
  testId: string | null;
  /**
   * The versions that may be given, `a` first. When a limit stops `a`: the watched winner alone, if
   * there is one and it may be given, for the units of `a` too; else empty.
   */
  allowed: readonly { version: VersionKey; ref: string; content: Json }[];
  /** Empty while nobody is drawn. */
  stages: readonly Stage[];
  /** The version in use: for whoever is not drawn. While the test is paused, off or going back: `a`. */
  current: VersionKey;
  /** A unit without a stage is drawn before this time only; ISO, UTC. Null: not at all. */
  newUnitsUntil: string | null;
  /**
   * The last moment of this answer: 10 seconds after what was read, or the end of the watch's confirmation when that
   * comes first; ISO, UTC. After it only an allowed `a` is given, uncounted.
   */
  validUntil: string;
}

export interface PageArm {
  /** The one of `allowed` to give. `none`: nothing of it may be given. */
  version: VersionKey | 'none';
  /** The version the unit belongs to in the figures, not always the one given. Null: not counted. */
  counts: VersionKey | null;
  /** The stage to keep beside the unit, and to note with `counts`. Null: not counted. */
  stage: number | null;
}

/**
 * The version a page gives at `now`, by the clock of a server. The only place that says what happens
 * to a version that is not in `allowed`: `a` is given, or when a limit stops that too the version in
 * use, and the unit still counts in the one it was drawn into. `testUnit` null: nobody is known, or
 * gave no consent.
 */
export function pageArm(answer: PageAnswer, testUnit: TestUnit | null, now: Date): PageArm {
  const { testId, allowed, stages, current, newUnitsUntil, validUntil } = answer;
  const mayGive = (key: VersionKey) => allowed.some(({ version }) => version === key);
  const firstOf = (...keys: VersionKey[]) => keys.find(mayGive) ?? 'none';

  const at = now.getTime();
  // Said as what must hold: a time that cannot be read is over.
  if (!(at <= Date.parse(validUntil))) return { version: firstOf('a'), counts: null, stage: null };

  const takesNew = newUnitsUntil !== null && at < Date.parse(newUnitsUntil);
  const draw =
    testUnit === null || testId === null || stages.length === 0
      ? null
      : drawTestUnit({ id: testId, stages }, testUnit, takesNew);
  if (!draw) return { version: firstOf(current, 'a'), counts: null, stage: null };
  return { version: firstOf(draw.version, 'a', current), counts: draw.version, stage: draw.stage };
}
