// Every way `ai.ask` can end on the paths of track T13C (T13CS09), through the real procedure of a
// test app as a signed-in member: the refusal, the fallback, the eu route configured or not, and a
// provider that fails. Each case reads the answer or the error with its data, what the request
// counted, and where its model requests went. The eu route is a data-location rule: a tenant with
// `ai.route_eu` never reaches Anthropic's own API, and no AWS_* variable steers it. Live cases stub
// the global fetch and record every URL and header; stubbed 429 and 529 answers carry
// `retry-after-ms: 0`, so no test waits on the SDK's backoff.
import { format } from 'node:util';
import type { UsageItem } from '@erp/db';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  type AiRoute,
  type MockFixture,
  type ModelTurn,
  setMockFixtures,
  setModelTurnListenerForTests,
} from '../../src/adapters/model.ts';
import { envelopeOf } from '../../src/middleware/report.ts';
import { SYSTEM_PROMPT } from '../../src/procedures/ai.ts';
import { testApp } from '../../src/testing.ts';
import { answer, crmWorkspace, DEAL, type Workspace } from '../procedures/support.ts';
import { grant } from './support.ts';

// ---------- values the errors and logs must never hold ----------

const API_KEY = 'sk-ant-api03-qzKEY31415926535';
const BEDROCK_SECRET = 'bedrockSECRETqz27182818284';
const BEDROCK_KEY_ID = 'AKIDQZTESTEU';
/** Every question of this file ends with it, so a leak of the question text is found. */
const QUESTION_MARK = 'qz-question-7731';
const question = (text: string) => `${text} (${QUESTION_MARK})`;

const REGION = 'eu-central-1';
const ENDPOINT = `https://bedrock-runtime.${REGION}.amazonaws.com/`;
const MODEL = 'eu.anthropic.claude-opus-5-5';
const FALLBACK = 'eu.anthropic.claude-fallback';
const ANTHROPIC = 'https://api.anthropic.com/';

/** The AWS_* variables the Bedrock provider reads when it is not told otherwise, all wrong. */
const PLANTED: Record<string, string> = {
  AWS_REGION: 'us-east-1',
  AWS_ACCESS_KEY_ID: 'AKIDPLANTEDWRONG',
  AWS_SECRET_ACCESS_KEY: 'planted-secret-wrong',
  AWS_SESSION_TOKEN: 'planted-session-wrong',
  AWS_BEARER_TOKEN_BEDROCK: 'planted-bearer-wrong',
  AWS_ENDPOINT_URL: 'https://planted-endpoint.example',
  AWS_ENDPOINT_URL_BEDROCK_RUNTIME: 'https://planted-runtime.example',
};

const AI_SETTINGS = [
  'ANTHROPIC_API_KEY',
  'AI_MODEL',
  'AI_FALLBACK_MODEL',
  'AI_TASK_OVERRIDES',
  'AI_BEDROCK_REGION',
  'AI_BEDROCK_MODEL',
  'AI_BEDROCK_ACCESS_KEY_ID',
  'AI_BEDROCK_SECRET_ACCESS_KEY',
  'AI_BEDROCK_FALLBACK_MODEL',
];

/** Every AI setting off: the stand-in answers. */
function standIn(): void {
  for (const name of AI_SETTINGS) vi.stubEnv(name, '');
}

/** Both routes configured, live, with every AWS_* variable planted; `over` changes some. */
function live(over: Record<string, string> = {}): void {
  standIn();
  for (const [name, value] of Object.entries(PLANTED)) vi.stubEnv(name, value);
  const values: Record<string, string> = {
    ANTHROPIC_API_KEY: API_KEY,
    AI_MODEL: 'model-under-test',
    AI_BEDROCK_REGION: REGION,
    AI_BEDROCK_MODEL: MODEL,
    AI_BEDROCK_ACCESS_KEY_ID: BEDROCK_KEY_ID,
    AI_BEDROCK_SECRET_ACCESS_KEY: BEDROCK_SECRET,
    ...over,
  };
  for (const [name, value] of Object.entries(values)) vi.stubEnv(name, value);
}

// ---------- the stubbed network ----------

