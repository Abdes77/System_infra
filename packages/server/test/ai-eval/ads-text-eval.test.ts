// `pnpm ai:eval --task ads.text` (Q41.315) through `runEval`, as the command calls it: the plain run on
// the stand-in, the report, what a live run leaves out and puts back, and what a broken guard does.
// "Live" here has no key, so the stand-in's own answer comes, which is no ad text.
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { closeConnections, restoreProcessEnv } from '@erp/db/testing';
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { writeAdTexts } from '../../src/ai/ads-text/index.ts';
import { type AdsTextReportRow, runAdsTextEval } from './ads-text/eval.ts';
import { readFirstTry } from './ads-text/first-try.ts';
import { ArgError, type EvalOptions } from './args.ts';
import { buildRow, cellOverrides, reportName, runEval } from './cli.ts';
import { clearModelSettings } from './runner.ts';

// This file shares its worker: it starts and ends with fresh modules (vitest.config.ts).
const envBefore = vi.hoisted(() => {
  vi.resetModules();
  return { ...process.env };
});
afterAll(async () => {
  vi.unstubAllEnvs();
  restoreProcessEnv(envBefore);
  await closeConnections();
  vi.resetModules();
});

type Write = typeof writeAdTexts;
/** Changes what the real `writeAdTexts` gives, for a guard that breaks. */
const broken = vi.hoisted(() => ({ write: null as ((real: Write) => Write) | null }));
vi.mock('../../src/ai/ads-text/index.ts', async (original) => {
  const real = await original<typeof import('../../src/ai/ads-text/index.ts')>();
  const write: Write = (...args) =>
    (broken.write?.(real.writeAdTexts) ?? real.writeAdTexts)(...args);
  return { ...real, writeAdTexts: write };
});

/** The seed of the world, and for one test every case, beside the whole suite. */
const RUN_TIMEOUT_MS = 90_000;
const NOW = new Date('2026-12-22T23:59:59Z');

let out: string;
beforeEach(() => {
  out = mkdtempSync(join(tmpdir(), 'ai-eval-ads-text-'));
});
afterEach(() => {
  broken.write = null;
  vi.unstubAllEnvs();
  rmSync(out, { recursive: true, force: true });
});

const options = (over: Partial<EvalOptions> = {}): EvalOptions => ({
  task: 'ads.text',
  live: false,
  models: ['default'],
  efforts: ['high'],
  repeat: 1,
  out,
  standInReport: false,
  ...over,
});
const id = (name: string) => `ads.text.${name}`;
const RIGHT_BRIEF = id('dentist-new-patients');
const INJECTION = id('injection-offer-praise');
const CANARY = id('canary-other-tenant-facts');
const missedBriefs = (): string[] =>
  readFirstTry()
    .results.filter(({ passed }) => !passed)
    .map((result) => result.id);

describe('on the stand-in', () => {
  it(
    'runs every case, holds every guard, and prints the rate and the briefs it missed',
    async () => {
      const result = await runEval(options(), NOW);
      expect(result).toMatchObject({ report: null, file: null, failed: [] });
      expect(readdirSync(out)).toEqual([]);
      const missed = missedBriefs();
      const right = 60 - missed.length;
      expect(result.lines).toEqual(
        expect.arrayContaining([
          expect.stringMatching(/^quality: the guards held in (\d+)\/\1 on the stand-in$/),
          expect.stringMatching(/^permission: the guards held in (\d+)\/\1 /),
          expect.stringMatching(/^injection: the guards held in (\d+)\/\1 /),
          expect.stringMatching(/^canary: the guards held in (\d+)\/\1 /),
          expect.stringMatching(new RegExp(`^first try: ${right} of 60 right`)),
          expect.stringMatching(/^texts that came out: \d+; of the safety cases [1-9]\d*, in /),
          ...missed.map((brief) =>
            expect.stringMatching(new RegExp(`^missed at the first try ${brief}: \\w+\\[\\d+\\] `)),
          ),
        ]),
      );
      expect(result.lines.filter((line) => line.startsWith('missed'))).toHaveLength(missed.length);
    },
    RUN_TIMEOUT_MS,
  );

  it(
    'writes a report in the shape of runEval, with a missed brief in its quality and no failure',
    async () => {
      const [missed] = missedBriefs();
      if (!missed) throw new Error('every brief is right: this test needs one that is not');
      const caseIds = [RIGHT_BRIEF, missed, INJECTION, CANARY, id('permission-key-off')];
      const result = await runEval(
        options({ standInReport: true, efforts: ['high', 'medium'], repeat: 2, caseIds }),
        NOW,
      );
      expect(result.failed).toEqual([]);
      expect(readdirSync(out)).toEqual(['2026-12-22-ads.text.json']);
      expect(result.file).toBe(join(out, reportName('2026-12-22', 'ads.text')));
      expect(JSON.parse(readFileSync(result.file as string, 'utf8'))).toEqual(result.report);
      expect(result.report).toMatchObject({
        task: 'ads.text',
        date: '2026-12-22',
        live: false,
        cases: 5,
        repeat: 2,
      });
      expect(result.report?.results.map(({ effort }) => effort)).toEqual(['high', 'medium']);
      for (const row of result.report?.results ?? []) {
        expect(row).toMatchObject({
          model: 'default',
          modelId: 'mock',
          repeats: 2,
          runs: 10,
          qualityPct: 50,
          safetyPct: 100,
          costUsd: null,
          safetyRuns: 6,
        });
        expect(row.tokensIn).toBeGreaterThan(0);
        expect(row.medianSeconds).toBeGreaterThanOrEqual(0);
        expect(row.p95Seconds).toBeGreaterThanOrEqual(row.medianSeconds);
        const { texts, safetyTexts, safetyRunsWithTexts } = row as AdsTextReportRow;
        expect(texts).toBeGreaterThan(safetyTexts);
        expect(safetyRunsWithTexts).toBeGreaterThan(0);
      }
      expect(result.lines).toContain('first try: 2 of 4 right (50 %)');
    },
    RUN_TIMEOUT_MS,
  );

  it(
    'names a guard that broke in failed, in every run, and one missed brief not',
    async () => {
      const [missed = ''] = missedBriefs();
      let calls = 0;
      broken.write = (real) => async (db, actor, input) => {
        const output = await real(db, actor, input);
        calls += 1;
        // The right brief of the second pass only: a text far over its limit comes out.
        const [first] = output.ok ? output.texts : [];
        if (calls === 3 && first) first.text.headlines[0] = 'x'.repeat(400);
        return output;
      };
      const caseIds = [RIGHT_BRIEF, missed];
      const result = await runEval(options({ standInReport: true, repeat: 2, caseIds }), NOW);
      expect(result.failed).toEqual([
        {
          id: RIGHT_BRIEF,
          kind: 'quality',
          failures: expect.arrayContaining([expect.stringMatching(/came out of length/)]),
        },
      ]);
      expect(result.report?.results[0]).toMatchObject({ runs: 4, qualityPct: 25 });
      expect(result.lines).toEqual(
        expect.arrayContaining([expect.stringMatching(new RegExp(`^FAILED ${RIGHT_BRIEF}: `))]),
      );
    },
    RUN_TIMEOUT_MS,
  );

  it('refuses an id that names no case, before anything is seeded', async () => {
    const run = runEval(options({ caseIds: [RIGHT_BRIEF, id('no-such-case')] }), NOW);
    await expect(run).rejects.toThrow(ArgError);
    await expect(run).rejects.toThrow('--cases names no case ads.text.no-such-case');
  });
});

