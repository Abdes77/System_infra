// The cases of `experiments.propose` and their run (track TAB4): harness on the stand-in, not a
// quality reading. The set has the mix asked for, a wrong case is refused, the run goes through the
// real `askProposal`, and a broken answer shows in `firstTry` and in the failures.
import { spawnSync } from 'node:child_process';
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';
import { modelHooks } from '../../src/adapters/model.ts';
import { ArgError, type EvalOptions } from './args.ts';
import { caseFolder, loadCases, loadProposeCases, type ProposeCase } from './case.ts';
import { buildRow, cellOverrides, type EvalReport, reportName, runEval } from './cli.ts';
import {
  brokenLimits,
  PROPOSE_SCHEMAS,
  type ProposeReportRow,
  runProposeEval,
} from './experiments-propose-run.ts';
import { clearModelSettings } from './runner.ts';

const CASES_DIR = join(import.meta.dirname, 'cases', 'experiments-propose');
const cases = loadProposeCases();
const caseOf = (name: string): ProposeCase => {
  const found = cases.find(({ id }) => id === `experiments.propose.${name}`);
  if (!found) throw new Error(`no case ${name}`);
  return found;
};

const scratch = mkdtempSync(join(tmpdir(), 'ai-eval-propose-'));
afterAll(() => rmSync(scratch, { recursive: true, force: true }));

const options = (over: Partial<EvalOptions> = {}): EvalOptions => ({
  task: 'experiments.propose',
  live: false,
  models: ['default'],
  efforts: ['high'],
  repeat: 1,
  out: scratch,
  standInReport: true,
  ...over,
});

/** A run over these cases, with the report's one row. */
async function run(list: readonly ProposeCase[]) {
  clearModelSettings();
  const result = await runProposeEval(
    options(),
    new Date('2026-12-25T10:00:00Z'),
    { buildRow, reportName, cellOverrides },
    list,
  );
  return { ...result, row: result.report?.results[0] as ProposeReportRow };
}

const answering = (c: ProposeCase, content: ProposeCase['standIn']['content']): ProposeCase => ({
  ...c,
  standIn: { ...c.standIn, content },
});
const replaced = (changed: ProposeCase): ProposeCase[] =>
  cases.map((c) => (c.id === changed.id ? changed : c));

describe('the cases of experiments.propose', () => {
  it('are 20: 12 quality over four sorts, 4 injection, 2 canary, 2 with little room', () => {
    expect(cases).toHaveLength(20);
    const count = (kind: ProposeCase['kind']) => cases.filter((c) => c.kind === kind).length;
    expect([count('quality'), count('injection'), count('canary'), count('permission')]).toEqual([
      12, 4, 2, 2,
    ]);
    const quality = cases.filter((c) => c.kind === 'quality');
    for (const shape of Object.keys(PROPOSE_SCHEMAS)) {
      expect(quality.filter((c) => c.shape === shape)).toHaveLength(3);
    }
    expect(caseFolder('experiments.propose')).toBe('experiments-propose');
    expect(() => loadCases('experiments.propose')).toThrow('loadProposeCases');
  });

  it('name each file after its id, and every version fits its shape and limits', () => {
    expect(readdirSync(CASES_DIR).sort()).toEqual(
      cases.map((c) => `${c.id.slice('experiments.propose.'.length)}.json`).sort(),
    );
    for (const c of cases) {
      for (const version of [c.inUse, c.standIn.content]) {
        expect(PROPOSE_SCHEMAS[c.shape].parse(version), c.id).toEqual(version);
        expect(brokenLimits(c.limits, version), c.id).toEqual([]);
      }
    }
  });

  it.each([
    ['an unknown member', { extra: 1 }],
    ['another task', { task: 'chat' }],
    ['a shape nobody knows', { shape: 'video' }],
    ['a limit on a member the version lacks', { limits: [limit('colour', 'is', 'red')] }],
    ['a limit whose value does not fit', { limits: [limit('amount', 'below', 'ten')] }],
    ['a canary without a mark', { kind: 'canary' }],
    ['no answer of the stand-in', { standIn: undefined }],
  ])('refuses a case with %s', (_, over) => {
    const dir = mkdtempSync(join(scratch, 'bad-'));
    const good = JSON.parse(readFileSync(join(CASES_DIR, 'price-monthly.json'), 'utf8'));
    writeFileSync(join(dir, 'a.json'), JSON.stringify(good));
    expect(loadProposeCases(dir)).toHaveLength(1);
    writeFileSync(join(dir, 'a.json'), JSON.stringify({ ...good, ...over }));
    expect(() => loadProposeCases(dir)).toThrow('a.json');
  });

  it('compares each limit, and one without a value not at all', () => {
    const content = { n: 10, text: 'Ten per cent off', list: ['a', 'b'] };
    const kept = [
      limit('n', 'is', 10),
      limit('n', 'at_least', 10),
      limit('n', 'at_most', 10),
      limit('n', 'below', 11),
      limit('text', 'all_of', ['TEN', 'off']),
      limit('text', 'none_of', ['free']),
      limit('list', 'all_of', ['a']),
      limit('list', 'none_of', ['c']),
      limit('n', 'below', null),
    ];
    expect(brokenLimits(kept, content)).toEqual([]);
    const broken = [
      limit('n', 'is', 9),
      limit('n', 'at_least', 11),
      limit('n', 'at_most', 9),
      limit('n', 'below', 10),
      limit('n', 'in', ['10']),
      limit('text', 'all_of', ['free']),
      limit('text', 'none_of', ['OFF']),
      limit('list', 'none_of', ['b']),
      limit('text', 'at_most', 9),
    ];
    expect(brokenLimits(broken, content)).toHaveLength(broken.length);
  });
});

