// GitHub runs the test phase of `pnpm verify` in shards, one machine each (job `tests` of
// .github/workflows/ci.yml; its shape is held by the check `ci-workflow`). Here: the shards of that
// workflow together are the whole run, every file of every Vitest project exactly once. The lists
// are Vitest's own (`vitest list --filesOnly`), so a project added later is counted too.
import { execFile } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { promisify } from 'node:util';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { closeConnections } from '../../packages/db/src/testing.ts';
import config from '../../vitest.config.ts';
import { whyNotWhole } from './shard-durations.mjs';
import { DURATIONS_FILE, readDurations, splitShards } from './shard-split.mjs';

// This file shares its worker: it starts and ends with fresh modules (vitest.config.ts).
vi.hoisted(() => vi.resetModules());
afterAll(async () => {
  await closeConnections();
  vi.resetModules();
});

const root = join(import.meta.dirname, '..', '..');
const dir = mkdtempSync(join(tmpdir(), 'shards-'));
const workflow = readFileSync(join(root, '.github/workflows/ci.yml'), 'utf8');
const count = Number(/--only test --shard \$\{\{ matrix\.shard \}\}\/(\d+)$/m.exec(workflow)?.[1]);

/** `<project> <file>` of every file Vitest runs with `args`. */
async function listed(name: string, ...args: string[]): Promise<string[]> {
  const file = join(dir, `${name}.json`);
  const vitest = join(root, 'node_modules/vitest/vitest.mjs');
  // The worker's own VITEST_* variables would make the child take itself for a worker.
  const env = Object.fromEntries(
    Object.entries(process.env).filter(([k]) => !k.startsWith('VITEST')),
  );
  await promisify(execFile)(
    process.execPath,
    [vitest, 'list', '--filesOnly', `--json=${file}`, ...args],
    { cwd: root, env },
  );
  const files: { file: string; projectName: string }[] = JSON.parse(readFileSync(file, 'utf8'));
  return files.map((f) => `${f.projectName} ${f.file.slice(root.length + 1)}`).sort();
}

/** The file of a line `<project> <file>`. */
const fileOf = (line: string) => ({
  project: line.slice(0, line.indexOf(' ')),
  path: line.slice(line.indexOf(' ') + 1),
});

let whole: string[] = [];
let shards: string[][] = [];
beforeAll(async () => {
  whole = await listed('whole');
  for (let n = 1; n <= count; n++) shards.push(await listed(`${n}`, `--shard=${n}/${count}`));
}, 120_000);
afterAll(() => {
  shards = [];
  rmSync(dir, { recursive: true, force: true });
});

describe('the shards of the test phase on GitHub', () => {
  it('are together the files of the whole run, each once', () => {
    expect(count).toBeGreaterThan(1);
    expect(shards).toHaveLength(count);
    expect(shards.flat().sort()).toEqual(whole);
    expect(new Set(whole).size).toBe(whole.length);
  });

  it('hold files of every Vitest project, those that run alone too', () => {
    const projects = (config as { test: { projects: { test: { name: string } }[] } }).test.projects;
    const seen = new Set(shards.flat().map((f) => f.split(' ')[0]));
    expect([...seen].sort()).toEqual(projects.map((p) => p.test.name).sort());
    expect(seen).toContain('node-alone');
  });

  // The gate waits for the slowest shard. Until 29 December 2026 this case held the number of files
  // to one more or less; the split goes by time since (shard-split.mjs).
  it('take the same predicted time, within 3 % of the mean', () => {
    const durations = readDurations();
    const costs = shards.map((shard) => splitShards(shard.map(fileOf), 1, durations)[0]?.cost ?? 0);
    const mean = costs.reduce((sum, cost) => sum + cost, 0) / count;
    expect(Math.max(...costs), costs.join(', ')).toBeLessThanOrEqual(mean * 1.03);
    expect(Math.min(...costs), costs.join(', ')).toBeGreaterThanOrEqual(mean * 0.97);
  });

  // Loosely: the files a shard has more than another pay for themselves in time.
  it('hold between half and twice the mean number of files', () => {
    const mean = whole.length / count;
    for (const { length } of shards) {
      expect(length).toBeGreaterThanOrEqual(mean / 2);
      expect(length).toBeLessThanOrEqual(mean * 2);
    }
  });

  // The durations are made anew from the logs of every shard: one forgotten would cost its files theirs.
  it('give no new durations when any one of them is missing', () => {
    const files = whole.map((f) => fileOf(f).path);
    const given = (some: string[][]) =>
      Object.fromEntries(some.flat().map((f) => [fileOf(f).path, 1]));
    expect(whyNotWhole(given(shards), files)).toBeNull();
    for (let n = 0; n < count; n++) {
      const why = whyNotWhole(given(shards.filter((_, i) => i !== n)), files);
      expect(why, `without shard ${n + 1}`).toContain('give every shard of a run');
    }
  });

  // A broken file fails, one that is only older than the newest test files does not: they count as
  // the median, and the split stays whole. When to refresh it: the note in the file.
  it('are balanced by durations of real files, in seconds', () => {
    const { unit, seconds } = JSON.parse(readFileSync(join(root, DURATIONS_FILE), 'utf8'));
    expect(unit).toBe('seconds');
    const wrong = Object.entries(seconds).filter(
      // an hour: a file that long is in milliseconds, or no test file
      ([, s]) => typeof s !== 'number' || !Number.isFinite(s) || s < 0 || s > 3600,
    );
    expect(wrong).toEqual([]);
    const entries = Object.keys(seconds);
    expect(entries.length).toBeGreaterThan(0);
    const real = new Set(whole.map((f) => fileOf(f).path));
    const gone = entries.filter((f) => !real.has(f));
    expect(gone.length, `no test file any more: ${gone.slice(0, 5).join(', ')}, …`).toBeLessThan(
      entries.length / 2,
    );
  });
});
