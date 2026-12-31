// How `--shard` shares the test files out (tools/test/shard-split.mjs, used by SlowFirstSequencer of
// vitest.config.ts): every file once, the same split on every machine, balanced by the committed
// durations; and how those are read from the logs of GitHub's runs (shard-durations.mjs). That
// Vitest's own lists of the shards are together the whole run is shards.test.ts.
import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, describe, expect, it, vi } from 'vitest';
import { closeConnections } from '../../packages/db/src/testing.ts';
import { SlowFirstSequencer } from '../../vitest.config.ts';
import { meanSeconds, readingsOf, whyNotWhole, withMissing } from './shard-durations.mjs';
import { DURATIONS_FILE, medianSeconds, readDurations, splitShards } from './shard-split.mjs';

// This file shares its worker: it starts and ends with fresh modules (vitest.config.ts).
vi.hoisted(() => vi.resetModules());
afterAll(async () => {
  await closeConnections();
  vi.resetModules();
});

const root = join(import.meta.dirname, '..', '..');
const durations: Record<string, number> = readDurations();
const projects = ['node', 'node-fresh', 'node-isolated', 'node-alone', 'browser'];

interface Spec {
  project: { name: string };
  moduleId: string;
}
/** Every path with a duration, over the projects in turn, and one file without a duration. */
const specs: Spec[] = [...Object.keys(durations), 'tools/test/never-measured.test.ts'].map(
  (path, i) => ({
    project: { name: projects[i % projects.length] as string },
    moduleId: join(root, path),
  }),
);
const textOf = (s: Spec) => `${s.project.name} ${s.moduleId}`;

/** What the sequencer of a machine that runs shard `index` keeps of `files`. */
async function shardOf(files: Spec[], index: number, count: number): Promise<string[]> {
  const sequencer = new SlowFirstSequencer({ config: { shard: { index, count } } } as never);
  return ((await sequencer.shard(files as never)) as unknown as Spec[]).map(textOf);
}
const shardsOf = (files: Spec[], count: number) =>
  Promise.all(Array.from({ length: count }, (_, i) => shardOf(files, i + 1, count)));

/** The same files in another order, the same one every time. */
const shuffled = <T>(list: readonly T[]): T[] =>
  list
    .map((item, i) => ({ item, at: (i * 7919 + 13) % 10007 }))
    .sort((a, b) => a.at - b.at)
    .map(({ item }) => item);

describe('the split of --shard', () => {
  for (const count of [1, 3, 8]) {
    it(`gives every file to exactly one of ${count} shards`, async () => {
      const shards = await shardsOf(specs, count);
      expect(shards.every((shard) => shard.length > 0)).toBe(true);
      expect(shards.flat().sort()).toEqual(specs.map(textOf).sort());
    });
  }

  it('is the same whatever the order of the files', async () => {
    const other = shuffled(specs);
    expect(other.map(textOf)).not.toEqual(specs.map(textOf));
    expect(await shardsOf(other, 8)).toEqual(await shardsOf(specs, 8));
  });

  it('gives a file of two projects to a shard once for each', () => {
    const files = [
      { project: 'node', path: 'a' },
      { project: 'browser', path: 'a' },
    ];
    const shards = splitShards(files, 2, { a: 1 });
    expect(shards.map((s) => s.files)).toEqual([[files[1]], [files[0]]]);
  });

  it('counts a file without a duration as the median, and an entry without a file not at all', () => {
    const known = { a: 1, b: 2, c: 60 };
    expect(medianSeconds(known)).toBe(2);
    expect(medianSeconds({})).toBe(1);
    const file = (path: string) => ({ project: 'node', path });
    const costs = (paths: string[], given: Record<string, number>) =>
      splitShards(paths.map(file), 1, given).map((s) => s.cost);
    expect(costs(['new'], known)).toEqual(costs(['b'], known));
    // the entry of a file that is gone: only the median hears of it
    expect(costs(['a', 'b'], known)).toEqual(costs(['a', 'b'], { a: 1, b: 2 }));
    // a path that names something every object has
    expect(costs(['constructor'], known)).toEqual(costs(['b'], known));
  });

  it('gives the longest first, each to the lightest shard, ties by path', () => {
    const files = ['d', 'b', 'c', 'a', 'e'].map((path) => ({ project: 'node', path }));
    const shards = splitShards(files, 2, { a: 3, b: 3, c: 2, d: 5, e: 1 });
    expect(shards.map((s) => s.files.map((f) => f.path))).toEqual([
      ['d', 'c'],
      ['a', 'b', 'e'],
    ]);
  });

  it('counts the start of a file by its project, and a file that runs alone twice', () => {
    const cost = (project: string) =>
      splitShards([{ project, path: 'a' }], 1, { a: 10 })[0]?.cost as number;
    expect(cost('node')).toBeLessThan(cost('node-fresh'));
    expect(cost('node-fresh')).toBeLessThan(cost('node-isolated'));
    expect(cost('browser')).toBeLessThan(cost('browser-isolated'));
    expect(cost('node-alone')).toBe(2 * cost('node-isolated'));
  });
});

