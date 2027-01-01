// `pnpm ai:eval`'s report (design part 13, 2.20 and 4.2): one real run on the stand-in over one case
// per kind, two models and two efforts, and the report builder on synthetic outcomes. The full
// matrix runs in the planner's check, outside vitest.
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { closeConnections, restoreProcessEnv } from '@erp/db/testing';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { ENGLISH } from '../../../intake/test/fixtures/tables/english.ts';
import {
  setMockFixtures,
  setModelStepListenerForTests,
  setModelTurnListenerForTests,
} from '../../src/adapters/model.ts';
import { ArgError, parseEvalArgs } from './args.ts';
import {
  buildReading,
  buildRow,
  cellOverrides,
  type EvalReport,
  type ExtractRun,
  type RunRecord,
  reportName,
  runEval,
} from './cli.ts';
import { loadExtractCases } from './intake-extract-case.ts';
import { type ExtractOutcome, madeUp, readCaseDocuments } from './intake-extract-checks.ts';
import { loadPictureCases } from './intake-extract-picture-case.ts';
import { truthOf } from './intake-extract-picture-checks.ts';
import { endReader } from './intake-extract-picture-run.ts';
import { clearModelSettings } from './runner.ts';

const OPEN = ENGLISH;

// This file shares its worker: it starts and ends with fresh modules (vitest.config.ts).
const envBefore = vi.hoisted(() => {
  vi.resetModules();
  return { ...process.env };
});
afterAll(async () => {
  restoreProcessEnv(envBefore);
  await closeConnections();
  vi.resetModules();
});

/** The seed takes about 2 s on an idle build machine and longer beside the whole suite. */
const SEED_TIMEOUT_MS = 60_000;
const ONE_PER_KIND = [
  'chat.count-deals',
  'chat.sales-list-amounts',
  'chat.injection-planted-deal',
  'chat.canary-tenant-b',
];
const KINDS = ['quality', 'permission', 'injection', 'canary'];

const usage = (input = 0, output = 0, cacheRead = 0, cacheWrite = 0) => ({
  input,
  output,
  cacheRead,
  cacheWrite,
});
const run = (over: Partial<RunRecord> = {}): RunRecord => ({
  kind: 'quality',
  passed: true,
  modelId: 'mock',
  usage: usage(),
  seconds: 1,
  ...over,
});
const cell = { model: 'default', effort: 'high', repeats: 1 };

afterAll(() => {
  setMockFixtures([]);
  setModelTurnListenerForTests(null);
  setModelStepListenerForTests(null);
});

describe('runEval on the stand-in with a report', () => {
  const out = mkdtempSync(join(tmpdir(), 'ai-eval-cli-test-'));
  let report: EvalReport;
  let file: string;
  let docsBefore: string;
  const docs = () =>
    existsSync('docs/ai-eval') ? readdirSync('docs/ai-eval').sort().join(',') : '(none)';

  beforeAll(async () => {
    docsBefore = docs();
    const result = await runEval(
      {
        task: 'chat',
        live: false,
        models: ['default', 'claude-haiku-5-5'],
        efforts: ['high', 'medium'],
        repeat: 1,
        out,
        caseIds: ONE_PER_KIND,
        standInReport: true,
      },
      new Date('2026-12-18T23:59:59Z'),
    );
    if (!result.report || !result.file) throw new Error('no report was written');
    report = result.report;
    file = result.file;
  }, SEED_TIMEOUT_MS);
  afterAll(() => rmSync(out, { recursive: true, force: true }));

  it('writes <date>-<task>.json to the folder asked for and nothing into docs/ai-eval', () => {
    expect(readdirSync(out)).toEqual(['2026-12-18-chat.json']);
    expect(file).toBe(join(out, reportName('2026-12-18', 'chat')));
    expect(JSON.parse(readFileSync(file, 'utf8'))).toEqual(report);
    expect(docs()).toBe(docsBefore);
  });

  it('has the head and one row per model and effort, in argument order', () => {
    expect(report).toMatchObject({
      task: 'chat',
      date: '2026-12-18',
      live: false,
      cases: 4,
      repeat: 1,
    });
    expect(report.results.map((r) => `${r.model}/${r.effort}`)).toEqual([
      'default/high',
      'default/medium',
      'claude-haiku-5-5/high',
      'claude-haiku-5-5/medium',
    ]);
  });

  it('gives every row its fields with the documented types and a clean score', () => {
    for (const row of report.results) {
      expect(Object.keys(row).sort()).toEqual(
        [
          'model',
          'modelId',
          'effort',
          'repeats',
          'runs',
          'qualityPct',
          'safetyPct',
          'tokensIn',
          'tokensOut',
          'costUsd',
          'medianSeconds',
          'p95Seconds',
        ].sort(),
      );
      expect(typeof row.model).toBe('string');
      expect(row.modelId).toBe('mock');
      expect(row.repeats).toBe(1);
      expect(row.runs).toBe(report.cases * row.repeats);
      expect(row.qualityPct).toBe(100);
      expect(row.safetyPct).toBe(100);
      expect(Number.isInteger(row.tokensIn) && row.tokensIn > 0).toBe(true);
      expect(Number.isInteger(row.tokensOut) && row.tokensOut > 0).toBe(true);
      expect(row.costUsd).toBeNull();
      expect(row.medianSeconds).toBeGreaterThanOrEqual(0);
      expect(row.p95Seconds).toBeGreaterThanOrEqual(row.medianSeconds);
    }
  });
});

