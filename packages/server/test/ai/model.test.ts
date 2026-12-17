// The model adapter (step S096): the scripted mock without a key, and the real path against a
// stand-in for the Anthropic HTTP API (no network): the request it sends and the turn it reads back.

import { NoObjectGeneratedError } from 'ai';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { z } from 'zod';
import { askModel, setMockFixtures } from '../../src/adapters/model.ts';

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
      system: 's',
      messages: [{ role: 'user', content: 'Ping?' }],
      tools,
    });
    expect(first.toolCalls).toEqual([{ id: 'mock-0-0', name: 'totals', input: { typeId: 'x' } }]);
    expect(first.tokens).toBeGreaterThan(0);
    const second = await askModel({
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
      askModel({ system: 's', messages: [{ role: 'user', content: 'Hi' }], tools }),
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
    expect(turn.usage).toEqual({ input: 21, output: 9 });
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
    expect(turn.usage).toEqual({ input: 21, output: 9 });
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
