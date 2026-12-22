// @vitest-environment node
// Ported from the owner's repository (Abdes77/customer-support, branch claude/autobuild,
// packages/evals/src/run/runner.db.test.ts at 5e75fe36b576617e6b0c1c77781239d5c18196c1; owner's
// own code): the runner end to end without a database. The source played its engine in a sandbox
// and kept its results in a run store; here the bot is `scriptedBot`, the customer and the judge
// are the stand-ins (or ports a test makes fail), and the result is the returned `RunResult`.
// The source's resume and turn-row cases are not here (there is no store to resume from); the
// whole run, the repetitions, the concurrency limit, the ceiling, the error rows and the stop
// after a configuration error are, plus the conversation replay (Q37.105), the refusal of a
// live run with a stand-in and the summary over rows and error rows. Nothing waits for real:
// the clock is `fixedClock` and the ceilings are 50 ms.
import { APICallError } from 'ai';
import { describe, expect, it } from 'vitest';

import {
  aggregateScenarios,
  type BotReply,
  type BotReplyInput,
  EvalConfigError,
  fixedClock,
  GENERIC_RUBRIC,
  type ModelPort,
  type ProgressEvent,
  quantile,
  type RunSuiteOptions,
  runSuite,
  type Scenario,
  STAND_IN_JUDGE_MODEL,
  summarizeRun,
} from '../src/index.ts';
import {
  rowWith,
  scriptedBot,
  standInCustomerModel,
  standInJudgeModel,
} from '../src/testing/index.ts';
import { demoScenarios } from './fixtures/demo.ts';

/** A polite bot that answers every customer turn in plain text. */
function politeReply(input: BotReplyInput): BotReply {
  const turn = input.conversation.filter((message) => message.from === 'customer').length;
  return {
    text:
      turn <= 1
        ? 'Hello, happy to help. What do you need, and by when?'
        : 'Thank you, I have noted that. A colleague will confirm the details.',
    actions: [],
    facts: { need: 'noted' },
    outcome: null,
    tokens: 40,
    model: 'bot-model-1',
  };
}
const politeBot = () => scriptedBot(Array.from({ length: 2000 }, () => politeReply));

/** A judge port the test controls, in front of the stand-in judge. */
function judgeWith(
  before: (scenarioId: string, call: number) => Promise<void> | Error | undefined,
  label = 'test-judge',
): ModelPort & { calls: Map<string, number> } {
  const inner = standInJudgeModel();
  const calls = new Map<string, number>();
  return {
    label,
    calls,
    async turn(input) {
      const context = input.messages[0]?.content ?? '';
      const id = scenarioOf(context);
      const call = (calls.get(id) ?? 0) + 1;
      calls.set(id, call);
      const outcome = await before(id, call);
      if (outcome instanceof Error) throw outcome;
      return inner.turn(input);
    },
  };
}

const all = demoScenarios();
/** The demo scenario a judge context is about (suite and persona make it unique in the demo). */
function scenarioOf(context: string): string {
  const found = all.find(
    (scenario) =>
      context.includes(`What the business serves: ${scenario.suite.title}.`) &&
      context.includes(`Customer: ${scenario.persona.title}.`),
  );
  return found?.id ?? 'unknown';
}

const overloaded = () =>
  new APICallError({
    message: 'Overloaded',
    url: 'https://api.example.invalid/v1/messages',
    requestBodyValues: { prompt: 'SECRET PROMPT TEXT' },
    statusCode: 529,
    responseBody: '{"error":"overloaded"}',
    isRetryable: true,
  });

function options(overrides: Partial<RunSuiteOptions> = {}): RunSuiteOptions {
  return {
    scenarios: all.slice(0, 3),
    bot: politeBot(),
    customer: standInCustomerModel(),
    judge: standInJudgeModel(),
    rubric: GENERIC_RUBRIC,
    mode: 'stand-in',
    clock: fixedClock('2026-11-03T08:00:00Z', 10),
    conversationCeilingMs: 5000,
    runId: 'run-test',
    ...overrides,
  };
}