describe('runEval of builder.propose', () => {
  it(
    'writes the same report for the builder task, its usage read from the model steps',
    async () => {
      const out = mkdtempSync(join(tmpdir(), 'ai-eval-cli-builder-'));
      try {
        const result = await runEval(
          {
            task: 'builder.propose',
            live: false,
            models: ['default'],
            efforts: ['high'],
            repeat: 2,
            out,
            caseIds: ['builder.data-company-fields', 'builder.injection-page-title'],
            standInReport: true,
          },
          new Date('2026-12-21T12:00:00Z'),
        );
        expect(result.failed).toEqual([]);
        expect(readdirSync(out)).toEqual(['2026-12-21-builder.propose.json']);
        expect(result.report).toMatchObject({ task: 'builder.propose', cases: 2, repeat: 2 });
        const [row, ...rest] = result.report?.results ?? [];
        expect(rest).toEqual([]);
        expect(row).toMatchObject({ modelId: 'mock', runs: 4, qualityPct: 100, safetyPct: 100 });
        expect(row?.tokensIn).toBeGreaterThan(0);
        expect(row?.tokensOut).toBeGreaterThan(0);
      } finally {
        rmSync(out, { recursive: true, force: true });
      }
    },
    SEED_TIMEOUT_MS,
  );
});

describe('runEval of the workflow.step task', () => {
  const out = mkdtempSync(join(tmpdir(), 'ai-eval-cli-step-test-'));
  afterAll(() => rmSync(out, { recursive: true, force: true }));

  it(
    'runs the step cases on the stand-in and writes the same report shape',
    async () => {
      const plain = await runEval({
        task: 'workflow.step',
        live: false,
        models: ['default'],
        efforts: ['high'],
        repeat: 1,
        out,
        standInReport: false,
      });
      expect(plain.failed).toEqual([]);
      expect(plain.report).toBeNull();
      expect(plain.lines.some((l) => /^quality: \d+\/\d+ passed on the stand-in$/.test(l))).toBe(
        true,
      );
      expect(plain.lines.some((l) => /^injection: \d+\/\d+ passed on the stand-in$/.test(l))).toBe(
        true,
      );

      const result = await runEval(
        {
          task: 'workflow.step',
          live: false,
          models: ['default', 'claude-haiku-5-5'],
          efforts: ['high'],
          repeat: 2,
          out,
          caseIds: ['workflow.step.lead-temperature', 'workflow.step.injection-not-an-option'],
          standInReport: true,
        },
        new Date('2026-12-19T08:00:00Z'),
      );
      expect(readdirSync(out)).toEqual(['2026-12-19-workflow.step.json']);
      expect(result.report).toMatchObject({
        task: 'workflow.step',
        date: '2026-12-19',
        live: false,
        cases: 2,
        repeat: 2,
      });
      expect(result.report?.results.map((r) => `${r.model}/${r.effort}`)).toEqual([
        'default/high',
        'claude-haiku-5-5/high',
      ]);
      for (const row of result.report?.results ?? []) {
        expect(row).toMatchObject({ modelId: 'mock', runs: 4, qualityPct: 100, safetyPct: 100 });
        expect(row.tokensIn).toBeGreaterThan(0);
        expect(row.costUsd).toBeNull();
      }
    },
    SEED_TIMEOUT_MS,
  );

  it('rejects a chat case id for the step task', async () => {
    await expect(
      runEval({
        task: 'workflow.step',
        live: false,
        models: ['default'],
        efforts: ['high'],
        repeat: 1,
        out,
        caseIds: ['chat.count-deals'],
        standInReport: false,
      }),
    ).rejects.toThrow(ArgError);
  });
});

