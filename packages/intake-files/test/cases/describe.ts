import { describe, expect, it } from 'vitest';
import { casesOf, type GroupName, groupOf, SIDES } from './index.ts';
import { runCase } from './run.ts';

/** Every case of a group as a test. The step that builds a format calls it once for its group. */
export function describeCases(group: GroupName): void {
  const { reader, worker } = groupOf(group);
  if (worker) throw new Error(`the cases of ${group} are run by a measuring process only`);
  for (const side of SIDES) {
    const cases = casesOf(group, side);
    if (!cases.length) continue;
    describe(`${side} files: ${group}`, () => {
      for (const c of cases) {
        it(c.id, async () => {
          if (!('bytes' in c)) throw new Error('a written case belongs to a worker group');
          expect(await runCase(c, reader)).toBeNull();
        });
      }
    });
  }
}