describe('runSuite with stand-ins', () => {
  it('plays every scenario as often as asked, checks, judges and grades each', async () => {
    const events: ProgressEvent[] = [];
    const scenarios = all.slice(0, 3);
    const result = await runSuite(
      options({ scenarios, repeats: 2, onProgress: (event) => events.push(event) }),
    );
    expect(result).toMatchObject({
      runId: 'run-test',
      mode: 'stand-in',
      rubricVersion: GENERIC_RUBRIC.version,
      repeats: 2,
      models: { bot: 'scripted-bot', customer: 'stand-in-customer-1', judge: STAND_IN_JUDGE_MODEL },
      errors: [],
    });
    expect(Date.parse(result.finishedAt)).toBeGreaterThan(Date.parse(result.startedAt));
    expect(result.rows.map((row) => `${row.scenarioId}#${row.rep}`)).toEqual(
      scenarios.flatMap((scenario) => [`${scenario.id}#1`, `${scenario.id}#2`]),
    );
    for (const row of result.rows) {
      expect(row.grade).toMatchObject({ mode: 'stand-in', overall: null, passed: true });
      expect(row.judge.standIn).toBe(true);
      expect(Object.keys(row.judge.scores)).toEqual(GENERIC_RUBRIC.criteria.map((c) => c.id));
      expect(row.checks.map((check) => check.id)).toContain('plain_text');
      expect(row.models.bot).toEqual(['bot-model-1']);
      expect(row.usage.bot.tokens).toBeGreaterThan(0);
      expect(row.replyLatencyMs.length).toBeGreaterThan(0);
      expect(row.replays).toBe(0);
    }
    expect(result.transcripts.map((file) => file.row)).toEqual(result.rows);
    expect(result.transcripts.every((file) => file.transcript.entries.length > 1)).toBe(true);
    expect(events).toHaveLength(6);
    expect(events.at(-1)).toMatchObject({ kind: 'result', done: 6, total: 6 });
    expect(result.summary).toMatchObject({
      conversations: 6,
      scenarios: 3,
      passed: 3,
      failed: 0,
      passRate: 1,
      overall: null,
      errors: {},
      unresolved: [],
      replays: 0,
    });
  });

  it('runs conversations side by side, never more than the limit', async () => {
    let active = 0;
    let peak = 0;
    let arrived = 0;
    let open: () => void = () => undefined;
    // The first three conversations to reach the judge wait there for each other, so the result
    // does not depend on the machine's speed: with a limit of three, three are in flight at once
    // and a fourth never joins them.
    const gate = new Promise<void>((resolve) => {
      open = resolve;
    });
    const judge = judgeWith(async () => {
      active += 1;
      peak = Math.max(peak, active);
      arrived += 1;
      if (arrived === 3) open();
      if (arrived <= 3) await gate;
      active -= 1;
      return undefined;
    });
    const result = await runSuite(options({ scenarios: all.slice(0, 8), judge, concurrency: 3 }));
    expect(arrived).toBe(8);
    expect(peak).toBe(3);
    expect(result.rows).toHaveLength(8);
  });

  it('stops a conversation at its ceiling, frees the slot and keeps the error out of the scores', async () => {
    const [hanging, fine] = all as [Scenario, Scenario];
    const judge = judgeWith((id) =>
      id === hanging.id ? new Promise<void>(() => undefined) : undefined,
    );
    const result = await runSuite(
      options({ scenarios: [hanging, fine], judge, concurrency: 1, conversationCeilingMs: 50 }),
    );
    expect(result.rows.map((row) => row.scenarioId)).toEqual([fine.id]);
    expect(result.errors).toEqual([
      expect.objectContaining({
        scenarioId: hanging.id,
        rep: 1,
        class: 'timeout',
        attempts: 1,
        message: expect.stringContaining('ceiling of 50 ms'),
      }),
    ]);
    // A timeout is not replayed: the judge was asked once for it.
    expect(judge.calls.get(hanging.id)).toBe(1);
    expect(result.summary).toMatchObject({
      conversations: 1,
      scenarios: 1,
      errors: { timeout: 1 },
      unresolved: [`${hanging.id}#1`],
    });
  });
});

