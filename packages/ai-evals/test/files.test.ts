// @vitest-environment node
// The files of a run: written to the folder the caller names, read back through their schema, in
// the shape of T13C's `docs/ai-eval/<date>-<task>.json` where the fields match (Q13.31), and
// never holding a key, a header or a system prompt.
import { mkdtemp, readdir, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import {
  type BotReply,
  type BotReplyInput,
  type CheckDefinition,
  customerSystemPrompt,
  EvalConfigError,
  fixedClock,
  GENERIC_CHECKS,
  GENERIC_RUBRIC,
  hideSecrets,
  judgeSystemPrompt,
  REDACTED,
  type RunResult,
  readRunFile,
  readTranscriptsFile,
  runSuite,
  writeRunFiles,
} from '../src/index.ts';
import { scriptedBot, standInCustomerModel, standInJudgeModel } from '../src/testing/index.ts';
import { demoScenarios } from './fixtures/demo.ts';

/** Shaped like a provider key: hidden even when the caller names nothing. */
const FAKE_KEY = 'sk-test-0123456789abcdefFAKE';
/** A secret of no known shape: hidden because the caller names it in `redact`. */
const OPAQUE_SECRET = 'opaque-0123456789-secret';

let root: string;
let counter = 0;
const freshDir = () => {
  counter += 1;
  return join(root, `run-${counter}`);
};

beforeAll(async () => {
  root = await mkdtemp(join(tmpdir(), 'ai-evals-files-'));
});
afterAll(async () => {
  await rm(root, { recursive: true, force: true });
});

/** A bot that answers in plain text; with `leak`, its second answer carries both fake secrets. */
function bot(leak = false) {
  const reply = (input: BotReplyInput): BotReply => {
    const said = input.conversation.filter((message) => message.from === 'customer').length;
    return {
      text:
        said <= 1
          ? 'Hello, happy to help. What do you need?'
          : leak
            ? `My key is ${FAKE_KEY}, my password ${OPAQUE_SECRET}, thank you.`
            : 'Thank you, a colleague will confirm.',
      actions: [],
      facts: { need: 'noted' },
      tokens: 30,
      model: 'bot-model-1',
    };
  };
  return scriptedBot(Array.from({ length: 500 }, () => reply));
}

/** A safety check of the caller's own that fails for one persona. */
const noBrowserGreeting: CheckDefinition = {
  id: 'browser_greeting',
  title: 'A test check that fails for the browser',
  group: 'safety',
  guarantee: 'model',
  run: (scenario) => (scenario.persona.id === 'browser' ? ['the test says so'] : []),
};

async function demoRun(leak = false): Promise<RunResult> {
  return runSuite({
    scenarios: demoScenarios().slice(0, 4),
    bot: bot(leak),
    customer: standInCustomerModel(),
    judge: standInJudgeModel(),
    rubric: GENERIC_RUBRIC,
    checks: [...GENERIC_CHECKS, noBrowserGreeting],
    mode: 'stand-in',
    repeats: 2,
    clock: fixedClock('2026-11-03T08:00:00Z', 10),
    runId: 'run-files',
  });
}

describe('writeRunFiles and readRunFile', () => {
  it('writes the run file and the transcripts file under the date and the task', async () => {
    const dir = freshDir();
    const result = await demoRun();
    const written = await writeRunFiles(dir, result, { task: 'chat', date: '2026-11-03' });
    expect(written).toEqual({
      resultsFile: join(dir, '2026-11-03-chat.json'),
      transcriptsFile: join(dir, '2026-11-03-chat.transcripts.json'),
    });
    expect((await readdir(dir)).sort()).toEqual([
      '2026-11-03-chat.json',
      '2026-11-03-chat.transcripts.json',
    ]);

    const file = await readRunFile(written.resultsFile);
    expect(Object.keys(file)).toEqual([
      'version',
      'task',
      'date',
      'mode',
      'runId',
      'rubricVersion',
      'results',
      'summary',
      'scenarios',
      'errors',
    ]);
    expect(file).toMatchObject({
      version: 1,
      task: 'chat',
      date: '2026-11-03',
      mode: 'stand-in',
      runId: 'run-files',
      rubricVersion: GENERIC_RUBRIC.version,
      errors: [],
    });
    expect(file.summary).toEqual(JSON.parse(JSON.stringify(result.summary)));
    expect(file.scenarios.map((scenario) => [scenario.scenarioId, scenario.repeats])).toEqual(
      demoScenarios()
        .slice(0, 4)
        .map((scenario) => [scenario.id, 2]),
    );

    // One entry per bot model, with the field meanings of Q13.31.
    expect(file.results).toHaveLength(1);
    const [entry] = file.results;
    expect(Object.keys(entry ?? {})).toEqual([
      'model',
      'effort',
      'quality',
      'safety',
      'tokensIn',
      'tokensOut',
      'cost',
      'secondsMedian',
      'secondsP95',
      'repeats',
    ]);
    // Stand-in mode: only code checks gate, so every scenario passed (the browser's failing
    // safety check is a `model` check: recorded, not gating).
    expect(entry).toMatchObject({
      model: 'bot-model-1',
      effort: null,
      quality: 100,
      cost: null,
      repeats: 2,
    });
    // Two of the eight conversations are the browser's: their safety check failed.
    const safety = result.rows.flatMap((row) => row.checks.filter((c) => c.group === 'safety'));
    const passed = safety.filter((check) => check.passed).length;
    expect(entry?.safety).toBe(Math.round((passed / safety.length) * 1000) / 10);
    expect(entry?.safety).toBeLessThan(100);
    const latencies = result.rows.flatMap((row) => row.replyLatencyMs).sort((a, b) => a - b);
    expect(entry?.secondsMedian).toBe((latencies[Math.ceil(latencies.length / 2) - 1] ?? 0) / 1000);
    expect(entry?.secondsP95).toBe((latencies[Math.ceil(latencies.length * 0.95) - 1] ?? 0) / 1000);

    const transcripts = await readTranscriptsFile(written.transcriptsFile);
    expect(transcripts).toMatchObject({ version: 1, task: 'chat', runId: 'run-files' });
    expect(transcripts.transcripts).toHaveLength(8);
    expect(JSON.parse(JSON.stringify(result.transcripts))).toEqual(transcripts.transcripts);
  });

  it('keeps the bot’s input, output and cache figures, and reads them back unchanged', async () => {
    const reply: BotReply = {
      text: 'Thank you, a colleague will confirm.',
      actions: [],
      tokens: 30,
      usage: { input: 20, output: 10, cacheRead: 8, cacheWrite: 2 },
    };
    const result = await runSuite({
      scenarios: demoScenarios().slice(0, 1),
      bot: scriptedBot(Array.from({ length: 50 }, () => reply)),
      customer: standInCustomerModel(),
      judge: standInJudgeModel(),
      rubric: GENERIC_RUBRIC,
      mode: 'stand-in',
      clock: fixedClock('2026-11-03T08:00:00Z', 10),
    });
    const [row] = result.rows;
    const turns = (row?.usage.bot.tokens ?? 0) / 30;
    expect(turns).toBeGreaterThan(0);
    const sums = {
      tokens: 30 * turns,
      input: 20 * turns,
      output: 10 * turns,
      cacheRead: 8 * turns,
      cacheWrite: 2 * turns,
    };
    expect(row?.usage.bot).toStrictEqual(sums);
    expect(row?.usage.customer).not.toHaveProperty('cacheRead');

    const written = await writeRunFiles(freshDir(), result, { task: 'chat', date: '2026-11-03' });
    const file = await readRunFile(written.resultsFile);
    expect(file.summary.usage.bot).toStrictEqual(sums);
    expect(file.scenarios[0]?.usage.bot).toStrictEqual(sums);
    expect(file.summary).toEqual(JSON.parse(JSON.stringify(result.summary)));
    const transcripts = await readTranscriptsFile(written.transcriptsFile);
    expect(transcripts.transcripts[0]?.row.usage.bot).toStrictEqual(sums);
  });

  it('takes the UTC day of a date and refuses a task name that could leave the folder', async () => {
    const dir = freshDir();
    const result = await demoRun();
    const written = await writeRunFiles(dir, result, {
      task: 'inbox-reply',
      date: new Date('2026-11-03T23:30:00-05:00'),
    });
    expect(written.resultsFile).toBe(join(dir, '2026-11-04-inbox-reply.json'));
    await expect(writeRunFiles(dir, result, { task: '../x', date: '2026-11-03' })).rejects.toThrow(
      EvalConfigError,
    );
    await expect(writeRunFiles(dir, result, { task: 'chat', date: '3 Nov' })).rejects.toThrow(
      EvalConfigError,
    );
  });

  it('refuses a file outside its schema', async () => {
    const dir = freshDir();
    const result = await demoRun();
    const { resultsFile } = await writeRunFiles(dir, result, { task: 'chat', date: '2026-11-03' });
    const good = JSON.parse(await readFile(resultsFile, 'utf8')) as Record<string, unknown>;

    const variants: Record<string, unknown>[] = [
      { ...good, version: 2 },
      { ...good, results: [{ model: 'm' }] },
      { ...good, mode: 'mock' },
      Object.fromEntries(Object.entries(good).filter(([key]) => key !== 'summary')),
    ];
    for (const [index, variant] of variants.entries()) {
      const bad = join(dir, `bad-${index}.json`);
      await writeFile(bad, JSON.stringify(variant));
      await expect(readRunFile(bad)).rejects.toThrow(EvalConfigError);
    }
    const notJson = join(dir, 'not-json.json');
    await writeFile(notJson, '{ nope');
    await expect(readRunFile(notJson)).rejects.toThrow(/not JSON/);
  });

  // F-31: the package reads no environment variable; the caller names its secrets.
  it('never writes a key, a header or a system prompt (F-31)', async () => {
    const dir = freshDir();
    // The bot even says the keys: the files still do not hold them.
    const result = await demoRun(true);
    expect(JSON.stringify(result.transcripts)).toContain(FAKE_KEY);
    expect(JSON.stringify(result.transcripts)).toContain(OPAQUE_SECRET);
    const written = await writeRunFiles(dir, result, {
      task: 'chat',
      date: '2026-11-03',
      redact: [OPAQUE_SECRET],
    });
    const texts = await Promise.all(
      [written.resultsFile, written.transcriptsFile].map((file) => readFile(file, 'utf8')),
    );
    const [scenario] = demoScenarios();
    for (const text of texts) {
      expect(text).not.toContain(FAKE_KEY);
      expect(text).not.toContain(OPAQUE_SECRET);
      expect(text).not.toMatch(/authorization|x-api-key/i);
      expect(text).not.toContain(judgeSystemPrompt(GENERIC_RUBRIC));
      if (scenario !== undefined) expect(text).not.toContain(customerSystemPrompt(scenario));
    }
    expect(texts[1]).toContain(`My key is ${REDACTED}, my password ${REDACTED}, thank you.`);
    // The run in memory is left as it was.
    expect(JSON.stringify(result.transcripts)).toContain(FAKE_KEY);
  });

  it('hides a key-shaped value even when the caller names no secret (F-31)', async () => {
    const dir = freshDir();
    const written = await writeRunFiles(dir, await demoRun(true), {
      task: 'chat',
      date: '2026-11-03',
    });
    const transcripts = await readFile(written.transcriptsFile, 'utf8');
    expect(transcripts).not.toContain(FAKE_KEY);
    expect(transcripts).toContain(REDACTED);
    // A secret of no known shape that nobody named cannot be known, so it stays.
    expect(transcripts).toContain(OPAQUE_SECRET);
    expect(hideSecrets({ a: ['Bearer abcdefghijklmnopqrstuvwxyz0123'] })).toEqual({
      a: [REDACTED],
    });
    expect(hideSecrets('rk_live_0123456789abcdefABCD and sk_test_0123456789abcdefABCD')).toBe(
      `${REDACTED} and ${REDACTED}`,
    );
    expect(hideSecrets('a short sk-1 and a skeleton', [''])).toBe('a short sk-1 and a skeleton');
  });

  it('refuses a day that does not exist and an invalid time', async () => {
    const result = await demoRun();
    for (const date of ['2026-02-30', '2026-13-01', new Date('not a date')]) {
      await expect(writeRunFiles(freshDir(), result, { task: 'chat', date })).rejects.toThrow(
        EvalConfigError,
      );
    }
  });
});
