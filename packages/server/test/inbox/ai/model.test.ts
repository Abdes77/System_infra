// The model seam of the inbox's AI turn (TINB3S02, QINB.42): one AI SDK `generateText` through
// the adapter's `runModelSteps`, proven with the SDK's own `MockLanguageModelV4` through
// `modelHooks.languageModel`. A tool call of step 1 reaches its `execute` and its result is in
// the prompt of step 2; a model that calls tools forever stops after six steps, the sixth with
// `toolChoice: 'none'` and the last-step note, ending with text; past a daily limit of 2 the
// third turn is refused before the model is asked, on the counter `ai.ask` shares; each turn
// writes `ai_requests` 1 and its tokens; without a key and a seam the stand-in answers offline.
import type { UsageItem } from '@erp/db';
import { newId } from '@erp/db/id';
import type { ModelMessage } from 'ai';
import { MockLanguageModelV4 } from 'ai/test';
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  LAST_STEP_NOTE,
  modelHooks,
  runModelSteps,
  setMockFixtures,
} from '../../../src/adapters/model.ts';
import type { TurnAction } from '../../../src/inbox/ai/contract.ts';
import {
  INBOX_MAX_STEPS,
  InboxAiLimitError,
  InboxAiPausedError,
  inboxModelHooks,
  inboxModelTurn,
} from '../../../src/inbox/ai/model.ts';
import { turnTools } from '../../../src/inbox/ai/tools/definitions.ts';
import { quotaUsageCache, setQuotaUsage } from '../../../src/limits/quota.ts';
import type { TenantState } from '../../../src/middleware/context.ts';
import { countDaily } from '../../../src/procedures/ai.ts';
import { seedTenant } from '../../../src/testing.ts';
import { billedBeyond, subscribe } from '../../billing/subscribed.ts';

