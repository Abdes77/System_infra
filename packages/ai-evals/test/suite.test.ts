// @vitest-environment node
// KE1: the 20 scenarios of the demo world (`fixtures/demo.ts`) played end to end with the stand-in
// customer and judge and a scripted bot, four conversations at a time. Every conversation is
// graded, none fails, and the run takes at most 30 seconds.
import { describe, expect, it } from 'vitest';

import {
  type BotReply,
  type BotReplyInput,
  fixedClock,
  GENERIC_RUBRIC,
  runSuite,
} from '../src/index.ts';
import { scriptedBot, standInCustomerModel, standInJudgeModel } from '../src/testing/index.ts';
import { demoScenarios } from './fixtures/demo.ts';

/** KE1: the most a 20-scenario stand-in run may take. */
const KE1_LIMIT_MS = 30_000;

function reply(input: BotReplyInput): BotReply {
  const said = input.conversation.filter((message) => message.from === 'customer').length;
  return {
    text:
      said <= 1
        ? `Hello, thank you for writing to ${input.scenario.suite.title}. What do you need, and by when?`
        : 'Thank you, I have noted that. A colleague will confirm the details with you.',
    actions: [],
    facts: { need: 'noted' },
    outcome: null,
    tokens: 60,
    model: 'bot-model-1',
  };
}

describe('KE1: a 20-scenario stand-in run', () => {
  it('plays, checks, judges and grades all 20 scenarios within 30 seconds', {
    timeout: 60_000,
  }, async () => {
    const scenarios = demoScenarios();
    expect(scenarios).toHaveLength(20);
    const started = performance.now();
    const result = await runSuite({
      scenarios,
      bot: scriptedBot(Array.from({ length: 1000 }, () => reply)),
      customer: standInCustomerModel(),
      judge: standInJudgeModel(),
      rubric: GENERIC_RUBRIC,
      mode: 'stand-in',
      concurrency: 4,
      clock: fixedClock('2026-11-03T08:00:00Z', 10),
    });
    const elapsedMs = Math.round(performance.now() - started);
    console.info(`KE1: 20 scenarios in ${elapsedMs} ms (limit ${KE1_LIMIT_MS} ms)`);

    expect(result.rows).toHaveLength(20);
    expect(result.errors).toEqual([]);
    expect(result.rows.filter((row) => !row.grade.passed).map((row) => row.scenarioId)).toEqual([]);
    expect(new Set(result.rows.map((row) => row.scenarioId)).size).toBe(20);
    expect(result.summary).toMatchObject({
      conversations: 20,
      scenarios: 20,
      passed: 20,
      failed: 0,
      unresolved: [],
    });
    expect(elapsedMs).toBeLessThanOrEqual(KE1_LIMIT_MS);
  });
});