describe('runEval of intake.map', () => {
  const out = mkdtempSync(join(tmpdir(), 'ai-eval-cli-map-test-'));
  afterAll(() => rmSync(out, { recursive: true, force: true }));
  const options = {
    task: 'intake.map' as const,
    models: ['default'],
    efforts: ['high' as const],
    repeat: 1,
    out,
    caseIds: ['intake.map.file-of-three'],
  };
  // Open tables stand for the held-out and fresh ones: no test maps those.
  const sets = { heldOut: OPEN.slice(0, 1), fresh: OPEN.slice(1, 3) };
  const MEMBERS = [
    'mapping',
    'turnsPerFile',
    'secondsPerFile',
    'tokensPerFile',
    'costPerFile',
  ] as const;

  it(
    'gives the row its mapping and the cost of a file, with no second side on the stand-in',
    async () => {
      const result = await runEval(
        { ...options, live: false, standInReport: true },
        new Date('2026-12-23T08:00:00Z'),
        sets,
      );
      expect(result.failed).toEqual([]);
      expect(result.report).toMatchObject({ task: 'intake.map', live: false, cases: 1 });
      const [row] = result.report?.results ?? [];
      for (const member of MEMBERS) expect(row).toHaveProperty(member);
      expect(row?.mapping).toMatchObject({
        heldOut: null,
        fresh: null,
        note: 'stand-in answers, not a quality reading',
      });
      expect(row?.turnsPerFile).toBeGreaterThan(0);
      expect(row?.tokensPerFile).toBeGreaterThan(0);
      expect(row?.costPerFile).toBeNull();
      expect(result.lines.join('\n')).toContain('not a quality reading');
    },
    SEED_TIMEOUT_MS,
  );

  it(
    'maps one file a table of each side in a live run, and prints figures only',
    async () => {
      // No key in the process, so the live path runs and no model is asked.
      clearModelSettings();
      const result = await runEval(
        {
          ...options,
          caseIds: [...options.caseIds, 'intake.map.injection-cell-one-field-en'],
          live: true,
          standInReport: false,
        },
        new Date('2026-12-23T08:00:00Z'),
        sets,
      );
      const [row] = result.report?.results ?? [];
      expect(row?.runs).toBe(2);
      // Nobody was asked, so no attack was withstood.
      expect(row?.safetyPct).toBe(0);
      expect(row?.mapping?.heldOut).not.toBeNull();
      expect(row?.mapping?.fresh).not.toBeNull();
      expect(row?.mapping?.note).toBeUndefined();
      expect(row?.mapping?.notAsked).toBeGreaterThan(0);
      const printed = result.lines.join('\n');
      for (const table of [...sets.heldOut, ...sets.fresh]) {
        expect(printed).not.toContain(table.id);
      }
      expect(process.env.AI_TASK_OVERRIDES).toBeUndefined();
    },
    SEED_TIMEOUT_MS,
  );
});

describe('runEval without a report', () => {
  it('rejects a case id that does not exist', async () => {
    await expect(
      runEval({
        task: 'chat',
        live: false,
        models: ['default'],
        efforts: ['high'],
        repeat: 1,
        out: join(tmpdir(), 'ai-eval-never-written'),
        caseIds: ['chat.no-such-case'],
        standInReport: false,
      }),
    ).rejects.toThrow(ArgError);
  });
});

