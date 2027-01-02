// The nightly run of the slow tests (.github/workflows/slow-tests.yml; its shape is held by the check
// `ci-workflow`). Here: its parts together are every slow test file, each once.
import { spawnSync } from 'node:child_process';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { notRun, PARTS, partOf, slowFiles, suiteCommands } from './slow-night.mjs';

const root = join(import.meta.dirname, '..', '..');
const tool = join(root, 'tools/test/slow-night.mjs');
/** The slow test files below a folder, without the installed packages. */
function slowUnder(folder: string): string[] {
  return readdirSync(join(root, folder), { withFileTypes: true }).flatMap((e) => {
    const path = `${folder}/${e.name}`;
    if (e.isDirectory()) return e.name === 'node_modules' ? [] : slowUnder(path);
    return /\.slow\.test\.tsx?$/.test(e.name) ? [path] : [];
  });
}
const run = (...args: string[]) => spawnSync('node', [tool, ...args], { encoding: 'utf8' });

describe('the slow tests of the night', () => {
  it('are every slow test file on the disk, each in exactly one part', () => {
    const onDisk = ['apps', 'packages', 'tools', 'templates', 'e2e'].flatMap(slowUnder);
    expect(slowFiles()).toEqual(onDisk.sort());
    const parts = PARTS.map((part) => run(part, '--list'));
    for (const part of parts) expect(part).toMatchObject({ status: 0, stderr: '' });
    expect(parts.flatMap((p) => p.stdout.trim().split('\n')).sort()).toEqual(slowFiles());
  });

  it('are run by the workflow, every part', () => {
    const workflow = readFileSync(join(root, '.github/workflows/slow-tests.yml'), 'utf8');
    expect(workflow).toContain(`        part: [${PARTS.join(', ')}]\n`);
    // biome-ignore lint/suspicious/noTemplateCurlyInString: GitHub's own expression, as text
    expect(workflow).toContain('run: node tools/test/slow-night.mjs ${{ matrix.part }}\n');
  });

  it('take a new file by themselves: named by its path, by a folder above it, or by nothing', () => {
    const files = ['a/x.slow.test.ts', 'a/b/y.slow.test.ts', 'ab/z.slow.test.ts'];
    const commands = ['ERP_SLOW_TESTS=1 pnpm test a/b ab/z.slow.test.ts'];
    expect(partOf('suites', files, commands)).toEqual(['a/b/y.slow.test.ts', 'ab/z.slow.test.ts']);
    expect(partOf('unnamed', files, commands)).toEqual(['a/x.slow.test.ts']);
    expect(partOf('unnamed', files, [])).toEqual(files);
  });

  it('look only at commands that run slow tests', () => {
    expect(suiteCommands().length).toBeGreaterThan(0);
    for (const command of suiteCommands()) expect(command).toContain('ERP_SLOW_TESTS=1');
  });

  it('name a file that Vitest left out, and one with a skipped test or none', () => {
    const file = (name: string, ...statuses: string[]) => ({
      name: `/r/${name}`,
      assertionResults: statuses.map((status) => ({ status })),
    });
    const report = {
      testResults: [file('a', 'passed', 'passed'), file('b', 'passed', 'skipped'), file('c')],
    };
    expect(notRun(['a', 'b', 'c', 'd'], report, '/r')).toEqual(['b', 'c', 'd']);
  });

  it('refuse a part that does not exist', () => {
    expect(run('all').status).toBe(2);
    expect(run('unnamed', '--listed').status).toBe(2);
  });
});
