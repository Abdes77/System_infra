// Tests of the KPI runner of the knowledge base: the arguments, an unknown id, a broken
// measurement, a missed target with and without `--gate`, and what counts as a measurement by
// test files. The suites themselves are not run here: KPI files of a temporary folder and the
// seam of `measureSuite` stand in.
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import * as kws14 from '../knowledge/kws14.mjs';
import * as kws15 from '../knowledge/kws15.mjs';
import { KPI_DIR, knownKpis, measureSuite, runKpis, selectKpis } from '../knowledge.mjs';
import { readKpi } from '../lib.mjs';

let root: string;
let dir: string;
let lines: string[];

beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), 'kpi-knowledge-'));
  dir = join(root, 'kpis');
  mkdirSync(dir);
  mkdirSync(join(root, 'docs'));
  lines = [];
});
afterEach(() => rmSync(root, { recursive: true, force: true }));

/** A KPI file whose `measure` has the given body. */
const kpiFile = (id: string, body: string) =>
  writeFileSync(
    join(dir, `${id.toLowerCase()}.mjs`),
    `export const id = '${id}';
export const target = 'no failed case';
export const measure = async () => { ${body} };
`,
  );
const met = "return { value: 0, pass: true, detail: '3 cases, 0 failed' };";
const missed = "return { value: 2, pass: false, detail: '3 cases, 2 failed' };";

const run = (...argv: string[]) =>
  runKpis(argv, { dir, root, step: 'STEP1', log: (line: string) => lines.push(line) });
const logged = () => readFileSync(join(root, 'docs', 'KPI_LOG.md'), 'utf8');

describe('the arguments', () => {
  it('finds the files of the folder, by number', () => {
    expect(knownKpis(KPI_DIR)).toEqual(expect.arrayContaining(['KWS14', 'KWS15']));
    for (const id of ['KWS100', 'KWS9', 'KWS14']) kpiFile(id, met);
    writeFileSync(join(dir, 'helper.mjs'), '');
    expect(knownKpis(dir)).toEqual(['KWS9', 'KWS14', 'KWS100']);
  });

  it('takes --only in both forms and any case; without it every KPI', () => {
    const known = ['KWS14', 'KWS15'];
    expect(selectKpis([], known)).toEqual(known);
    expect(selectKpis(['--gate'], known)).toEqual(known);
    expect(selectKpis(['--only', 'kws15', '--gate'], known)).toEqual(['KWS15']);
    expect(selectKpis(['--only=KWS15,KWS14'], known)).toEqual(known);
    for (const argv of [['--only'], ['--only', ''], ['--only', 'KWS14,KWS99']]) {
      expect(() => selectKpis(argv, known)).toThrow('KWS14, KWS15');
    }
  });

  it('ends with 2 for an unknown id, names the known ones and writes nothing', async () => {
    kpiFile('KWS14', met);
    expect(await run('--only', 'KWS99', '--gate')).toBe(2);
    expect(lines.join('\n')).toContain('KWS14');
    expect(readKpi(root)).toEqual({});
  });
});

describe('a reading', () => {
  it('is written into kpi.json and the log, only for the KPIs asked for', async () => {
    kpiFile('KWS1', met);
    kpiFile('KWS2', missed);
    expect(await run('--only', 'KWS1', '--gate')).toBe(0);
    expect(readKpi(root)).toEqual({
      KWS1: { value: 0, target: 'no failed case', pass: true, detail: '3 cases, 0 failed' },
    });
    expect(logged()).toContain('| STEP1 | KWS1 | 0 | target met; 3 cases, 0 failed |');
  });

  it('that misses its target ends with 1 only with --gate', async () => {
    kpiFile('KWS2', missed);
    expect(await run()).toBe(0);
    expect(await run('--gate')).toBe(1);
    expect(readKpi(root).KWS2).toMatchObject({ value: 2, pass: false });
    expect(logged()).toContain('| KWS2 | 2 | target missed;');
  });

  it('of a broken measurement is null and ends with 1; the others are still taken', async () => {
    kpiFile('KWS1', "throw new Error('no | database');");
    kpiFile('KWS2', met);
    expect(await run()).toBe(1);
    expect(readKpi(root).KWS1).toMatchObject({
      value: null,
      pass: false,
      detail: 'no | database',
    });
    expect(readKpi(root).KWS2).toMatchObject({ value: 0, pass: true });
    expect(logged()).toContain('| KWS1 | no reading | no / database |');
  });

  it('of a file that does not say its own id is a broken one', async () => {
    writeFileSync(join(dir, 'kws3.mjs'), "export const id = 'KWS4';\n");
    expect(await run()).toBe(1);
    expect(readKpi(root).KWS3).toMatchObject({ value: null, pass: false });
  });
});

describe('a measurement by test files', () => {
  const report = (counts: object) => (_paths: string[], outFile: string) =>
    writeFileSync(outFile, JSON.stringify({ success: true, numFailedTests: 0, ...counts }));
  const measure = (counts: object) => measureSuite(['x'], { minCases: 3, run: report(counts) });

  it('counts the failed cases', () => {
    expect(measure({ numTotalTests: 3, numPassedTests: 3 })).toMatchObject({
      value: 0,
      pass: true,
    });
    expect(
      measure({ success: false, numTotalTests: 4, numPassedTests: 3, numFailedTests: 1 }),
    ).toMatchObject({ value: 1, pass: false });
  });

  it('is broken with too few cases, a case that did not run or a failure outside them', () => {
    expect(() => measure({ numTotalTests: 2, numPassedTests: 2 })).toThrow('at least 3');
    expect(() => measure({ success: false, numTotalTests: 3, numPassedTests: 0 })).toThrow(
      'did not run',
    );
    expect(() => measure({ success: false, numTotalTests: 3, numPassedTests: 3 })).toThrow(
      'outside its cases',
    );
    expect(() => measureSuite(['x'], { minCases: 0, run: () => {} })).toThrow('no test report');
  });

  it('asks at least 40 cases of KWS14 and 21 of KWS15', () => {
    expect([kws14.id, kws14.MIN_CASES]).toEqual(['KWS14', 40]);
    expect([kws15.id, kws15.MIN_CASES]).toEqual(['KWS15', 21]);
  });
});