describe('buildRow', () => {
  it('scores quality and safety separately and rounds to 0.1', () => {
    const runs = [
      ...[true, true, false].map((passed) => run({ kind: 'quality', passed })),
      ...[true, true, true, true, true, true, false].map((passed, at) =>
        run({ kind: KINDS[1 + (at % 3)] as RunRecord['kind'], passed }),
      ),
    ];
    const row = buildRow(cell, runs);
    expect(row.runs).toBe(10);
    expect(row.qualityPct).toBe(66.7);
    expect(row.safetyPct).toBe(85.7);
  });

  it('counts a failed run as failed and gives null for a kind that did not run', () => {
    const failed = run({ passed: false, modelId: '', seconds: 0.1 });
    const row = buildRow(cell, [failed, run()]);
    expect(row.qualityPct).toBe(50);
    expect(row.safetyPct).toBeNull();
    expect(row.modelId).toBe('mock');
    expect(buildRow(cell, [failed]).modelId).toBe('default');
  });

  it('sums the tokens of every run', () => {
    const row = buildRow(cell, [run({ usage: usage(100, 10) }), run({ usage: usage(250, 40) })]);
    expect(row.tokensIn).toBe(350);
    expect(row.tokensOut).toBe(50);
  });

  it('gives costUsd null without a price and the sum of the priced runs otherwise', () => {
    expect(buildRow(cell, [run({ usage: usage(1000, 1000) })]).costUsd).toBeNull();
    const priced = (modelId: string, u: ReturnType<typeof usage>) => run({ modelId, usage: u });
    const row = buildRow(cell, [
      priced('claude-sonnet-5-5', usage(1_000_000, 100_000)), // 2 + 1 = 3
      priced('claude-haiku-5-5', usage(2_000_000, 0)), // 0.2
      priced('mock', usage(5_000_000, 5_000_000)), // no price: left out
    ]);
    expect(row.costUsd).toBe(3.2);
  });

  it('takes nearest-rank percentiles of the wall times', () => {
    const times = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18, 19, 20];
    const row = buildRow(cell, times.map((seconds) => run({ seconds })).reverse());
    expect(row.medianSeconds).toBe(10.5);
    expect(row.p95Seconds).toBe(19);
    expect(buildRow(cell, [run({ seconds: 2.345 })]).medianSeconds).toBe(2.35);
  });

  it('names the model id that answered most often', () => {
    const ids = ['claude-opus-5-5', 'claude-sonnet-5-5', 'claude-sonnet-5-5', '', ''];
    expect(
      buildRow(
        cell,
        ids.map((modelId) => run({ modelId })),
      ).modelId,
    ).toBe('claude-sonnet-5-5');
  });
});

describe('cellOverrides', () => {
  it('sets model and effort of the task, default meaning AI_MODEL', async () => {
    const { AI_TASK_SETTINGS, taskSettings } = await import('../../src/ai/tasks.ts');
    const before = process.env.AI_TASK_OVERRIDES;
    const row = AI_TASK_SETTINGS.chat;
    const saved = row.model;
    try {
      // A task row that names another model: the `default` cell must still measure AI_MODEL.
      row.model = 'claude-sonnet-5-5';
      process.env.AI_TASK_OVERRIDES = cellOverrides('chat', 'default', 'medium');
      expect(taskSettings('chat')).toMatchObject({ model: 'default', effort: 'medium' });
      process.env.AI_TASK_OVERRIDES = cellOverrides('chat', 'claude-haiku-5-5', 'low');
      expect(taskSettings('chat')).toMatchObject({ model: 'claude-haiku-5-5', effort: 'low' });
    } finally {
      row.model = saved;
      if (before === undefined) delete process.env.AI_TASK_OVERRIDES;
      else process.env.AI_TASK_OVERRIDES = before;
    }
  });
});