interface Sent {
  url: string;
  headers: Record<string, string>;
  body: string;
}
type Reply = (sent: Sent) => Response;

/** Records every request; `next` gives the answer of the n-th one (or throws, as a network). */
function stubFetch(next: (sent: Sent, n: number) => Response): Sent[] {
  const sent: Sent[] = [];
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: unknown, init?: { body?: unknown; headers?: HeadersInit }) => {
      const request: Sent = {
        url: String(url),
        headers: Object.fromEntries(new Headers(init?.headers ?? {}).entries()),
        body: typeof init?.body === 'string' ? init.body : '',
      };
      sent.push(request);
      return next(request, sent.length - 1);
    }),
  );
  return sent;
}

/** One answer per request, in order; a request past the list fails the test. */
const queue = (replies: Reply[]): Sent[] =>
  stubFetch((sent, n) => {
    const reply = replies[n];
    if (!reply) throw new Error('test: no stubbed answer left');
    return reply(sent);
  });

const json = (body: unknown, status = 200, extra: Record<string, string> = {}) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json', ...extra },
  });

/** The model a Bedrock URL names (Bedrock does not repeat it in the answer). */
const modelOf = (sent: Sent) =>
  sent.url.includes('/model/')
    ? decodeURIComponent(sent.url.split('/model/')[1]?.split('/')[0] ?? '')
    : 'model-under-test';

/** A Messages API answer, as Anthropic and Bedrock both return it. */
const message =
  (stop: string, content: unknown[], usage = { input_tokens: 30, output_tokens: 12 }): Reply =>
  (sent) =>
    json({
      id: 'msg_test',
      type: 'message',
      role: 'assistant',
      model: modelOf(sent),
      content,
      stop_reason: stop,
      stop_sequence: null,
      usage,
    });
const said = (text: string) => message('end_turn', [{ type: 'text', text }]);
const declined = (usage?: { input_tokens: number; output_tokens: number }) =>
  message('refusal', [], usage);
const describes = message(
  'tool_use',
  [{ type: 'tool_use', id: 'toolu_01', name: 'describe_schema', input: {} }],
  { input_tokens: 20, output_tokens: 5 },
);
/** An overloaded or rate-limited provider; no wait between the SDK's retries. */
const busy =
  (status: number): Reply =>
  () =>
    json(
      { type: 'error', error: { type: 'overloaded_error', message: `status ${status}` } },
      status,
      { 'retry-after-ms': '0' },
    );

// ---------- the app, the workspaces and what they counted ----------

interface Asked {
  answer?: string;
  stopped?: string;
  steps?: number;
  code?: string;
  message?: string;
  data?: { model?: string; reason?: string };
}

const batches: UsageItem[][] = [];
const reported: unknown[] = [];
const app = testApp({
  usage: async (batch) => {
    batches.push(batch);
  },
  reportError: (error) => {
    reported.push(error);
  },
});

/** Every turn `askModel` returned since the last reset, with the route it was asked on. */
const turns: { route: AiRoute | undefined; turn: ModelTurn }[] = [];
/** Every error answer of this file, and every console.error line written during it. */
const errorAnswers: Asked[] = [];
const logged: string[] = [];

let ws: Workspace;
let euWs: Workspace;
let euOnly: Workspace;

const ask = async (w: Workspace, text: string) => {
  const res = await answer<Asked>(
    app.as(w.members.admin.session, w.host).call('ai.ask', {
      messages: [{ role: 'user', content: question(text) }],
    }),
  );
  if (res.status !== 200) errorAnswers.push(res.data);
  return res;
};

/** The sum of one metric the tenant counted since the last reset. */
const metric = (w: Workspace, name: string) =>
  batches
    .flat()
    .filter((u) => u.tenantId === w.tenantId && u.metric === name)
    .reduce((n, u) => n + u.value, 0);

const FIXTURES: MockFixture[] = [
  { match: 'decline at once', steps: [{ refusal: true }] },
  {
    match: 'decline first',
    steps: [{ refusal: 'primary', text: 'The fallback answers: 2 deals.' }],
  },
  {
    match: 'decline after tools',
    steps: [
      { toolCalls: [{ name: 'describe_schema', input: {} }] },
      { toolCalls: [{ name: 'totals', input: { typeId: DEAL, measures: [{ fn: 'count' }] } }] },
      { refusal: true },
    ],
  },
];

