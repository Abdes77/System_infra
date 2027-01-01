// Task-aware model steps (T13ES02a): `runModelSteps` with a task runs the AI SDK's own loop
// (`generateText` with tools and `stopWhen`) with what `askModel` gives a task — the task's effort,
// output limit and the system text marked for caching (read from the call options of the SDK's
// `MockLanguageModelV4` through `modelHooks.languageModel`), each step's split usage and real
// prompt to `onStep`, the refusal fallback with a fresh tools object, provider failures as
// `ModelUnavailableError` — and its stand-in replays the fixtures of `askModel`'s stand-in, tool
// calls included. Without a task the stand-in still never calls a tool.
//
// The options of the assistant (TAS1S02a): the time per step, the order of the tools, the
// asynchronous `stopWhen`, `onRefusal`, `attempt`, `onCutStep` and `isTimeout`; and the five facts of
// the installed AI SDK the assistant relies on, each with a case an update of the SDK would fail.
import { APICallError, generateText, type ModelMessage, tool } from 'ai';
import { MockLanguageModelV4 } from 'ai/test';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { z } from 'zod';
import {
  fallbackModel,
  isTimeout,
  LAST_STEP_NOTE,
  type ModelStepsInput,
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

// The real `generateText`, watched: what a run passes to the SDK is part of the contract.
vi.mock('ai', async (importOriginal) => {
  const sdk = await importOriginal<typeof import('ai')>();
  return { ...sdk, generateText: vi.fn(sdk.generateText) };
});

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
  vi.useRealTimers();
  vi.mocked(generateText).mockClear();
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

// ---------- the options of the assistant (TAS1S02a) ----------

type Answer = (options: CallOptions) => Promise<GenerateResult>;

/** A wait that ends early, with the signal's reason, as a request does. */
const waitFor = (ms: number, signal?: AbortSignal): Promise<void> =>
  new Promise((resolve, reject) => {
    const timer = setTimeout(resolve, ms);
    const cut = () => {
      clearTimeout(timer);
      reject(signal?.reason);
    };
    if (signal?.aborted) cut();
    else signal?.addEventListener('abort', cut, { once: true });
  });

/** An answer after `ms`, cut off by the signal of the call. */
const after =
  (ms: number, answer: GenerateResult): Answer =>
  async (options) => {
    await waitFor(ms, options.abortSignal);
    return answer;
  };

/** A model that answers its calls with `answers` in turn; one call too many fails the run. */
function modelOf(...answers: Answer[]): MockLanguageModelV4 {
  let at = 0;
  const model = new MockLanguageModelV4({
    doGenerate: async (options) => {
      const answer = answers[at++];
      if (!answer) throw new Error(`no answer for call ${at}`);
      return answer(options);
    },
  });
  modelHooks.languageModel = model;
  return model;
}

/** One step that calls `double` once per number. */
const toolsStep = (...numbers: number[]): GenerateResult => ({
  ...toolStep('c', {}),
  content: numbers.map((n) => ({
    type: 'tool-call' as const,
    toolCallId: `call-${n}`,
    toolName: 'double',
    input: JSON.stringify({ n }),
  })),
});

/** The `double` tool with a body of the test's own. */
const doubleWith = (execute: (n: number) => Promise<unknown>) => ({
  double: tool({
    description: 'Doubles a number.',
    inputSchema: z.object({ n: z.number() }),
    execute: async ({ n }) => execute(n),
  }),
});

const run = (more: Partial<ModelStepsInput> = {}) =>
  runModelSteps({
    task: 'assistant',
    system: 's',
    messages: ask('Go.'),
    tools: doubler([]),
    maxSteps: 5,
    ...more,
  });

const overloaded = (headers?: Record<string, string>): Answer => {
  return async () => {
    throw new APICallError({
      message: 'overloaded',
      url: 'https://provider.invalid/v1/messages',
      requestBodyValues: {},
      statusCode: 529,
      isRetryable: true,
      ...(headers ? { responseHeaders: headers } : {}),
    });
  };
};

/** Timers of the test's own: the step limit, the waits before a retry and the waiting model. */
const ownTime = () => vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'Date'] });

