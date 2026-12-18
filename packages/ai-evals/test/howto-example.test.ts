// @vitest-environment node
// The end-to-end example docs/HOWTO.md quotes (TEVLS07): a tiny world, the matrix, a stand-in run
// with a scripted bot, the files of the run and the two reports, the verdict. Public exports only.
import { mkdtemp, readdir, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import {
  aggregateScenarios,
  buildMatrix,
  decideVerdict,
  fixedClock,
  GENERIC_RUBRIC,
  runSuite,
  writeReports,
  writeRunFiles,
} from '@erp/ai-evals';
import {
  DEMO_PERSONA,
  DEMO_PROFILE,
  DEMO_SUITE,
  scriptedBot,
  standInCustomerModel,
  standInJudgeModel,
} from '@erp/ai-evals/testing';
import { expect, it } from 'vitest';

it('runs a tiny world end to end and writes its files', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'ai-evals-howto-'));
  try {
    // howto:start
    const scenarios = buildMatrix({
      suites: [DEMO_SUITE],
      personas: [DEMO_PERSONA],
      profiles: [DEMO_PROFILE],
      channels: ['chat'],
      date: '2026-11-03',
      defaultStart: '10:15',
    });
    const bot = scriptedBot(Array.from({ length: 20 }, () => 'Thank you, we will confirm soon.'));
    const result = await runSuite({
      scenarios,
      bot,
      customer: standInCustomerModel(),
      judge: standInJudgeModel(),
      rubric: GENERIC_RUBRIC,
      mode: 'stand-in',
      clock: fixedClock('2026-11-03T08:00:00Z', 10),
    });
    const verdict = decideVerdict({
      mode: result.mode,
      summary: result.summary,
      scenarios: aggregateScenarios(result.rows, GENERIC_RUBRIC),
      comparison: null,
      baselineStatus: 'skipped',
    });
    const when = { task: 'chat', date: '2026-11-03' };
    await writeRunFiles(dir, result, { ...when, verdict });
    await writeReports(dir, { result, comparison: null, verdict, rubric: GENERIC_RUBRIC }, when);
    // howto:end

    expect(verdict.ok).toBe(true);
    expect((await readdir(dir)).sort()).toEqual([
      '2026-11-03-chat.html',
      '2026-11-03-chat.json',
      '2026-11-03-chat.md',
      '2026-11-03-chat.transcripts.json',
    ]);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});
