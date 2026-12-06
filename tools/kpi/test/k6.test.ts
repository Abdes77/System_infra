// Tests of the K6 measurement: reading the test's result line and judging both targets, and the
// gzip sum of the bundle report. The browser test and the build are not run here.
import { gzipSync } from 'node:zlib';
import { describe, expect, it } from 'vitest';
import { buildReport } from '../../bundle/report.mjs';
import { k6Reading, parseResult } from '../k6.mjs';

const nav = (visited: number, hovered: number) => ({
  pages: 7,
  visited: { count: 60, p95Ms: visited, maxMs: visited },
  hovered: { count: 20, p95Ms: hovered, maxMs: hovered },
});

describe('K6 reading', () => {
  it('reads the result line out of the test output', () => {
    const out = `noise\nK6_NAV_RESULT ${JSON.stringify(nav(33.1, 381.4))}\n  ok 1\n`;
    expect(parseResult(out)).toEqual(nav(33.1, 381.4));
    expect(parseResult('nothing here')).toBeNull();
    expect(parseResult('K6_NAV_RESULT not json')).toBeNull();
    expect(parseResult('K6_NAV_RESULT {"visited":{"p95Ms":1}}')).toBeNull();
  });

  it('takes the slower of the two p95 and passes only when both targets are met', () => {
    expect(k6Reading(nav(30, 120), 259).value).toEqual({ navP95Ms: 120, shellKb: 259 });
    expect(k6Reading(nav(30, 150), 350).pass).toBe(true);
    expect(k6Reading(nav(30, 150.1), 300).pass).toBe(false);
    expect(k6Reading(nav(151, 20), 300).pass).toBe(false);
    expect(k6Reading(nav(30, 30), 350.1).pass).toBe(false);
  });
});

describe('bundle report', () => {
  const files: Record<string, string> = {
    'assets/index.js': 'e'.repeat(5000),
    'assets/vendor.js': 'v'.repeat(3000),
    'assets/index.css': 'c'.repeat(2000),
    'assets/block.js': 'b'.repeat(4000),
    'assets/block.css': 'x'.repeat(1000),
    'assets/font.woff2': 'f'.repeat(900),
  };
  const manifest = {
    'index.html': {
      file: 'assets/index.js',
      isEntry: true,
      css: ['assets/index.css'],
      assets: ['assets/font.woff2'],
      imports: ['vendor.js'],
      dynamicImports: ['block.js'],
    },
    'vendor.js': { file: 'assets/vendor.js' },
    'block.js': { file: 'assets/block.js', isDynamicEntry: true, css: ['assets/block.css'] },
  };
  const gz = (name: string) => gzipSync(Buffer.from(files[name] as string), { level: 9 }).length;

  it('sums the entry and its static imports, and lists lazy chunks apart', () => {
    const report = buildReport(manifest, (f: string) => Buffer.from(files[f] as string));
    expect(report.shell.map((f: { file: string }) => f.file).sort()).toEqual([
      'assets/index.css',
      'assets/index.js',
      'assets/vendor.js',
    ]);
    expect(report.shellBytesGzip).toBe(
      gz('assets/index.js') + gz('assets/vendor.js') + gz('assets/index.css'),
    );
    expect(report.lazy.map((f: { file: string }) => f.file).sort()).toEqual([
      'assets/block.css',
      'assets/block.js',
    ]);
    expect(report.pass).toBe(true);
  });
});
