// Writes tools/test/shard-durations.json, the seconds of each test file that `--shard` balances by
// (shard-split.mjs):
//   node tools/test/shard-durations.mjs [--missing] <file>...
// Each file is the log of a job `tests (<n>)` of GitHub's workflow (the lines
// `✓  node  packages/x.test.ts (43 tests) 180ms`) or a report of Vitest's reporter `json`
// (.tmp/verify/vitest.json). Give whole runs, best two of `main`, every shard of each: a file gets
// the mean of its readings, and a file in none of them loses its entry. The logs of a run:
//   gh api repos/<owner>/<repo>/actions/jobs/<job id>/logs
// `--missing` keeps the entries there are and adds only the files that have none (new test files, from
// one run: its machines are of different speed, which the mean of several runs evens out).
// Nothing is written when they cover less than 95 % of the test files (`whyNotWhole`): the smallest
// shard of GitHub's eight holds more than the other 5 %, so a run that lacks one is refused.
// When to refresh it: NOTE below, which the file carries too.
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { isAbsolute, join, relative } from 'node:path';
import { pathToFileURL } from 'node:url';
import { DURATIONS_FILE, readDurations } from './shard-split.mjs';

const root = join(import.meta.dirname, '..', '..');
const NOTE = [
  'Seconds of each test file on GitHub, by which --shard balances its shards (tools/test/shard-split.mjs).',
  'Never edited by hand. How: node tools/test/shard-durations.mjs <logs of every job "tests (n)" of one to three whole runs>.',
  'When: the slowest job "tests (n)" takes over a quarter longer than the mean in several runs in a row, or after a change of vitest.config.ts that moves many files between the projects.',
  'A new test file needs no entry: it counts as the median.',
];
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

/** `known`, and of `seconds` the test files (`listed`) that have no entry there; sorted by path. */
export function withMissing(known, seconds, listed) {
  const added = [...new Set(listed)]
    .filter((path) => !Object.hasOwn(known, path) && Object.hasOwn(seconds, path))
    .map((path) => [path, seconds[path]]);
  return Object.fromEntries(
    [...Object.entries(known), ...added].sort(([a], [b]) => (a < b ? -1 : 1)),
  );
}

/**
 * The part of the test files that need a duration of their own; the rest, files newer than the run,
 * count as the median. A run that lacks any one of GitHub's shards must stay under it: shards.test.ts
 * leaves out each in turn.
 */
const COVERED = 0.95;

/**
 * Why `seconds` must not be written, or null: they cover less than 95 % of `listed`, the test
 * files there are now (a shard is missing, or the logs are of another tree), or no file took any
 * time (the times were not read). The split would be whole, but not balanced.
 */
export function whyNotWhole(seconds, listed) {
  const files = [...new Set(listed)];
  const covered = files.filter((path) => Object.hasOwn(seconds, path)).length;
  if (covered === 0 || covered < files.length * COVERED) {
    return `only ${covered} of the ${files.length} test files are in what was given, less than ${COVERED * 100} %; give every shard of a run`;
  }
  if (Object.values(seconds).every((s) => s === 0)) return 'every duration is 0';
  return null;
}

/** The test files there are now, as Vitest lists them. */
function testFiles() {
  const dir = mkdtempSync(join(tmpdir(), 'shard-durations-'));
  try {
    const out = join(dir, 'files.json');
    execFileSync(
      process.execPath,
      [join(root, 'node_modules/vitest/vitest.mjs'), 'list', '--filesOnly', `--json=${out}`],
      { cwd: root, stdio: ['ignore', 'ignore', 'inherit'] },
    );
    return JSON.parse(readFileSync(out, 'utf8')).map(({ file }) => relative(root, file));
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const missing = process.argv[2] === '--missing';
  const files = process.argv.slice(missing ? 3 : 2);
  if (files.length === 0) {
    console.error('usage: node tools/test/shard-durations.mjs [--missing] <log or report>...');
    process.exit(1);
  }
  const read = meanSeconds(files.map((f) => readFileSync(f, 'utf8')));
  const listed = testFiles();
  const why = whyNotWhole(read, listed);
  if (why !== null) {
    console.error(`shard-durations: ${why}; nothing written`);
    process.exit(1);
  }
  const seconds = missing ? withMissing(readDurations(), read, listed) : read;
  const count = Object.keys(seconds).length;
  writeFileSync(
    join(root, DURATIONS_FILE),
    `${JSON.stringify({ note: NOTE, unit: 'seconds', seconds }, null, 2)}\n`,
  );
  console.log(`shard-durations: ${count} files -> ${DURATIONS_FILE}`);
}
