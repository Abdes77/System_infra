// A turn without pictures is, byte for byte, the turn of before the pictures (TIMPU3S01, Q40.450):
// the request body on both routes as the string that goes out, and the whole answer of the stand-in,
// against `fixtures/model-unchanged.json`, recorded from the code before that step. No network:
// fetch is stubbed. This file imports nothing the step added, so it runs on the older code too.
//
// `RECORD_MODEL_FIXTURE=1` writes the fixture instead of comparing with it: only from code whose
// requests are known to be right, for a change of the request that is meant.
import { readFileSync, writeFileSync } from 'node:fs';
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { z } from 'zod';
import { z as zod } from 'zod';
import {
  type AiRoute,
  type AskModelInput,
  askModel,
  askText,
  setMockFixtures,
} from '../../src/adapters/model.ts';
import { pieceSchema } from '../../src/intake/documents/answer.ts';
import { buildExtractRequest } from '../../src/intake/documents/request.ts';

const FIXTURE = new URL('./fixtures/model-unchanged.json', import.meta.url);
const RECORD = process.env.RECORD_MODEL_FIXTURE === '1';

/**
 * `ai.test.ts` reads every file of `fixtures` as a conversation of the stand-in: these two make the
 * recording one that no question matches.
 */
const NO_CONVERSATION = { match: 'model-unchanged.json is no conversation', steps: [] };

interface Recorded {
  /** By route and case: the body of the request, as sent. */
  bodies: Record<string, string>;
  /** By route and case: the stand-in's answer. */
  turns: Record<string, unknown>;
}
const recorded: Recorded = RECORD
  ? { bodies: {}, turns: {} }
  : (JSON.parse(readFileSync(FIXTURE, 'utf8')) as Recorded);

const tools = {
  describe_schema: { description: 'The record types', inputSchema: zod.object({}) },
  totals: {
    description: 'Totals of a record type',
    inputSchema: zod.object({ typeId: zod.string(), limit: zod.number().optional() }),
  },
};

const extract = buildExtractRequest({
  piece: { id: 'l2-3', page: 1, kind: 'lines', from: 2, to: 3 },
  lines: [
    { line: 1, page: 1, role: 'heading', text: 'Dish Price' },
    { line: 2, page: 1, role: 'text', text: 'Soup 4.50' },
    { line: 3, page: 1, role: 'text', text: 'Crème brûlée <b>6,00 €</b>' },
  ],
  tables: [{ id: 't1', name: 'Menu', columns: ['Dish', 'Price'] }],
});

const input = (extra: Partial<AskModelInput>): AskModelInput => ({
  task: 'chat',
  system: 'Be brief.',
  messages: [{ role: 'user', content: 'How many deals?' }],
  tools,
  ...extra,
});

type Ask = (route: AiRoute) => Promise<unknown>;
const model =
  (extra: Partial<AskModelInput>): Ask =>
  (route) =>
    askModel(input({ ...extra, route }));

const CASES: Record<string, Ask> = {
  'one user message': model({}),
  'user, assistant with tool calls, tool results, user': model({
    messages: [
      { role: 'user', content: 'How many deals?' },
      {
        role: 'assistant',
        content: 'Let me count.',
        toolCalls: [
          { id: 'toolu_1', name: 'totals', input: { typeId: 'deals' } },
          { id: 'toolu_2', name: 'describe_schema', input: {} },
        ],
      },
      {
        role: 'tool',
        results: [
          { id: 'toolu_1', name: 'totals', output: { groups: [{ n: 3 }] }, isError: false },
          { id: 'toolu_2', name: 'describe_schema', output: { error: 'busy' }, isError: true },
        ],
      },
      { role: 'user', content: 'And how many contacts?' },
    ],
  }),
  'a structured output of a real extract request': model({
    task: 'intake.extract',
    system: extract.system,
    messages: [{ role: 'user', content: extract.user }],
    tools: {},
    output: pieceSchema as z.ZodType,
  }),
  'a forced tool': model({ toolChoice: { tool: 'totals' }, maxOutputTokens: 300 }),
  askText: (route) =>
    askText({ task: 'workflow.step', system: 'Translate.', user: 'Good morning', route }),
  'empty content': model({ messages: [{ role: 'user', content: '' }] }),
  'characters outside ASCII': model({
    system: 'Réponds brièvement.',
    messages: [{ role: 'user', content: 'Größe “5 €”\n你好 \u{1F600} \u0000\u2028 e\u0301' }],
  }),
};