beforeAll(async () => {
  ws = await crmWorkspace();
  euWs = await crmWorkspace();
  euOnly = await crmWorkspace();
  await grant(ws.tenantId, { 'ai.chat': true });
  await grant(euWs.tenantId, { 'ai.chat': true, 'ai.route_eu': true });
  await grant(euOnly.tenantId, { 'ai.chat': false, 'ai.route_eu': true });
  setModelTurnListenerForTests((input, turn) => turns.push({ route: input.route, turn }));
  const original = console.error.bind(console);
  vi.spyOn(console, 'error').mockImplementation((...args: unknown[]) => {
    logged.push(format(...args));
    original(...args);
  });
}, 120_000);
beforeEach(() => {
  standIn();
  setMockFixtures(FIXTURES);
  batches.length = 0;
  turns.length = 0;
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});
afterAll(() => {
  setMockFixtures([]);
  setModelTurnListenerForTests(null);
  vi.restoreAllMocks();
});

const declinedWith = (res: { status: number; data: Asked }, model: string) => {
  expect(res.status, JSON.stringify(res.data)).toBe(422);
  expect(res.data.code).toBe('AI_DECLINED');
  expect(res.data.data).toEqual({ model });
};
const unavailable = (res: { status: number; data: Asked }, reason: 'route' | 'provider') => {
  expect(res.status, JSON.stringify(res.data)).toBe(503);
  expect(res.data.code).toBe('AI_UNAVAILABLE');
  expect(res.data.data).toEqual({ reason });
};

// ---------- 1 to 4: the refusal and the fallback ----------

describe('a declined question', () => {
  it('1. declines on the stand-in without AI_FALLBACK_MODEL: AI_DECLINED 422 { model: mock }, one request and the turn counted', async () => {
    const res = await ask(ws, 'Please decline at once');
    declinedWith(res, 'mock');
    expect(turns).toHaveLength(1);
    const [{ turn }] = turns as [{ turn: ModelTurn }];
    expect(turn.stop).toBe('refusal');
    expect(metric(ws, 'ai_requests')).toBe(1);
    expect(turn.tokens).toBeGreaterThan(0);
    expect(metric(ws, 'ai_tokens')).toBe(turn.tokens);
    expect(metric(ws, 'ai_input_tokens')).toBe(turn.usage.input);
    expect(metric(ws, 'ai_output_tokens')).toBe(turn.usage.output);
    expect(metric(ws, 'ai_tokens.chat')).toBe(turn.tokens);
  });

  it('2. answers 200 with the fallback when the first ask declines and AI_FALLBACK_MODEL is set', async () => {
    vi.stubEnv('AI_FALLBACK_MODEL', 'fallback-model');
    const res = await ask(ws, 'Please decline first');
    expect(res.status, JSON.stringify(res.data)).toBe(200);
    expect(res.data).toEqual({
      answer: 'The fallback answers: 2 deals.',
      stopped: 'done',
      steps: 1,
    });
    expect(turns.map((t) => t.turn.model)).toEqual(['mock-fallback']);
    // Both asks are in the one turn, and both are counted.
    expect(metric(ws, 'ai_requests')).toBe(1);
    expect(metric(ws, 'ai_tokens')).toBe(turns[0]?.turn.tokens);
  });

  it('3. declines with model mock-fallback when the fallback declines too', async () => {
    vi.stubEnv('AI_FALLBACK_MODEL', 'fallback-model');
    const res = await ask(ws, 'Please decline at once');
    declinedWith(res, 'mock-fallback');
    expect(metric(ws, 'ai_requests')).toBe(1);
    expect(metric(ws, 'ai_tokens')).toBe(turns[0]?.turn.tokens);
  });

  it('4. declines after two tool turns, and all three turns are counted in the usage batch', async () => {
    const res = await ask(ws, 'Count, then decline after tools');
    declinedWith(res, 'mock');
    expect(turns.map((t) => t.turn.stop)).toEqual(['tool_use', 'tool_use', 'refusal']);
    const sum = (pick: (t: ModelTurn) => number) => turns.reduce((n, t) => n + pick(t.turn), 0);
    // One batch of the request holds every figure of the three turns.
    const mine = batches.filter((b) => b.some((u) => u.tenantId === ws.tenantId));
    expect(mine).toHaveLength(1);
    const inBatch = (name: string) =>
      (mine[0] ?? []).filter((u) => u.metric === name).reduce((n, u) => n + u.value, 0);
    expect(inBatch('ai_requests')).toBe(1);
    expect(inBatch('ai_tokens')).toBe(sum((t) => t.tokens));
    expect(inBatch('ai_input_tokens')).toBe(sum((t) => t.usage.input));
    expect(inBatch('ai_output_tokens')).toBe(sum((t) => t.usage.output));
    expect(inBatch('ai_tokens.chat')).toBe(sum((t) => t.tokens));
  });

  it('counts the split usage of a declined first ask whose fallback is overloaded (repair of T13CS03)', async () => {
    live({ AI_FALLBACK_MODEL: 'fallback-model' });
    const sent = queue([
      declined({ input_tokens: 30, output_tokens: 2 }),
      busy(529),
      busy(529),
      busy(529),
    ]);
    unavailable(await ask(ws, 'How many deals?'), 'provider');
    expect(sent).toHaveLength(4);
    expect(sent.every((s) => s.url.startsWith(ANTHROPIC))).toBe(true);
    expect(metric(ws, 'ai_requests')).toBe(1);
    expect(metric(ws, 'ai_input_tokens')).toBe(30);
    expect(metric(ws, 'ai_output_tokens')).toBe(2);
    expect(metric(ws, 'ai_tokens')).toBe(32);
    expect(metric(ws, 'ai_tokens.chat')).toBe(32);
  });
});

