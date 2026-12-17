// The model adapter (step S096; extended in place by T13CS01): the scripted mock without a key, and
// the real path against a stand-in for the Anthropic HTTP API (no network): the request it sends
// (model, output limit, effort, prompt caching) and the turn it reads back (usage, model, stop).
import { afterEach, describe, expect, it, vi } from 'vitest';
import { z } from 'zod';
import {
  askModel,
  askText,
  ModelUnavailableError,
  setMockFixtures,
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
    'AI_TASK_OVERRIDES',
    'AI_BEDROCK_REGION',
    'AI_BEDROCK_MODEL',
    'AI_BEDROCK_ACCESS_KEY_ID',
    'AI_BEDROCK_SECRET_ACCESS_KEY',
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