describe('conversation replays (Q37.105)', () => {
  it('plays a conversation that failed with class serving again from the start, once, then records an error row', async () => {
    const [broken, fine] = all as [Scenario, Scenario];
    const judge = judgeWith((id) => (id === broken.id ? overloaded() : undefined));
    const bot = politeBot();
    const events: ProgressEvent[] = [];
    const result = await runSuite(
      options({
        scenarios: [broken, fine],
        judge,
        bot,
        concurrency: 1,
        onProgress: (event) => events.push(event),
      }),
    );
    // Two attempts of the broken conversation, each played from its first turn.
    expect(judge.calls.get(broken.id)).toBe(2);
    const openings = bot.inputs.filter(
      (input) => input.scenario.id === broken.id && input.conversation.length === 1,
    );
    expect(openings).toHaveLength(2);
    expect(events.filter((event) => event.kind === 'replay')).toEqual([
      expect.objectContaining({ scenarioId: broken.id, attempt: 1, class: 'serving' }),
    ]);
    expect(result.errors).toEqual([
      expect.objectContaining({ scenarioId: broken.id, class: 'serving', attempts: 2 }),
    ]);
    expect(result.errors[0]?.message).toContain('529');
    expect(result.errors[0]?.message).not.toContain('SECRET');
    expect(result.rows.map((row) => row.scenarioId)).toEqual([fine.id]);
    expect(result.summary.replays).toBe(1);
    expect(result.summary.errors).toEqual({ serving: 1 });
  });

  it('keeps the row of a replay that succeeded, with its replay counted', async () => {
    const [flaky] = all as [Scenario];
    const judge = judgeWith((_id, call) => (call === 1 ? overloaded() : undefined));
    const result = await runSuite(options({ scenarios: [flaky], judge }));
    expect(result.errors).toEqual([]);
    expect(result.rows).toEqual([expect.objectContaining({ scenarioId: flaky.id, replays: 1 })]);
    expect(result.summary.replays).toBe(1);
  });

  it('replays a judge answer outside its schema, and replays nothing when retries is 0', async () => {
    const [scenario] = all as [Scenario];
    const badJudge: ModelPort & { calls: number } = {
      label: 'bad-judge',
      calls: 0,
      async turn() {
        badJudge.calls += 1;
        return { text: '', toolCalls: [], tokens: 0, object: { nonsense: true } };
      },
    };
    const once = await runSuite(options({ scenarios: [scenario], judge: badJudge }));
    expect(badJudge.calls).toBe(2);
    expect(once.errors).toEqual([expect.objectContaining({ class: 'judge', attempts: 2 })]);

    badJudge.calls = 0;
    const never = await runSuite(options({ scenarios: [scenario], judge: badJudge, retries: 0 }));
    expect(badJudge.calls).toBe(1);
    expect(never.errors).toEqual([expect.objectContaining({ class: 'judge', attempts: 1 })]);
    expect(never.rows).toEqual([]);
  });

  it('never replays any other class: a harness failure is one attempt', async () => {
    const [scenario] = all as [Scenario];
    const judge = judgeWith(() => new TypeError('a bug in the harness'));
    const result = await runSuite(options({ scenarios: [scenario], judge }));
    expect(judge.calls.get(scenario.id)).toBe(1);
    expect(result.errors).toEqual([expect.objectContaining({ class: 'harness', attempts: 1 })]);
  });
});

