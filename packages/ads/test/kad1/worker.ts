// Plays chunks of generated histories and prints one line of JSON for each (Q41.131):
//   node --import tsx packages/ads/test/kad1/worker.ts --seed <n> --first <chunk> --chunks <n> --size <n>
// A chunk has its own seed, made from the main seed and its number, so how the chunks are divided among the
// processors changes nothing.
import { parseArgs } from 'node:util';
import * as fc from 'fast-check';
import { mix } from '../../src/simulate/spender.ts';
import { history } from './history.ts';
import { playHistory } from './pipeline.ts';
import { addTally, type Totals } from './tally.ts';

const { values } = parseArgs({
  options: {
    seed: { type: 'string' },
    first: { type: 'string' },
    chunks: { type: 'string' },
    size: { type: 'string' },
  },
});

function numberOf(name: keyof typeof values, least: number): number {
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

for (let chunk = first; chunk < first + chunks; chunk += 1) {
  // fast-check takes a signed whole number of 32 bits
  const ofChunk = mix(seed, chunk) | 0;
  const events: Totals = {};
  let watchdogHistories = 0;
  const histories = await fc.sample(history, { seed: ofChunk, numRuns: size });
  for (const one of histories) {
    addTally(events, playHistory(one).tally);
    if (one.hasWatchdog) watchdogHistories += 1;
  }
  const line = { chunk, seed: ofChunk, histories: histories.length, watchdogHistories, events };
  process.stdout.write(`${JSON.stringify(line)}\n`);
}