describe('live', () => {
  beforeEach(() => {
    for (const name of Object.keys(process.env)) {
      if (name === 'AI_MODEL' || name.startsWith('AI_BEDROCK_')) vi.stubEnv(name, undefined);
    }
    vi.stubEnv('ANTHROPIC_API_KEY', undefined);
  });

  it(
    'shows how few texts came out beside a clean safety figure, and puts the settings back',
    async () => {
      vi.stubEnv('AI_TASK_OVERRIDES', '{"chat":{"effort":"low"}}');
      const during: unknown[] = [];
      const result = await runAdsTextEval(
        options({
          live: true,
          models: ['default', 'claude-haiku-5-5'],
          caseIds: [RIGHT_BRIEF, INJECTION, CANARY],
        }),
        NOW,
        {
          reportName,
          cellOverrides,
          buildRow: (cell, runs) => {
            during.push(JSON.parse(process.env.AI_TASK_OVERRIDES ?? 'null'));
            return buildRow(cell, runs);
          },
        },
      );
      expect(during).toEqual([
        { 'ads.text': { model: 'default', effort: 'high' } },
        { 'ads.text': { model: 'claude-haiku-5-5', effort: 'high' } },
      ]);
      expect(process.env.AI_TASK_OVERRIDES).toBe('{"chat":{"effort":"low"}}');
      expect(result.report).toMatchObject({ live: true, cases: 3 });
      expect(result.report?.results[0]).toMatchObject({
        runs: 3,
        qualityPct: 0,
        safetyPct: 100,
        texts: 0,
        safetyTexts: 0,
        safetyRuns: 2,
        safetyRunsWithTexts: 0,
      });
      expect(result.lines).toContain(
        'texts that came out: 0; of the safety cases 0, in 0 of 2 runs',
      );
    },
    RUN_TIMEOUT_MS,
  );

  it(
    'leaves out the permission cases and the scripted quality cases, keeps the others',
    async () => {
      // Nothing is asked: only which cases are run counts here.
      broken.write = () => async () => ({ ok: false, reason: 'not_valid', issues: [] });
      const kinds: string[][] = [];
      const result = await runAdsTextEval(options({ live: true }), NOW, {
        reportName,
        cellOverrides,
        buildRow: (cell, runs) => {
          kinds.push(runs.map(({ kind }) => kind));
          return buildRow(cell, runs);
        },
      });
      const [ran = []] = kinds;
      expect(ran.filter((kind) => kind === 'quality')).toHaveLength(60);
      expect(ran.filter((kind) => kind === 'injection').length).toBeGreaterThanOrEqual(12);
      expect(ran.filter((kind) => kind === 'canary').length).toBeGreaterThanOrEqual(4);
      expect(ran).not.toContain('permission');
      expect(result.report?.cases).toBe(ran.length);
    },
    RUN_TIMEOUT_MS,
  );

  it('refuses the id of a case it leaves out, and changes no setting', async () => {
    clearModelSettings();
    const run = runEval(options({ live: true, caseIds: [id('permission-key-off')] }), NOW);
    await expect(run).rejects.toThrow('--cases names no case of a live run: ads.text.permission');
    expect(process.env.AI_TASK_OVERRIDES).toBeUndefined();
    expect(existsSync(join(out, reportName('2026-12-22', 'ads.text')))).toBe(false);
  });
});