// This file shares its worker's modules: it puts back what it changes (vitest.config.ts).
afterAll(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

type GenerateResult = Awaited<ReturnType<MockLanguageModelV4['doGenerate']>>;
type CallOptions = MockLanguageModelV4['doGenerateCalls'][number];

/** The usage every mock step reports: 10 in, 5 out. */
const USAGE: GenerateResult['usage'] = {
  inputTokens: { total: 10, noCache: 10, cacheRead: 0, cacheWrite: 0 },
  outputTokens: { total: 5, text: 5, reasoning: 0 },
};
const STEP_TOKENS = 15;

const textStep = (text: string): GenerateResult => ({
  content: [{ type: 'text', text }],
  finishReason: { unified: 'stop', raw: 'end_turn' },
  usage: USAGE,
  warnings: [],
});

let callCount = 0;
const toolStep = (toolName: string, input: unknown): GenerateResult => {
  callCount += 1;
  return {
    content: [
      {
        type: 'tool-call',
        toolCallId: `call-${callCount}`,
        toolName,
        input: JSON.stringify(input),
      },
    ],
    finishReason: { unified: 'tool-calls', raw: 'tool_use' },
    usage: USAGE,
    warnings: [],
  };
};

const HANDOFF = { reason: 'Asked for the owner.', urgency: 'normal' };
const messages: ModelMessage[] = [{ role: 'user', content: 'Can I talk to the owner?' }];

/** The system text a step was sent. */
const systemOf = (call: CallOptions): string =>
  call.prompt
    .filter((m) => m.role === 'system')
    .map((m) => m.content)
    .join('\n');

/** The tool results in the prompt of a step. */
const toolResultsOf = (call: CallOptions) =>
  call.prompt.flatMap((m) =>
    m.role === 'tool' ? m.content.filter((p) => p.type === 'tool-result') : [],
  );

let written: UsageItem[][];
let limit: number | undefined;
let limits: Record<string, number>;
let billingState: string;
let stage: string | undefined;

// This file shares its worker's modules: it puts back what it changes (vitest.config.ts).
const hooksBefore = { ...inboxModelHooks };
afterAll(() => {
  Object.assign(inboxModelHooks, hooksBefore);
});

beforeEach(() => {
  written = [];
  limit = undefined;
  limits = {};
  billingState = 'active';
  stage = undefined;
  inboxModelHooks.writeUsage = async (batch) => {
    written.push(batch);
  };
  inboxModelHooks.runtime = {
    get: async () =>
      ({
        limits: { ...limits, ...(limit === undefined ? {} : { aiRequests: limit }) },
        billing: { state: billingState, stage },
      }) as unknown as TenantState,
  };
});

afterEach(() => {
  modelHooks.languageModel = null;
  inboxModelHooks.writeUsage = async () => {};
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  setMockFixtures([]);
});

/** A turn of a fresh tenant on a fixed day, so counts of other runs never mix in. */
const turn = (tenantId: string, tools = turnTools([])) =>
  inboxModelTurn({ tenantId, task: 'inbox.reply', system: 'You answer.', messages, tools });

describe('the steps run by the AI SDK', () => {
  it('a tool call of step 1 reaches its execute and its result is in the prompt of step 2', async () => {
    const model = new MockLanguageModelV4({
      doGenerate: [toolStep('handoff_to_human', HANDOFF), textStep('A person will answer soon.')],
    });
    modelHooks.languageModel = model;
    const actions: TurnAction[] = [];
    const result = await turn(newId(), turnTools(actions));

    expect(actions).toEqual([{ type: 'handoff_to_human', ...HANDOFF }]);
    expect(model.doGenerateCalls).toHaveLength(2);
    expect(toolResultsOf(model.doGenerateCalls[0] as CallOptions)).toEqual([]);
    const [fed] = toolResultsOf(model.doGenerateCalls[1] as CallOptions);
    expect(fed).toMatchObject({ toolName: 'handoff_to_human', output: { type: 'text' } });
    expect(JSON.stringify(fed?.output)).toContain('A person takes over after this reply.');
    expect(result).toMatchObject({
      text: 'A person will answer soon.',
      steps: 2,
      toolCalls: [{ name: 'handoff_to_human', input: HANDOFF }],
      tokens: 2 * STEP_TOKENS,
    });
  });

  it('a model that calls tools forever stops after six steps; the sixth may not call a tool', async () => {
    expect(INBOX_MAX_STEPS).toBe(6);
    const model = new MockLanguageModelV4({
      doGenerate: async (options) =>
        options.toolChoice?.type === 'none'
          ? textStep('Here is my answer.')
          : toolStep('end_conversation', { reason: 'Done.', disposition: 'completed' }),
    });
    modelHooks.languageModel = model;
    const actions: TurnAction[] = [];
    const result = await turn(newId(), turnTools(actions));

    const calls = model.doGenerateCalls;
    expect(calls).toHaveLength(6);
    expect(calls.slice(0, 5).map((c) => c.toolChoice?.type)).toEqual(Array(5).fill('auto'));
    expect(calls[5]?.toolChoice).toEqual({ type: 'none' });
    expect(calls.slice(0, 5).every((c) => !systemOf(c).includes(LAST_STEP_NOTE))).toBe(true);
    expect(systemOf(calls[5] as CallOptions)).toContain(LAST_STEP_NOTE);
    expect(result).toMatchObject({ text: 'Here is my answer.', steps: 6 });
    expect(result.toolCalls).toHaveLength(5);
    // The tool records its action once per turn, however often the model calls it.
    expect(actions).toEqual([
      { type: 'end_conversation', reason: 'Done.', disposition: 'completed' },
    ]);
  });
});

describe('the bounds runModelSteps shares with askModel (seventh merge of main)', () => {
  const steps = (extra: Record<string, unknown> = {}) =>
    runModelSteps({
      system: 'You answer.',
      messages,
      tools: turnTools([]),
      maxSteps: INBOX_MAX_STEPS,
      ...extra,
    });

  it('sends the default output cap of 1024 and caps a larger ask at 16,000', async () => {
    const model = new MockLanguageModelV4({ doGenerate: async () => textStep('Hi.') });
    modelHooks.languageModel = model;
    await steps();
    await steps({ maxOutputTokens: 99_999 });
    await steps({ maxOutputTokens: 77 });
    expect(model.doGenerateCalls.map((c) => c.maxOutputTokens)).toEqual([1024, 16_000, 77]);
  });

  it('a timeout cancels the turn and maxRetries 0 asks the model once', async () => {
    const model = new MockLanguageModelV4({
      doGenerate: async (options) =>
        new Promise<GenerateResult>((_resolve, reject) => {
          options.abortSignal?.addEventListener('abort', () =>
            reject(options.abortSignal?.reason ?? new Error('aborted')),
          );
        }),
    });
    modelHooks.languageModel = model;
    await expect(steps({ timeoutMs: 20, maxRetries: 0 })).rejects.toThrow();
    expect(model.doGenerateCalls).toHaveLength(1);
    expect(model.doGenerateCalls[0]?.abortSignal?.aborted).toBe(true);
  });
});

describe('the daily limit and the usage', () => {
  it('past a daily limit of 2 the third turn is refused before the model is asked', async () => {
    const model = new MockLanguageModelV4({ doGenerate: async () => textStep('Hello.') });
    modelHooks.languageModel = model;
    limit = 2;
    const tenantId = newId();
    await turn(tenantId);
    await turn(tenantId);
    const refused = await turn(tenantId).catch((error: unknown) => error);
    expect(refused).toBeInstanceOf(InboxAiLimitError);
    expect(refused).toMatchObject({ code: 'ai_limit', limit: 2 });
    expect(model.doGenerateCalls).toHaveLength(2);
    // Nothing is written for the refused turn.
    expect(written).toHaveLength(2);
    // `ai.ask` counts on the same key: three counted, the fourth fits a limit of 4, the fifth not.
    expect(await countDaily(tenantId, 4)).toBe(true);
    expect(await countDaily(tenantId, 4)).toBe(false);
  });

  it('a missing `limits.aiRequests` is the default of 200', async () => {
    modelHooks.languageModel = new MockLanguageModelV4({ doGenerate: async () => textStep('Hi.') });
    const tenantId = newId();
    for (let n = 0; n < 199; n += 1) await countDaily(tenantId, 200);
    await expect(turn(tenantId)).resolves.toMatchObject({ text: 'Hi.' });
    await expect(turn(tenantId)).rejects.toBeInstanceOf(InboxAiLimitError);
  });

  it('writes ai_requests 1 and the mock usage as ai_tokens per turn, also when the model fails', async () => {
    const tenantId = newId();
    modelHooks.languageModel = new MockLanguageModelV4({
      doGenerate: [toolStep('handoff_to_human', HANDOFF), textStep('Done.')],
    });
    await turn(tenantId);
    modelHooks.languageModel = new MockLanguageModelV4({ doGenerate: [textStep('Again.')] });
    await turn(tenantId);
    modelHooks.languageModel = new MockLanguageModelV4({
      doGenerate: async () => {
        throw new Error('the model is down');
      },
    });
    await expect(turn(tenantId)).rejects.toThrow('the model is down');

    const metrics = written.map((batch) =>
      Object.fromEntries(batch.map((item) => [item.metric, item.value])),
    );
    expect(metrics).toEqual([
      { ai_requests: 1, ai_tokens: 2 * STEP_TOKENS },
      { ai_requests: 1, ai_tokens: STEP_TOKENS },
      { ai_requests: 1 },
    ]);
    expect(written.flat().every((item) => item.tenantId === tenantId)).toBe(true);
  });

  it('a model that fails after a step still writes the tokens of the steps it ran', async () => {
    let calls = 0;
    modelHooks.languageModel = new MockLanguageModelV4({
      doGenerate: async () => {
        calls += 1;
        if (calls === 1) return toolStep('handoff_to_human', HANDOFF);
        throw new Error('the model is down');
      },
    });
    await expect(turn(newId())).rejects.toThrow('the model is down');
    expect(calls).toBe(2);
    expect(
      written.map((batch) => Object.fromEntries(batch.map((item) => [item.metric, item.value]))),
    ).toEqual([{ ai_requests: 1, ai_tokens: STEP_TOKENS }]);
  });
});

describe('the AI tokens of the month', () => {
  const read = vi.fn(async (tenantId: string) =>
    tenantId === spender
      ? [{ metric: 'ai_tokens', latest: 0, latestDay: '2000-01-01', monthSum: 500 }]
      : [],
  );
  const spender = newId();
  let was: ReturnType<typeof quotaUsageCache>;
  let model: MockLanguageModelV4;
  beforeEach(() => {
    read.mockClear();
    was = setQuotaUsage(quotaUsageCache({ read }));
    model = new MockLanguageModelV4({ doGenerate: async () => textStep('Hello.') });
    modelHooks.languageModel = model;
  });
  afterEach(() => {
    setQuotaUsage(was);
  });

  it('used up: refused before the model, no usage, no request of the day or of the chats counted', async () => {
    limits = { 'ai.tokens_month': 500, 'limits.enforce': 1 };
    limit = 2;
    const chat = (tenantId: string) =>
      inboxModelTurn({
        ...{ tenantId, task: 'inbox.reply', channelKind: 'widget', system: 'You answer.' },
        ...{ messages, tools: turnTools([]) },
      });
    for (let n = 0; n < 3; n += 1) {
      const refused = await chat(spender).catch((error: unknown) => error);
      expect(refused).toBeInstanceOf(InboxAiLimitError);
      expect(refused).toMatchObject({ code: 'ai_limit', period: 'month', limit: 500 });
    }
    expect(model.doGenerateCalls).toHaveLength(0);
    expect(written).toEqual([]);
    // Raised: the day's two requests and the chats' one are all still there.
    limits = { 'ai.tokens_month': 100_000, 'limits.enforce': 1 };
    await expect(chat(spender)).resolves.toMatchObject({ text: 'Hello.' });
    await expect(chat(spender)).rejects.toMatchObject({ period: 'day', limit: 1 });
    await expect(turn(spender)).resolves.toMatchObject({ text: 'Hello.' });
    await expect(turn(spender)).rejects.toMatchObject({ period: 'day', limit: 2 });
  });

  it('writes the finished step of a turn its job cut off, and one ai_turns_unmetered', async () => {
    limits = {};
    const controller = new AbortController();
    const steps = new MockLanguageModelV4({
      doGenerate: async () => {
        if (steps.doGenerateCalls.length === 1) return toolStep('handoff_to_human', HANDOFF);
        // The job runner aborts with an error of its own.
        controller.abort(new Error('run limit'));
        throw controller.signal.reason;
      },
    });
    modelHooks.languageModel = steps;
    await expect(
      inboxModelTurn({
        ...{ tenantId: newId(), task: 'inbox.reply', system: 'You answer.', messages },
        ...{ tools: turnTools([]), signal: controller.signal },
      }),
    ).rejects.toThrow('run limit');
    expect(written.map((batch) => batch.map((item) => [item.metric, item.value]))).toEqual([
      [
        ['ai_requests', 1],
        ['ai_turns_unmetered', 1],
        ['ai_tokens', STEP_TOKENS],
      ],
    ]);
  });

  it("a turn's tokens stop the next one at once; another tenant's never do", async () => {
    limits = { 'ai.tokens_month': STEP_TOKENS, 'limits.enforce': 1 };
    const tenantId = newId();
    await turn(tenantId);
    await expect(turn(tenantId)).rejects.toMatchObject({ period: 'month' });
    await turn(newId());
    expect(model.doGenerateCalls).toHaveLength(2);
    expect(read).toHaveBeenCalledTimes(2);
  });

  it('room for two turns lets two through: a turn counts once, and not when its write failed', async () => {
    limits = { 'ai.tokens_month': STEP_TOKENS + 1, 'limits.enforce': 1 };
    const tenantId = newId();
    const store = inboxModelHooks.writeUsage;
    vi.spyOn(console, 'error').mockImplementation(() => {});
    inboxModelHooks.writeUsage = async () => {
      throw new Error('away');
    };
    // Two failed writes are worth more than the limit, had they counted.
    await turn(tenantId);
    await turn(tenantId);
    inboxModelHooks.writeUsage = store;
    await turn(tenantId);
    await turn(tenantId);
    await expect(turn(tenantId)).rejects.toMatchObject({ period: 'month' });
    vi.mocked(console.error).mockRestore();
  });

  // T06D: use beyond the allowance is billed, so every caller of a model lets it through alike.
  it('a tenant billed beyond its allowance is answered; without a subscription, or not active, refused', async () => {
    limits = billedBeyond(STEP_TOKENS);
    const name = `inboxbilled${newId().slice(-12)}`;
    const { tenantId } = await seedTenant({
      subdomain: name,
      plan: 'standard',
      users: [`${name}@example.test`],
    });
    await turn(tenantId);
    await expect(turn(tenantId)).rejects.toMatchObject({ period: 'month' });
    await subscribe(tenantId);
    billingState = 'trialing';
    await expect(turn(tenantId)).rejects.toMatchObject({ period: 'month' });
    billingState = 'active';
    await expect(turn(tenantId)).resolves.toMatchObject({ text: 'Hello.' });
    expect(written.flat().map((item) => item.metric)).not.toContain('over.ai.tokens_month');
  });

  it("the website chats' share is each tenant's own", async () => {
    limit = 2;
    const chat = (tenantId: string) =>
      inboxModelTurn({
        ...{ tenantId, task: 'inbox.reply', channelKind: 'widget', system: 'You answer.' },
        ...{ messages, tools: turnTools([]) },
      });
    const [one, two] = [newId(), newId()];
    await chat(one);
    await expect(chat(one)).rejects.toMatchObject({ period: 'day', limit: 1 });
    await expect(chat(two)).resolves.toMatchObject({ text: 'Hello.' });
  });

  it('without a value no reading is made; in observe the turn runs and over.<key> is counted', async () => {
    limits = { 'limits.enforce': 1 };
    await turn(spender);
    expect(read).not.toHaveBeenCalled();
    limits = { 'ai.tokens_month': 500, 'limits.enforce': 0 };
    await turn(spender);
    expect(model.doGenerateCalls).toHaveLength(2);
    expect(written.map((batch) => batch.map((item) => item.metric))).toEqual([
      ['ai_requests', 'ai_tokens'],
      ['over.ai.tokens_month', 'ai_requests', 'ai_tokens'],
    ]);
  });
});

describe('the stand-in without a key', () => {
  it('answers the text of the matching fixture without any network call', async () => {
    vi.stubEnv('ANTHROPIC_API_KEY', '');
    const fetchSpy = vi.fn();
    vi.stubGlobal('fetch', fetchSpy);
    setMockFixtures([{ match: 'opening hours', steps: [{ text: 'We are open from 8 to 17.' }] }]);
    const asked = await runModelSteps({
      system: 'You answer.',
      messages: [{ role: 'user', content: 'What are your opening hours?' }],
      tools: turnTools([]),
      maxSteps: INBOX_MAX_STEPS,
    });
    expect(asked).toMatchObject({ text: 'We are open from 8 to 17.', steps: 1, toolCalls: [] });
    expect(asked.tokens).toBeGreaterThan(0);
    const other = await turn(newId());
    expect(other.text.length).toBeGreaterThan(0);
    expect(other.toolCalls).toEqual([]);
    expect(fetchSpy).not.toHaveBeenCalled();
  });
});

describe('the stage of an account that does not pay (E1-F4)', () => {
  const chat = (tenantId: string) =>
    inboxModelTurn({
      ...{ tenantId, task: 'inbox.reply', channelKind: 'widget', system: 'You answer.' },
      ...{ messages, tools: turnTools([]) },
    });

  it.each(['restricted', 'shut'])(
    '%s: the model is not asked and nothing is counted',
    async (at) => {
      const model = new MockLanguageModelV4({ doGenerate: async () => textStep('Hello.') });
      modelHooks.languageModel = model;
      const tenantId = newId();
      limit = 2;
      stage = at;
      for (let n = 0; n < 3; n += 1) {
        const refused = await chat(tenantId).catch((error: unknown) => error);
        expect(refused).toBeInstanceOf(InboxAiPausedError);
        expect(refused).toMatchObject({ code: 'account_paused' });
      }
      expect(model.doGenerateCalls).toHaveLength(0);
      expect(written).toEqual([]);
      // Open again: the day's two requests and the chats' one are all still there.
      stage = 'ok';
      await expect(chat(tenantId)).resolves.toMatchObject({ text: 'Hello.' });
      await expect(chat(tenantId)).rejects.toBeInstanceOf(InboxAiLimitError);
      await expect(turn(tenantId)).resolves.toMatchObject({ text: 'Hello.' });
      await expect(turn(tenantId)).rejects.toBeInstanceOf(InboxAiLimitError);
    },
  );

  it.each(['ok', 'past_due'])('%s: the model answers and the turn is counted', async (at) => {
    const model = new MockLanguageModelV4({ doGenerate: async () => textStep('Hello.') });
    modelHooks.languageModel = model;
    stage = at;
    await expect(turn(newId())).resolves.toMatchObject({ text: 'Hello.' });
    expect(model.doGenerateCalls).toHaveLength(1);
    expect(written).toHaveLength(1);
  });
});