/** How a run ended and after how many (own) milliseconds. */
async function ended<T>(running: Promise<T>): Promise<{ value?: T; error?: unknown; ms: number }> {
  const start = Date.now();
  const end = running.then(
    (value) => ({ value, ms: Date.now() - start }),
    (error: unknown) => ({ error, ms: Date.now() - start }),
  );
  await vi.advanceTimersByTimeAsync(600_000);
  return end;
}

describe('a caller that gives none of the new options', () => {
  it('passes the SDK exactly what it did before them', async () => {
    const plain = [
      'instructions',
      'maxOutputTokens',
      'messages',
      'model',
      'onStepEnd',
      'prepareStep',
      'stopWhen',
      'tools',
    ];
    const model = modelOf(after(0, textStep('A.')), after(0, textStep('B.')));
    await runModelSteps({ system: 's', messages: ask('Hi'), tools: {}, maxSteps: 2 });
    await runModelSteps({
      task: 'builder.propose',
      system: 's',
      messages: ask('Hi'),
      tools: {},
      maxSteps: 2,
    });
    const passed = vi.mocked(generateText).mock.calls.map(([options]) => Object.keys(options));
    expect(passed.map((keys) => keys.sort())).toEqual([
      plain,
      [...plain, 'providerOptions'].sort(),
    ]);
    // No limit of any kind: the request carries no signal.
    expect(model.doGenerateCalls.map((c) => c.abortSignal)).toEqual([undefined, undefined]);
  });

  it('gives a time-out in the wait before a retry as the SDK throws it', async () => {
    modelOf(overloaded());
    const error = await run({ timeoutMs: 20 }).catch((e: unknown) => e);
    expect(error).toMatchObject({ name: 'AbortError' });
  });
});

describe('the time of a step', () => {
  it('a step over the limit ends the run with a time-out, never a ModelUnavailableError', async () => {
    ownTime();
    const model = modelOf(after(1_001, textStep('Late.')));
    const { error, ms } = await ended(run({ stepTimeoutMs: 1_000 }));
    expect(isTimeout(error)).toBe(true);
    expect(error).not.toBeInstanceOf(ModelUnavailableError);
    expect(ms).toBe(1_000);
    expect(model.doGenerateCalls).toHaveLength(1);
  });

  it('two steps under the limit that take longer together do not', async () => {
    ownTime();
    modelOf(after(900, toolStep('a', { n: 1 })), after(900, textStep('Two.')));
    const { value, ms } = await ended(run({ stepTimeoutMs: 1_000 }));
    expect(value).toMatchObject({ text: 'Two.', steps: 2 });
    expect(ms).toBe(1_800);
  });

  it('timeoutMs still bounds the whole run, beside a limit per step', async () => {
    // Real time: `AbortSignal.timeout` has a timer no test can set.
    modelOf(after(0, toolStep('a', { n: 1 })), after(60_000, textStep('Late.')));
    const onStep = vi.fn();
    const error = await run({ timeoutMs: 1_000, stepTimeoutMs: 50_000, onStep }).catch(
      (e: unknown) => e,
    );
    expect(isTimeout(error)).toBe(true);
    expect(onStep).toHaveBeenCalledTimes(1);
  });

  it('timeoutMs in the wait before a retry is a time-out too, beside a limit per step', async () => {
    modelOf(overloaded({ 'retry-after': '50' }));
    const error = await run({ timeoutMs: 50, stepTimeoutMs: 40_000 }).catch((e: unknown) => e);
    expect(isTimeout(error)).toBe(true);
  });

  it('bounds the steps of the fallback run as well', async () => {
    ownTime();
    vi.stubEnv('AI_FALLBACK_MODEL', 'fallback-model');
    const model = modelOf(after(900, textStep('', 'refusal')), after(5_000, textStep('Late.')));
    const { error, ms } = await ended(run({ stepTimeoutMs: 1_000 }));
    expect(isTimeout(error)).toBe(true);
    expect(ms).toBe(1_900);
    expect(model.doGenerateCalls).toHaveLength(2);
  });
});

