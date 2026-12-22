// The model adapter (step S096; extended in place by T13CS01 and TEVLS01b): the scripted mock
// without a key, and the real path against a stand-in for the Anthropic HTTP API (no network): the
// request it sends (model, output limit, effort, prompt caching) and the turn it reads back (usage,
// model, stop, the structured answer).

import { NoObjectGeneratedError } from 'ai';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { z } from 'zod';
import {
  askModel,
  askText,
  ModelUnavailableError,
  setMockFixtures,
  textModelReady,
} from '../../src/adapters/model.ts';

const tools = {
  totals: { description: 'Totals', inputSchema: z.object({ typeId: z.string() }) },
};

afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
  setMockFixtures([]);
});

describe('the mock', () => {
  it('replays the steps of the matching fixture, one per tool round, and fills in {{last}}', async () => {
    vi.stubEnv('ANTHROPIC_API_KEY', '');
    setMockFixtures([
      {
        match: 'ping',
        steps: [
          { toolCalls: [{ name: 'totals', input: { typeId: 'x' } }] },
          { text: 'got {{last}}' },
        ],
      },
    ]);
    const first = await askModel({
      task: 'chat',
      system: 's',
      messages: [{ role: 'user', content: 'Ping?' }],
      tools,
    });
    expect(first.toolCalls).toEqual([{ id: 'mock-0-0', name: 'totals', input: { typeId: 'x' } }]);
    expect(first.tokens).toBeGreaterThan(0);
    const second = await askModel({
      task: 'chat',
      system: 's',
      messages: [
        { role: 'user', content: 'Ping?' },
        { role: 'assistant', content: '', toolCalls: first.toolCalls },
        {
          role: 'tool',
          results: [{ id: 'mock-0-0', name: 'totals', output: { n: 3 }, isError: false }],
        },
      ],
      tools,
    });
    expect(second).toMatchObject({ text: 'got {"n":3}', toolCalls: [] });
  });
});

