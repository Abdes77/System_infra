// The request the check's two schemas make (TIMPU2S03, Q40.433): on both routes they reach the
// provider as structured output (`output_config.format`), with no tool and no forced tool. No
// network: fetch is stubbed. Run this with a new model id before setting it: an id the AI SDK does
// not know as able to do structured output gets a forced `json` tool instead, which the provider's
// current models refuse.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { z } from 'zod';
import { type AiRoute, askModel, setMockFixtures } from '../../../src/adapters/model.ts';
import { openingSchema, pieceSchema } from '../../../src/intake/documents/answer.ts';

const DEFAULT_MODEL = 'claude-opus-5-5';
const EU_MODEL = 'eu.anthropic.claude-opus-5-5';

const ANSWERS = {
  opening: { schema: openingSchema, object: { tables: [], layout: 'none', turn: 0 } },
  piece: { schema: pieceSchema, object: { tables: [] } },
} as const;

interface Body {
  output_config?: { effort?: string; format?: { type: string; schema: unknown } };
  tool_choice?: unknown;
  tools?: { name: string }[];
}

beforeEach(() => {
  setMockFixtures([]);
  vi.stubEnv('AI_TASK_OVERRIDES', '');
  vi.stubEnv('AI_FALLBACK_MODEL', '');
  vi.stubEnv('AI_BEDROCK_FALLBACK_MODEL', '');
  vi.stubEnv('ANTHROPIC_API_KEY', 'sk-test');
  vi.stubEnv('AI_MODEL', DEFAULT_MODEL);
  vi.stubEnv('AI_BEDROCK_REGION', 'eu-central-1');
  vi.stubEnv('AI_BEDROCK_MODEL', EU_MODEL);
  vi.stubEnv('AI_BEDROCK_ACCESS_KEY_ID', 'AKIDTESTEU');
  vi.stubEnv('AI_BEDROCK_SECRET_ACCESS_KEY', 'secret-test');
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

/** Stubs `fetch` with one answer and returns the requests it sees. */
function stubFetch(object: unknown, forcedTool: boolean): { url: string; body: Body }[] {
  const seen: { url: string; body: Body }[] = [];
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: unknown, init?: { body?: unknown }) => {
      seen.push({ url: String(url), body: JSON.parse(String(init?.body)) as Body });
      return new Response(
        JSON.stringify({
          id: 'msg_1',
          type: 'message',
          role: 'assistant',
          model: 'answering-model',
          content: forcedTool
            ? [{ type: 'tool_use', id: 'toolu_1', name: 'json', input: object }]
            : [{ type: 'text', text: JSON.stringify(object) }],
          stop_reason: forcedTool ? 'tool_use' : 'end_turn',
          stop_sequence: null,
          usage: { input_tokens: 30, output_tokens: 12 },
        }),
        { status: 200, headers: { 'content-type': 'application/json' } },
      );
    }),
  );
  return seen;
}

async function send(
  name: keyof typeof ANSWERS,
  route: AiRoute,
  forcedTool = false,
): Promise<{ url: string; body: Body; object: unknown }> {
  const { schema, object } = ANSWERS[name];
  const seen = stubFetch(object, forcedTool);
  const turn = await askModel({
    task: 'intake.extract',
    system: 'system text',
    messages: [{ role: 'user', content: 'lines' }],
    tools: {},
    output: schema as z.ZodType,
    maxRetries: 0,
    route,
  });
  expect(seen).toHaveLength(1);
  const [request] = seen as [{ url: string; body: Body }];
  return { ...request, object: turn.object };
}

/** Every object and keyword of a JSON schema. */
function walk(node: unknown, visit: (object: Record<string, unknown>) => void): void {
  if (Array.isArray(node)) for (const part of node) walk(part, visit);
  else if (node && typeof node === 'object') {
    visit(node as Record<string, unknown>);
    for (const part of Object.values(node)) walk(part, visit);
  }
}

const REFUSED = ['minLength', 'maxLength', 'pattern', 'minimum', 'maximum', 'minItems', 'maxItems'];

function expectStructured(body: Body): void {
  expect(body.output_config?.format?.type).toBe('json_schema');
  expect(body.output_config?.effort).toBe('high');
  expect(body).not.toHaveProperty('tool_choice');
  expect(body).not.toHaveProperty('tools');
  let objects = 0;
  walk(body.output_config?.format?.schema, (node) => {
    for (const keyword of REFUSED) expect(node).not.toHaveProperty(keyword);
    if (node.type !== 'object') return;
    objects += 1;
    expect(node.additionalProperties).toBe(false);
    expect(node.required).toEqual(Object.keys(node.properties as object));
  });
  expect(objects).toBeGreaterThan(0);
}

describe('the request body', () => {
  for (const name of ['opening', 'piece'] as const) {
    for (const route of ['default', 'eu'] as const) {
      const id = route === 'eu' ? EU_MODEL : DEFAULT_MODEL;
      it(`body: the ${name} schema is structured output on the ${route} route (${id})`, async () => {
        const sent = await send(name, route);
        expectStructured(sent.body);
        expect(decodeURIComponent(sent.url)).toContain(
          route === 'eu' ? `bedrock-runtime.eu-central-1.amazonaws.com/model/${id}/` : 'anthropic',
        );
        expect(sent.object).toEqual(ANSWERS[name].object);
      });
    }
  }

  for (const id of [
    'eu.anthropic.claude-opus-5-6',
    'eu.anthropic.claude-sonnet-5-6',
    'eu.anthropic.claude-unknown-9',
  ]) {
    it(`body: ${id} gets a forced json tool and no format, so it must not be set`, async () => {
      vi.stubEnv('AI_BEDROCK_MODEL', id);
      for (const name of ['opening', 'piece'] as const) {
        const { body } = await send(name, 'eu', true);
        expect(body.output_config?.format).toBeUndefined();
        expect(body.tool_choice).toMatchObject({ type: 'any' });
        expect(body.tools?.map((tool) => tool.name)).toEqual(['json']);
      }
    });
  }
});
