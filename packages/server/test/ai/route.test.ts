// The EU route (T13CS08, design part 13, 2.18): `route: 'eu'` of askModel and askText is the same
// generateText call with the AI SDK's Bedrock provider. A data-location rule, so every case plants
// the AWS_* variables the provider would otherwise read and proves they change nothing: the
// endpoint, the region and the signature come from AI_BEDROCK_* alone. No network: fetch is
// stubbed.
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { z } from 'zod';
import {
  type AiRoute,
  askModel,
  askText,
  ModelUnavailableError,
  setMockFixtures,
} from '../../src/adapters/model.ts';
import { routeOf } from '../../src/ai/route.ts';

// This file shares its worker: it starts and ends with fresh modules (vitest.config.ts).
vi.hoisted(() => vi.resetModules());
afterAll(() => {
  vi.resetModules();
});

const tools = {
  describe_schema: { description: 'Schema', inputSchema: z.object({}) },
  totals: { description: 'Totals', inputSchema: z.object({ typeId: z.string() }) },
};
const ask = (content: string, route?: AiRoute) =>
  askModel({
    task: 'chat',
    system: 'system text',
    messages: [{ role: 'user', content }],
    tools,
    ...(route ? { route } : {}),
  });

const ENDPOINT = 'https://bedrock-runtime.eu-central-1.amazonaws.com';
const MODEL = 'eu.anthropic.claude-opus-5-5';
const FALLBACK = 'eu.anthropic.claude-fallback';

/** Every AI setting off: the stand-in answers. */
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

/** The variables the Bedrock provider reads when it is not told otherwise, all wrong. */
function plantAws(): void {
  vi.stubEnv('AWS_REGION', 'us-east-1');
  vi.stubEnv('AWS_ACCESS_KEY_ID', 'AKIDWRONGDEFAULT');
  vi.stubEnv('AWS_SECRET_ACCESS_KEY', 'wrong');
  vi.stubEnv('AWS_SESSION_TOKEN', 'session-wrong');
  vi.stubEnv('AWS_BEARER_TOKEN_BEDROCK', 'bearer-wrong');
  vi.stubEnv('AWS_ENDPOINT_URL', 'https://endpoint-wrong.example');
  vi.stubEnv('AWS_ENDPOINT_URL_BEDROCK_RUNTIME', 'https://runtime-wrong.example');
}

/** The default route and the eu route configured, with the AWS_* variables planted. */
function configure(over: Record<string, string> = {}): void {
  standIn();
  plantAws();
  const values: Record<string, string> = {
    ANTHROPIC_API_KEY: 'sk-test',
    AI_MODEL: 'model-under-test',
    AI_BEDROCK_REGION: 'eu-central-1',
    AI_BEDROCK_MODEL: MODEL,
    AI_BEDROCK_ACCESS_KEY_ID: 'AKIDTESTEU',
    AI_BEDROCK_SECRET_ACCESS_KEY: 'secret-test',
    ...over,
  };
  for (const [name, value] of Object.entries(values)) vi.stubEnv(name, value);
}

interface Seen {
  url: string;
  headers: Record<string, string>;
  body: Record<string, unknown>;
}

/** A queue of answers, one per request; returns the requests seen. */
function stubFetch(answers: ((seen: Seen) => Response)[]): Seen[] {
  const seen: Seen[] = [];
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: unknown, init?: { body?: unknown; headers?: HeadersInit }) => {
      const request: Seen = {
        url: String(url),
        headers: Object.fromEntries(new Headers(init?.headers ?? {}).entries()),
        body: init?.body ? (JSON.parse(String(init.body)) as Record<string, unknown>) : {},
      };
      seen.push(request);
      const next = answers.shift();
      if (!next) throw new Error('test: no stubbed answer left');
      return next(request);
    }),
  );
  return seen;
}

