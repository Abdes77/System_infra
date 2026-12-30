// The fast gate (`pnpm verify`) starts no browser: not in its own steps, not in a registered
// check, not in a test the Vitest projects collect. The browser suite has its own gate (the job
// `e2e` of the workflow) and its own check (`e2e-gate`), which reads files only.
// The patterns are put together from pieces so that this file does not match itself.

import { readdirSync, readFileSync } from 'node:fs';
import { join, matchesGlob, relative } from 'node:path';
import { afterAll, describe, expect, it, vi } from 'vitest';
import { closeConnections } from '../../packages/db/src/testing.ts';
import config, { globMatches } from '../../vitest.config.ts';

// This file shares its worker: it starts and ends with fresh modules (vitest.config.ts).
vi.hoisted(() => vi.resetModules());
afterAll(async () => {
  await closeConnections();
  vi.resetModules();
});

type Project = { test: { name: string; include: string[]; exclude: string[] } };
const projects = (config as { test: { projects: Project[] } }).test.projects;

const root = join(import.meta.dirname, '..', '..');
const read = (rel: string) => readFileSync(join(root, rel), 'utf8');

const pw = 'play' + 'wright';
const names = [
  pw,
  'chrom' + 'ium',
  'test:' + 'e2e',
  'test:' + 'a11y',
  'test:' + 'pwa',
  'test:' + 'perf',
];
const importsBrowser = new RegExp(
  `(?:\\bfrom|\\bimport|\\brequire\\s*\\()\\s*\\(?\\s*['"\`](?:@${pw}/test|${pw})['"\`]`,
);
const launches = new RegExp(`chrom${'ium'}\\s*\\.\\s*launch`);
const runsSuite = new RegExp(`\\b${pw}\\s+test\\b`);
const reasons = (text: string): string[] =>
  [
    importsBrowser.test(text) && 'imports the browser library',
    launches.test(text) && 'launches a browser',
    runsSuite.test(text) && 'runs the browser suite',
  ].filter((x): x is string => x !== false);

const inProjects = (file: string) =>
  projects.some(
    ({ test }) =>
      test.include.some((g) => globMatches(file, g)) &&
      !test.exclude.some((g) => globMatches(file, g)),
  );

/** Every test file, as a path relative to the root, whether a Vitest project collects it or not. */
function testFiles(): string[] {
  const out: string[] = [];
  const walk = (dir: string) => {
    for (const e of readdirSync(dir, { withFileTypes: true })) {
      if (e.isSymbolicLink() || ['node_modules', 'dist', '.turbo'].includes(e.name)) continue;
      const full = join(dir, e.name);
      if (e.isDirectory()) walk(full);
      else if (/\.test\.tsx?$/.test(e.name)) out.push(relative(root, full).split('\\').join('/'));
    }
  };
  for (const d of ['apps', 'packages', 'tools']) walk(join(root, d));
  return out.sort();
}

describe('the fast gate starts no browser', () => {
  it('tools/verify.mjs names no browser and no browser command', () => {
    const text = read('tools/verify.mjs');
    for (const n of names) expect(text, n).not.toContain(n);
  });

  it('tools/verify-run.mjs, the runner of verify, names no browser and no browser command', () => {
    for (const file of ['tools/verify.mjs', 'tools/verify-run.mjs']) {
      const text = read(file);
      for (const n of names) expect(text, `${file}: ${n}`).not.toContain(n);
      expect({ file, reasons: reasons(text) }).toEqual({ file, reasons: [] });
    }
  });

  it('no project of vitest.config.ts collects a browser spec', () => {
    for (const file of ['e2e/a11y/client.spec.ts', 'e2e/smoke.spec.ts', 'e2e/pwa/pwa.spec.ts']) {
      expect(inProjects(file), file).toBe(false);
    }
    for (const { test } of projects) {
      expect(
        test.include.some((g) => matchesGlob('e2e/a11y/client.spec.ts', g)),
        test.name,
      ).toBe(false);
    }
  });

  it('no script registered in tools/checks/index.json starts a browser', () => {
    const entries: string[] = JSON.parse(read('tools/checks/index.json'));
    expect(entries.length).toBeGreaterThan(0);
    for (const entry of entries) {
      const file = `tools/checks/${entry.split(/\s+/)[0]}.mjs`;
      expect({ file, reasons: reasons(read(file)) }).toEqual({ file, reasons: [] });
    }
  });

  it('no test file that a Vitest project collects starts a browser', () => {
    const files = testFiles();
    expect(files.length).toBeGreaterThan(10);
    expect(files).toContain('tools/test/verify-no-browser.test.ts');
    expect(inProjects('tools/test/verify-no-browser.test.ts')).toBe(true);
    // Whether a project collects a file takes far longer to find out than what the file holds, so
    // it is asked only of a file that shows a reason.
    const starts = files
      .map((file) => ({ file, reasons: reasons(read(file)) }))
      .filter((f) => f.reasons.length > 0 && inProjects(f.file));
    expect(starts).toEqual([]);
  });

  it('the patterns find what they look for', () => {
    expect(reasons(`import { test } from '@${pw}/test';`)).toEqual(['imports the browser library']);
    expect(reasons(`const { chromium } = require("${pw}");`)).toEqual([
      'imports the browser library',
    ]);
    expect(reasons(`await chrom${'ium'}.launch();`)).toEqual(['launches a browser']);
    expect(reasons(`run: ${pw} test e2e`)).toEqual(['runs the browser suite']);
    expect(reasons(`export const pins = ['@${pw}/test'];`)).toEqual([]);
  });
});