describe('the real model', () => {
  it('needs AI_MODEL as soon as a key is set: there is no default in code', async () => {
    vi.stubEnv('ANTHROPIC_API_KEY', 'sk-test');
    vi.stubEnv('AI_MODEL', '');
    const fetchSpy = vi.fn();
    vi.stubGlobal('fetch', fetchSpy);
    await expect(
      askModel({ task: 'chat', system: 's', messages: [{ role: 'user', content: 'Hi' }], tools }),
    ).rejects.toThrow(/AI_MODEL is required/);
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it('sends the tools without an execute and reads the tool call and the tokens back', async () => {
    vi.stubEnv('ANTHROPIC_API_KEY', 'sk-test');
    vi.stubEnv('AI_MODEL', 'model-under-test');
    const bodies: Record<string, unknown>[] = [];
    vi.stubGlobal(
      'fetch',
      vi.fn(async (_url: unknown, init?: { body?: string }) => {
        bodies.push(JSON.parse(init?.body ?? '{}'));
        return new Response(
          JSON.stringify({
            id: 'msg_1',
            type: 'message',
            role: 'assistant',
            model: 'model-under-test',
            content: [
              { type: 'text', text: 'Let me count.' },
              { type: 'tool_use', id: 'toolu_1', name: 'totals', input: { typeId: 'abc' } },
            ],
            stop_reason: 'tool_use',
            stop_sequence: null,
            usage: { input_tokens: 30, output_tokens: 12 },
          }),
          { status: 200, headers: { 'content-type': 'application/json' } },
        );
      }),
    );
    const turn = await askModel({
      task: 'chat',
      system: 'be brief',
      messages: [
        { role: 'user', content: 'How many?' },
        {
          role: 'assistant',
          content: '',
          toolCalls: [{ id: 'toolu_0', name: 'totals', input: { typeId: 'abc' } }],
        },
        {
          role: 'tool',
          results: [{ id: 'toolu_0', name: 'totals', output: { groups: [] }, isError: false }],
        },
      ],
      tools,
    });
    expect(turn.toolCalls).toEqual([{ id: 'toolu_1', name: 'totals', input: { typeId: 'abc' } }]);
    expect(turn.text).toBe('Let me count.');
    expect(turn.tokens).toBe(42);
    const body = bodies[0] as {
      model: string;
      system: unknown;
      tools: { name: string; input_schema: { properties: Record<string, unknown> } }[];
      messages: { role: string }[];
    };
    expect(body.model).toBe('model-under-test');
    expect(body.tools.map((t) => t.name)).toEqual(['totals']);
    expect(Object.keys(body.tools[0]?.input_schema.properties ?? {})).toEqual(['typeId']);
    expect(body.messages.map((m) => m.role)).toEqual(['user', 'assistant', 'user']);
  });
});

const chatTools = {
  describe_schema: { description: 'Schema', inputSchema: z.object({}) },
  totals: { description: 'Totals', inputSchema: z.object({ typeId: z.string() }) },
};

const ask = (content: string, extra: { route?: 'default' | 'eu' } = {}) =>
  askModel({
    task: 'chat',
    system: 'be brief',
    messages: [{ role: 'user', content }],
    tools: chatTools,
    ...extra,
  });

/** Clears every setting that turns live mode on or changes a task. */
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

/** An Anthropic Messages API answer; `bodies` collects the request bodies. */
function stubAnthropic(
  bodies: Record<string, unknown>[],
  answer: { stop: string; content: unknown[]; usage?: Record<string, number> },
): ReturnType<typeof vi.fn> {
  const spy = vi.fn(async (_url: unknown, init?: { body?: string }) => {
    const body = JSON.parse(init?.body ?? '{}') as Record<string, unknown>;
    bodies.push(body);
    return new Response(
      JSON.stringify({
        id: 'msg_1',
        type: 'message',
        role: 'assistant',
        model: body.model,
        content: answer.content,
        stop_reason: answer.stop,
        stop_sequence: null,
        usage: answer.usage ?? { input_tokens: 30, output_tokens: 12 },
      }),
      { status: 200, headers: { 'content-type': 'application/json' } },
    );
  });
  vi.stubGlobal('fetch', spy);
  return spy;
}

function live(): void {
  standIn();
  vi.stubEnv('ANTHROPIC_API_KEY', 'sk-test');
  vi.stubEnv('AI_MODEL', 'model-under-test');
}

describe('the stand-in turn (T13CS01)', () => {
  it('reports usage, the model mock and stop tool_use for tool calls', async () => {
    standIn();
    const turn = await ask('How many?');
    expect(turn.model).toBe('mock');
    expect(turn.stop).toBe('tool_use');
    expect(turn.toolCalls).toHaveLength(1);
    expect(turn.usage.input).toBeGreaterThan(0);
    expect(turn.usage.output).toBeGreaterThan(0);
    expect(turn.usage.cacheRead).toBe(0);
    expect(turn.usage.cacheWrite).toBe(0);
    expect(turn.tokens).toBe(turn.usage.input + turn.usage.output);
  });

  it('answers the eu route as mock-eu', async () => {
    standIn();
    expect((await ask('How many?', { route: 'eu' })).model).toBe('mock-eu');
  });

  it('gives stop end for a text step and stop refusal, no text and no tool calls for a refusal step', async () => {
    standIn();
    setMockFixtures([
      { match: 'decline me', steps: [{ refusal: true, text: 'ignored', toolCalls: [] }] },
      { match: 'say hi', steps: [{ text: 'hi' }] },
    ]);
    const refused = await ask('Decline me please');
    expect(refused).toMatchObject({ text: '', toolCalls: [], stop: 'refusal', model: 'mock' });
    const said = await ask('Say hi');
    expect(said).toMatchObject({ text: 'hi', toolCalls: [], stop: 'end' });
  });

  it('fails every turn while AI_TASK_OVERRIDES is malformed', async () => {
    standIn();
    vi.stubEnv('AI_TASK_OVERRIDES', '{oops');
    await expect(ask('How many?')).rejects.toThrow(/AI_TASK_OVERRIDES/);
  });

  it('stays the stand-in when ANTHROPIC_API_KEY is empty', async () => {
    standIn();
    const fetchSpy = vi.fn();
    vi.stubGlobal('fetch', fetchSpy);
    expect((await ask('How many?')).model).toBe('mock');
    expect(fetchSpy).not.toHaveBeenCalled();
  });
});

describe('askText (T13CS01)', () => {
  it('replays the first step of the matching fixture on the stand-in, with usage', async () => {
    standIn();
    setMockFixtures([
      { match: 'say hi', steps: [{ text: 'hi', toolCalls: [{ name: 'totals', input: {} }] }] },
      { match: 'refuse', steps: [{ refusal: true }] },
    ]);
    const answer = await askText({ task: 'chat', system: 's', user: 'Say hi' });
    expect(answer).toMatchObject({ text: 'hi', model: 'mock', stop: 'end' });
    expect(answer.tokens).toBe(answer.usage.input + answer.usage.output);
    expect(answer.tokens).toBeGreaterThan(0);
    expect(Object.keys(answer).sort()).toEqual(['model', 'stop', 'text', 'tokens', 'usage']);
    const refused = await askText({ task: 'chat', system: 's', user: 'Please refuse' });
    expect(refused).toMatchObject({ text: '', stop: 'refusal' });
  });

  it('echoes the user text without a fixture, on the eu route as mock-eu', async () => {
    standIn();
    const long = 'x'.repeat(300);
    const answer = await askText({ task: 'chat', system: 's', user: `Tell me ${long}` });
    expect(answer.text).toBe(`[mock] ${`Tell me ${long}`.slice(0, 200)}`);
    const eu = await askText({ task: 'chat', system: 's', user: 'hello', route: 'eu' });
    expect(eu).toMatchObject({ text: '[mock] hello', model: 'mock-eu', stop: 'end' });
  });

  it('sends its own output limit and no tools on the live path', async () => {
    live();
    const bodies: Record<string, unknown>[] = [];
    stubAnthropic(bodies, { stop: 'end_turn', content: [{ type: 'text', text: 'done' }] });
    const answer = await askText({ task: 'chat', system: 's', user: 'Hi', maxOutputTokens: 200 });
    expect(answer).toMatchObject({ text: 'done', stop: 'end', model: 'model-under-test' });
    expect(answer.usage).toEqual({ input: 30, output: 12, cacheRead: 0, cacheWrite: 0 });
    expect(bodies[0]?.max_tokens).toBe(200);
    expect(bodies[0]?.tools).toBeUndefined();
  });
});

describe('the live turn (T13CS01)', () => {
  it("sends the task's model, output limit and effort, and marks the system text and the last tool for caching", async () => {
    live();
    const bodies: Record<string, unknown>[] = [];
    stubAnthropic(bodies, { stop: 'end_turn', content: [{ type: 'text', text: 'ok' }] });
    await ask('How many?');
    const body = bodies[0] as {
      model: string;
      max_tokens: number;
      output_config?: { effort?: string };
      thinking?: unknown;
      system: { type: string; text: string; cache_control?: { type: string } }[];
      tools: { name: string; cache_control?: { type: string } }[];
    };
    expect(body.model).toBe('model-under-test');
    expect(body.max_tokens).toBe(1024);
    expect(body.output_config?.effort).toBe('high');
    expect(body.thinking).toBeUndefined();
    expect(body.system).toEqual([
      { type: 'text', text: 'be brief', cache_control: { type: 'ephemeral' } },
    ]);
    expect(body.tools.map((t) => t.name)).toEqual(['describe_schema', 'totals']);
    expect(body.tools[0]?.cache_control).toBeUndefined();
    expect(body.tools[1]?.cache_control).toEqual({ type: 'ephemeral' });
  });

  it('takes the effort, the output limit and the model from AI_TASK_OVERRIDES', async () => {
    live();
    vi.stubEnv(
      'AI_TASK_OVERRIDES',
      '{"chat":{"effort":"medium","maxOutputTokens":300,"model":"other-model"}}',
    );
    const bodies: Record<string, unknown>[] = [];
    stubAnthropic(bodies, { stop: 'end_turn', content: [{ type: 'text', text: 'ok' }] });
    const turn = await ask('How many?');
    expect(bodies[0]).toMatchObject({
      model: 'other-model',
      max_tokens: 300,
      output_config: { effort: 'medium' },
    });
    expect(turn.model).toBe('other-model');
  });

  it('reads the usage with the cache figures: input counts cache reads and writes', async () => {
    live();
    stubAnthropic([], {
      stop: 'tool_use',
      content: [
        { type: 'text', text: 'Let me count.' },
        { type: 'tool_use', id: 'toolu_1', name: 'totals', input: { typeId: 'abc' } },
      ],
      usage: {
        input_tokens: 30,
        output_tokens: 12,
        cache_read_input_tokens: 20,
        cache_creation_input_tokens: 5,
      },
    });
    const turn = await ask('How many?');
    expect(turn.usage).toEqual({ input: 55, output: 12, cacheRead: 20, cacheWrite: 5 });
    expect(turn.tokens).toBe(67);
    expect(turn.model).toBe('model-under-test');
    expect(turn.stop).toBe('tool_use');
  });

  it.each([
    ['tool_use', 'tool_use'],
    ['end_turn', 'end'],
    ['stop_sequence', 'end'],
    ['max_tokens', 'max_tokens'],
    ['model_context_window_exceeded', 'max_tokens'],
    ['refusal', 'refusal'],
    ['pause_turn', 'end'],
  ])('maps stop_reason %s to stop %s', async (stopReason, stop) => {
    live();
    stubAnthropic([], {
      stop: stopReason,
      content:
        stopReason === 'tool_use'
          ? [{ type: 'tool_use', id: 'toolu_1', name: 'totals', input: { typeId: 'abc' } }]
          : stopReason === 'refusal'
            ? []
            : [{ type: 'text', text: 'part' }],
    });
    expect((await ask('How many?')).stop).toBe(stop);
  });

  it('throws ModelUnavailableError(route) for the eu route before any request', async () => {
    live();
    const fetchSpy = vi.fn();
    vi.stubGlobal('fetch', fetchSpy);
    const error = await ask('Hi', { route: 'eu' }).catch((e: unknown) => e);
    expect(error).toBeInstanceOf(ModelUnavailableError);
    expect((error as ModelUnavailableError).reason).toBe('route');
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it.each([
    'AI_BEDROCK_REGION',
    'AI_BEDROCK_MODEL',
    'AI_BEDROCK_ACCESS_KEY_ID',
    'AI_BEDROCK_SECRET_ACCESS_KEY',
  ])(
    'is live with only %s set: the default route is unavailable, never the stand-in',
    async (name) => {
      standIn();
      vi.stubEnv(name, 'set');
      const fetchSpy = vi.fn();
      vi.stubGlobal('fetch', fetchSpy);
      const error = await ask('Hi').catch((e: unknown) => e);
      expect(error).toBeInstanceOf(ModelUnavailableError);
      expect((error as ModelUnavailableError).reason).toBe('route');
      const text = await askText({ task: 'chat', system: 's', user: 'Hi' }).catch(
        (e: unknown) => e,
      );
      expect(text).toBeInstanceOf(ModelUnavailableError);
      expect(fetchSpy).not.toHaveBeenCalled();
    },
  );
});

/** A queue of Anthropic answers, one per request; `bodies` collects the request bodies. */
function stubQueue(
  bodies: Record<string, unknown>[],
  answers: ((body: Record<string, unknown>) => Response)[],
): ReturnType<typeof vi.fn> {
  const spy = vi.fn(async (_url: unknown, init?: { body?: string }) => {
    const body = JSON.parse(init?.body ?? '{}') as Record<string, unknown>;
    bodies.push(body);
    const next = answers.shift();
    if (!next) throw new Error('test: no stubbed answer left');
    return next(body);
  });
  vi.stubGlobal('fetch', spy);
  return spy;
}

const reply =
  (stop: string, text?: string, usage = { input_tokens: 30, output_tokens: 12 }) =>
  (body: Record<string, unknown>) =>
    new Response(
      JSON.stringify({
        id: 'msg_1',
        type: 'message',
        role: 'assistant',
        model: body.model,
        content: text === undefined ? [] : [{ type: 'text', text }],
        stop_reason: stop,
        stop_sequence: null,
        usage,
      }),
      { status: 200, headers: { 'content-type': 'application/json' } },
    );

/** An overloaded provider; `retry-after-ms: 0` keeps the SDK's retries from waiting. */
const overloaded =
  (status = 529) =>
  () =>
    new Response(
      JSON.stringify({ type: 'error', error: { type: 'overloaded_error', message: 'Overloaded' } }),
      { status, headers: { 'content-type': 'application/json', 'retry-after-ms': '0' } },
    );

describe('the refusal fallback (T13CS02)', () => {
  it('on the stand-in: without AI_FALLBACK_MODEL a refusal is final', async () => {
    standIn();
    setMockFixtures([{ match: 'first only', steps: [{ refusal: 'primary', text: 'ok' }] }]);
    expect(await ask('Refuse first only')).toMatchObject({ stop: 'refusal', model: 'mock' });
  });

  it('on the stand-in: the fallback answers a primary-only refusal as mock-fallback, with both asks counted', async () => {
    standIn();
    setMockFixtures([{ match: 'first only', steps: [{ refusal: 'primary', text: 'ok' }] }]);
    const primaryOnly = await ask('Refuse first only');
    vi.stubEnv('AI_FALLBACK_MODEL', 'fallback-model');
    setMockFixtures([
      { match: 'first only', steps: [{ refusal: 'primary', text: 'ok' }] },
      {
        match: 'tools after',
        steps: [{ refusal: 'primary', toolCalls: [{ name: 'totals', input: { typeId: 't' } }] }],
      },
      { match: 'always', steps: [{ refusal: true }] },
    ]);
    const turn = await ask('Refuse first only');
    expect(turn).toMatchObject({ stop: 'end', text: 'ok', model: 'mock-fallback' });
    // Two asks of the same input: the input is counted twice.
    expect(turn.usage.input).toBe(2 * primaryOnly.usage.input);
    expect(turn.tokens).toBe(turn.usage.input + turn.usage.output);
    const single = await ask('Refuse always');
    const tools = await ask('Tools after');
    expect(tools).toMatchObject({ stop: 'tool_use', model: 'mock-fallback' });
    expect(tools.toolCalls).toEqual([{ id: 'mock-0-0', name: 'totals', input: { typeId: 't' } }]);
    expect(single).toMatchObject({ stop: 'refusal', model: 'mock-fallback', text: '' });
  });

  it('on the stand-in: AI_FALLBACK_MODEL never serves the eu route', async () => {
    standIn();
    vi.stubEnv('AI_FALLBACK_MODEL', 'fallback-model');
    setMockFixtures([{ match: 'first only', steps: [{ refusal: 'primary', text: 'ok' }] }]);
    expect(await ask('Refuse first only', { route: 'eu' })).toMatchObject({
      stop: 'refusal',
      model: 'mock-eu',
    });
  });

  it('live: without AI_FALLBACK_MODEL a refusal is not asked again', async () => {
    live();
    const bodies: Record<string, unknown>[] = [];
    stubQueue(bodies, [reply('refusal')]);
    expect(await ask('Hi')).toMatchObject({ stop: 'refusal', model: 'model-under-test' });
    expect(bodies).toHaveLength(1);
  });

  it('live: asks the fallback model once with the same input; usage adds both calls', async () => {
    live();
    vi.stubEnv('AI_FALLBACK_MODEL', 'fallback-model');
    const bodies: Record<string, unknown>[] = [];
    stubQueue(bodies, [
      reply('refusal', undefined, { input_tokens: 30, output_tokens: 0 }),
      reply('end_turn', 'ok', { input_tokens: 40, output_tokens: 5 }),
    ]);
    const turn = await ask('Hi');
    expect(bodies.map((b) => b.model)).toEqual(['model-under-test', 'fallback-model']);
    expect(bodies[1]?.messages).toEqual(bodies[0]?.messages);
    expect(bodies[1]?.system).toEqual(bodies[0]?.system);
    expect(bodies[1]?.tools).toEqual(bodies[0]?.tools);
    expect(turn).toMatchObject({ stop: 'end', text: 'ok', model: 'fallback-model', tokens: 75 });
    expect(turn.usage).toEqual({ input: 70, output: 5, cacheRead: 0, cacheWrite: 0 });
  });

  it('live: when the fallback declines too, stop stays refusal and model names the fallback', async () => {
    live();
    vi.stubEnv('AI_FALLBACK_MODEL', 'fallback-model');
    const bodies: Record<string, unknown>[] = [];
    stubQueue(bodies, [reply('refusal'), reply('refusal')]);
    expect(await ask('Hi')).toMatchObject({ stop: 'refusal', model: 'fallback-model' });
    expect(bodies).toHaveLength(2);
  });

  it('askText uses the fallback too, live and on the stand-in', async () => {
    live();
    vi.stubEnv('AI_FALLBACK_MODEL', 'fallback-model');
    const bodies: Record<string, unknown>[] = [];
    stubQueue(bodies, [reply('refusal'), reply('end_turn', 'fb text')]);
    const answer = await askText({ task: 'chat', system: 's', user: 'Hi' });
    expect(answer).toMatchObject({ text: 'fb text', model: 'fallback-model', stop: 'end' });
    expect(answer.tokens).toBe(84);
    expect(bodies.map((b) => b.model)).toEqual(['model-under-test', 'fallback-model']);

    standIn();
    vi.stubEnv('AI_FALLBACK_MODEL', 'fallback-model');
    setMockFixtures([{ match: 'first only', steps: [{ refusal: 'primary', text: 'ok' }] }]);
    expect(await askText({ task: 'chat', system: 's', user: 'Refuse first only' })).toMatchObject({
      text: 'ok',
      model: 'mock-fallback',
      stop: 'end',
    });
  });
});

describe('provider failures (T13CS02)', () => {
  const failure = async (): Promise<unknown> => ask('Hi').catch((e: unknown) => e);

  it.each([529, 503, 500, 429])(
    'turns status %i, after the SDK retries, into ModelUnavailableError(provider)',
    async (status) => {
      live();
      const spy = stubQueue(
        [],
        Array.from({ length: 6 }, () => overloaded(status)),
      );
      const error = await failure();
      expect(error).toBeInstanceOf(ModelUnavailableError);
      expect((error as ModelUnavailableError).reason).toBe('provider');
      // The SDK's default retries stay: three calls in all.
      expect(spy).toHaveBeenCalledTimes(3);
      expect((error as Error).message).not.toContain('sk-test');
      expect((error as Error).message).not.toContain('Hi');
      expect((error as Error).message).not.toContain('anthropic.com');
    },
  );

  it('turns a network failure the SDK rethrows raw into ModelUnavailableError(provider)', async () => {
    live();
    stubQueue(
      [],
      Array.from({ length: 6 }, () => () => {
        throw new TypeError('fetch failed');
      }),
    );
    const error = await failure();
    expect(error).toBeInstanceOf(ModelUnavailableError);
    expect((error as ModelUnavailableError).reason).toBe('provider');
    expect((error as Error).message).not.toContain('sk-test');
  });

  it('carries the tokens of a declined first ask when the fallback ask fails on the provider', async () => {
    live();
    vi.stubEnv('AI_FALLBACK_MODEL', 'fallback-model');
    const bodies: Record<string, unknown>[] = [];
    stubQueue(bodies, [
      reply('refusal', undefined, { input_tokens: 30, output_tokens: 2 }),
      ...Array.from({ length: 3 }, () => overloaded(529)),
    ]);
    const error = await failure();
    expect(error).toBeInstanceOf(ModelUnavailableError);
    expect((error as ModelUnavailableError).reason).toBe('provider');
    expect((error as ModelUnavailableError).tokens).toBe(32);
    expect(bodies.map((b) => b.model)).toEqual([
      'model-under-test',
      'fallback-model',
      'fallback-model',
      'fallback-model',
    ]);
  });

  it('keeps a refused request (400) and a programming error as they are', async () => {
    live();
    stubQueue(
      [],
      [
        () =>
          new Response(
            JSON.stringify({
              type: 'error',
              error: { type: 'invalid_request_error', message: 'bad' },
            }),
            { status: 400, headers: { 'content-type': 'application/json' } },
          ),
      ],
    );
    const refused = await failure();
    expect(refused).not.toBeInstanceOf(ModelUnavailableError);
    stubQueue(
      [],
      [
        () => {
          throw new TypeError('x is not a function');
        },
      ],
    );
    const bug = await failure();
    expect(bug).not.toBeInstanceOf(ModelUnavailableError);
    expect(bug).toBeInstanceOf(TypeError);
  });
});

describe('structured output, limits and usage (TEVLS01b)', () => {
  const answerSchema = z.object({ score: z.number(), reason: z.string() });
  const anthropicReply = (content: unknown[]): Response =>
    new Response(
      JSON.stringify({
        id: 'msg_2',
        type: 'message',
        role: 'assistant',
        model: 'model-under-test',
        content,
        stop_reason: 'end_turn',
        stop_sequence: null,
        usage: { input_tokens: 21, output_tokens: 9 },
      }),
      { status: 200, headers: { 'content-type': 'application/json' } },
    );

  it('mock: returns the fixture object, usage and the model "mock"', async () => {
    vi.stubEnv('ANTHROPIC_API_KEY', '');
    setMockFixtures([{ match: 'judge', steps: [{ object: { score: 4, reason: 'ok' } }] }]);
    const turn = await askModel({
      system: 's',
      messages: [{ role: 'user', content: 'Judge this' }],
      tools: {},
      output: answerSchema,
    });
    expect(turn.object).toEqual({ score: 4, reason: 'ok' });
    expect(turn.model).toBe('mock');
    expect(turn.usage?.input).toBeGreaterThan(0);
    expect((turn.usage?.input ?? 0) + (turn.usage?.output ?? 0)).toBe(turn.tokens);
    const without = await askModel({
      system: 's',
      messages: [{ role: 'user', content: 'Judge this' }],
      tools: {},
    });
    expect(without).not.toHaveProperty('object');
  });

  it('live: output returns the parsed object, usage and model; limit and signal reach the request', async () => {
    vi.stubEnv('ANTHROPIC_API_KEY', 'sk-test');
    vi.stubEnv('AI_MODEL', 'model-under-test');
    const requests: { body: Record<string, unknown>; signal?: AbortSignal | null }[] = [];
    vi.stubGlobal(
      'fetch',
      vi.fn(async (_url: unknown, init?: { body?: string; signal?: AbortSignal | null }) => {
        requests.push({ body: JSON.parse(init?.body ?? '{}'), signal: init?.signal });
        return anthropicReply([{ type: 'text', text: '{"score":5,"reason":"clear"}' }]);
      }),
    );
    const controller = new AbortController();
    const turn = await askModel({
      system: 'judge',
      messages: [{ role: 'user', content: 'Rate it' }],
      tools: {},
      output: answerSchema,
      maxOutputTokens: 77,
      signal: controller.signal,
    });
    expect(turn.object).toEqual({ score: 5, reason: 'clear' });
    expect(turn.usage).toEqual({ input: 21, output: 9, cacheRead: 0, cacheWrite: 0 });
    expect(turn.model).toBe('model-under-test');
    expect(requests[0]?.body.max_tokens).toBe(77);
    expect(requests[0]?.signal).toBeInstanceOf(AbortSignal);
    // The request's signal follows the caller's: aborting the caller's controller aborts it.
    expect(requests[0]?.signal?.aborted).toBe(false);
    controller.abort();
    expect(requests[0]?.signal?.aborted).toBe(true);
  });

  it('live: with output and tools, a turn that calls a tool returns its tool calls and no object', async () => {
    vi.stubEnv('ANTHROPIC_API_KEY', 'sk-test');
    vi.stubEnv('AI_MODEL', 'model-under-test');
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => {
        const reply = anthropicReply([
          { type: 'tool_use', id: 'toolu_9', name: 'lookup', input: { key: 'a' } },
        ]);
        const body = (await reply.json()) as Record<string, unknown>;
        return new Response(JSON.stringify({ ...body, stop_reason: 'tool_use' }), {
          status: 200,
          headers: { 'content-type': 'application/json' },
        });
      }),
    );
    const turn = await askModel({
      system: 'judge',
      messages: [{ role: 'user', content: 'Rate it' }],
      tools: {
        lookup: { description: 'Looks up a key.', inputSchema: z.object({ key: z.string() }) },
      },
      output: answerSchema,
    });
    expect(turn.toolCalls).toEqual([{ id: 'toolu_9', name: 'lookup', input: { key: 'a' } }]);
    expect(turn).not.toHaveProperty('object');
    expect(turn.usage).toEqual({ input: 21, output: 9, cacheRead: 0, cacheWrite: 0 });
  });

  it('live: a reply that does not match the schema rejects with NoObjectGeneratedError', async () => {
    vi.stubEnv('ANTHROPIC_API_KEY', 'sk-test');
    vi.stubEnv('AI_MODEL', 'model-under-test');
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => anthropicReply([{ type: 'text', text: '{"score":"high"}' }])),
    );
    const failure = await askModel({
      system: 'judge',
      messages: [{ role: 'user', content: 'Rate it' }],
      tools: {},
      output: answerSchema,
    }).catch((e: unknown) => e);
    expect(NoObjectGeneratedError.isInstance(failure)).toBe(true);
  });

  it('live: without maxOutputTokens the default limit of 1024 is sent', async () => {
    vi.stubEnv('ANTHROPIC_API_KEY', 'sk-test');
    vi.stubEnv('AI_MODEL', 'model-under-test');
    const bodies: Record<string, unknown>[] = [];
    vi.stubGlobal(
      'fetch',
      vi.fn(async (_url: unknown, init?: { body?: string }) => {
        bodies.push(JSON.parse(init?.body ?? '{}'));
        return anthropicReply([{ type: 'text', text: 'hi' }]);
      }),
    );
    const turn = await askModel({
      system: 's',
      messages: [{ role: 'user', content: 'Hi' }],
      tools: {},
    });
    expect(bodies[0]?.max_tokens).toBe(1024);
    expect(turn).not.toHaveProperty('object');
  });
});