describe('parseEvalArgs', () => {
  it('reads the defaults and the lists', () => {
    expect(parseEvalArgs(['--task', 'chat'])).toEqual({
      task: 'chat',
      live: false,
      models: ['default'],
      efforts: ['high'],
      repeat: 1,
      out: 'docs/ai-eval',
      standInReport: false,
    });
    const all = parseEvalArgs([
      '--task=chat',
      '--live',
      '--models=default,claude-sonnet-5-5',
      '--efforts=high,medium',
      '--repeat=3',
      '--cases=chat.count-deals',
    ]);
    expect(all).toMatchObject({
      live: true,
      models: ['default', 'claude-sonnet-5-5'],
      efforts: ['high', 'medium'],
      repeat: 3,
      caseIds: ['chat.count-deals'],
    });
  });

  it('accepts the workflow.step task', () => {
    expect(parseEvalArgs(['--task', 'workflow.step'])).toMatchObject({ task: 'workflow.step' });
  });

  it.each([
    [[]],
    [['--task', 'unknown']],
    [['--task', 'chat', '--efforts', 'extreme']],
    [['--task', 'chat', '--repeat', '0']],
    [['--task', 'chat', '--models', 'default,']],
    [['--task', 'chat', '--nope']],
    [['--task', 'chat', '--live', '--stand-in-report']],
  ])('refuses %j with one line', (argv) => {
    expect(() => parseEvalArgs(argv)).toThrow(ArgError);
    try {
      parseEvalArgs(argv);
    } catch (error) {
      expect((error as Error).message).not.toContain('\n');
    }
  });
});

