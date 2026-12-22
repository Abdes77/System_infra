// Task-aware model steps (T13ES02a): `runModelSteps` with a task runs the AI SDK's own loop
// (`generateText` with tools and `stopWhen`) with what `askModel` gives a task — the task's effort,
// output limit and the system text marked for caching (read from the call options of the SDK's
// `MockLanguageModelV4` through `modelHooks.languageModel`), each step's split usage and real
// prompt to `onStep`, the refusal fallback with a fresh tools object, provider failures as
// `ModelUnavailableError` — and its stand-in replays the fixtures of `askModel`'s stand-in, tool
// calls included. Without a task the stand-in still never calls a tool.
import { APICallError, type ModelMessage, tool } from 'ai';
import { MockLanguageModelV4 } from 'ai/test';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { z } from 'zod';
import {
  LAST_STEP_NOTE,
  type ModelTurn,
  ModelUnavailableError,
  modelHooks,
  runModelSteps,
  type StepPrompt,
  setMockFixtures,
  setModelStepListenerForTests,
} from '../../src/adapters/model.ts';
import { countModelUsage } from '../../src/ai/usage.ts';
import { UsageCounters } from '../../src/usage.ts';

type GenerateResult = Awaited<ReturnType<MockLanguageModelV4['doGenerate']>>;
type CallOptions = MockLanguageModelV4['doGenerateCalls'][number];

/** Every AI setting empty: the stand-in answers, no request leaves the process. */
function standIn(): void {
  for (const name of [
    'ANTHROPIC_API_KEY',
    'AI_MODEL',
    'AI_FALLBACK_MODEL',
    'AI_TASK_OVERRIDES',
    'AI_BEDROCK_REGION',
    'AI_BEDROCK_MODEL',
    'AI_BEDROCK_ACCESS_KEY_ID',
    'AI_BEDROCK_SECRET_ACCESS_KEY',
    'AI_BEDROCK_FALLBACK_MODEL',
  ]) {
    vi.stubEnv(name, '');
  }
}

/** A tool that doubles a number and records each input it ran with. */
function doubler(ran: number[]) {
  return {
    double: tool({
      description: 'Doubles a number.',
      inputSchema: z.object({ n: z.number() }),
      execute: async ({ n }) => {
        ran.push(n);
        return { doubled: n * 2 };
      },
    }),
  };
}

const ask = (text: string): ModelMessage[] => [{ role: 'user', content: text }];

/** A step of a mock model, with split usage: 100 in (30 cache reads, 10 cache writes), 20 out. */
const USAGE: GenerateResult['usage'] = {
  inputTokens: { total: 100, noCache: 60, cacheRead: 30, cacheWrite: 10 },
  outputTokens: { total: 20, text: 20, reasoning: 0 },
};
const textStep = (text: string, raw = 'end_turn'): GenerateResult => ({
  content: text ? [{ type: 'text', text }] : [],
  finishReason:
    raw === 'refusal' ? { unified: 'content-filter', raw } : { unified: 'stop', raw: 'end_turn' },
  usage: USAGE,
  warnings: [],
});
const toolStep = (id: string, input: unknown): GenerateResult => ({
  content: [
    { type: 'tool-call', toolCallId: id, toolName: 'double', input: JSON.stringify(input) },
  ],
  finishReason: { unified: 'tool-calls', raw: 'tool_use' },
  usage: USAGE,
  warnings: [],
});

/** The tool results of a prompt in the SDK's form. */
const toolResults = (prompt: StepPrompt) =>
  prompt.messages.flatMap((m) =>
    m.role === 'tool' ? m.content.filter((p) => p.type === 'tool-result') : [],
  );

beforeEach(() => {
  standIn();
});

