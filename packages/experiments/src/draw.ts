// Which version a unit gets. THE DRAW MAY NEVER CHANGE: another result would give running units
// another version. Its examples are pinned in `test/draw-run.ts`.
import type { Draw, OpenTest, Stage, VersionKey } from './types.ts';

const KEYS: readonly VersionKey[] = ['a', 'b', 'c', 'd'];
const utf8 = new TextEncoder();

/**
 * The point of a unit, 0 to 9,999: FNV-1a (32 bit) over the UTF-8 bytes of `<test id>:<stage>:<unit>`,
 * then the finaliser of MurmurHash3.
 */
export function drawPoint(testId: string, stage: number, unit: string): number {
  let h = 0x811c9dc5;
  for (const byte of utf8.encode(`${testId}:${stage}:${unit}`)) {
    h = Math.imul(h ^ byte, 0x01000193);
  }
  h = Math.imul(h ^ (h >>> 16), 0x85ebca6b);
  h = Math.imul(h ^ (h >>> 13), 0xc2b2ae35);
  return ((h ^ (h >>> 16)) >>> 0) % 10_000;
}

function newest(stages: readonly Stage[]): Stage | undefined {
  let found: Stage | undefined;
  for (const stage of stages) {
    if (!found || stage.no > found.no) found = stage;
  }
  return found;
}

/**
 * The version of `unit` in a stage of `test`, by default the newest one. The versions take their parts
 * of 10,000 in the order `a` to `d`. Throws a `RangeError` for a stage the test does not have.
 */
export function drawArm(test: Pick<OpenTest, 'id' | 'stages'>, unit: string, stage?: number): Draw {
  const found =
    stage === undefined ? newest(test.stages) : test.stages.find((entry) => entry.no === stage);
  if (!found) throw new RangeError(`the test has no stage ${stage ?? ''}`.trimEnd());
  const point = drawPoint(test.id, found.no, unit);
  let border = 0;
  for (const version of KEYS) {
    const share = found.shares[version] ?? 0;
    border += share;
    if (point < border) return { version, stage: found.no, share };
  }
  throw new RangeError(`the shares of stage ${found.no} do not reach 10,000`);
}