describe('the durations of the split', () => {
  it('are read from a log of GitHub, with or without colours, and from a report of Vitest', () => {
    const log = [
      '2026-12-26T22:36:12.9563926Z  ✓  node  packages/db/test/a.test.ts (81 tests) 7539ms',
      '2026-12-26T22:36:12.9566263Z      ✓ a change without overage does not wait 1048ms',
      '2026-12-26T22:36:13.0000000Z  \x1b[32m✓\x1b[39m \x1b[30m\x1b[43m browser \x1b[49m\x1b[39m apps/b.test.tsx \x1b[2m(\x1b[22m\x1b[2m1 test\x1b[22m\x1b[2m)\x1b[22m\x1b[32m 80\x1b[2mms\x1b[22m\x1b[39m',
      '2026-12-26T22:36:14.0000000Z  ❯  node  packages/c.test.ts (3 tests | 1 failed) 1200ms',
      '2026-12-26T22:36:15.0000000Z  ↓  node  packages/d.test.ts (2 tests | 2 skipped)',
    ].join('\n');
    expect(readingsOf(log)).toEqual([
      ['packages/db/test/a.test.ts', 7.539],
      ['apps/b.test.tsx', 0.08],
      ['packages/c.test.ts', 1.2],
      ['packages/d.test.ts', 0],
    ]);
    const report = JSON.stringify({
      testResults: [
        {
          name: join(root, 'tools/e.test.ts'),
          startTime: 1000,
          endTime: 3500,
          assertionResults: [],
        },
      ],
    });
    expect(readingsOf(report)).toEqual([['tools/e.test.ts', 2.5]]);
  });

  it('are the mean of the readings, in tenths of a second, by path', () => {
    const line = (path: string, ms: number) => `✓ node ${path} (1 test) ${ms}ms`;
    const means = meanSeconds([
      [line('b.test.ts', 1000), line('a.test.ts', 40)].join('\n'),
      line('b.test.ts', 2100),
    ]);
    expect(Object.entries(means)).toEqual([
      ['a.test.ts', 0],
      ['b.test.ts', 1.6],
    ]);
  });

  it('are refused when they cover less than 95 % of the test files, or hold only zeros', () => {
    const listed = Array.from({ length: 40 }, (_, i) => `t${i}.test.ts`);
    const of = (paths: string[], seconds: number) =>
      Object.fromEntries(paths.map((path) => [path, seconds]));
    expect(whyNotWhole(of(listed, 1), listed)).toBeNull();
    expect(whyNotWhole(of(listed.slice(2), 1), listed)).toBeNull();
    // a file of two projects is listed twice and counts once
    expect(whyNotWhole(of(listed.slice(2), 1), [...listed, 't0.test.ts', 't1.test.ts'])).toBeNull();
    expect(whyNotWhole(of(listed.slice(3), 1), listed)).toContain('only 37 of the 40 test files');
    // the files of another tree cover nothing
    const others = listed.map((path) => `old/${path}`);
    expect(whyNotWhole(of([...others, ...listed.slice(3)], 1), listed)).toContain('only 37 of');
    expect(whyNotWhole({}, listed)).toContain('only 0 of');
    expect(whyNotWhole({}, [])).toContain('only 0 of');
    expect(whyNotWhole(of(listed, 0), listed)).toBe('every duration is 0');
    expect(whyNotWhole({ ...of(listed, 0), 't4.test.ts': 0.1 }, listed)).toBeNull();
  });

  it('are only added to with --missing: what is known stays, a file that is gone is not added', () => {
    const merged = withMissing({ b: 2, gone: 3 }, { a: 1, b: 9, old: 4 }, ['a', 'b', 'c', 'a']);
    expect(Object.entries(merged)).toEqual([
      ['a', 1],
      ['b', 2],
      ['gone', 3],
    ]);
  });

  it('writes nothing for the log of one shard, and says why', () => {
    const before = readFileSync(join(root, DURATIONS_FILE), 'utf8');
    const dir = mkdtempSync(join(tmpdir(), 'one-shard-'));
    try {
      const log = join(dir, 'one.log');
      writeFileSync(log, '✓ node tools/test/shard-split.test.ts (3 tests) 1200ms\n');
      const ran = spawnSync(process.execPath, ['tools/test/shard-durations.mjs', log], {
        cwd: root,
        encoding: 'utf8',
        env: Object.fromEntries(
          Object.entries(process.env).filter(([name]) => !name.startsWith('VITEST')),
        ),
      });
      expect(ran.status).toBe(1);
      expect(ran.stderr).toMatch(/only 1 of the \d{4} test files .* nothing written/);
      expect(readFileSync(join(root, DURATIONS_FILE), 'utf8')).toBe(before);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  }, 60_000);

  it('are committed sorted, in tenths of a second, with the command that makes them anew', () => {
    const file = JSON.parse(readFileSync(join(root, DURATIONS_FILE), 'utf8'));
    expect(file.note.join('\n')).toContain('node tools/test/shard-durations.mjs');
    const paths = Object.keys(file.seconds);
    expect(paths).toEqual([...paths].sort());
    for (const seconds of Object.values<number>(file.seconds)) {
      expect(seconds).toBeGreaterThanOrEqual(0);
      expect(Math.round(seconds * 10) / 10).toBe(seconds);
    }
  });
});