/** A Messages API answer as Bedrock returns it (the model id comes from the URL). */
const reply =
  (stop: string, text?: string, usage = { input_tokens: 30, output_tokens: 12 }) =>
  (seen: Seen) =>
    new Response(
      JSON.stringify({
        id: 'msg_eu',
        type: 'message',
        role: 'assistant',
        model: decodeURIComponent(seen.url.split('/model/')[1]?.split('/')[0] ?? ''),
        content: text === undefined ? [] : [{ type: 'text', text }],
        stop_reason: stop,
        stop_sequence: null,
        usage,
      }),
      { status: 200, headers: { 'content-type': 'application/json' } },
    );

const failing = (status: number) => () =>
  new Response(JSON.stringify({ message: `status ${status}` }), {
    status,
    headers: { 'content-type': 'application/json', 'retry-after-ms': '0' },
  });

const refusedRoute = async (call: () => Promise<unknown>) => {
  const error = await call().catch((e: unknown) => e);
  expect(error).toBeInstanceOf(ModelUnavailableError);
  expect((error as ModelUnavailableError).reason).toBe('route');
};

beforeEach(() => standIn());
afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
  setMockFixtures([]);
});

describe('routeOf', () => {
  it('gives eu with ai.route_eu and default otherwise', () => {
    expect(routeOf(['ai.chat', 'ai.route_eu'])).toBe('eu');
    expect(routeOf(['ai.route_eu'])).toBe('eu');
    expect(routeOf(['ai.chat'])).toBe('default');
    expect(routeOf([])).toBe('default');
  });
});

describe('the stand-in on the eu route', () => {
  it('answers eu as mock-eu and the default route as mock', async () => {
    expect((await ask('Hi', 'eu')).model).toBe('mock-eu');
    expect((await ask('Hi')).model).toBe('mock');
    expect((await askText({ task: 'chat', system: 's', user: 'Hi', route: 'eu' })).model).toBe(
      'mock-eu',
    );
  });

  it('asks the eu fallback as mock-eu-fallback only with AI_BEDROCK_FALLBACK_MODEL, never with AI_FALLBACK_MODEL', async () => {
    setMockFixtures([{ match: 'first only', steps: [{ refusal: 'primary', text: 'ok' }] }]);
    vi.stubEnv('AI_FALLBACK_MODEL', 'fallback-model');
    expect(await ask('Refuse first only', 'eu')).toMatchObject({
      stop: 'refusal',
      model: 'mock-eu',
    });
    vi.stubEnv('AI_FALLBACK_MODEL', '');
    vi.stubEnv('AI_BEDROCK_FALLBACK_MODEL', FALLBACK);
    // Alone it does not turn live mode on: still the stand-in, no request.
    const fetchSpy = vi.fn();
    vi.stubGlobal('fetch', fetchSpy);
    const turn = await ask('Refuse first only', 'eu');
    expect(turn).toMatchObject({ stop: 'end', text: 'ok', model: 'mock-eu-fallback' });
    // The default route's refusal is not asked of the eu fallback.
    expect(await ask('Refuse first only')).toMatchObject({ stop: 'refusal', model: 'mock' });
    expect(fetchSpy).not.toHaveBeenCalled();
  });
});

