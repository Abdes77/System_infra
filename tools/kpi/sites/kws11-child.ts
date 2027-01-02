// KWS11 (./kws11.mjs): one child of the measurement, `node --import tsx kws11-child.ts <json>`, in the
// environment that leads to the database of the run. It prints `KWS11 <json>`: its counts, and what
// there was to count. With `fault` it loads the product with that fault planted. The part `list` tells
// of the faults and the pairs that race.
import { FAULTS, type Part } from './kws11-faults.ts';
import { plant, scriptWith } from './kws11-plant.ts';
import { Tally } from './kws11-tally.ts';

export interface Task {
  part: Part;
  seed: number;
  /** The numbers of the visits. */
  from: number;
  to: number;
  lanes: number;
  /** The key of a fault, or null. */
  fault: string | null;
  /** These orders, or these pairs of a race as `<first> / <second>`; null: all. */
  only: readonly string[] | null;
}

const task = JSON.parse(process.argv[2] ?? '{}') as Task | { part: 'list' };
if (task.part === 'list') {
  const { pairs } = await import('./kws11-races.ts');
  const faults = FAULTS.map(({ key, part, found, only }) => ({ key, part, found, only }));
  const names = pairs().map((pair) => pair.join(' / '));
  console.log(`KWS11 ${JSON.stringify({ faults, pairs: names })}`);
  process.exit(0);
}
const fault = FAULTS.find(({ key }) => key === task.fault) ?? null;
if (task.fault !== null && fault === null) throw new Error(`there is no fault ${task.fault}`);
const edits = fault?.edits ?? [];
const planted = plant(edits);
const tally = new Tally();
// Only now: the product is loaded with what was planted.
const { run } = await import('./kws11-run.ts');
await run(task, await scriptWith(edits), tally);
const unused = planted
  .unused()
  .filter(
    (file) => !(file.startsWith('packages/site/') && edits.some((edit) => edit.file === file)),
  );
if (unused.length > 0) throw new Error(`never loaded: ${unused.join(', ')}`);
console.log(`KWS11 ${JSON.stringify(tally)}`);
process.exit(0);
