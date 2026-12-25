// What the functions for units must do, whoever wrote them: the stand-in here, the server's in TIP2 (`unit`),
// TIP3 (`money`) and TIP7 (`checks`). The cases hold what design part 48 and the track's section of
// docs/DECISIONS.md say and nothing else; the name of a case begins with its source. A test runs them with
// `for (const c of unitsSuite(harness)) it(c.name, c.run)`.
import type { UnitsHandles } from '../api.ts';
import type { UnitsHarness } from './harness.ts';
import { coming } from './suite/coming.ts';
import { costs } from './suite/costs.ts';
import { type Add, desk, eventsFit, type Needs } from './suite/desk.ts';
import { keys } from './suite/keys.ts';
import { leaving } from './suite/leaving.ts';
import { lives } from './suite/lives.ts';
import { moves } from './suite/moves.ts';
import { reading } from './suite/reading.ts';
import { selling } from './suite/selling.ts';

export type UnitsCase = { name: string; needs: Needs; run(): Promise<void> };

export function unitsSuite<H extends UnitsHandles>(harness: UnitsHarness<H>): UnitsCase[] {
  const cases: UnitsCase[] = [];
  const add: Add<H> = (needs, name, work, registrations) => {
    const run = async () => {
      const bench = await harness.open(registrations);
      try {
        await work(desk(bench, needs));
        await eventsFit(bench);
      } finally {
        await bench.close();
      }
    };
    cases.push({ name, needs, run });
  };
  for (const part of [keys, coming, moves, leaving, selling, costs, lives, reading]) part(add);
  return cases;
}
