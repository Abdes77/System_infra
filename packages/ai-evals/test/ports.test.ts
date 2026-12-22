// @vitest-environment node
// The ports and their stand-ins: the clock, the scripted model and bot, and the failure classes
// of the evaluation's own errors and of the AI SDK's errors (built with their constructors; no
// network, no model).
import { APICallError, LoadAPIKeyError, NoObjectGeneratedError, RetryError } from 'ai';
import { describe, expect, expectTypeOf, it } from 'vitest';
import { z } from 'zod';

import {
  type ConversationMessage,
  EvalAbortError,
  EvalConfigError,
  failureClass,
  failureMessage,
  fixedClock,
  JudgeError,
  type ModelPort,
  systemClock,
} from '../src/index.ts';
import { demoScenario, scriptedBot, scriptedModel } from '../src/testing/index.ts';

const input = { system: 'You are a customer.', messages: [], tools: {} };

const apiError = (statusCode: number) =>
  new APICallError({
    message: 'Overloaded',
    url: 'https://api.example.invalid/v1/messages',
    requestBodyValues: { prompt: 'SECRET PROMPT TEXT' },
    statusCode,
    responseBody: '{"error":"overloaded"}',
    isRetryable: true,
  });

describe('fixedClock', () => {
  it('starts at the given time and moves by the step on each read', () => {
    const clock = fixedClock('2026-11-03T09:30:00.000Z');
    expect(clock.now().toISOString()).toBe('2026-11-03T09:30:00.000Z');
    expect(clock.now().toISOString()).toBe('2026-11-03T09:30:01.000Z');
    const slow = fixedClock(new Date('2026-11-03T09:30:00.000Z'), 60_000);
    slow.now();
    expect(slow.now().toISOString()).toBe('2026-11-03T09:31:00.000Z');
  });

  it('moves on without waiting', () => {
    const clock = fixedClock('2026-11-03T09:30:00.000Z', 0);
    clock.advance(3 * 60 * 60 * 1000);
    expect(clock.now().toISOString()).toBe('2026-11-03T12:30:00.000Z');
    expect(clock.now().toISOString()).toBe('2026-11-03T12:30:00.000Z');
  });

  it('refuses an invalid start', () => {
    expect(() => fixedClock('not a time')).toThrow(RangeError);
  });

  it('the system clock reads the real time', () => {
    const before = Date.now();
    const now = systemClock.now().getTime();
    expect(now).toBeGreaterThanOrEqual(before);
    expect(now).toBeLessThanOrEqual(Date.now());
  });
});

describe('scriptedModel', () => {
  it('replays the turns in order, object included, and keeps the inputs', async () => {
    const schema = z.object({ messages: z.array(z.string()) });
    const model = scriptedModel([
      { text: 'Hello' },
      { object: { messages: ['Hi', 'Two'] }, tokens: 12, usage: { input: 10, output: 2 } },
      (seen, call) => ({ text: `call ${call}: ${seen.system}` }),
    ]);
    expect(model.label).toBe('scripted-model');
    expect(await model.turn(input)).toEqual({
      text: 'Hello',
      toolCalls: [],
      tokens: 0,
      model: 'scripted-model',
    });
    const structured = await model.turn({ ...input, output: schema, hints: { turn: 2 } });
    expect(structured.object).toEqual({ messages: ['Hi', 'Two'] });
    expect(structured.usage).toEqual({ input: 10, output: 2 });
    expect(structured.tokens).toBe(12);
    expect(schema.safeParse(structured.object).success).toBe(true);
    expect((await model.turn(input)).text).toBe('call 3: You are a customer.');
    expect(model.inputs).toHaveLength(3);
    expect(model.inputs[1]?.hints).toEqual({ turn: 2 });
  });

  it('throws a scripted error, and after the last turn', async () => {
    const model = scriptedModel([apiError(529)], 'stand-in-judge-1');
    await expect(model.turn(input)).rejects.toSatisfy(APICallError.isInstance);
    await expect(model.turn(input)).rejects.toThrow('stand-in-judge-1: no scripted turn left');
  });

  it('honours an aborted signal', async () => {
    const model = scriptedModel([{ text: 'never' }]);
    const signal = AbortSignal.abort(new EvalAbortError());
    await expect(model.turn({ ...input, signal })).rejects.toBeInstanceOf(EvalAbortError);
  });

  it('fits a function shaped like askModel, and askModel fits the port', () => {
    // The shapes of `AskModelInput` and `ModelTurn` of packages/server/src/adapters/model.ts.
    type AskModelInput = {
      system: string;
      messages: readonly (
        | { role: 'user'; content: string }
        | {
            role: 'assistant';
            content: string;
            toolCalls?: { id: string; name: string; input: unknown }[];
          }
        | {
            role: 'tool';
            results: { id: string; name: string; output: unknown; isError: boolean }[];
          }
      )[];
      tools: Readonly<Record<string, { description: string; inputSchema: z.ZodType }>>;
      output?: z.ZodType;
      maxOutputTokens?: number;
      hints?: Readonly<Record<string, unknown>>;
      signal?: AbortSignal;
    };
    type ModelTurn = {
      text: string;
      toolCalls: { id: string; name: string; input: unknown }[];
      tokens: number;
      object?: unknown;
      usage?: { input: number; output: number };
      model?: string;
    };
    const askModel = async (_: AskModelInput): Promise<ModelTurn> => ({
      text: '',
      toolCalls: [],
      tokens: 0,
    });
    const port: ModelPort = { label: 'askModel', turn: askModel };
    expect(port.label).toBe('askModel');
    expectTypeOf(askModel).toExtend<ModelPort['turn']>();
  });
});