// ---------- 5: the route is chosen per tenant ----------

describe('the route of each request', () => {
  it('5. answers a tenant with ai.route_eu as mock-eu and one without it as mock, in the same process', async () => {
    const eu = await ask(euWs, 'How many deals do we have?');
    expect(eu.status, JSON.stringify(eu.data)).toBe(200);
    expect(turns.length).toBeGreaterThan(0);
    expect(turns.every((t) => t.route === 'eu' && t.turn.model === 'mock-eu')).toBe(true);
    turns.length = 0;
    const plain = await ask(ws, 'How many deals do we have?');
    expect(plain.status, JSON.stringify(plain.data)).toBe(200);
    expect(turns.length).toBeGreaterThan(0);
    expect(turns.every((t) => t.route === 'default' && t.turn.model === 'mock')).toBe(true);
    // At the same time: each request keeps its own tenant's route.
    const [a, b, c] = await Promise.all([
      ask(euWs, 'Please decline at once'),
      ask(ws, 'Please decline at once'),
      ask(euWs, 'Please decline at once'),
    ]);
    declinedWith(a, 'mock-eu');
    declinedWith(b, 'mock');
    declinedWith(c, 'mock-eu');
  });
});

// ---------- 6 and 7: the eu route, not configured and configured ----------

describe('the eu route not configured', () => {
  it.each([
    ['AI_BEDROCK_REGION', { AI_BEDROCK_REGION: '' }],
    ['AI_BEDROCK_MODEL', { AI_BEDROCK_MODEL: '' }],
    ['AI_BEDROCK_ACCESS_KEY_ID', { AI_BEDROCK_ACCESS_KEY_ID: '' }],
    ['AI_BEDROCK_SECRET_ACCESS_KEY', { AI_BEDROCK_SECRET_ACCESS_KEY: '' }],
    ['a non-EU region', { AI_BEDROCK_REGION: 'us-east-1' }],
    ['a global. model id', { AI_BEDROCK_MODEL: 'global.anthropic.claude-opus-5-5' }],
    ['a us. model id', { AI_BEDROCK_MODEL: 'us.anthropic.claude-opus-5-5' }],
    ['an apac. model id', { AI_BEDROCK_MODEL: 'apac.anthropic.claude-opus-5-5' }],
    ['a us. fallback model id', { AI_BEDROCK_FALLBACK_MODEL: 'us.anthropic.claude-fallback' }],
  ])('6. without %s: AI_UNAVAILABLE 503 { reason: route } and zero requests', async (_, over) => {
    live(over);
    const sent = stubFetch(() => {
      throw new Error('test: no request expected');
    });
    unavailable(await ask(euWs, 'How many deals do we have?'), 'route');
    expect(sent).toHaveLength(0);
    expect(turns).toHaveLength(0);
    expect(metric(euWs, 'ai_requests')).toBe(1);
    expect(metric(euWs, 'ai_tokens')).toBe(0);
  });
});