describe('the eu route is refused before any request', () => {
  it.each([
    'AI_BEDROCK_REGION',
    'AI_BEDROCK_MODEL',
    'AI_BEDROCK_ACCESS_KEY_ID',
    'AI_BEDROCK_SECRET_ACCESS_KEY',
  ])('without %s, and never served by the default route', async (missing) => {
    configure({ [missing]: '' });
    const seen = stubFetch([]);
    await refusedRoute(() => ask('Hi', 'eu'));
    await refusedRoute(() => askText({ task: 'chat', system: 's', user: 'Hi', route: 'eu' }));
    expect(seen).toHaveLength(0);
  });

  it.each([
    ['us-east-1', 'a region outside the EU'],
    ['ap-northeast-1', 'an Asian region'],
    ['eu-central-1.evil.example/x', 'a region that is not a plain region name'],
  ])('with AI_BEDROCK_REGION %s (%s)', async (region) => {
    configure({ AI_BEDROCK_REGION: region });
    const seen = stubFetch([]);
    await refusedRoute(() => ask('Hi', 'eu'));
    expect(seen).toHaveLength(0);
  });

  it.each([
    'global.anthropic.claude-opus-5-5',
    'us.anthropic.claude-opus-5-5',
    'apac.anthropic.claude-opus-5-5',
  ])('with AI_BEDROCK_MODEL %s, a profile that processes outside the EU', async (model) => {
    configure({ AI_BEDROCK_MODEL: model });
    const seen = stubFetch([]);
    await refusedRoute(() => ask('Hi', 'eu'));
    expect(seen).toHaveLength(0);
  });

  it.each([
    'arn:aws:bedrock:eu-central-1:123456789012:inference-profile/global.anthropic.claude-opus-5-5',
    'arn:aws:bedrock:eu-central-1:123456789012:inference-profile/us.anthropic.claude-opus-5-5',
    'arn:aws:bedrock:us-east-1:123456789012:inference-profile/eu.anthropic.claude-opus-5-5',
    'arn:aws:bedrock:us-east-1::foundation-model/anthropic.claude-opus-5-5',
  ])('with AI_BEDROCK_MODEL as the ARN %s, outside the EU', async (model) => {
    configure({ AI_BEDROCK_MODEL: model });
    const seen = stubFetch([]);
    await refusedRoute(() => ask('Hi', 'eu'));
    expect(seen).toHaveLength(0);
  });

  it('when @ai-sdk/amazon-bedrock is not installed', async () => {
    vi.resetModules();
    vi.doMock('@ai-sdk/amazon-bedrock/anthropic', () => {
      throw new Error('Cannot find package @ai-sdk/amazon-bedrock');
    });
    try {
      const fresh = await import('../../src/adapters/model.ts');
      configure();
      const seen = stubFetch([]);
      const error = await fresh
        .askModel({
          task: 'chat',
          system: 's',
          messages: [{ role: 'user', content: 'Hi' }],
          tools,
          route: 'eu',
        })
        .catch((e: unknown) => e);
      expect(error).toBeInstanceOf(fresh.ModelUnavailableError);
      expect((error as ModelUnavailableError).reason).toBe('route');
      expect((error as Error).message).toMatch(/not installed/);
      expect(seen).toHaveLength(0);
    } finally {
      vi.doUnmock('@ai-sdk/amazon-bedrock/anthropic');
      vi.resetModules();
    }
  });
});