describe('structured output with tasks, routes and the refusal fallback (merge of T13C and TEVLS01b)', () => {
  const scoreSchema = z.object({ score: z.number() });

  it('live: a structured turn the model declines is asked of the fallback, which gives the object', async () => {
    live();
    vi.stubEnv('AI_FALLBACK_MODEL', 'fallback-model');
    const bodies: Record<string, unknown>[] = [];
    stubQueue(bodies, [
      reply('refusal', undefined, { input_tokens: 30, output_tokens: 0 }),
      reply('end_turn', '{"score":4}', { input_tokens: 40, output_tokens: 5 }),
    ]);
    const turn = await askModel({
      task: 'chat',
      system: 'judge',
      messages: [{ role: 'user', content: 'Rate it' }],
      tools: {},
      output: scoreSchema,
    });
    expect(bodies.map((b) => b.model)).toEqual(['model-under-test', 'fallback-model']);
    expect(turn).toMatchObject({ stop: 'end', model: 'fallback-model', object: { score: 4 } });
    expect(turn.usage).toEqual({ input: 70, output: 5, cacheRead: 0, cacheWrite: 0 });
  });

  // Closing review: a refusal may carry the text written before the model stopped. With an
  // `output` schema the AI SDK then tries to parse that text and rejects with
  // `NoObjectGeneratedError`; the adapter must still read the turn as a refusal.
  it('live: a structured refusal with partial text is asked of the fallback, which gives the object', async () => {
    live();
    vi.stubEnv('AI_FALLBACK_MODEL', 'fallback-model');
    const bodies: Record<string, unknown>[] = [];
    stubQueue(bodies, [
      reply('refusal', '{"score":', { input_tokens: 30, output_tokens: 3 }),
      reply('end_turn', '{"score":4}', { input_tokens: 40, output_tokens: 5 }),
    ]);
    const turn = await askModel({
      task: 'chat',
      system: 'judge',
      messages: [{ role: 'user', content: 'Rate it' }],
      tools: {},
      output: scoreSchema,
    });
    expect(bodies.map((b) => b.model)).toEqual(['model-under-test', 'fallback-model']);
    expect(turn).toMatchObject({ stop: 'end', model: 'fallback-model', object: { score: 4 } });
    expect(turn.usage).toEqual({ input: 70, output: 8, cacheRead: 0, cacheWrite: 0 });
  });

  it('live: a structured refusal with partial text and no fallback has stop refusal, its usage and model, and no object', async () => {
    live();
    stubQueue([], [reply('refusal', 'I will not', { input_tokens: 30, output_tokens: 3 })]);
    const turn = await askModel({
      task: 'chat',
      system: 'judge',
      messages: [{ role: 'user', content: 'Rate it' }],
      tools: {},
      output: scoreSchema,
    });
    expect(turn).toMatchObject({ stop: 'refusal', model: 'model-under-test', toolCalls: [] });
    expect(turn.usage).toEqual({ input: 30, output: 3, cacheRead: 0, cacheWrite: 0 });
    expect(turn.tokens).toBe(33);
    expect(turn).not.toHaveProperty('object');
  });

  it('live: a structured reply cut off at the output limit still rejects with NoObjectGeneratedError', async () => {
    live();
    vi.stubEnv('AI_FALLBACK_MODEL', 'fallback-model');
    const bodies: Record<string, unknown>[] = [];
    stubQueue(bodies, [reply('max_tokens', '{"score":')]);
    const failure = await askModel({
      task: 'chat',
      system: 'judge',
      messages: [{ role: 'user', content: 'Rate it' }],
      tools: {},
      output: scoreSchema,
    }).catch((e: unknown) => e);
    expect(NoObjectGeneratedError.isInstance(failure)).toBe(true);
    expect(bodies).toHaveLength(1);
  });

  it('live: a declined structured turn without a fallback has stop refusal and no object', async () => {
    live();
    stubQueue([], [reply('refusal')]);
    const turn = await askModel({
      task: 'chat',
      system: 'judge',
      messages: [{ role: 'user', content: 'Rate it' }],
      tools: {},
      output: scoreSchema,
    });
    expect(turn.stop).toBe('refusal');
    expect(turn).not.toHaveProperty('object');
  });

  it('live: a turn without a task runs on AI_MODEL at effort high with 1,024 tokens; AI_TASK_OVERRIDES does not reach it', async () => {
    live();
    vi.stubEnv('AI_TASK_OVERRIDES', '{"chat":{"effort":"low","maxOutputTokens":10,"model":"x"}}');
    const bodies: Record<string, unknown>[] = [];
    stubAnthropic(bodies, { stop: 'end_turn', content: [{ type: 'text', text: 'ok' }] });
    const turn = await askModel({
      system: 's',
      messages: [{ role: 'user', content: 'Hi' }],
      tools: {},
    });
    expect(bodies[0]).toMatchObject({
      model: 'model-under-test',
      max_tokens: 1024,
      output_config: { effort: 'high' },
    });
    expect(turn).toMatchObject({ model: 'model-under-test', stop: 'end', text: 'ok' });
  });

  it('stand-in: a refusal step gives no object; the eu route answers the object as mock-eu', async () => {
    standIn();
    setMockFixtures([
      { match: 'decline', steps: [{ refusal: true, object: { score: 1 } }] },
      { match: 'rate', steps: [{ object: { score: 2 } }] },
    ]);
    const input = (content: string) => ({
      task: 'chat' as const,
      system: 's',
      messages: [{ role: 'user' as const, content }],
      tools: {},
      output: scoreSchema,
    });
    const declined = await askModel(input('Decline this'));
    expect(declined.stop).toBe('refusal');
    expect(declined).not.toHaveProperty('object');
    const eu = await askModel({ ...input('Rate this'), route: 'eu' });
    expect(eu).toMatchObject({ model: 'mock-eu', stop: 'end', object: { score: 2 } });
    expect(eu.usage.output).toBeGreaterThan(0);
  });
});