/** Every request went to Bedrock in the EU region, signed with AI_BEDROCK_* and nothing planted. */
function allOnBedrock(sent: Sent[]): void {
  expect(sent.length).toBeGreaterThan(0);
  for (const request of sent) {
    expect(request.url.startsWith(ENDPOINT), request.url).toBe(true);
    expect(request.url).not.toContain('anthropic.com/');
    const auth = request.headers.authorization ?? '';
    expect(auth).toMatch(/^AWS4-HMAC-SHA256 /);
    expect(auth).toContain(`Credential=${BEDROCK_KEY_ID}/`);
    expect(auth).toContain(`/${REGION}/bedrock/aws4_request`);
    expect(request.headers['x-amz-security-token']).toBeUndefined();
    expect(request.headers['x-api-key']).toBeUndefined();
    const text = `${request.url} ${JSON.stringify(request.headers)} ${request.body}`;
    for (const value of Object.values(PLANTED)) expect(text).not.toContain(value);
    expect(text).not.toContain(API_KEY);
    expect(text).not.toContain(BEDROCK_SECRET);
  }
}

describe('the eu route configured, with every AWS_* variable planted', () => {
  it('7. sends every request of a question with a tool turn to Bedrock in the EU, SigV4-signed with AI_BEDROCK_*', async () => {
    live();
    const sent = queue([describes, said('Two deals.')]);
    const res = await ask(euWs, 'How many deals do we have?');
    expect(res.status, JSON.stringify(res.data)).toBe(200);
    expect(res.data).toMatchObject({ answer: 'Two deals.', stopped: 'done', steps: 2 });
    expect(sent).toHaveLength(2);
    expect(sent.map((s) => s.url)).toEqual(
      Array.from({ length: 2 }, () => `${ENDPOINT}model/${MODEL}/invoke`),
    );
    allOnBedrock(sent);
    expect(turns.map((t) => t.turn.model)).toEqual([MODEL, MODEL]);
    expect(metric(euWs, 'ai_tokens')).toBe(25 + 42);
  });

  it('7. declines on Bedrock with only AI_FALLBACK_MODEL set, never asking api.anthropic.com', async () => {
    live({ AI_FALLBACK_MODEL: 'fallback-model' });
    const sent = queue([declined()]);
    declinedWith(await ask(euWs, 'How many deals do we have?'), MODEL);
    expect(sent).toHaveLength(1);
    allOnBedrock(sent);
  });

  it('7. asks AI_BEDROCK_FALLBACK_MODEL on Bedrock after a refusal, never the default route', async () => {
    live({ AI_FALLBACK_MODEL: 'fallback-model', AI_BEDROCK_FALLBACK_MODEL: FALLBACK });
    const sent = queue([declined(), said('The EU fallback answers.')]);
    const res = await ask(euWs, 'How many deals do we have?');
    expect(res.status, JSON.stringify(res.data)).toBe(200);
    expect(res.data.answer).toBe('The EU fallback answers.');
    expect(sent.map((s) => s.url)).toEqual([
      `${ENDPOINT}model/${MODEL}/invoke`,
      `${ENDPOINT}model/${FALLBACK}/invoke`,
    ]);
    allOnBedrock(sent);
  });
});

// ---------- 8: a provider that fails ----------