describe('scriptedBot', () => {
  it('answers in order, copies the conversation, then sends nothing', async () => {
    const scenario = demoScenario();
    const bot = scriptedBot([
      'Hello, how can I help?',
      {
        text: 'Booked.',
        actions: [{ kind: 'book' }],
        facts: { name: 'Sam' },
        outcome: 'qualified',
      },
      () => ({ text: 'From a function', actions: [] }),
    ]);
    const conversation: ConversationMessage[] = [
      { from: 'customer', text: 'Hi', at: scenario.startAt },
    ];
    const now = new Date(scenario.startAt);
    expect(await bot.reply({ scenario, conversation, now })).toEqual({
      text: 'Hello, how can I help?',
      actions: [],
    });
    conversation.push({ from: 'bot', text: 'Hello', at: scenario.startAt });
    const second = await bot.reply({ scenario, conversation, now });
    expect(second).toMatchObject({ text: 'Booked.', facts: { name: 'Sam' }, outcome: 'qualified' });
    expect((await bot.reply({ scenario, conversation, now })).text).toBe('From a function');
    expect(await bot.reply({ scenario, conversation, now })).toEqual({ text: '', actions: [] });
    expect(bot.inputs).toHaveLength(4);
    expect(bot.inputs[0]?.conversation).toHaveLength(1);
    expect(bot.inputs[1]?.conversation).toHaveLength(2);
  });

  it('throws a scripted error', async () => {
    const bot = scriptedBot([new Error('bot down')]);
    await expect(
      bot.reply({ scenario: demoScenario(), conversation: [], now: new Date() }),
    ).rejects.toThrow('bot down');
  });
});

describe('failureClass', () => {
  it('config: the evaluation setup or a missing key', () => {
    expect(failureClass(new EvalConfigError('Unknown suite "x".'))).toBe('config');
    expect(failureClass(new LoadAPIKeyError({ message: 'API key is missing.' }))).toBe('config');
  });

  it('judge: no usable verdict', () => {
    expect(failureClass(new JudgeError('The answer did not match the schema.'))).toBe('judge');
    const noObject = new NoObjectGeneratedError({
      message: 'No object generated: response did not match schema.',
      text: '{"model":"output"}',
      response: { id: 'r1', timestamp: new Date(0), modelId: 'stand-in' },
      usage: {
        inputTokens: 1,
        outputTokens: 1,
        totalTokens: 2,
        inputTokenDetails: { noCacheTokens: 1, cacheReadTokens: 0, cacheWriteTokens: 0 },
        outputTokenDetails: { textTokens: 1, reasoningTokens: 0 },
      },
      finishReason: 'stop',
    });
    expect(failureClass(noObject)).toBe('judge');
  });

  it('serving: the API failed, after every retry or on the spot', () => {
    const last = apiError(529);
    expect(failureClass(last)).toBe('serving');
    const retry = new RetryError({
      message: 'Failed after 3 attempts. Last error: Overloaded',
      reason: 'maxRetriesExceeded',
      errors: [apiError(529), apiError(529), last],
    });
    expect(failureClass(retry)).toBe('serving');
  });

  it('timeout: the wall-clock ceiling', () => {
    expect(failureClass(new EvalAbortError())).toBe('timeout');
    expect(failureClass(new DOMException('The operation timed out.', 'TimeoutError'))).toBe(
      'timeout',
    );
  });

  it('harness: anything else', () => {
    expect(failureClass(new TypeError('x is undefined'))).toBe('harness');
    expect(failureClass('a string')).toBe('harness');
    expect(failureClass(undefined)).toBe('harness');
  });
});

describe('failureMessage', () => {
  it('never carries request content', () => {
    const message = failureMessage(apiError(529));
    expect(message).toBe('AI_APICallError (status 529): Overloaded');
    expect(message).not.toContain('SECRET PROMPT TEXT');
    expect(message).not.toContain('overloaded"');
  });

  it('keeps neither the request of a retried call nor the text of a failed structured answer', () => {
    const retry = new RetryError({
      message: 'Failed after 3 attempts. Last error: Overloaded',
      reason: 'maxRetriesExceeded',
      errors: [apiError(529), apiError(529), apiError(529)],
    });
    expect(failureMessage(retry)).not.toContain('SECRET PROMPT TEXT');
    expect(failureMessage(retry)).not.toContain('overloaded"');
    const noObject = new NoObjectGeneratedError({
      message: 'No object generated: could not parse the response.',
      text: 'THE MODEL WROTE THIS',
      response: { id: 'r1', timestamp: new Date(0), modelId: 'stand-in' },
      usage: {
        inputTokens: 1,
        outputTokens: 1,
        totalTokens: 2,
        inputTokenDetails: { noCacheTokens: 1, cacheReadTokens: 0, cacheWriteTokens: 0 },
        outputTokenDetails: { textTokens: 1, reasoningTokens: 0 },
      },
      finishReason: 'stop',
    });
    expect(failureMessage(noObject)).toBe(
      'AI_NoObjectGeneratedError: No object generated: could not parse the response.',
    );
  });

  it('keeps the message of the evaluation errors and names other errors', () => {
    expect(failureMessage(new JudgeError('No verdict.', true))).toBe('No verdict.');
    expect(failureMessage(new EvalConfigError('Missing model.'))).toBe('Missing model.');
    expect(failureMessage(new EvalAbortError())).toContain('time limit');
    expect(failureMessage(new TypeError('boom'))).toBe('TypeError: boom');
    expect(failureMessage(42)).toBe('Unknown error.');
  });
});
