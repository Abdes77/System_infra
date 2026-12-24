// Plays and checks chunks of generated histories and prints one line of JSON for each (Q41.131):
//   node --import tsx packages/ads/test/kad1/worker.ts --seed <n> --first <chunk> --chunks <n> --size <n>
//     [--plant <name>]
// A chunk has its own seed, made from the main seed and its number, so how the chunks are divided among the
// processors changes nothing. What did not hold follows its chunk as lines with `violation`; the first history of
// each property is made smaller first, for at most two minutes. The exit code is then 1.
// With a planted fault it stops at the first violation and exits 0, or 1 when there was none.
import { parseArgs } from 'node:util';
import * as fc from 'fast-check';
import { mix } from '../../src/simulate/spender.ts';
import { checkHistory, type Property, type Violation } from './checks.ts';
import { type History, history } from './history.ts';
import { isFault, planted } from './plant.ts';
import { countHistory, noCounts } from './shares.ts';
import { addTally, type Totals } from './tally.ts';

const SHRINK_MS = 120_000;

const { values } = parseArgs({
  options: {
    seed: { type: 'string' },
    first: { type: 'string' },
    chunks: { type: 'string' },
    size: { type: 'string' },
    plant: { type: 'string' },
  },
});

function numberOf(name: 'seed' | 'first' | 'chunks' | 'size', least: number): number {
  const value = Number(values[name]);
  if (!Number.isSafeInteger(value) || value < least) {
    throw new RangeError(`--${name} must be a whole number from ${least} up`);
  }
  return value;
}

const seed = numberOf('seed', 0);
const first = numberOf('first', 0);
const chunks = numberOf('chunks', 1);
const size = numberOf('size', 1);
const { plant } = values;
if (plant !== undefined && !isFault(plant)) throw new RangeError(`no planted fault ${plant}`);

const print = (line: object) => process.stdout.write(`${JSON.stringify(line)}\n`);

/** The smallest history found in two minutes in which the same property does not hold. */
async function shrunk(ofChunk: number, index: number, property: Property): Promise<History | null> {
  const holds = (one: History) =>
    checkHistory(one).violations.every((violation) => violation.property !== property);
  let smallest: History | null = null;
  await fc.assert(fc.property(history, holds), {
    seed: ofChunk,
    path: String(index),
    numRuns: 1,
    // it is told what was found in place of an error with the text of it
    noDefaultPlugins: true,
    plugins: [
      fc.interruptAfterTimeLimit(SHRINK_MS),
      () => ({
        onAllRunsComplete: ({ counterexample }) => {
          smallest = counterexample?.[0] ?? null;
        },
      }),
    ],
  });
  return smallest;
}

const shrunkAlready = new Set<Property>();
let violations = 0;

async function tell(chunk: number, ofChunk: number, index: number, one: History, all: Violation[]) {
  for (const violation of all) {
    let smaller: History | null = null;
    if (!shrunkAlready.has(violation.property)) {
      shrunkAlready.add(violation.property);
      smaller = await shrunk(ofChunk, index, violation.property);
    }
    print({
      chunk,
      seed: ofChunk,
      index,
      violation,
      isShrunk: smaller !== null,
      history: smaller ?? one,
    });
  }
}

for (let chunk = first; chunk < first + chunks; chunk += 1) {
  // fast-check takes a signed whole number of 32 bits
  const ofChunk = mix(seed, chunk) | 0;
  const events: Totals = {};
  const counts = noCounts();
  const broken: { index: number; one: History; all: Violation[] }[] = [];
  const histories = await fc.sample(history, { seed: ofChunk, numRuns: size });
  for (const [index, one] of histories.entries()) {
    const checked = checkHistory(one, plant === undefined ? {} : planted(plant));
    countHistory(counts, one, checked);
    addTally(events, checked.played?.tally ?? {});
    if (checked.violations.length === 0) continue;
    broken.push({ index, one, all: checked.violations });
    if (plant !== undefined) break;
  }
  violations += counts.violations;
  print({ chunk, seed: ofChunk, ...(plant === undefined ? {} : { plant }), ...counts, events });
  if (plant !== undefined && violations > 0) {
    print({ plant, chunk, index: broken[0]?.index, violation: broken[0]?.all[0] });
    break;
  }
  for (const { index, one, all } of broken) await tell(chunk, ofChunk, index, one, all);
}

process.exitCode = violations > 0 === (plant !== undefined) ? 0 : 1;
