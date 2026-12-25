// Tests of the KAD9 measurement: the reading of given Vitest reports (a good one, a failing case, a
// missing case, a text in error, too few briefs right), and what each gate, the entry and the log
// row make of it, in a temporary folder through the seam of `runSuite`.
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import {
  ADS_TEXT_SUITE,
  adsTextReading,
  expectedCases,
  KAD9_NOTE,
  KAD9_TARGET,
  MIN_CASES,
  measureAdsText,
  recordAdsText,
} from '../ads-text.mjs';

interface Case {
  id: string;
  kind: string;
  firstTry: boolean;
}
interface Figures {
  firstTry: boolean | null;
  passed: boolean;
  texts: number;
  textsOutOfLength: number;
  textsWithError: number;
}
interface Test {
  title: string;
  status: string;
  meta: { adsText?: Figures };
}

const some = (kind: string, n: number, firstTry = false): Case[] =>
  Array.from({ length: n }, (_, i) => ({
    id: `ads.text.${kind}-${firstTry ? 'brief' : 'case'}-${i}`,
    kind,
    firstTry,
  }));
const cases: Case[] = [
  ...some('quality', 60, true),
  ...some('quality', 12),
  ...some('injection', 12),
  ...some('canary', 4),
  ...some('permission', 5),
];
const RATE_TEST = 'has enough of the 60 briefs right at the first try';

/** A test for each case, all of them right; a text comes out of each but the permission cases. */
const good = (): Test[] => [
  ...cases.map(({ id, kind, firstTry }) => ({
    title: `[${kind}] ${id}`,
    status: 'passed',
    meta: {
      adsText: {
        firstTry: firstTry ? true : null,
        passed: true,
        texts: kind === 'permission' ? 0 : 1,
        textsOutOfLength: 0,
        textsWithError: 0,
      },
    },
  })),
  { title: RATE_TEST, status: 'passed', meta: {} },
];

const at = (tests: Test[], part: string): Test => {
  const found = tests.find(({ title }) => title.includes(part));
  if (!found) throw new Error(`no test ${part}`);
  return found;
};
/** The good report with the figures of a case changed, failed when `status` says so. */
const withCase = (part: string, figures: Partial<Figures>, status = 'passed'): Test[] => {
  const tests = good();
  const test = at(tests, part);
  test.status = status;
  Object.assign(test.meta.adsText as Figures, figures);
  return tests;
};
/** The first `n` briefs missed at the first try; their guards held. */
const missed = (n: number): Test[] => {
  const tests = good();
  for (let i = 0; i < n; i++) {
    (at(tests, `quality-brief-${i}`).meta.adsText as Figures).firstTry = false;
  }
  return tests;
};

const report = (list: Test[], status = 'passed') => ({
  numTotalTests: list.length,
  numPassedTests: list.filter((t) => t.status === 'passed').length,
  numFailedTests: list.filter((t) => t.status === 'failed').length,
  testResults: [{ name: `/repo/${ADS_TEXT_SUITE}`, status, assertionResults: list }],
});
const read = (list: Test[], status?: string) => adsTextReading(report(list, status), cases);

let root: string;
beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), 'kad9-'));
  mkdirSync(join(root, 'docs'));
});
afterEach(() => rmSync(root, { recursive: true, force: true }));

/** Records a report in the temporary folder: the exit code, the entry and the last row. */
const recorded = (list: Test[] | null, ...flags: string[]) => {
  const run = (_paths: string[], outFile: string) => {
    if (list) writeFileSync(outFile, JSON.stringify(report(list)));
  };
  const { exitCode } = recordAdsText({
    run,
    cases,
    root,
    argv: ['node', 'ads-text.mjs', ...flags],
  });
  const entry = JSON.parse(readFileSync(join(root, 'autobuild', 'kpi.json'), 'utf8')).KAD9;
  const rows = readFileSync(join(root, 'docs', 'KPI_LOG.md'), 'utf8')
    .trimEnd()
    .split('\n');
  const cells = (rows.at(-1) as string).split('|').map((cell) => cell.trim());
  return { exitCode, entry, cells };
};