describe('a provider that fails', () => {
  it('8. answers AI_UNAVAILABLE { reason: provider } when the default route answers 529 every time', async () => {
    live();
    const sent = stubFetch((request) => busy(529)(request));
    unavailable(await ask(ws, 'How many deals do we have?'), 'provider');
    expect(sent.length).toBeGreaterThan(1);
    expect(sent.every((s) => s.url.startsWith(ANTHROPIC))).toBe(true);
    expect(metric(ws, 'ai_requests')).toBe(1);
  });

  it('8. answers the same for a network TypeError', async () => {
    live();
    const sent = stubFetch(() => {
      throw new TypeError('fetch failed');
    });
    unavailable(await ask(ws, 'How many deals do we have?'), 'provider');
    expect(sent.length).toBeGreaterThan(0);
    expect(sent.every((s) => s.url.startsWith(ANTHROPIC))).toBe(true);
  });

  it('8. answers the same when Bedrock answers 429 on eu, and every retry stays on Bedrock', async () => {
    live();
    const sent = stubFetch((request) => busy(429)(request));
    unavailable(await ask(euWs, 'How many deals do we have?'), 'provider');
    expect(sent.length).toBeGreaterThan(1);
    allOnBedrock(sent);
  });
});

// ---------- 9: nothing secret in an error or a log line ----------

/** The texts no error and no log line may hold. */
const FORBIDDEN = [
  API_KEY,
  BEDROCK_SECRET,
  QUESTION_MARK,
  SYSTEM_PROMPT,
  ...SYSTEM_PROMPT.split('\n'),
];

function noSecretIn(texts: string[]): void {
  for (const text of texts) {
    for (const forbidden of FORBIDDEN) {
      expect(text.includes(forbidden), `"${text.slice(0, 200)}" holds a forbidden text`).toBe(
        false,
      );
    }
  }
}

describe('what an error or a log line may hold', () => {
  it('9. no error data or message, no reported error and no console.error line holds the key, the Bedrock secret, the system prompt or the question', async () => {
    const before = { answers: errorAnswers.length, reported: reported.length };
    // A refused request (400) is an error of the server, reported and answered 500.
    live();
    queue([
      () =>
        json(
          { type: 'error', error: { type: 'invalid_request_error', message: 'bad request' } },
          400,
        ),
    ]);
    expect((await ask(ws, 'How many deals do we have?')).status).toBe(500);
    live();
    stubFetch((request) => busy(529)(request));
    unavailable(await ask(ws, 'How many deals do we have?'), 'provider');
    live();
    stubFetch((request) => busy(429)(request));
    unavailable(await ask(euWs, 'How many deals do we have?'), 'provider');
    live({ AI_BEDROCK_REGION: 'us-east-1' });
    stubFetch(() => {
      throw new Error('test: no request expected');
    });
    unavailable(await ask(euWs, 'How many deals do we have?'), 'route');
    standIn();
    declinedWith(await ask(ws, 'Please decline at once'), 'mock');
    expect(errorAnswers.length - before.answers).toBe(5);
    expect(reported.length).toBeGreaterThan(before.reported);
    // Every error answer of this file, whatever case gave it.
    noSecretIn(errorAnswers.map((a) => JSON.stringify(a)));
    // What a reporter would send, and the errors themselves.
    const dsn = 'https://publickey@errors.example/1';
    noSecretIn(
      reported.flatMap((error) => [
        envelopeOf(error, 'request', dsn),
        String(error),
        (error as { message?: string }).message ?? '',
        JSON.stringify((error as { data?: unknown }).data ?? null),
      ]),
    );
    noSecretIn(logged);
  });
});

// ---------- 10: the route is not the feature ----------

describe('ai.route_eu alone', () => {
  it('10. gives no access without ai.chat: ai.ask answers NOT_FOUND and asks no model', async () => {
    live();
    const sent = stubFetch(() => {
      throw new Error('test: no request expected');
    });
    const res = await ask(euOnly, 'How many deals do we have?');
    expect(res.status).toBe(404);
    expect(res.data.code).toBe('NOT_FOUND');
    expect(sent).toHaveLength(0);
    standIn();
    expect((await ask(euOnly, 'How many deals do we have?')).status).toBe(404);
    expect(turns).toHaveLength(0);
    expect(metric(euOnly, 'ai_requests')).toBe(0);
  });
});