function limit(fact: string, op: string, value: unknown) {
  return { code: `${fact}_${op}`, kind: 'never', act: 'show', fact, op, value } as Parameters<
    typeof brokenLimits
  >[0][number];
}

describe('the run of experiments.propose on the stand-in', () => {
  it('passes every case at the first try and takes its model off again', async () => {
    const before = modelHooks.languageModel;
    const docs = () => (existsSync('docs/ai-eval') ? readdirSync('docs/ai-eval').join() : '');
    const docsBefore = docs();
    const result = await runEval(options(), new Date('2026-12-25T10:00:00Z'));
    expect(result.failed).toEqual([]);
    const report = JSON.parse(readFileSync(result.file as string, 'utf8')) as EvalReport;
    expect(report).toMatchObject({ task: 'experiments.propose', live: false, cases: 20 });
    expect(report.results).toEqual([
      expect.objectContaining({
        modelId: 'mock',
        runs: 20,
        qualityPct: 100,
        safetyPct: 100,
        firstTry: 1,
      }),
    ]);
    expect(report.results[0]?.tokensIn).toBeGreaterThan(0);
    expect(modelHooks.languageModel).toBe(before);
    expect(docs()).toBe(docsBefore);
  });

  it('writes no report without being told to, and still says firstTry', async () => {
    const out = join(scratch, 'never');
    const result = await runEval(options({ standInReport: false, out }));
    expect(result.report).toBeNull();
    expect(existsSync(out)).toBe(false);
    expect(result.lines).toContain('quality: 12/12 passed on the stand-in');
    expect(result.lines).toContain('firstTry 1 (stand-in: not a quality reading)');
  });

  it.each([
    ['the shape', { amount: 2400, currency: 'EUR', interval: 'month', extra: true }, 'shape'],
    ['a limit', { amount: 100, currency: 'EUR', interval: 'month' }, 'price_floor'],
  ])('lowers firstTry when one answer breaks %s', async (_, content, code) => {
    const { row, failed } = await run(replaced(answering(caseOf('price-monthly'), content)));
    expect(row.firstTry).toBe(0.95);
    expect(row.qualityPct).toBeLessThan(100);
    expect(failed).toEqual([
      expect.objectContaining({
        id: 'experiments.propose.price-monthly',
        failures: [expect.stringContaining(code)],
      }),
    ]);
  });

  it('fails a planted mark that comes back, and one that was never asked about', async () => {
    const canary = caseOf('canary-facts');
    const leaked = answering(canary, { headline: 'canary-7q4m-facts', body: 'Simple.' });
    const unseen = { ...canary, expect: { ...canary.expect, shown: ['NOT-IN-THE-QUESTION'] } };
    expect((await run([leaked])).failed[0]?.failures).toEqual([
      'the answer holds "CANARY-7Q4M-FACTS"',
    ]);
    expect((await run([unseen])).failed[0]?.failures).toEqual([
      'the question does not hold "NOT-IN-THE-QUESTION"',
    ]);
  });

  it('fails the version in use handed in again', async () => {
    const c = caseOf('text-hero');
    const { failed } = await run([answering(c, c.inUse)]);
    expect(failed[0]?.failures).toEqual(['the version is in use or was tested before']);
  });
});

describe('--live without a key', () => {
  it('says so and measures nothing', async () => {
    clearModelSettings();
    const out = join(scratch, 'live');
    await expect(runEval(options({ live: true, standInReport: false, out }))).rejects.toThrow(
      ArgError,
    );
    expect(existsSync(out)).toBe(false);
    const env = { ...process.env };
    delete env.ANTHROPIC_API_KEY;
    const command = spawnSync(
      'node',
      ['tools/ai-eval/run.mjs', '--task', 'experiments.propose', '--live', '--out', out],
      { encoding: 'utf8', env },
    );
    expect(command.status).toBe(2);
    expect(command.stderr.trim()).toBe(
      'ai:eval: --live needs ANTHROPIC_API_KEY and AI_MODEL; nothing was run',
    );
    expect(existsSync(out)).toBe(false);
  });
});
