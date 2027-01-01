// `node tools/kpi/personal.mjs [--only <id>[,<id>]] [--gate]`: the KPIs of the personal layer
// (docs/design/part-47.md section 12, track TUP5), without `--only` all of them, one after the
// other, in the order of their files.
//
// Each stands in a file of its own, `tools/kpi/personal/<id in lower case>.mjs`, found by its name;
// a new one needs no change here. What such a file exports:
//
//   export const id = 'KUP4';
//   export const target = '<the target in words>';
//   export async function measure() {
//     return { value, pass, detail };
//   }
//
// - `value`: what was measured, never null; `pass`: whether it meets the target; `detail`: the
//   reading in words, with its numbers. The runner adds `; sources <hash>` to `detail`.
// - What could not be measured throws an error with the reason: nothing is recorded, exit 1; the
//   other KPIs are measured all the same. What a file starts it ends itself, also after an error.
// - An `.mjs` file of the folder that exports none of the three is a helper of the others.
//
// Each reading goes to `autobuild/kpi.json` and a row of `docs/KPI_LOG.md` (the step that is being
// built, `stepTag`). Exit 1: with `--gate` when a target is missed; for an unknown id or option,
// and then nothing is measured; when nothing was measured.
import { createHash } from 'node:crypto';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { logRow, stepTag } from './k3.mjs';
import { gateExit, isMain, repoRoot, writeReading } from './lib.mjs';
import { readingRow } from './sites.mjs';

const FOLDER = 'tools/kpi/personal';

/** What the readings depend on; those that do not exist are left out. */
const SOURCE_FILES = [
  'packages/db/src/logs.ts',
  'packages/db/src/personal.ts',
  'packages/server/src/assistant/screens.ts',
  'packages/server/src/jobs/personal-sweep.ts',
  'packages/server/src/procedures/config.ts',
  'packages/server/src/procedures/me.ts',
  'packages/server/src/procedures/personal/pages.ts',
  'tools/kpi/personal.mjs',
];
/** And every file under these. */
const SOURCE_FOLDERS = [
  'packages/config/src/personal',
  'packages/records/src/personal',
  'packages/server/src/personal',
  FOLDER,
];

const sha256 = (body) => createHash('sha256').update(body).digest('hex');

/**
 * The hash of the sources a reading was taken on: a reading whose hash is not that of the sources
 * as they are now is one of older code. For each file, in the order of their paths, the line
 * `<path>\0<sha256 of its bytes>`; of all lines the sha256, its first 16 hex digits.
 */
export function sourcesHash(root = repoRoot) {
  const under = (dir) =>
    existsSync(join(root, dir))
      ? readdirSync(join(root, dir), { withFileTypes: true }).flatMap((entry) =>
          entry.isDirectory() ? under(`${dir}/${entry.name}`) : [`${dir}/${entry.name}`],
        )
      : [];
  const files = [
    ...SOURCE_FILES.filter((path) => existsSync(join(root, path))),
    ...SOURCE_FOLDERS.flatMap(under),
  ].sort();
  const lines = files.map((path) => `${path}\0${sha256(readFileSync(join(root, path)))}\n`);
  return sha256(lines.join('')).slice(0, 16);
}

/** The ids after `--only`, or null for all; throws on an argument it does not know. */
export function wantedIds(argv) {
  let ids = null;
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === '--gate') continue;
    if (arg !== '--only') throw new Error(`unknown argument "${arg}"`);
    i += 1;
    ids = (argv[i] ?? '').split(',').map((id) => id.trim());
  }
  return ids;
}

/** The measures of the folder, `[{ id, target, measure }]`; throws on a file that is not whole. */
async function measuresOf(root) {
  const dir = join(root, FOLDER);
  const files = existsSync(dir) ? readdirSync(dir).filter((name) => name.endsWith('.mjs')) : [];
  const measures = [];
  for (const file of files.sort()) {
    const { id, target, measure } = await import(pathToFileURL(join(dir, file)).href);
    if (id === undefined && target === undefined && measure === undefined) continue;
    if (typeof id !== 'string' || file !== `${id.toLowerCase()}.mjs`) {
      throw new Error(`${file} says it is ${id}`);
    }
    if (typeof target !== 'string' || target === '' || typeof measure !== 'function') {
      throw new Error(`${file} needs a target in words and a function measure`);
    }
    measures.push({ id, target, measure });
  }
  return measures;
}

/** The answer of a measure, or an error when it is no reading. */
function readingOf({ value, pass, detail } = {}) {
  if (value === null || value === undefined) throw new Error('the measure gave no value');
  if (typeof pass !== 'boolean') throw new Error('the measure did not say whether it passes');
  if (typeof detail !== 'string' || detail === '') throw new Error('the measure gave no detail');
  return { value, pass, detail };
}

/** The whole command on the repository at `root`; gives its exit code. */
export async function runPersonal({
  argv = process.argv.slice(2),
  root = repoRoot,
  log = console.log,
  fail = console.error,
} = {}) {
  let chosen;
  try {
    const wanted = wantedIds(argv);
    const all = await measuresOf(root);
    const unknown = (wanted ?? []).filter((id) => !all.some((kpi) => kpi.id === id));
    if (unknown.length > 0) {
      const there = all.map(({ id }) => id).join(', ') || 'none';
      throw new Error(`unknown KPI "${unknown.join(', ')}"; there are: ${there}`);
    }
    chosen = wanted === null ? all : all.filter(({ id }) => wanted.includes(id));
    if (chosen.length === 0) throw new Error(`nothing to measure: no KPI in ${FOLDER}`);
  } catch (error) {
    fail(`personal: ${error.message}`);
    return 1;
  }
  // The code that is measured is the one read now, whatever changes while a measure runs.
  const sources = `sources ${sourcesHash(root)}`;
  let exitCode = 0;
  for (const { id, target, measure } of chosen) {
    try {
      const reading = readingOf(await measure());
      const { value, pass } = reading;
      const detail = `${reading.detail}; ${sources}`;
      const entry = writeReading(id, { value, target, pass, detail }, root);
      const date = new Date().toISOString().slice(0, 10);
      logRow(root, readingRow(date, stepTag(root), id, { pass, reading: detail, detail: target }));
      log(`${id}: ${detail}; ${pass ? 'target met' : 'target missed'} (${target})`);
      exitCode = Math.max(exitCode, gateExit(entry, argv));
    } catch (error) {
      fail(`${id}: no reading, nothing recorded: ${error?.message ?? error}`);
      exitCode = 1;
    }
  }
  return exitCode;
}

if (isMain(import.meta.url)) process.exitCode = await runPersonal();
