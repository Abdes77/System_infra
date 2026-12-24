// Who got which version of a platform test (design part 43, 7.3). Internal: only the guard
// (`arm.ts`) may import this file, so nobody draws round its limits; the rule
// `experiment-units-only-guard` of the import check holds that.
import { platformApi } from '@erp/db';
import { type Draw, drawArm, type OpenTest, type VersionKey } from '@erp/experiments';
import { checkUnit } from './unit-name.ts';

/** A unit as it is stored. `added`: this call stored it. */
export type NotedUnit = Draw & { counted: boolean; seenAt: string; added: boolean };

/**
 * Draws `unit` in the newest stage of an open platform test, notes it and answers what is stored,
 * which may be another version, stage and share than drawn. Null: the test takes no new units (or
 * is no longer open) and the unit has no row.
 */
export async function drawUnit(input: {
  test: OpenTest;
  unit: string;
  /** The unit this one was until now: the visitor who became the person `userId`. */
  before?: string;
  userId?: string;
  /**
   * The version to note for the unit instead of the drawn one. One without a share in the newest
   * stage is refused by the database (`INVALID_DRAW`).
   */
  counts?: (draw: Draw) => VersionKey;
  /** The caller's clock. Whether the test still takes units is decided by the database's. */
  now: Date;
}): Promise<NotedUnit | null> {
  const { test, unit, before, userId, counts } = input;
  if (test.scope !== 'platform') throw new TypeError('drawUnit: the test is not of the platform');
  checkUnit(unit);
  if (before !== undefined) {
    checkUnit(before);
    // The person would silently get another version than the visitor saw.
    if (!userId) throw new TypeError('drawUnit: `before` needs `userId`');
  }
  const draw = drawArm(test, unit);
  const version = counts ? counts(draw) : draw.version;
  const stage = test.stages.find((s) => s.no === draw.stage);
  return platformApi().experiment_unit_note(
    test.id,
    unit,
    before ?? null,
    version,
    draw.stage,
    stage?.shares[version] ?? 0,
    userId ?? null,
  );
}