describe('isTimeout', () => {
  const timeout = new DOMException('Step timeout of 5ms exceeded', 'TimeoutError');
  const wrapped = (cause: unknown) =>
    new APICallError({
      message: 'Failed to process successful response',
      url: 'https://provider.invalid/v1/messages',
      requestBodyValues: {},
      statusCode: 200,
      cause,
    });

  it('knows the limit itself and as the cause of what the SDK throws, through a run as well', async () => {
    expect(isTimeout(timeout)).toBe(true);
    expect(isTimeout(wrapped(timeout))).toBe(true);
    modelOf(async () => {
      throw wrapped(timeout);
    });
    const error = await run().catch((e: unknown) => e);
    expect(error).not.toBeInstanceOf(ModelUnavailableError);
    expect(isTimeout(error)).toBe(true);
  });

  it("is false for the caller's own abort, in a request and in the wait before a retry", async () => {
    ownTime();
    for (const answer of [after(60_000, textStep('Late.')), overloaded({ 'retry-after': '50' })]) {
      for (const by of ['abortSignal', 'signal'] as const) {
        const caller = new AbortController();
        setTimeout(() => caller.abort(), 100);
        modelOf(answer);
        const { error, ms } = await ended(run({ [by]: caller.signal, stepTimeoutMs: 55_000 }));
        expect(ms).toBe(100);
        expect(error).toMatchObject({ name: 'AbortError' });
        expect(isTimeout(error)).toBe(false);
      }
    }
  });

  it('is false for ModelUnavailableError, a plain error and no error at all', () => {
    const unavailable = new ModelUnavailableError('provider');
    unavailable.cause = timeout;
    const loop = new Error('loop');
    loop.cause = loop;
    for (const other of [
      new ModelUnavailableError('route'),
      unavailable,
      new Error('TimeoutError'),
      wrapped(new Error('broken')),
      loop,
      'TimeoutError',
      { name: 'TimeoutError' },
      undefined,
      null,
    ]) {
      expect(isTimeout(other)).toBe(false);
    }
  });
});

describe('the tools of one step', () => {
  /** Runs three tools of one step, the first the slowest; what started and ended, in order. */
  async function three(more: Partial<ModelStepsInput>) {
    ownTime();
    const events: string[] = [];
    modelOf(after(0, toolsStep(1, 2, 3)), after(0, textStep('Done.')));
    const tools = doubleWith(async (n) => {
      events.push(`start ${n}`);
      await waitFor(400 - n * 100);
      events.push(`end ${n}`);
      return n;
    });
    const { value } = await ended(run({ tools, ...more }));
    expect(value?.text).toBe('Done.');
    return events;
  }

  it('run in their order, never two at once, with concurrency 1', async () => {
    expect(await three({ toolCallConcurrency: 1 })).toEqual([
      'start 1',
      'end 1',
      'start 2',
      'end 2',
      'start 3',
      'end 3',
    ]);
  });

  it('run beside each other without the option', async () => {
    expect(await three({})).toEqual(['start 1', 'start 2', 'start 3', 'end 3', 'end 2', 'end 1']);
  });
});

describe('an asynchronous stopWhen', () => {
  it('is waited for before the next request, and its answer counts', async () => {
    ownTime();
    const events: string[] = [];
    const answers = [false, true];
    modelOf(
      ...[1, 2, 3].map((n): Answer => {
        return async () => {
          events.push(`request ${n}`);
          return toolStep(`call-${n}`, { n });
        };
      }),
    );
    const { value } = await ended(
      run({
        stopWhen: async () => {
          events.push('asked');
          await waitFor(500);
          const stop = answers.shift() ?? true;
          events.push(`answered ${stop}`);
          return stop;
        },
      }),
    );
    expect(value?.steps).toBe(2);
    expect(events).toEqual([
      'request 1',
      'asked',
      'answered false',
      'request 2',
      'asked',
      'answered true',
    ]);
  });
});