afterEach(() => {
  modelHooks.languageModel = null;
  setMockFixtures([]);
  setModelStepListenerForTests(null);
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

describe('a run of a task reaches the model with the task settings', () => {
  it("sends the task's effort and output limit and marks the system text for caching", async () => {
    const model = new MockLanguageModelV4({ doGenerate: async () => textStep('Done.') });
    modelHooks.languageModel = model;
    await runModelSteps({
      task: 'builder.propose',
      system: 'You propose.',
      messages: ask('Add a field.'),
      tools: doubler([]),
      maxSteps: 3,
    });
    await runModelSteps({
      task: 'builder.propose',
      system: 'You propose.',
      messages: ask('Add a field.'),
      tools: doubler([]),
      maxSteps: 3,
      maxOutputTokens: 99_999,
    });
    vi.stubEnv(
      'AI_TASK_OVERRIDES',
      '{"builder.propose":{"effort":"medium","maxOutputTokens":300}}',
    );
    await runModelSteps({
      task: 'builder.propose',
      system: 'You propose.',
      messages: ask('Add a field.'),
      tools: doubler([]),
      maxSteps: 3,
    });
    const calls = model.doGenerateCalls;
    expect(calls.map((c) => c.maxOutputTokens)).toEqual([4096, 16_000, 300]);
    expect(calls.map((c) => c.providerOptions?.anthropic?.effort)).toEqual([
      'high',
      'high',
      'medium',
    ]);
    const system = (calls[0] as CallOptions).prompt[0];
    expect(system).toMatchObject({
      role: 'system',
      content: 'You propose.',
      providerOptions: { anthropic: { cacheControl: { type: 'ephemeral' } } },
    });
  });

  it('refuses a malformed AI_TASK_OVERRIDES before any request', async () => {
    const model = new MockLanguageModelV4({ doGenerate: async () => textStep('Done.') });
    modelHooks.languageModel = model;
    vi.stubEnv('AI_TASK_OVERRIDES', '{"builder.propose":{"effort":"extreme"}}');
    await expect(
      runModelSteps({
        task: 'builder.propose',
        system: 's',
        messages: ask('Hi'),
        tools: {},
        maxSteps: 2,
      }),
    ).rejects.toThrow(/AI_TASK_OVERRIDES/);
    expect(model.doGenerateCalls).toHaveLength(0);
  });
});

describe('each step to onStep', () => {
  it('gives each step its split usage and its prompt with the tool results; the result sums the usage', async () => {
    const model = new MockLanguageModelV4({
      doGenerate: [toolStep('call-1', { n: 4 }), textStep('Eight.')],
    });
    modelHooks.languageModel = model;
    const seen: { turn: ModelTurn; prompt: StepPrompt }[] = [];
    const listened: (string | undefined)[] = [];
    setModelStepListenerForTests((_turn, _prompt, task) => listened.push(task));
    const ran: number[] = [];
    const result = await runModelSteps({
      task: 'builder.propose',
      system: 'You propose.',
      messages: ask('Double four.'),
      tools: doubler(ran),
      maxSteps: 4,
      onStep: (turn, prompt) => seen.push({ turn, prompt }),
    });

    expect(ran).toEqual([4]);
    expect(listened).toEqual(['builder.propose', 'builder.propose']);
    expect(seen).toHaveLength(2);
    const split = { input: 100, output: 20, cacheRead: 30, cacheWrite: 10 };
    expect(seen[0]?.turn).toMatchObject({
      stop: 'tool_use',
      usage: split,
      tokens: 120,
      toolCalls: [{ id: 'call-1', name: 'double', input: { n: 4 } }],
    });
    expect(seen[1]?.turn).toMatchObject({ stop: 'end', text: 'Eight.', usage: split, tokens: 120 });
    // The prompt of each step is what the model was sent: step 1 no tool result, step 2 the result.
    expect(seen[0]?.prompt.system).toBe('You propose.');
    expect(toolResults(seen[0]?.prompt as StepPrompt)).toEqual([]);
    expect(toolResults(seen[1]?.prompt as StepPrompt)).toEqual([
      expect.objectContaining({
        toolCallId: 'call-1',
        toolName: 'double',
        output: { type: 'json', value: { doubled: 8 } },
      }),
    ]);
    expect(seen[1]?.prompt.messages[0]).toEqual({ role: 'user', content: 'Double four.' });
    expect(result).toMatchObject({
      text: 'Eight.',
      steps: 2,
      stop: 'end',
      usage: { input: 200, output: 40, cacheRead: 60, cacheWrite: 20 },
      tokens: 240,
    });
  });

  it('with countModelUsage adds the tokens of each step as ai_tokens.builder.propose', async () => {
    modelHooks.languageModel = new MockLanguageModelV4({
      doGenerate: [toolStep('call-1', { n: 1 }), textStep('Two.')],
    });
    const counters = new UsageCounters();
    await runModelSteps({
      task: 'builder.propose',
      system: 's',
      messages: ask('Double one.'),
      tools: doubler([]),
      maxSteps: 3,
      onStep: (turn) => countModelUsage(counters, 'builder.propose', turn),
    });
    const metrics = Object.fromEntries(
      counters.items('t', new Date('2026-12-19T00:00:00Z')).map((i) => [i.metric, i.value]),
    );
    expect(metrics).toEqual({
      ai_tokens: 240,
      ai_input_tokens: 200,
      ai_output_tokens: 40,
      ai_cache_read_tokens: 60,
      ai_cache_write_tokens: 20,
      'ai_tokens.builder.propose': 240,
    });
  });

  it('stopWhen ends the run after a step; lastStepNote replaces the note of the last step', async () => {
    const model = new MockLanguageModelV4({
      doGenerate: async (options) =>
        options.toolChoice?.type === 'none' ? textStep('Last.') : toolStep('c', { n: 1 }),
    });
    modelHooks.languageModel = model;
    const ran: number[] = [];
    const stopped = await runModelSteps({
      task: 'builder.propose',
      system: 's',
      messages: ask('Go.'),
      tools: doubler(ran),
      maxSteps: 5,
      stopWhen: () => ran.length >= 2,
    });
    expect(stopped.steps).toBe(2);
    const prompts: StepPrompt[] = [];
    await runModelSteps({
      task: 'builder.propose',
      system: 's',
      messages: ask('Go.'),
      tools: doubler([]),
      maxSteps: 2,
      lastStepNote: 'Propose now.',
      onStep: (_turn, prompt) => prompts.push(prompt),
    });
    expect(prompts.map((p) => p.system)).toEqual(['s', 's\n\nPropose now.']);
    const last = model.doGenerateCalls[model.doGenerateCalls.length - 1] as CallOptions;
    expect(last.toolChoice).toEqual({ type: 'none' });
    expect(JSON.stringify(last.prompt)).not.toContain(LAST_STEP_NOTE);
  });
});

describe('the scripted stand-in of a task', () => {
  it('replays a three-step fixture: the tool calls run their execute and {{last}} is the last result', async () => {
    setMockFixtures([
      {
        match: 'double twice',
        steps: [
          { toolCalls: [{ name: 'double', input: { n: 2 } }] },
          { toolCalls: [{ name: 'double', input: { n: 4 } }] },
          { text: 'Result {{last}}' },
        ],
      },
    ]);
    const ran: number[] = [];
    const turns: ModelTurn[] = [];
    const result = await runModelSteps({
      task: 'builder.propose',
      system: 's',
      messages: ask('Please double twice.'),
      tools: doubler(ran),
      maxSteps: 5,
      onStep: (turn) => turns.push(turn),
    });
    expect(ran).toEqual([2, 4]);
    expect(result).toMatchObject({
      text: 'Result {"doubled":8}',
      steps: 3,
      stop: 'end',
      modelId: 'mock',
      toolCalls: [
        { id: 'mock-0-0', name: 'double', input: { n: 2 } },
        { id: 'mock-1-0', name: 'double', input: { n: 4 } },
      ],
    });
    expect(turns.map((t) => [t.stop, t.model])).toEqual([
      ['tool_use', 'mock'],
      ['tool_use', 'mock'],
      ['end', 'mock'],
    ]);
    expect(turns.every((t) => t.usage.input > 0 && t.usage.output > 0)).toBe(true);
    expect(result.tokens).toBe(result.usage.input + result.usage.output);
  });

  it('calls no tool on the last step: a scripted tool call there gives the step text only', async () => {
    setMockFixtures([
      {
        match: 'keep doubling',
        steps: [0, 1, 2, 3].map((n) => ({
          text: `Step ${n}.`,
          toolCalls: [{ name: 'double', input: { n } }],
        })),
      },
    ]);
    const ran: number[] = [];
    const turns: ModelTurn[] = [];
    const result = await runModelSteps({
      task: 'builder.propose',
      system: 's',
      messages: ask('Keep doubling.'),
      tools: doubler(ran),
      maxSteps: 2,
      onStep: (turn) => turns.push(turn),
    });
    expect(ran).toEqual([0]);
    expect(result).toMatchObject({ text: 'Step 1.', steps: 2, stop: 'end' });
    expect(result.toolCalls).toHaveLength(1);
    expect(turns.map((t) => [t.stop, t.toolCalls.length])).toEqual([
      ['tool_use', 1],
      ['end', 0],
    ]);
  });

  it('returns an invalid tool input to the model as a tool error, without running execute', async () => {
    setMockFixtures([
      {
        match: 'bad input',
        steps: [
          { toolCalls: [{ name: 'double', input: { n: 'four' } }] },
          { text: 'Saw {{last}}' },
        ],
      },
    ]);
    const ran: number[] = [];
    const prompts: StepPrompt[] = [];
    const result = await runModelSteps({
      task: 'builder.propose',
      system: 's',
      messages: ask('Bad input here.'),
      tools: doubler(ran),
      maxSteps: 4,
      onStep: (_turn, prompt) => prompts.push(prompt),
    });
    expect(ran).toEqual([]);
    expect(result.steps).toBe(2);
    const [fed] = toolResults(prompts[1] as StepPrompt);
    expect(fed?.toolName).toBe('double');
    expect(fed?.output.type).toMatch(/^error-/);
    expect(result.text).toMatch(/^Saw /);
    expect(result.text.length).toBeGreaterThan('Saw '.length);
  });

  it('a refusal without a fallback ends the run with stop refusal', async () => {
    setMockFixtures([{ match: 'decline', steps: [{ refusal: 'primary', text: 'ok' }] }]);
    const result = await runModelSteps({
      task: 'builder.propose',
      system: 's',
      messages: ask('Decline this.'),
      tools: doubler([]),
      maxSteps: 3,
    });
    expect(result).toMatchObject({ stop: 'refusal', text: '', modelId: 'mock', steps: 1 });
  });

  it('a refusal with a fallback runs once more on the fallback; both runs are counted', async () => {
    setMockFixtures([{ match: 'decline', steps: [{ refusal: 'primary', text: 'ok' }] }]);
    const once = await runModelSteps({
      task: 'builder.propose',
      system: 's',
      messages: ask('Decline this.'),
      tools: doubler([]),
      maxSteps: 3,
    });
    vi.stubEnv('AI_FALLBACK_MODEL', 'fallback-model');
    const turns: ModelTurn[] = [];
    const result = await runModelSteps({
      task: 'builder.propose',
      system: 's',
      messages: ask('Decline this.'),
      tools: doubler([]),
      maxSteps: 3,
      onStep: (turn) => turns.push(turn),
    });
    expect(result).toMatchObject({ stop: 'end', text: 'ok', modelId: 'mock-fallback' });
    expect(turns.map((t) => [t.stop, t.model])).toEqual([
      ['refusal', 'mock'],
      ['end', 'mock-fallback'],
    ]);
    expect(result.usage.input).toBe(2 * once.usage.input);
    expect(result.tokens).toBe(result.usage.input + result.usage.output);

    setMockFixtures([{ match: 'decline', steps: [{ refusal: true }] }]);
    const always = await runModelSteps({
      task: 'builder.propose',
      system: 's',
      messages: ask('Decline this.'),
      tools: doubler([]),
      maxSteps: 3,
    });
    expect(always).toMatchObject({ stop: 'refusal', modelId: 'mock-fallback' });
  });

  it("a 'primary' refusal after a tool step runs again from the start with a fresh tools object", async () => {
    vi.stubEnv('AI_FALLBACK_MODEL', 'fallback-model');
    setMockFixtures([
      {
        match: 'tool then decline',
        steps: [
          { toolCalls: [{ name: 'double', input: { n: 3 } }] },
          { refusal: 'primary', text: 'Six.' },
        ],
      },
    ]);
    const runs: number[][] = [];
    const turns: ModelTurn[] = [];
    const result = await runModelSteps({
      task: 'builder.propose',
      system: 's',
      messages: ask('Tool then decline.'),
      tools: () => {
        const ran: number[] = [];
        runs.push(ran);
        return doubler(ran);
      },
      maxSteps: 4,
      onStep: (turn) => turns.push(turn),
    });
    expect(runs).toEqual([[3], [3]]);
    expect(turns.map((t) => [t.stop, t.model])).toEqual([
      ['tool_use', 'mock'],
      ['refusal', 'mock'],
      ['tool_use', 'mock-fallback'],
      ['end', 'mock-fallback'],
    ]);
    const summed = turns.reduce((n, t) => n + t.tokens, 0);
    expect(result).toMatchObject({
      text: 'Six.',
      stop: 'end',
      steps: 2,
      modelId: 'mock-fallback',
      tokens: summed,
    });
    expect(result.toolCalls).toHaveLength(1);
  });

  it('answers the eu route as mock-eu on the stand-in', async () => {
    setMockFixtures([{ match: 'hello', steps: [{ text: 'Hi.' }] }]);
    const result = await runModelSteps({
      task: 'builder.propose',
      system: 's',
      messages: ask('Hello'),
      tools: {},
      maxSteps: 2,
      route: 'eu',
    });
    expect(result).toMatchObject({ text: 'Hi.', modelId: 'mock-eu' });
  });
});

describe('routes and the provider', () => {
  it('an eu run without its settings refuses with ModelUnavailableError(route) before any request', async () => {
    vi.stubEnv('ANTHROPIC_API_KEY', 'sk-test');
    vi.stubEnv('AI_MODEL', 'model-under-test');
    const fetchSpy = vi.fn();
    vi.stubGlobal('fetch', fetchSpy);
    const onStep = vi.fn();
    const error = await runModelSteps({
      task: 'builder.propose',
      system: 's',
      messages: ask('Hi'),
      tools: doubler([]),
      maxSteps: 3,
      route: 'eu',
      onStep,
    }).catch((e: unknown) => e);
    expect(error).toBeInstanceOf(ModelUnavailableError);
    expect((error as ModelUnavailableError).reason).toBe('route');
    expect(fetchSpy).not.toHaveBeenCalled();
    expect(onStep).not.toHaveBeenCalled();
  });

  it('a provider failure after a step is ModelUnavailableError(provider) carrying the spent usage', async () => {
    let calls = 0;
    modelHooks.languageModel = new MockLanguageModelV4({
      doGenerate: async () => {
        calls += 1;
        if (calls === 1) return toolStep('call-1', { n: 1 });
        throw new APICallError({
          message: 'overloaded',
          url: 'https://provider.invalid/v1/messages',
          requestBodyValues: {},
          statusCode: 529,
          isRetryable: false,
        });
      },
    });
    const error = await runModelSteps({
      task: 'builder.propose',
      system: 's',
      messages: ask('Hi'),
      tools: doubler([]),
      maxSteps: 3,
      maxRetries: 0,
    }).catch((e: unknown) => e);
    expect(error).toBeInstanceOf(ModelUnavailableError);
    expect(error).toMatchObject({
      reason: 'provider',
      usage: { input: 100, output: 20, cacheRead: 30, cacheWrite: 10 },
      tokens: 120,
    });
  });
});

describe('a run without a task', () => {
  it('keeps the text-only stand-in: a fixture with tool calls never calls a tool', async () => {
    setMockFixtures([
      {
        match: 'double twice',
        steps: [{ toolCalls: [{ name: 'double', input: { n: 2 } }] }, { text: 'Twice.' }],
      },
    ]);
    const ran: number[] = [];
    const result = await runModelSteps({
      system: 's',
      messages: ask('Double twice.'),
      tools: doubler(ran),
      maxSteps: 4,
    });
    expect(ran).toEqual([]);
    expect(result).toMatchObject({ text: 'Twice.', steps: 1, toolCalls: [], stop: 'end' });
    expect(result.modelId).toBe('stand-in');
  });

  it('sends no effort and no cache mark, and the output limit of 1024', async () => {
    const model = new MockLanguageModelV4({ doGenerate: async () => textStep('Hi.') });
    modelHooks.languageModel = model;
    await runModelSteps({ system: 's', messages: ask('Hi'), tools: {}, maxSteps: 2 });
    const call = model.doGenerateCalls[0] as CallOptions;
    expect(call.maxOutputTokens).toBe(1024);
    expect(call.providerOptions?.anthropic).toBeUndefined();
    expect(call.prompt[0]).toEqual({ role: 'system', content: 's' });
  });
});
