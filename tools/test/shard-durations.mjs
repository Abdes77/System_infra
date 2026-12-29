// Writes tools/test/shard-durations.json, the seconds of each test file that `--shard` balances by
// (shard-split.mjs):
//   node tools/test/shard-durations.mjs <file>...
// Each file is the log of a job `tests (<n>)` of GitHub's workflow (the lines
// `✓  node  packages/x.test.ts (43 tests) 180ms`) or a report of Vitest's reporter `json`
// (.tmp/verify/vitest.json). Give whole runs, best two of `main`, every shard of each: a file gets
// the mean of its readings, and a file in none of them loses its entry. The logs of a run:
//   gh api repos/<owner>/<repo>/actions/jobs/<job id>/logs
// Refresh it when the shards of GitHub's runs drift apart, or many test files are new.
import { readFileSync, writeFileSync } from 'node:fs';
import { isAbsolute, join, relative } from 'node:path';
import { pathToFileURL } from 'node:url';
import { DURATIONS_FILE } from './shard-split.mjs';

const root = join(import.meta.dirname, '..', '..');
const NOTE =
  'Seconds of each test file on GitHub, by which --shard balances its shards. Never edited by hand: node tools/test/shard-durations.mjs <logs or reports of whole runs>';
// biome-ignore lint/suspicious/noControlCharactersInRegex: the colours of a terminal
const COLOURS = /\x1b\[[0-9;]*m/g;
const FILE_LINE =
  /[✓❯×↓] +\|?[\w-]+\|? +(\S+\.test\.tsx?) \(\d+ tests?(?: \|[^)]*)?\)(?: (\d+)ms)?/g;

/** `[path, seconds]` of every test file of a log or a report; a file that was skipped took none. */
export function readingsOf(text) {
  if (text.trimStart().startsWith('{')) {
    return JSON.parse(text).testResults.map((r) => [
      isAbsolute(r.name) ? relative(root, r.name) : r.name,
      Math.max(0, r.endTime - r.startTime) / 1000,
    ]);
  }
  return [...text.replace(COLOURS, '').matchAll(FILE_LINE)].map(([, path, ms]) => [
    path,
    Number(ms ?? 0) / 1000,
  ]);
}

/** The mean of each file's readings, in tenths of a second, by path. */
export function meanSeconds(texts) {
  const readings = new Map();
  for (const text of texts) {
    for (const [path, seconds] of readingsOf(text)) {
      readings.set(path, [...(readings.get(path) ?? []), seconds]);
    }
  }
  return Object.fromEntries(
    [...readings]
      .sort(([a], [b]) => (a < b ? -1 : 1))
      .map(([path, all]) => [
        path,
        Math.round((all.reduce((sum, s) => sum + s, 0) / all.length) * 10) / 10,
      ]),
  );
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const files = process.argv.slice(2);
  if (files.length === 0) {
    console.error('usage: node tools/test/shard-durations.mjs <log or report>...');
    process.exit(1);
  }
  const seconds = meanSeconds(files.map((f) => readFileSync(f, 'utf8')));
  const count = Object.keys(seconds).length;
  if (count === 0) {
    console.error('shard-durations: no test file in what was given; nothing written');
    process.exit(1);
  }
  writeFileSync(
    join(root, DURATIONS_FILE),
    `${JSON.stringify({ note: NOTE, unit: 'seconds', seconds }, null, 2)}\n`,
  );
  console.log(`shard-durations: ${count} files -> ${DURATIONS_FILE}`);
}