beforeEach(() => {
  setMockFixtures([]);
  for (const name of [
    'AI_TASK_OVERRIDES',
    'AI_FALLBACK_MODEL',
    'AI_BEDROCK_FALLBACK_MODEL',
    'ANTHROPIC_API_KEY',
    'AI_MODEL',
    'AI_BEDROCK_REGION',
    'AI_BEDROCK_MODEL',
    'AI_BEDROCK_ACCESS_KEY_ID',
    'AI_BEDROCK_SECRET_ACCESS_KEY',
  ]) {
    vi.stubEnv(name, '');
  }
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  setMockFixtures([]);
});

afterAll(() => {
  if (!RECORD) return;
  writeFileSync(FIXTURE, `${JSON.stringify({ ...NO_CONVERSATION, ...recorded }, null, 2)}\n`);
});

/** Turns both live routes on and stubs `fetch`; returns the bodies as they go out. */
function live(): unknown[] {
  vi.stubEnv('ANTHROPIC_API_KEY', 'sk-test');
  vi.stubEnv('AI_MODEL', 'claude-opus-5-5');
  vi.stubEnv('AI_BEDROCK_REGION', 'eu-central-1');
  vi.stubEnv('AI_BEDROCK_MODEL', 'eu.anthropic.claude-opus-5-5');
  vi.stubEnv('AI_BEDROCK_ACCESS_KEY_ID', 'AKIDTESTEU');
  vi.stubEnv('AI_BEDROCK_SECRET_ACCESS_KEY', 'secret-test');
  const bodies: unknown[] = [];
  vi.stubGlobal(
    'fetch',
    vi.fn(async (_url: unknown, init?: { body?: unknown }) => {
      bodies.push(init?.body);
      return new Response(
        JSON.stringify({
          id: 'msg_1',
          type: 'message',
          role: 'assistant',
          model: 'answering-model',
          content: [{ type: 'text', text: '{"tables":[]}' }],
          stop_reason: 'end_turn',
          stop_sequence: null,
          usage: { input_tokens: 30, output_tokens: 12 },
        }),
        { status: 200, headers: { 'content-type': 'application/json' } },
      );
    }),
  );
  return bodies;
}

async function bodyOf(ask: Ask, route: AiRoute): Promise<string> {
  const bodies = live();
  // A forced tool that is not called rejects after the request: the body is what counts here.
  await ask(route).catch(() => undefined);
  expect(bodies).toHaveLength(1);
  expect(typeof bodies[0]).toBe('string');
  return bodies[0] as string;
}

for (const route of ['default', 'eu'] as const) {
  describe(`the ${route} route`, () => {
    for (const [name, ask] of Object.entries(CASES)) {
      const key = `${route}: ${name}`;

      it(`unchanged: the request body, ${key}`, async () => {
        const body = await bodyOf(ask, route);
        if (RECORD) recorded.bodies[key] = body;
        expect(recorded.bodies[key]).toBeTypeOf('string');
        expect(body).toBe(recorded.bodies[key]);
      });

      it(`unchanged: the stand-in's answer, ${key}`, async () => {
        setMockFixtures([
          { match: 'contacts', steps: [{ toolCalls: [{ name: 'totals', input: { n: 1 } }] }] },
          { match: 'Soup', steps: [{ object: { tables: [] } }] },
          { match: 'Größe', steps: [{ text: 'Größe: 5 €' }] },
        ]);
        const request = vi.fn();
        vi.stubGlobal('fetch', request);
        const turn = await ask(route);
        expect(request).not.toHaveBeenCalled();
        if (RECORD) recorded.turns[key] = turn;
        expect(recorded.turns[key]).toBeTypeOf('object');
        expect(turn).toStrictEqual(recorded.turns[key]);
      });
    }

    it(`unchanged: an empty list of files is the same request, ${route}`, async () => {
      // The new form, written out here: the older code does not know it and sends the text.
      const message: { role: 'user'; content: string; files?: readonly never[] } = {
        role: 'user',
        content: 'How many deals?',
        files: [],
      };
      const body = await bodyOf(model({ messages: [message] }), route);
      expect(body).toBe(recorded.bodies[`${route}: one user message`]);
    });
  });
}
