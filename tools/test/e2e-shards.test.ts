// GitHub runs the browser suite in parts, one machine each (job `browser` of
// .github/workflows/ci.yml; its shape is held by the check `ci-workflow`). Here: the parts of that
// workflow together are the whole suite, every spec file and every test exactly once. The lists are
// the test runner's own, made with the command of the job and `--list`: that starts no browser and
// no server and touches no database.
import { execFile, spawnSync } from 'node:child_process';
import { chmodSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { delimiter, join } from 'node:path';
import { promisify } from 'node:util';
import { beforeAll, describe, expect, it } from 'vitest';
import { partOf, specFiles } from '../e2e/shard.mjs';

const root = join(import.meta.dirname, '..', '..');
const tool = 'tools/e2e/shard.mjs';
const workflow = readFileSync(join(root, '.github/workflows/ci.yml'), 'utf8');
const count = Number(/shard\.mjs \$\{\{ matrix\.shard \}\}\/(\d+)$/m.exec(workflow)?.[1]);

/**
 * `<file>:<line>:<column> › <title>` of every test that the command would run.
 *
 * Each listing compiles into a cache of its own. The runner's default is one folder for every
 * process of the user, and a process that stores a compiled file first deletes that file's entries
 * (`clearOldCacheEntries` in playwright/lib/common/index.js), the source map another listing is
 * about to read among them; that one then names the lines of the compiled file.
 */
async function listed(command: string, args: string[]): Promise<string[]> {
  const cache = mkdtempSync(join(tmpdir(), 'e2e-list-'));
  let stdout: string;
  try {
    ({ stdout } = await promisify(execFile)(command, [...args, '--list'], {
      cwd: root,
      env: {
        ...process.env,
        // Without it the configuration rebuilds the database of the suite as it loads.
        E2E_RESET_DONE: '1',
        PLAYWRIGHT_TRANSFORM_CACHE_DIR: cache,
      },
    }));
    // The runner still takes its folder from this variable: a renamed one would share again.
    expect(readdirSync(cache)).not.toEqual([]);
  } finally {
    rmSync(cache, { recursive: true });
  }
  const tests = [...stdout.matchAll(/^ +\[\w+\] › (.+)$/gm)].map((m) => m[1] as string);
  // The runner's own number: no line was missed above.
  expect(stdout).toMatch(new RegExp(`^Total: ${tests.length} tests in \\d+ files$`, 'm'));
  return tests.sort();
}
const filesOf = (tests: string[]) => [
  ...new Set(tests.map((test) => `e2e/${test.slice(0, test.indexOf(':'))}`)),
];

let whole: string[] = [];
let parts: string[][] = [];
beforeAll(async () => {
  expect(count).toBeGreaterThan(1);
  [whole = [], ...parts] = await Promise.all([
    listed('pnpm', [`test:${'e2e'}`]),
    ...Array.from({ length: count }, (_, i) => listed('node', [tool, `${i + 1}/${count}`])),
  ]);
}, 120_000);

describe('the parts of the browser suite on GitHub', () => {
  it('are together the tests of the whole suite, each once', () => {
    expect(parts).toHaveLength(count);
    expect(whole.length).toBeGreaterThan(0);
    expect(parts.flat().sort()).toEqual(whole);
    expect(new Set(whole).size).toBe(whole.length);
  });

  it('hold every spec file, each in one part and whole', () => {
    // Read from the folder, not from the runner: a configuration that leaves a file out is seen.
    const files = readdirSync(join(root, 'e2e'), { recursive: true, encoding: 'utf8' })
      .filter(
        (file) =>
          /\.(?:spec|test)\.[cm]?[jt]sx?$/.test(file) &&
          !/^(?:pwa|perf|second-factor|portal)\//.test(file),
      )
      .map((file) => `e2e/${file}`)
      .sort();
    expect(specFiles()).toEqual(files);
    expect(parts.flatMap(filesOf).sort()).toEqual(files);
  });

  it('are of one size, give or take a file', () => {
    const sizes = parts.map((part) => filesOf(part).length);
    expect(Math.max(...sizes) - Math.min(...sizes)).toBeLessThanOrEqual(1);
  });
});

describe('the suite of the second-factor page', () => {
  it('is every spec file of its folder, by the command that GitHub runs', async () => {
    const files = readdirSync(join(root, 'e2e/second-factor'), {
      recursive: true,
      encoding: 'utf8',
    })
      .filter((file) => /\.(?:spec|test)\.[cm]?[jt]sx?$/.test(file))
      .map((file) => `e2e/${file}`)
      .sort();
    expect(files.length).toBeGreaterThan(1);
    expect(filesOf(await listed('pnpm', ['test:second-factor'])).sort()).toEqual(files);
  }, 120_000);
});

describe('partOf', () => {
  it('gives every file to exactly one part, whatever their number', () => {
    for (let length = 0; length < 40; length++) {
      const files = Array.from({ length }, (_, i) => `e2e/${String(i).padStart(2, '0')}.spec.ts`);
      for (const n of [1, 2, 3, 4, 7]) {
        const all = Array.from({ length: n }, (_, i) => partOf(files, i + 1, n));
        expect(all.flat().sort(), `${length} files, ${n} parts`).toEqual(files);
      }
    }
  });
});

describe('the command', () => {
  // Each is refused before anything starts; `--list` keeps a broken refusal from starting the suite.
  // One part more than there are files: a part would be empty (and from 100 parts on the number
  // itself is refused).
  const tooMany = `1/${specFiles().length + 1}`;
  it.each([[], ['4/3'], ['0/3'], ['1/0'], ['3'], ['1/3x'], [tooMany], ['1/3', '--grep=a']])(
    'refuses "%s %s"',
    (...args) => {
      const { status, stderr } = spawnSync('node', [tool, ...args.filter(Boolean), '--list'], {
        cwd: root,
        encoding: 'utf8',
      });
      expect(status).toBe(2);
      expect(stderr).toContain('usage:');
    },
  );

  // A `pnpm` of our own stands first on the PATH: it writes down what it was given and ends as told.
  it.each([0, 1, 7])('runs the files of the part and nothing else, and ends with %s', (code) => {
    const dir = mkdtempSync(join(tmpdir(), 'e2e-shard-'));
    try {
      const pnpm = join(dir, 'pnpm');
      writeFileSync(
        pnpm,
        `#!/bin/sh\nprintf '%s\\n' "reset=$E2E_RESET_DONE" "$@" >> '${dir}/given'\nexit ${code}\n`,
      );
      chmodSync(pnpm, 0o755);
      const { E2E_RESET_DONE: _, ...env } = process.env;
      const { status } = spawnSync(process.execPath, [tool, `1/${count}`], {
        cwd: root,
        env: { ...env, PATH: `${dir}${delimiter}${process.env.PATH}` },
      });
      expect(status).toBe(code);
      // One run (a second one would stand here too): no retry, no filter, no other option, and the database is built anew.
      expect(readFileSync(join(dir, 'given'), 'utf8').trimEnd().split('\n')).toEqual([
        'reset=',
        `test:${'e2e'}`,
        ...partOf(specFiles(), 1, count),
      ]);
    } finally {
      rmSync(dir, { recursive: true });
    }
  });
});