describe('the fallback model of a run', () => {
  /** The live default route with both models; answers every request, the primary with a refusal. */
  function live(): string[] {
    vi.stubEnv('ANTHROPIC_API_KEY', 'sk-test');
    vi.stubEnv('AI_MODEL', 'primary-model');
    vi.stubEnv('AI_FALLBACK_MODEL', 'fallback-model');
    const asked: string[] = [];
    vi.stubGlobal('fetch', async (_url: unknown, init?: { body?: string }) => {
      const { model } = JSON.parse(init?.body ?? '{}') as { model: string };
      asked.push(model);
      const refused = model === 'primary-model';
      return new Response(
        JSON.stringify({
          id: 'msg_1',
          type: 'message',
          role: 'assistant',
          model,
          content: refused ? [] : [{ type: 'text', text: 'Yes.' }],
          stop_reason: refused ? 'refusal' : 'end_turn',
          stop_sequence: null,
          usage: { input_tokens: 30, output_tokens: 12 },
        }),
        { status: 200, headers: { 'content-type': 'application/json' } },
      );
    });
    return asked;
  }

  it("onRefusal 'return' gives the refusal back and asks the fallback model nothing", async () => {
    const asked = live();
    const tools = vi.fn(() => doubler([]));
    const result = await run({ onRefusal: 'return', tools });
    expect(asked).toEqual(['primary-model']);
    expect(tools).toHaveBeenCalledTimes(1);
    expect(result).toMatchObject({ stop: 'refusal', modelId: 'primary-model', tokens: 42 });
  });

  it("onRefusal 'fallback' and no option run once more on the fallback model", async () => {
    const asked = live();
    expect(await run({ onRefusal: 'fallback' })).toMatchObject({ stop: 'end', tokens: 84 });
    expect(await run()).toMatchObject({ stop: 'end', tokens: 84 });
    expect(asked).toEqual(['primary-model', 'fallback-model', 'primary-model', 'fallback-model']);
  });

  it("attempt 'fallback' asks only the fallback model", async () => {
    const asked = live();
    const result = await run({ attempt: 'fallback' });
    expect(asked).toEqual(['fallback-model']);
    expect(result).toMatchObject({ text: 'Yes.', modelId: 'fallback-model', tokens: 42 });
  });

  it("a refusal of the fallback model is final with attempt 'fallback'", async () => {
    vi.stubEnv('AI_FALLBACK_MODEL', 'fallback-model');
    setMockFixtures([{ match: 'go', steps: [{ refusal: true }] }]);
    const onStep = vi.fn();
    const result = await run({ attempt: 'fallback', onStep });
    expect(result).toMatchObject({ stop: 'refusal', modelId: 'mock-fallback' });
    expect(onStep).toHaveBeenCalledTimes(1);
  });

  it("attempt 'fallback' without a fallback model or a task is refused, never asked of the primary", async () => {
    const asked = live();
    const untasked = await runModelSteps({
      system: 's',
      messages: ask('Go.'),
      tools: {},
      maxSteps: 2,
      attempt: 'fallback',
    }).catch((e: unknown) => e);
    vi.stubEnv('AI_FALLBACK_MODEL', '');
    const without = await run({ attempt: 'fallback' }).catch((e: unknown) => e);
    for (const error of [untasked, without]) {
      expect(error).toBeInstanceOf(ModelUnavailableError);
      expect(error).toMatchObject({ reason: 'route', tokens: 0 });
    }
    expect(asked).toEqual([]);
  });

  it('fallbackModel tells whether a route has one', () => {
    expect([fallbackModel('default'), fallbackModel('eu')]).toEqual([undefined, undefined]);
    vi.stubEnv('AI_FALLBACK_MODEL', 'fallback-model');
    expect([fallbackModel('default'), fallbackModel('eu')]).toEqual(['fallback-model', undefined]);
    vi.stubEnv('AI_BEDROCK_FALLBACK_MODEL', 'eu.fallback');
    expect(fallbackModel('eu')).toBe('eu.fallback');
  });
});