describe('the live eu route', () => {
  it('sends the turn to Bedrock in the EU region, SigV4-signed with AI_BEDROCK_* only, with effort, output limit and caching', async () => {
    configure();
    const seen = stubFetch([reply('end_turn', 'eu ok')]);
    const turn = await ask('Hi', 'eu');
    expect(seen).toHaveLength(1);
    const [request] = seen as [Seen];
    expect(request.url).toBe(`${ENDPOINT}/model/${MODEL}/invoke`);
    const auth = request.headers.authorization ?? '';
    expect(auth).toMatch(/^AWS4-HMAC-SHA256 /);
    expect(auth).toContain('Credential=AKIDTESTEU/');
    expect(auth).toContain('/eu-central-1/bedrock/aws4_request');
    expect(request.headers['x-amz-security-token']).toBeUndefined();
    expect(JSON.stringify(request.headers)).not.toMatch(/wrong|bearer/i);
    expect(request.body).toMatchObject({ max_tokens: 1024, output_config: { effort: 'high' } });
    expect(JSON.stringify(request.body.system)).toContain('cache_control');
    const sentTools = request.body.tools as { name: string; cache_control?: unknown }[];
    expect(sentTools.map((t) => t.name)).toEqual(['describe_schema', 'totals']);
    expect(sentTools.at(-1)?.cache_control).toEqual({ type: 'ephemeral' });
    expect(turn).toMatchObject({ text: 'eu ok', stop: 'end', model: MODEL });
    expect(turn.usage).toEqual({ input: 30, output: 12, cacheRead: 0, cacheWrite: 0 });
    expect(turn.tokens).toBe(42);
  });

  it('answers askText on Bedrock without tools, with its own output limit', async () => {
    configure();
    const seen = stubFetch([reply('end_turn', 'text ok')]);
    const answer = await askText({
      task: 'chat',
      system: 's',
      user: 'Hi',
      route: 'eu',
      maxOutputTokens: 64,
    });
    expect(seen[0]?.url).toBe(`${ENDPOINT}/model/${MODEL}/invoke`);
    expect(seen[0]?.body.tools).toBeUndefined();
    expect(seen[0]?.body.max_tokens).toBe(64);
    expect(answer).toMatchObject({ text: 'text ok', stop: 'end', model: MODEL });
  });

  it('accepts a plain model id in another EU region', async () => {
    configure({ AI_BEDROCK_REGION: 'eu-west-3', AI_BEDROCK_MODEL: 'anthropic.claude-opus-5-5' });
    const seen = stubFetch([reply('end_turn', 'paris')]);
    expect((await ask('Hi', 'eu')).text).toBe('paris');
    expect(seen[0]?.url).toBe(
      'https://bedrock-runtime.eu-west-3.amazonaws.com/model/anthropic.claude-opus-5-5/invoke',
    );
    expect(seen[0]?.headers.authorization).toContain('/eu-west-3/bedrock/');
  });

  it('accepts the ARN of an EU inference profile in an EU region', async () => {
    const arn =
      'arn:aws:bedrock:eu-central-1:123456789012:inference-profile/eu.anthropic.claude-opus-5-5';
    configure({ AI_BEDROCK_MODEL: arn });
    const seen = stubFetch([reply('end_turn', 'arn ok')]);
    expect((await ask('Hi', 'eu')).text).toBe('arn ok');
    expect(seen[0]?.url).toBe(`${ENDPOINT}/model/${encodeURIComponent(arn)}/invoke`);
  });

  it('reads the refusal and does not ask again with only AI_FALLBACK_MODEL (it belongs to the default route)', async () => {
    configure({ AI_FALLBACK_MODEL: 'fallback-model' });
    const seen = stubFetch([reply('refusal')]);
    expect(await ask('Hi', 'eu')).toMatchObject({ stop: 'refusal', model: MODEL, text: '' });
    expect(seen).toHaveLength(1);
  });

  it('asks AI_BEDROCK_FALLBACK_MODEL on Bedrock after a refusal; usage adds both asks', async () => {
    configure({ AI_FALLBACK_MODEL: 'fallback-model', AI_BEDROCK_FALLBACK_MODEL: FALLBACK });
    const seen = stubFetch([reply('refusal'), reply('end_turn', 'fb')]);
    const turn = await ask('Hi', 'eu');
    expect(seen.map((s) => s.url)).toEqual([
      `${ENDPOINT}/model/${MODEL}/invoke`,
      `${ENDPOINT}/model/${FALLBACK}/invoke`,
    ]);
    expect(seen[1]?.body.messages).toEqual(seen[0]?.body.messages);
    expect(turn).toMatchObject({ text: 'fb', stop: 'end', model: FALLBACK });
    expect(turn.usage.input).toBe(60);
    expect(turn.tokens).toBe(84);
  });

  // T13CS09: a fallback that is set is checked before the first ask, not only after a refusal.
  it.each([
    'us.anthropic.claude-fallback',
    'global.anthropic.claude-fallback',
    'arn:aws:bedrock:us-east-1:123456789012:inference-profile/eu.anthropic.claude-fallback',
  ])('refuses a fallback %s outside the EU before any request', async (fallback) => {
    configure({ AI_BEDROCK_FALLBACK_MODEL: fallback });
    const seen = stubFetch([reply('end_turn', 'never sent')]);
    const error = await ask('Hi', 'eu').catch((e: unknown) => e);
    expect(error).toBeInstanceOf(ModelUnavailableError);
    expect((error as ModelUnavailableError).reason).toBe('route');
    expect((error as Error).message).toContain('AI_BEDROCK_FALLBACK_MODEL');
    expect((error as ModelUnavailableError).tokens).toBe(0);
    expect(seen).toHaveLength(0);
    await refusedRoute(() => askText({ task: 'chat', system: 's', user: 'Hi', route: 'eu' }));
    expect(seen).toHaveLength(0);
  });

  it('carries the usage of a declined first ask, split, when the eu fallback ask fails', async () => {
    configure({ AI_BEDROCK_FALLBACK_MODEL: FALLBACK });
    const seen = stubFetch([
      reply('refusal', undefined, { input_tokens: 30, output_tokens: 2 }),
      ...Array.from({ length: 3 }, () => failing(429)),
    ]);
    const error = await ask('Hi', 'eu').catch((e: unknown) => e);
    expect(error).toBeInstanceOf(ModelUnavailableError);
    expect((error as ModelUnavailableError).reason).toBe('provider');
    expect((error as ModelUnavailableError).usage).toEqual({
      input: 30,
      output: 2,
      cacheRead: 0,
      cacheWrite: 0,
    });
    expect((error as ModelUnavailableError).tokens).toBe(32);
    expect(seen.every((s) => s.url.startsWith(`${ENDPOINT}/`))).toBe(true);
    expect(seen[1]?.url).toBe(`${ENDPOINT}/model/${FALLBACK}/invoke`);
  });

  it('serves eu in a Bedrock-only deployment, whose default route is not configured', async () => {
    configure({ ANTHROPIC_API_KEY: '', AI_MODEL: '' });
    let seen = stubFetch([reply('end_turn', 'eu only')]);
    expect((await ask('Hi', 'eu')).text).toBe('eu only');
    expect(seen).toHaveLength(1);
    seen = stubFetch([]);
    await refusedRoute(() => ask('Hi'));
    expect(seen).toHaveLength(0);
  });

  it('keeps the default route on Anthropic when both are configured', async () => {
    configure();
    const seen = stubFetch([reply('end_turn', 'default')]);
    await ask('Hi');
    expect(seen[0]?.url).toBe('https://api.anthropic.com/v1/messages');
    expect(seen[0]?.headers.authorization).toBeUndefined();
  });
});