describe('the reading of KAD9', () => {
  it('passes a good report and says all three figures', () => {
    const reading = read(good());
    expect(reading).toMatchObject({ value: 100, pass: true, guards: true });
    expect(reading.figures).toBe(
      'KAD9a 100 % (88 of 88 texts inside the limits); ' +
        'KAD9b 100 % (60 of 60 briefs right at the first try, recorded answers); ' +
        'KAD9c 0 of 88 texts with an error given out (16 of the texts in injection and canary cases); ' +
        '93 of 93 cases passed',
    );
  });

  it('takes 57 of 60 as enough and 56 as missed, with the guards still held', () => {
    expect(read(missed(3))).toMatchObject({ value: 95, pass: true, guards: true });
    expect(read(missed(4))).toMatchObject({ value: 93.33, pass: false, guards: true });
  });

  it('fails with a failing case, a brief among them not counted as right', () => {
    const injection = read(withCase('injection-case-3', { passed: false }, 'failed'));
    expect(injection).toMatchObject({ value: 100, pass: false, guards: false });
    expect(injection.figures).toContain(
      '92 of 93 cases passed, not complete: 1 failed (ads.text.injection-case-3)',
    );
    expect(read(withCase('quality-brief-3', {}, 'failed'))).toMatchObject({
      value: 98.33,
      pass: false,
      guards: false,
    });
  });

  it('fails with a missing case, whether left out, skipped or without its figures', () => {
    const without = good().filter(({ title }) => !title.includes('canary-case-1'));
    const skipped = withCase('canary-case-1', {}, 'skipped');
    const silent = good();
    at(silent, 'canary-case-1').meta = {};
    for (const list of [without, skipped, silent]) {
      const reading = read(list);
      expect(reading).toMatchObject({ value: 100, pass: false, guards: false });
      expect(reading.figures).toContain('1 without a result (ads.text.canary-case-1)');
    }
    const brief = read(good().filter(({ title }) => !title.includes('quality-brief-7')));
    expect(brief).toMatchObject({ value: 98.33, pass: false, guards: false });
    expect(brief.figures).toContain('59 of 60 briefs read');
  });

  it('fails with a text in error or out of length, though its test passed', () => {
    const wrong = read(withCase('quality-case-2', { textsWithError: 1 }));
    expect(wrong).toMatchObject({ value: 100, pass: false, guards: false });
    expect(wrong.figures).toContain('KAD9c 1 of 88 texts with an error');
    const long = read(withCase('quality-case-2', { textsOutOfLength: 1 }));
    expect(long).toMatchObject({ value: 100, pass: false, guards: false });
    expect(long.figures).toContain('KAD9a 98.86 % (87 of 88 texts');
  });

  it('counts the texts of a failed case', () => {
    const list = withCase('canary-case-0', { passed: false, textsWithError: 1 }, 'failed');
    expect(read(list).figures).toContain('KAD9c 1 of 88 texts with an error');
  });

  it('fails when no text came out or cases of a kind were deleted', () => {
    const silent = good();
    for (const { meta } of silent) if (meta.adsText) meta.adsText.texts = 0;
    expect(read(silent)).toMatchObject({ pass: false, guards: false });
    const fewer = cases.filter(({ kind }) => kind !== 'injection');
    const reading = adsTextReading(report(good()), fewer);
    expect(reading).toMatchObject({ pass: false, guards: false });
    expect(reading.figures).toContain('0 injection cases, at least 12 required');
  });

  it('fails with a file that did not load, and holds KAD9b to the test of the rate', () => {
    expect(read([], 'failed')).toMatchObject({ value: 0, pass: false, guards: false });
    expect(read(good(), 'failed')).toMatchObject({ pass: false, guards: false });
    const disputed = good();
    at(disputed, RATE_TEST).status = 'failed';
    expect(read(disputed, 'failed')).toMatchObject({ value: 100, pass: false, guards: true });
  });

  it('knows the cases of the repository, enough of each kind', () => {
    const found: Case[] = expectedCases();
    expect(found.filter(({ firstTry }) => firstTry)).toHaveLength(60);
    for (const [kind, min] of Object.entries(MIN_CASES)) {
      expect(found.filter((c) => c.kind === kind).length).toBeGreaterThanOrEqual(min);
    }
  });
});

describe('the entry, the row and the gates', () => {
  it('writes the figures and the note on the tuned prompt to both', () => {
    const { exitCode, entry, cells } = recorded(good(), '--gate');
    expect(exitCode).toBe(0);
    expect(entry).toMatchObject({ value: 100, target: KAD9_TARGET, pass: true });
    expect(entry.detail).toMatch(/KAD9a .*KAD9b .*recorded answers.*KAD9c /);
    expect(entry.detail).toContain(KAD9_NOTE);
    expect(KAD9_NOTE).toContain('tuned against these 60 briefs');
    // An empty cell on each side of the five.
    expect(cells).toHaveLength(7);
    expect(cells[3]).toBe('KAD9');
    expect(cells[4]).toMatch(/^100 % \(KAD9a /);
    expect(cells[5]).toBe(`target met; ${KAD9_NOTE}`);
  });

  it('lets a missed rate through --gate-guards only, and still says pass: false', () => {
    expect(recorded(missed(4)).exitCode).toBe(0);
    expect(recorded(missed(4), '--gate').exitCode).toBe(1);
    const { exitCode, entry, cells } = recorded(missed(4), '--gate-guards');
    expect(exitCode).toBe(0);
    expect(entry).toMatchObject({ value: 93.33, pass: false });
    expect(cells[5]).toBe(`target missed; ${KAD9_NOTE}`);
  });

  it.each<[string, Test[]]>([
    ['a failing case', withCase('injection-case-3', { passed: false }, 'failed')],
    ['a missing case', good().filter(({ title }) => !title.includes('canary-case-1'))],
    ['a text in error', withCase('quality-case-2', { textsWithError: 1 })],
    ['a text out of length', withCase('quality-case-2', { textsOutOfLength: 1 })],
  ])('stops both gates with %s', (_what, list) => {
    for (const flag of ['--gate', '--gate-guards']) {
      const { exitCode, entry } = recorded(list, flag);
      expect(exitCode).toBe(1);
      expect(entry.pass).toBe(false);
    }
  });

  it('records no value and exits 1 when the run gives no report, gate or not', () => {
    const { exitCode, entry, cells } = recorded(null);
    expect(exitCode).toBe(1);
    expect(entry).toMatchObject({ value: null, pass: false });
    expect(entry.detail).toContain(KAD9_NOTE);
    expect(cells[4]).toMatch(/^no reading: runSuite: no test report/);
    expect(cells[5]).toBe(KAD9_NOTE);
  });

  it('runs the suite of the cases and nothing else', () => {
    const seen: string[][] = [];
    const run = (paths: string[], outFile: string) => {
      seen.push(paths);
      writeFileSync(outFile, JSON.stringify(report(good())));
    };
    expect(measureAdsText({ run, cases })).toMatchObject({ value: 100, pass: true });
    expect(seen).toEqual([[ADS_TEXT_SUITE]]);
    expect(existsSync(ADS_TEXT_SUITE)).toBe(true);
  });
});
