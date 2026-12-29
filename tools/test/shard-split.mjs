// How `--shard` shares the test files out (`SlowFirstSequencer.shard` of vitest.config.ts; GitHub's
// job `tests`, `node tools/verify.mjs --only test --shard <n>/<count>`). Every machine works out the
// split by itself, so it depends on the files, their projects and the committed durations alone:
// never on a cache, a date, the order of the list or the machine.
import { readFileSync } from 'node:fs';

/** The measured seconds of each test file; written by `shard-durations.mjs`. */
export const DURATIONS_FILE = 'tools/test/shard-durations.json';

/** What a file costs a worker besides its tests, in seconds, by the project it runs in. */
const START_SECONDS = {
  // the worker has the modules already
  node: 0.3,
  browser: 0.3,
  // its modules are evaluated again
  'node-fresh': 0.8,
};
/** A process of its own, which loads everything (GitHub, 26 December 2026: 1.7 to 1.9 s a file). */
const OWN_PROCESS_SECONDS = 1.8;
/** One file at a time while the other worker of GitHub's machine has nothing to do. */
const ALONE_WEIGHT = 2;

/** `{ [path]: seconds }` of the committed file. */
export function readDurations(file = new URL('./shard-durations.json', import.meta.url)) {
  return JSON.parse(readFileSync(file, 'utf8')).seconds;
}

/** The middle one of the measured seconds: what a file without an entry counts as. */
export function medianSeconds(durations) {
  const sorted = Object.values(durations).sort((a, b) => a - b);
  return sorted[Math.floor(sorted.length / 2)] ?? 1;
}

/** Orders by code unit, the same with every locale. */
const byText = (a, b) => (a < b ? -1 : a > b ? 1 : 0);

/**
 * Shares `files` (`{ project, path }`, each pair once) out over `count` shards: the longest first,
 * each to the shard with the least time so far, ties by path, project and shard number. Answers
 * for each shard its files and its predicted `cost` in tenths of a worker's second (whole numbers,
 * so that no sum depends on an order). An entry of `durations` without a file counts for nothing.
 */
export function splitShards(files, count, durations) {
  const unknown = medianSeconds(durations);
  const items = files.map((file) => {
    const seconds = Object.hasOwn(durations, file.path) ? durations[file.path] : unknown;
    const start = START_SECONDS[file.project] ?? OWN_PROCESS_SECONDS;
    const weight = file.project === 'node-alone' ? ALONE_WEIGHT : 1;
    return { file, cost: Math.round((seconds + start) * 10) * weight };
  });
  items.sort(
    (a, b) =>
      b.cost - a.cost || byText(a.file.path, b.file.path) || byText(a.file.project, b.file.project),
  );
  const shards = Array.from({ length: count }, () => ({ files: [], cost: 0 }));
  for (const { file, cost } of items) {
    let lightest = shards[0];
    for (const shard of shards) if (shard.cost < lightest.cost) lightest = shard;
    lightest.files.push(file);
    lightest.cost += cost;
  }
  return shards;
}