describe('provider failures on the eu route', () => {
  it.each([429, 500, 503])(
    'turns status %i after the retries into ModelUnavailableError(provider), all on Bedrock',
    async (status) => {
      configure();
      const seen = stubFetch(Array.from({ length: 6 }, () => failing(status)));
      const error = await ask('Hi', 'eu').catch((e: unknown) => e);
      expect(error).toBeInstanceOf(ModelUnavailableError);
      expect((error as ModelUnavailableError).reason).toBe('provider');
      expect(seen.length).toBeGreaterThan(1);
      expect(seen.every((s) => s.url.startsWith(`${ENDPOINT}/`))).toBe(true);
    },
  );

  it('turns a network failure into ModelUnavailableError(provider)', async () => {
    configure();
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => {
        throw new TypeError('fetch failed');
      }),
    );
    const error = await ask('Hi', 'eu').catch((e: unknown) => e);
    expect(error).toBeInstanceOf(ModelUnavailableError);
    expect((error as ModelUnavailableError).reason).toBe('provider');
  });

  it('keeps a refused request (400) as it is', async () => {
    configure();
    stubFetch([failing(400)]);
    const error = await ask('Hi', 'eu').catch((e: unknown) => e);
    expect(error).not.toBeInstanceOf(ModelUnavailableError);
    expect(error).toBeInstanceOf(Error);
  });
});