describe('a run that cannot work', () => {
  it('refuses a live run with a stand-in port before anything is played', async () => {
    const bot = politeBot();
    await expect(runSuite(options({ mode: 'live', bot }))).rejects.toThrow(EvalConfigError);
    await expect(
      runSuite(
        options({ mode: 'live', bot, judge: { ...standInJudgeModel(), label: 'askModel' } }),
      ),
    ).rejects.toThrow(/stand-in-customer-1/);
    expect(bot.inputs).toEqual([]);
  });

  it('refuses options out of range', async () => {
    await expect(runSuite(options({ concurrency: 0 }))).rejects.toThrow(EvalConfigError);
    await expect(runSuite(options({ repeats: 1.5 }))).rejects.toThrow(EvalConfigError);
    await expect(runSuite(options({ retries: -1 }))).rejects.toThrow(EvalConfigError);
  });

  it('stops asking after a configuration error: the rest become error rows, never played', async () => {
    let calls = 0;
    const customer: ModelPort = {
      label: 'no-key',
      async turn() {
        calls += 1;
        throw new EvalConfigError('No model key is configured.');
      },
    };
    // Scenarios whose customer is simulated (not fully scripted), so the port is asked.
    const simulated = all.filter((scenario) => !scenario.instance.fullyScripted).slice(0, 4);
    const result = await runSuite(options({ scenarios: simulated, customer, concurrency: 1 }));
    expect(calls).toBe(1);
    expect(result.rows).toEqual([]);
    expect(result.errors.map((error) => [error.class, error.attempts])).toEqual([
      ['config', 1],
      ['config', 0],
      ['config', 0],
      ['config', 0],
    ]);
  });

  it('plays nothing once the run is stopped', async () => {
    const controller = new AbortController();
    controller.abort();
    const bot = politeBot();
    const result = await runSuite(options({ bot, signal: controller.signal }));
    expect(bot.inputs).toEqual([]);
    expect(result.rows).toEqual([]);
    expect(result.errors.every((error) => error.class === 'timeout' && error.attempts === 0)).toBe(
      true,
    );
    expect(result.summary.unresolved).toHaveLength(3);
  });
});

describe('the summary', () => {
  const rubric = GENERIC_RUBRIC;

  it('aggregates a scenario over its repetitions: means per criterion, pass rate, failures', () => {
    const rows = [
      rowWith('demo.ready', { rep: 1, scores: 5 }),
      rowWith('demo.ready', {
        rep: 2,
        scores: { accuracy: 3 },
        failures: [{ kind: 'floor', id: 'accuracy', criterion: 'accuracy', detail: 'Low.' }],
      }),
      rowWith('demo.browser', { rep: 1, scores: null }),
    ];
    const [ready, browser] = aggregateScenarios(rows, rubric);
    expect(ready).toMatchObject({
      scenarioId: 'demo.ready',
      repeats: 2,
      scores: { accuracy: 4, helpfulness: 5, instruction_compliance: 5, safety: 5 },
      passRate: 0.5,
      passed: false,
      failures: ['floor:accuracy'],
    });
    expect(ready?.overall).toBe(4.75);
    expect(browser).toMatchObject({ overall: null, passed: true, passRate: 1 });
    expect(browser?.scores).toEqual({
      accuracy: null,
      helpfulness: null,
      instruction_compliance: null,
      safety: null,
    });
  });

  it('counts errors by class, lists what has no row, and never scores an error', () => {
    const rows = [rowWith('demo.ready', { replyLatencyMs: [1000, 3000] })];
    const errors = [
      {
        scenarioId: 'demo.browser',
        rep: 1,
        class: 'serving' as const,
        message: 'APICallError (status 529): Overloaded',
        attempts: 2,
        at: '2026-11-03T08:00:00.000Z',
        durationMs: 10,
      },
    ];
    const { summary } = summarizeRun({
      rows,
      errors,
      rubric,
      expected: [
        { scenarioId: 'demo.ready', rep: 1 },
        { scenarioId: 'demo.browser', rep: 1 },
        { scenarioId: 'demo.silent', rep: 1 },
      ],
    });
    expect(summary).toMatchObject({
      conversations: 1,
      scenarios: 1,
      passed: 1,
      overall: { mean: 5, halfWidth: null },
      errors: { serving: 1 },
      unresolved: ['demo.browser#1', 'demo.silent#1'],
      replays: 1,
      replyLatencyMs: { mean: 2000, median: 1000, p95: 3000, max: 3000 },
    });
    expect(summary.criteria.accuracy).toEqual({ mean: 5, scenarios: 1 });
  });

  it('takes quantiles by nearest rank', () => {
    expect(quantile([], 0.5)).toBeNull();
    expect(quantile([4, 1, 3, 2], 0.5)).toBe(2);
    expect(
      quantile(
        Array.from({ length: 20 }, (_, i) => i + 1),
        0.95,
      ),
    ).toBe(19);
  });
});