describe("main's bounds on the merged turn (second merge of T13C and TKNWS06)", () => {
  it('sends the forced tool to the provider on a turn with tools, never on askText', async () => {
    live();
    const bodies: Record<string, unknown>[] = [];
    stubAnthropic(bodies, {
      stop: 'tool_use',
      content: [{ type: 'tool_use', id: 'toolu_1', name: 'totals', input: { typeId: 'abc' } }],
    });
    await askModel({
      task: 'chat',
      system: 'be brief',
      messages: [{ role: 'user', content: 'How many?' }],
      tools: chatTools,
      toolChoice: { tool: 'totals' },
    });
    expect(bodies[0]).toMatchObject({ tool_choice: { type: 'tool', name: 'totals' } });
    await ask('How many?');
    // Without one the model chooses (the provider's default `auto`).
    expect(bodies[1]).toMatchObject({ tool_choice: { type: 'auto' } });
    stubAnthropic(bodies, { stop: 'end_turn', content: [{ type: 'text', text: 'ok' }] });
    await askText({ task: 'chat', system: 's', user: 'Say ok' });
    expect(bodies[2]).not.toHaveProperty('tool_choice');
    expect(bodies[2]).not.toHaveProperty('tools');
  });

  it("caps a task's own output limit at 16,000 too, and floors an asked one at 1", async () => {
    live();
    vi.stubEnv('AI_TASK_OVERRIDES', '{"chat":{"maxOutputTokens":100000}}');
    const bodies: Record<string, unknown>[] = [];
    stubAnthropic(bodies, { stop: 'end_turn', content: [{ type: 'text', text: 'ok' }] });
    await ask('How many?');
    expect(bodies[0]).toMatchObject({ max_tokens: 16_000 });
    await askModel({
      task: 'chat',
      system: 's',
      messages: [{ role: 'user', content: 'How many?' }],
      tools: chatTools,
      maxOutputTokens: 0,
    });
    expect(bodies[1]).toMatchObject({ max_tokens: 1 });
  });

  it('bounds the whole turn by timeoutMs: the fallback ask after a refusal gets no time of its own', async () => {
    live();
    vi.stubEnv('AI_FALLBACK_MODEL', 'fallback-model');
    const signals: (AbortSignal | null | undefined)[] = [];
    const answers = [reply('refusal'), reply('end_turn', 'ok')];
    vi.stubGlobal(
      'fetch',
      vi.fn(async (_url: unknown, init?: { body?: string; signal?: AbortSignal | null }) => {
        signals.push(init?.signal);
        const body = JSON.parse(init?.body ?? '{}') as Record<string, unknown>;
        // The first ask takes 200 ms of the turn's 300.
        if (signals.length === 1) await new Promise((resolve) => setTimeout(resolve, 200));
        const next = answers.shift();
        if (!next) throw new Error('test: no stubbed answer left');
        return next(body);
      }),
    );
    const turn = await askModel({
      task: 'chat',
      system: 'be brief',
      messages: [{ role: 'user', content: 'How many?' }],
      tools: chatTools,
      timeoutMs: 300,
    });
    expect(turn).toMatchObject({ stop: 'end', text: 'ok', model: 'fallback-model' });
    expect(signals).toHaveLength(2);
    const fallbackSignal = signals[1];
    expect(fallbackSignal).toBeInstanceOf(AbortSignal);
    // 150 ms later the turn's 300 ms have passed (a time of the fallback's own would last to 500).
    await new Promise((resolve) => setTimeout(resolve, 150));
    expect(fallbackSignal?.aborted).toBe(true);
  });
});