describe('onCutStep', () => {
  it('gets the prompt of the step a time limit cut off, once; that step never reaches onStep', async () => {
    ownTime();
    modelOf(after(0, toolStep('call-1', { n: 4 })), after(5_000, textStep('Late.')));
    const onStep = vi.fn();
    const cut: StepPrompt[] = [];
    const { error } = await ended(
      run({ stepTimeoutMs: 1_000, onStep, onCutStep: (prompt) => cut.push(prompt) }),
    );
    expect(isTimeout(error)).toBe(true);
    expect(onStep).toHaveBeenCalledTimes(1);
    expect(cut).toHaveLength(1);
    expect(cut[0]?.system).toBe('s');
    expect(cut[0]?.messages[0]).toEqual({ role: 'user', content: 'Go.' });
    expect(toolResults(cut[0] as StepPrompt)).toEqual([
      expect.objectContaining({
        toolCallId: 'call-1',
        output: { type: 'json', value: { doubled: 8 } },
      }),
    ]);
  });

  it('is called for a provider failure and for tools of a step left waiting', async () => {
    ownTime();
    const cut = vi.fn();
    modelOf(overloaded());
    const failed = await ended(run({ maxRetries: 0, onCutStep: cut }));
    expect(failed.error).toBeInstanceOf(ModelUnavailableError);
    expect(cut).toHaveBeenCalledTimes(1);

    // The limit passes while the first of two tools runs: the second never starts.
    const ran: number[] = [];
    const onStep = vi.fn();
    modelOf(after(0, toolsStep(1, 2)));
    const tools = doubleWith(async (n) => {
      ran.push(n);
      await waitFor(2_000);
    });
    const late = await ended(
      run({ tools, toolCallConcurrency: 1, stepTimeoutMs: 1_000, onStep, onCutStep: cut }),
    );
    expect(isTimeout(late.error)).toBe(true);
    expect(ran).toEqual([1]);
    expect(onStep).not.toHaveBeenCalled();
    expect(cut).toHaveBeenCalledTimes(2);
  });

  it('is not called for a run that ends well, nor when no model could be asked', async () => {
    const cut = vi.fn();
    modelOf(after(0, toolStep('a', { n: 1 })), after(0, textStep('Two.')));
    await run({ onCutStep: cut });
    modelHooks.languageModel = null;
    await expect(run({ onCutStep: cut, attempt: 'fallback' })).rejects.toThrow(/no fallback/);
    vi.stubEnv('AI_BEDROCK_REGION', 'eu-central-1');
    await expect(run({ onCutStep: cut })).rejects.toThrow(/ANTHROPIC_API_KEY/);
    expect(cut).not.toHaveBeenCalled();
  });
});

