// Tests of `pnpm bundle:report --app portal` (spec QU23.3, KU23.1, KU23.2): its two figures and
// what it refuses. The command prints each of the report's `problems` and exits 1 when there is one.
import { spawnSync } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { FEATURES } from '../../../packages/config/src/features.ts';
import { buildPortalReport, featureTexts, portalTable } from '../report.mjs';

const start = {
  'index.html': {
    file: 'assets/index.js',
    isEntry: true,
    css: ['assets/index.css'],
    imports: ['vendor.js'],
    dynamicImports: ['src/pages.tsx'],
  },
  'vendor.js': { file: 'assets/vendor.js' },
  'chart.js': { file: 'assets/chart.js', isDynamicEntry: true },
};
const withPages = {
  ...start,
  'src/pages.tsx': {
    file: 'assets/pages.js',
    isDynamicEntry: true,
    css: ['assets/pages.css'],
    imports: ['runtime.js', 'vendor.js'],
    dynamicImports: ['chart.js'],
  },
  'runtime.js': { file: 'assets/runtime.js' },
};

/** Text that gzip cannot make smaller than `kilobytes`. */
const noise = (kilobytes: number) => randomBytes(kilobytes * 1000).toString('latin1');

const plain: Record<string, string> = {
  'index.html': '<div id="root"></div>',
  'locales/en.json': '{"portal":{}}',
  'assets/index.js': 'console.log("portal")',
  'assets/index.css': '.a{color:red}',
  'assets/vendor.js': 'export const x = 1;',
  'assets/pages.js': 'console.log("pages")',
  'assets/pages.css': '.b{color:red}',
  'assets/runtime.js': 'export const y = 1;',
  'assets/chart.js': 'export const z = 1;',
};

const texts = await featureTexts();
const reportOf = (manifest: object, changed: Record<string, string> = {}) => {
  const files = { ...plain, ...changed };
  const read = (f: string) => Buffer.from(files[f] as string, 'latin1');
  return buildPortalReport(manifest, read, Object.keys(files), texts);
};
const names = (files: { file: string }[]) => files.map((f) => f.file).sort();

describe('the two figures of the portal', () => {
  it('count the entry, then the page runtime with what it imports, each file once', () => {
    const report = reportOf(withPages);
    expect(names(report.firstLoad)).toEqual([
      'assets/index.css',
      'assets/index.js',
      'assets/vendor.js',
    ]);
    expect(names(report.pages)).toEqual([
      'assets/pages.css',
      'assets/pages.js',
      'assets/runtime.js',
    ]);
    expect(names(report.lazy)).toEqual(['assets/chart.js']);
    const bytes = [...report.firstLoad, ...report.pages].reduce((n, f) => n + f.gzipBytes, 0);
    expect(report.withPagesKb).toBe(Math.round(bytes / 10) / 100);
    expect(report.withPagesKb).toBeGreaterThan(report.firstLoadKb);
    expect(report.problems).toEqual([]);
  });

  it('say "not there yet" without a page runtime, and refuse nothing for it', () => {
    const report = reportOf(start);
    expect(report.withPagesKb).toBeNull();
    expect(report.pages).toEqual([]);
    expect(report.problems).toEqual([]);
    expect(portalTable(report)).toContain('with the page runtime, gzip: not there yet');
  });
});

describe('what the portal report refuses', () => {
  it('a first load over 250 kB', () => {
    const { problems } = reportOf(start, { 'assets/vendor.js': noise(251) });
    expect(problems).toEqual([expect.stringMatching(/^the first load is 25\d.* at most 250 kB$/)]);
  });

  it('a page runtime that brings the first load over 330 kB, and not one under it', () => {
    const first = { 'assets/vendor.js': noise(200) };
    expect(reportOf(withPages, { ...first, 'assets/runtime.js': noise(125) }).problems).toEqual([]);
    const { problems } = reportOf(withPages, { ...first, 'assets/runtime.js': noise(131) });
    expect(problems).toEqual([
      expect.stringMatching(/^the first load with the page runtime is 33\d.* at most 330 kB$/),
    ]);
  });

  it('does not count a chunk that a page loads later', () => {
    expect(reportOf(withPages, { 'assets/chart.js': noise(400) }).problems).toEqual([]);
  });

  it('the formula parser in the first load, and only there', () => {
    const parser = 'class NoViableAltException extends Error {}';
    expect(reportOf(withPages, { 'assets/vendor.js': parser }).problems).toEqual([
      'the formula parser is in the first load: assets/vendor.js',
    ]);
    expect(reportOf(withPages, { 'assets/chart.js': parser }).problems).toEqual([]);
  });

  it.each([
    ['the entry', 'assets/index.js'],
    ['a lazy file', 'assets/chart.js'],
    ['a catalog file', 'locales/en.json'],
  ])('a description of a feature key in %s', (_what, file) => {
    const text = JSON.stringify({ a: FEATURES.at(-1)?.description });
    const report = reportOf(withPages, { [file]: text });
    expect(report.featureTextFiles).toEqual([file]);
    expect(report.problems).toEqual([
      `a description of a feature key is in ${file}; import the keys, not FEATURES`,
    ]);
  });
});

it.each([
  ['--app admin', ['--app', 'admin'], 'admin'],
  ['--app=admin', ['--app=admin'], 'admin'],
  ['--app without a name', ['--app'], ''],
])('the command refuses an app it does not know: %s', (_what, args, named) => {
  const r = spawnSync('node', ['tools/bundle/report.mjs', ...args], { encoding: 'utf8' });
  expect(r.status).toBe(1);
  expect(r.stderr).toContain(`--app is client or portal, not "${named}"`);
});