// Closing review of the merge of main (TEVLS01b): `@erp/ai-evals` binds askModel as its model port,
// so its turns name no task and may ask for a structured answer. On the eu route such a turn stays
// on Bedrock in the EU with AI_BEDROCK_* only, runs with the fixed untasked settings, and a refusal
// goes to AI_BEDROCK_FALLBACK_MODEL, never to the default route.
describe('a structured turn without a task on the eu route (merge of T13C and TEVLS01b)', () => {
  const scoreSchema = z.object({ score: z.number() });
  const judgeTurn = () =>
    askModel({
      system: 'judge',
      messages: [{ role: 'user', content: 'Rate it' }],
      tools: {},
      output: scoreSchema,
      route: 'eu',
    });

  it('sends it to Bedrock in the EU at effort high with 1,024 tokens and returns the object; AI_TASK_OVERRIDES does not reach it', async () => {
    configure({ AI_TASK_OVERRIDES: '{"chat":{"effort":"low","maxOutputTokens":10}}' });
    const seen = stubFetch([reply('end_turn', '{"score":3}')]);
    const turn = await judgeTurn();
    expect(seen.map((s) => s.url)).toEqual([`${ENDPOINT}/model/${MODEL}/invoke`]);
    expect(seen[0]?.headers.authorization).toContain('Credential=AKIDTESTEU/');
    expect(JSON.stringify(seen[0]?.headers)).not.toMatch(/wrong|bearer/i);
    expect(seen[0]?.body).toMatchObject({ max_tokens: 1024, output_config: { effort: 'high' } });
    expect(turn).toMatchObject({ stop: 'end', model: MODEL, object: { score: 3 } });
  });

  it('asks AI_BEDROCK_FALLBACK_MODEL on Bedrock after a refusal and returns its object', async () => {
    configure({ AI_FALLBACK_MODEL: 'fallback-model', AI_BEDROCK_FALLBACK_MODEL: FALLBACK });
    const seen = stubFetch([reply('refusal'), reply('end_turn', '{"score":5}')]);
    const turn = await judgeTurn();
    expect(seen.map((s) => s.url)).toEqual([
      `${ENDPOINT}/model/${MODEL}/invoke`,
      `${ENDPOINT}/model/${FALLBACK}/invoke`,
    ]);
    expect(turn).toMatchObject({ stop: 'end', model: FALLBACK, object: { score: 5 } });
  });

  it('reads a declined structured reply with partial text as a refusal and asks AI_BEDROCK_FALLBACK_MODEL', async () => {
    configure({ AI_FALLBACK_MODEL: 'fallback-model', AI_BEDROCK_FALLBACK_MODEL: FALLBACK });
    const seen = stubFetch([reply('refusal', 'I will not'), reply('end_turn', '{"score":2}')]);
    const turn = await judgeTurn();
    expect(seen.map((s) => s.url)).toEqual([
      `${ENDPOINT}/model/${MODEL}/invoke`,
      `${ENDPOINT}/model/${FALLBACK}/invoke`,
    ]);
    expect(turn).toMatchObject({ stop: 'end', model: FALLBACK, object: { score: 2 } });
    expect(turn.usage.input).toBe(60);
  });

  it('gives stop refusal and no object without AI_BEDROCK_FALLBACK_MODEL, asking only Bedrock once', async () => {
    configure({ AI_FALLBACK_MODEL: 'fallback-model' });
    const seen = stubFetch([reply('refusal')]);
    const turn = await judgeTurn();
    expect(seen).toHaveLength(1);
    expect(turn.stop).toBe('refusal');
    expect(turn).not.toHaveProperty('object');
  });

  it('is refused before any request when the eu route is not configured, never answered by the default route', async () => {
    configure({ AI_BEDROCK_MODEL: '' });
    const seen = stubFetch([]);
    await refusedRoute(judgeTurn);
    expect(seen).toHaveLength(0);
  });
});