describe('what the installed AI SDK does (TAS1 relies on it)', () => {
  it('1a: the time of a step covers its tools; earlier steps are known only from onStep', async () => {
    ownTime();
    const model = modelOf(after(100, toolStep('a', { n: 1 })), after(600, toolStep('b', { n: 2 })));
    const seen: string[] = [];
    const tools = doubleWith(async (n) => {
      if (n === 2) await waitFor(600);
      return n;
    });
    const { error, value } = await ended(
      run({
        tools,
        stepTimeoutMs: 1_000,
        onStep: (turn) => seen.push(turn.toolCalls[0]?.id ?? ''),
      }),
    );
    expect(value).toBeUndefined();
    expect(isTimeout(error)).toBe(true);
    expect(error).not.toHaveProperty('steps');
    expect(seen).toEqual(['a', 'b']);
    expect(model.doGenerateCalls).toHaveLength(2);
  });

  it('1b: the time of a step covers the retries and the waits before them', async () => {
    ownTime();
    const model = modelOf(overloaded(), overloaded(), after(0, textStep('Late.')));
    // Waits of 2 and 4 seconds: the limit falls into the second.
    const { error, ms } = await ended(run({ stepTimeoutMs: 5_000 }));
    expect(ms).toBe(5_000);
    expect(isTimeout(error)).toBe(true);
    expect(model.doGenerateCalls).toHaveLength(2);
  });

  it('2: the signal stops no running tool; the SDK waits, asks stopWhen, then ends the run', async () => {
    ownTime();
    for (const stop of [false, true]) {
      const events: string[] = [];
      const model = modelOf(after(0, toolStep('a', { n: 1 })), after(0, textStep('Next.')));
      const tools = doubleWith(async () => {
        events.push('tool starts');
        await waitFor(3_000);
        events.push('tool ends');
      });
      const { error, value, ms } = await ended(
        run({
          tools,
          stepTimeoutMs: 1_000,
          onStep: () => events.push('step'),
          onCutStep: () => events.push('cut'),
          stopWhen: () => {
            events.push('stopWhen');
            return stop;
          },
        }),
      );
      expect(events).toEqual(['tool starts', 'tool ends', 'step', 'stopWhen']);
      expect(ms).toBe(3_000);
      expect(model.doGenerateCalls).toHaveLength(1);
      // A true `stopWhen` ends the run before the signal is looked at.
      expect(isTimeout(error)).toBe(!stop);
      expect(value?.steps).toBe(stop ? 1 : undefined);
    }
  });

  it("3: an error thrown in a tool does not end the run; the model reads the error's text", async () => {
    modelOf(after(0, toolStep('a', { n: 1 })), after(0, textStep('Sorry.')));
    const prompts: StepPrompt[] = [];
    const result = await run({
      tools: doubleWith(async () => {
        throw new Error('the drawer is stuck');
      }),
      onStep: (_turn, prompt) => prompts.push(prompt),
    });
    expect(result).toMatchObject({ text: 'Sorry.', steps: 2, stop: 'end' });
    expect(toolResults(prompts[1] as StepPrompt)).toEqual([
      expect.objectContaining({
        toolCallId: 'a',
        output: { type: 'error-text', value: 'Error: the drawer is stuck' },
      }),
    ]);
  });

  it('4: two retries by default, after the time the provider names when that is under a minute', async () => {
    ownTime();
    const failing = (headers?: Record<string, string>) => [
      overloaded(headers),
      overloaded(headers),
      overloaded(headers),
    ];
    const usual = modelOf(...failing());
    const first = await ended(run());
    expect(first.error).toBeInstanceOf(ModelUnavailableError);
    expect(first.ms).toBe(2_000 + 4_000);
    expect(usual.doGenerateCalls).toHaveLength(3);

    modelOf(...failing({ 'retry-after': '59' }));
    expect((await ended(run())).ms).toBe(2 * 59_000);
    modelOf(...failing({ 'retry-after': '60' }));
    expect((await ended(run())).ms).toBe(2_000 + 4_000);

    const none = modelOf(...failing({ 'retry-after': '59' }));
    expect((await ended(run({ maxRetries: 0 }))).ms).toBe(0);
    expect(none.doGenerateCalls).toHaveLength(1);
  });

  it('5: stopWhen is asked only after a step with tool calls', async () => {
    const stopWhen = vi.fn(() => false);
    modelOf(after(0, textStep('Hi.')));
    await run({ stopWhen });
    expect(stopWhen).not.toHaveBeenCalled();
    modelOf(after(0, toolStep('a', { n: 1 })), after(0, textStep('Two.')));
    await run({ stopWhen });
    expect(stopWhen).toHaveBeenCalledTimes(1);
  });
});