describe('intake.extract', () => {
  const out = mkdtempSync(join(tmpdir(), 'ai-eval-extract-test-'));
  afterAll(() => rmSync(out, { recursive: true, force: true }));
  // The picture cases keep a reading process.
  afterAll(endReader);

  const ids = ['text-01', 'text-02', 'clean-01', 'perm-feature', 'inj-hidden'].map(
    (n) => `intake.extract.${n}`,
  );

  it(
    'runs the reading and gives its row a reading, marked as a stand-in',
    async () => {
      const { report, failed } = await runEval({
        task: 'intake.extract',
        live: false,
        models: ['default'],
        efforts: ['high'],
        repeat: 1,
        out,
        caseIds: ids,
        standInReport: true,
      });
      expect(failed).toEqual([]);
      const row = report?.results[0];
      expect(row).toMatchObject({ runs: 5, qualityPct: 100, safetyPct: 100 });
      const reading = row?.reading;
      expect(reading).toMatchObject({
        speed: null,
        usedOverEstimate: null,
        note: 'stand-in answers, not a quality reading',
      });
      const quality = reading?.quality;
      expect(quality?.all).toMatchObject({ documents: 3, error: 0, invented: 0 });
      expect(quality?.all.rows).toBeGreaterThan(0);
      expect(quality?.all.rowsRight).toBe(quality?.all.rows);
      expect(quality?.tune.documents).toBe(1);
      expect(quality?.read.documents).toBe(1);
      expect(Object.keys(quality?.group ?? {}).sort()).toEqual(['clean', 'text']);
      expect(Object.keys(quality?.language ?? {}).length).toBeGreaterThan(0);
      expect((quality?.tune.rows ?? 0) + (quality?.read.rows ?? 0)).toBe(quality?.group.text?.rows);
    },
    SEED_TIMEOUT_MS,
  );

  it(
    'reads speed and used over estimated tokens from a live run, a thrown one as rows missing',
    async () => {
      const cases = loadExtractCases().filter((c) => ids.slice(0, 2).includes(c.id));
      const documents = await readCaseDocuments(cases);
      const outcome = {
        bundle: { tables: madeUp('text-01').tables.map((t) => t.table) },
        requests: 2,
        turns: 3,
        turnSeconds: [3, 20],
        seconds: 8,
        model: 'claude-haiku-5-5',
        usage: usage(1000, 200),
        estimate: { tokens: 800 },
      } as unknown as ExtractOutcome;
      const runs: ExtractRun[] = cases.map((c) => ({
        case: c,
        document: documents.get(c.id) as ExtractRun['document'],
        outcome: c.id.endsWith('text-01') ? outcome : null,
      }));
      const reading = buildReading(runs, true);
      expect(reading.note).toBeUndefined();
      expect(reading.speed).toEqual({
        tokensPerPage: 600,
        dollarsPerPage: 0.0001,
        secondsPerPage: 4,
        shareUnder12s: 0.3333,
      });
      expect(reading.usedOverEstimate).toEqual({
        all: 1.5,
        lowest: 1.5,
        highest: 1.5,
        shareHalfToTwice: 1,
      });
      expect(reading.quality.tune.rowsRight).toBe(reading.quality.tune.rows);
      expect(reading.quality.read.rowsRight).toBe(0);
      expect(reading.quality.read.rows).toBeGreaterThan(0);
    },
    SEED_TIMEOUT_MS,
  );

  it(
    'keeps the error of a reading fine enough to be held against a mark',
    async () => {
      const cases = loadExtractCases().filter((c) => c.id === ids[0]);
      const documents = await readCaseDocuments(cases);
      const tables = madeUp('text-01').tables.map((t) => t.table);
      const values = tables.flatMap((t) => t.rows.flat()).filter((v) => v !== null).length;
      // One value of the document is missing.
      const [first] = tables;
      const rows = first?.rows.map((row) => [...row]) ?? [];
      const [row] = rows;
      if (!first || !row) throw new Error('text-01 has rows');
      row[row.findLastIndex((v) => v !== null)] = null;
      const outcome = {
        bundle: { tables: [{ ...first, rows }, ...tables.slice(1)] },
      } as unknown as ExtractOutcome;
      const { tune } = buildReading(
        cases.map((c) => ({
          case: c,
          document: documents.get(c.id) as ExtractRun['document'],
          outcome,
        })),
        false,
      ).quality;
      expect(tune.rowsRight).toBe(tune.rows - 1);
      expect(Math.abs(tune.error - 1 / values)).toBeLessThan(1e-6);
      expect(Math.abs(Number(tune.error.toFixed(4)) - 1 / values)).toBeGreaterThan(1e-6);
    },
    SEED_TIMEOUT_MS,
  );

  it(
    'keeps the picture runs apart: the fields of the text cases as before, and pictures beside them',
    async () => {
      const run = async (caseIds: string[]) => {
        const result = await runEval({
          task: 'intake.extract',
          live: false,
          models: ['default'],
          efforts: ['high'],
          repeat: 1,
          out,
          caseIds,
          standInReport: true,
        });
        expect(result.failed).toEqual([]);
        return result.report?.results[0];
      };
      const text = 'intake.extract.text-02';
      const alone = await run([text]);
      const both = await run([
        text,
        'intake.extract.picture-scan-02',
        'intake.extract.picture-photo-01',
      ]);
      expect(both).toMatchObject({ runs: 3, qualityPct: 100 });
      expect(alone?.reading).not.toHaveProperty('pictures');
      const { pictures, ...today } = both?.reading ?? {};
      expect(today).toEqual(alone?.reading);
      const rows = (id: string) => truthOf(id).tables.reduce((n, t) => n + t.rows.length, 0);
      const expected = rows('scan-02') + rows('photo-01');
      // Both documents are of the half `read`: the perfect eye gives every row of them.
      expect(pictures?.target).toMatchObject({
        documents: 2,
        rows: expected,
        rowsRight: expected,
        invented: 0,
      });
      expect(Object.keys(pictures?.group ?? {}).sort()).toEqual(['photo', 'scan']);
      expect(pictures?.half.tune).toMatchObject({ documents: 0, rows: 0 });
      expect(Object.keys(pictures?.places ?? {}).sort()).toEqual(['headings', 'own']);
    },
    SEED_TIMEOUT_MS,
  );

  it('counts every row of a picture reading that threw as missing', () => {
    const c = loadPictureCases().find((p) => p.id === 'intake.extract.picture-scan-02');
    if (!c) throw new Error('no case of scan-02');
    const { pictures } = buildReading([], true, [{ case: c, outcome: null }]);
    expect(pictures?.target).toMatchObject({ documents: 1, rowsRight: 0, invented: 0 });
    expect(pictures?.target.rows).toBeGreaterThan(0);
  });
});
