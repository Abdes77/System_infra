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
import { readDurations, splitShards } from './shard-split.mjs';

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

  // Of one size in time, by the committed durations (shard-split.mjs): the gate waits for the slowest.
  it('are of one size, give or take a file', () => {
    const costOf = (shard: string[]) => {
      const files = shard.map((f) => ({
        project: f.slice(0, f.indexOf(' ')),
        path: f.slice(f.indexOf(' ') + 1),
      }));
      return splitShards(files, 1, readDurations())[0]?.cost as number;
    };
    const costs = shards.map(costOf);
    const mean = costs.reduce((sum, cost) => sum + cost, 0) / count;
    expect(Math.max(...costs), costs.join(', ')).toBeLessThanOrEqual(mean * 1.03);
    expect(Math.min(...costs), costs.join(', ')).toBeGreaterThanOrEqual(mean * 0.97);
  });
});