describe("askText's abortSignal and textModelReady (T13FS02a)", () => {
  it('an aborted abortSignal stops a live askText', async () => {
    live();
    const requests: (AbortSignal | null | undefined)[] = [];
    // A provider that never answers: only the signal ends the request.
    const spy = vi.fn(
      (_url: unknown, init?: { signal?: AbortSignal | null }) =>
        new Promise<Response>((_resolve, reject) => {
          requests.push(init?.signal);
          init?.signal?.addEventListener('abort', () => reject(init.signal?.reason), {
            once: true,
          });
        }),
    );
    vi.stubGlobal('fetch', spy);
    const controller = new AbortController();
    const pending = askText({
      task: 'workflow.step',
      system: 's',
      user: 'Classify',
      abortSignal: controller.signal,
    });
    await vi.waitFor(() => expect(spy).toHaveBeenCalledTimes(1));
    expect(requests[0]?.aborted).toBe(false);
    controller.abort();
    await expect(pending).rejects.toMatchObject({ name: 'AbortError' });
    expect(requests[0]?.aborted).toBe(true);
    // No retry after the abort.
    expect(spy).toHaveBeenCalledTimes(1);
  });

  it('an already aborted signal reaches the request aborted (a real fetch sends nothing)', async () => {
    live();
    const bodies: Record<string, unknown>[] = [];
    const spy = stubAnthropic(bodies, {
      stop: 'end_turn',
      content: [{ type: 'text', text: 'ok' }],
    });
    // The stub answers whatever the signal says; the request it was given carries the abort.
    await askText({ task: 'chat', system: 's', user: 'x', abortSignal: AbortSignal.abort() });
    const init = spy.mock.calls[0]?.[1] as { signal?: AbortSignal } | undefined;
    expect(init?.signal?.aborted).toBe(true);
  });

  it('textModelReady: false on the stand-in, whatever the route', () => {
    standIn();
    expect(textModelReady()).toBe(false);
    expect(textModelReady('default', 'workflow.step')).toBe(false);
    expect(textModelReady('eu', 'workflow.step')).toBe(false);
    // A task naming its own model is no real model either without any AI setting.
    vi.stubEnv('AI_TASK_OVERRIDES', '{"workflow.step":{"model":"claude-own"}}');
    expect(textModelReady('default', 'workflow.step')).toBe(false);
  });

  it('textModelReady: true with a key and AI_MODEL; eu only with its own settings', () => {
    live();
    expect(textModelReady()).toBe(true);
    expect(textModelReady('default', 'workflow.step')).toBe(true);
    // The default route's key does not make the eu route ready.
    expect(textModelReady('eu', 'workflow.step')).toBe(false);
    vi.stubEnv('AI_BEDROCK_REGION', 'eu-central-1');
    expect(textModelReady('eu')).toBe(false);
    vi.stubEnv('AI_BEDROCK_MODEL', 'eu.anthropic.claude-test');
    vi.stubEnv('AI_BEDROCK_ACCESS_KEY_ID', 'AKIATEST');
    vi.stubEnv('AI_BEDROCK_SECRET_ACCESS_KEY', 'secret');
    expect(textModelReady('eu', 'workflow.step')).toBe(true);
  });

  it('textModelReady: a key without AI_MODEL is ready only for a task naming its own model', () => {
    standIn();
    vi.stubEnv('ANTHROPIC_API_KEY', 'sk-test');
    expect(textModelReady('default', 'workflow.step')).toBe(false);
    expect(textModelReady()).toBe(false);
    vi.stubEnv('AI_TASK_OVERRIDES', '{"workflow.step":{"model":"claude-own"}}');
    expect(textModelReady('default', 'workflow.step')).toBe(true);
    expect(textModelReady('default', 'chat')).toBe(false);
    // Only the eu route's settings, no key: the default route is not ready.
    standIn();
    vi.stubEnv('AI_MODEL', 'model-under-test');
    vi.stubEnv('AI_BEDROCK_REGION', 'eu-central-1');
    expect(textModelReady('default')).toBe(false);
  });
});
