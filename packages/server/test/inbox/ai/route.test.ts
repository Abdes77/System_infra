// The inbox's AI turn on the tenant's route (T13C's third closing merge of main; design part 13,
// 2.18). TINB3 added a second model caller, `runModelSteps` (the reply job's turn of several
// steps), which sends a tenant's customer conversation and business facts to the model. Like
// `ai.ask` and the knowledge extraction it now takes the tenant's route (`routeOf` of the
// runtime's features): a tenant with `ai.route_eu` is answered on the eu route (Amazon Bedrock in
// an EU region, AI_BEDROCK_* only) or not at all, never on the default route, even when
// `ANTHROPIC_API_KEY` is set. Each case fails without the route: the turn would go to
// api.anthropic.com. No network: fetch is stubbed, and the AWS_* variables the Bedrock provider
// would otherwise read are planted wrong.
import { commitChange, type Json, platformApi } from '@erp/db';
import { newId } from '@erp/db/id';
import { closeConnections, withConn } from '@erp/db/testing';
import type { JobContext } from '@erp/jobs';
import type { ModelMessage } from 'ai';
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  LAST_STEP_NOTE,
  ModelUnavailableError,
  modelHooks,
  runModelSteps,
  setMockFixtures,
  stepsModelReady,
} from '../../../src/adapters/model.ts';
import { INBOX_MAX_STEPS, inboxModelHooks, inboxModelTurn } from '../../../src/inbox/ai/model.ts';
import { replyHooks } from '../../../src/inbox/ai/reply/claim.ts';
import { INBOX_REPLY_JOB, runReply } from '../../../src/inbox/ai/reply/job.ts';
import { turnTools } from '../../../src/inbox/ai/tools/definitions.ts';
import type { NormalizedInbound } from '../../../src/inbox/channels/contract.ts';
import { INBOX_MESSAGE_STORED, ingestStaged } from '../../../src/inbox/ingest.ts';
import { type StageChannel, stageInbound } from '../../../src/inbox/stage.ts';
import type { TenantState } from '../../../src/middleware/tenant-state.ts';
import {
  addChannel,
  grantFeatures,
  type InboxTenant,
  inboxTenant,
  inChange,
  jobContext,
  messageRow,
  rows,
  testMessage,
} from '../support.ts';
import { TEST_BUSINESS } from './fixtures.ts';

// This file shares its worker: it starts and ends with fresh modules (vitest.config.ts).
vi.hoisted(() => vi.resetModules());
afterAll(async () => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  await closeConnections();
  vi.resetModules();
});

const BEDROCK = 'https://bedrock-runtime.eu-central-1.amazonaws.com';
const EU_MODEL = 'eu.anthropic.claude-opus-5-5';
const ANTHROPIC = 'https://api.anthropic.com';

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

/** The default route configured, the eu route too unless `eu` is false; AWS_* planted wrong. */
function configure(eu = true): void {
  standIn();
  vi.stubEnv('AWS_REGION', 'us-east-1');
  vi.stubEnv('AWS_ACCESS_KEY_ID', 'AKIDWRONGDEFAULT');
  vi.stubEnv('AWS_SECRET_ACCESS_KEY', 'wrong');
  vi.stubEnv('AWS_BEARER_TOKEN_BEDROCK', 'bearer-wrong');
  vi.stubEnv('AWS_ENDPOINT_URL', 'https://endpoint-wrong.example');
  vi.stubEnv('ANTHROPIC_API_KEY', 'sk-test');
  vi.stubEnv('AI_MODEL', 'model-under-test');
  if (!eu) return;
  vi.stubEnv('AI_BEDROCK_REGION', 'eu-central-1');
  vi.stubEnv('AI_BEDROCK_MODEL', EU_MODEL);
  vi.stubEnv('AI_BEDROCK_ACCESS_KEY_ID', 'AKIDTESTEU');
  vi.stubEnv('AI_BEDROCK_SECRET_ACCESS_KEY', 'secret-test');
}

interface Seen {
  url: string;
  headers: Record<string, string>;
}

/** Answers every request with a Messages API text reply; returns the requests seen. */
function stubFetch(text: string): Seen[] {
  const seen: Seen[] = [];
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: unknown, init?: { headers?: HeadersInit }) => {
      seen.push({
        url: String(url),
        headers: Object.fromEntries(new Headers(init?.headers ?? {}).entries()),
      });
      return new Response(
        JSON.stringify({
          id: 'msg_route',
          type: 'message',
          role: 'assistant',
          model: EU_MODEL,
          content: [{ type: 'text', text }],
          stop_reason: 'end_turn',
          stop_sequence: null,
          usage: { input_tokens: 30, output_tokens: 12 },
        }),
        { status: 200, headers: { 'content-type': 'application/json' } },
      );
    }),
  );
  return seen;
}

/** A Messages API reply as Bedrock's invoke returns it. */
const messagesReply = (content: unknown[], stop: string): Response =>
  new Response(
    JSON.stringify({
      id: 'msg_route',
      type: 'message',
      role: 'assistant',
      model: EU_MODEL,
      content,
      stop_reason: stop,
      stop_sequence: null,
      usage: { input_tokens: 30, output_tokens: 12 },
    }),
    { status: 200, headers: { 'content-type': 'application/json' } },
  );

/** Answers the requests in order with `replies`; returns the requests seen with their bodies. */
function stubFetchSequence(replies: (() => Response)[]): (Seen & { body: string })[] {
  const seen: (Seen & { body: string })[] = [];
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: unknown, init?: { headers?: HeadersInit; body?: unknown }) => {
      seen.push({
        url: String(url),
        headers: Object.fromEntries(new Headers(init?.headers ?? {}).entries()),
        body: typeof init?.body === 'string' ? init.body : '',
      });
      const reply = replies[seen.length - 1];
      if (!reply) throw new Error('unexpected request');
      return reply();
    }),
  );
  return seen;
}

const messages: ModelMessage[] = [{ role: 'user', content: 'When can you look at my roof?' }];

beforeEach(() => {
  standIn();
  modelHooks.languageModel = null;
  inboxModelHooks.writeUsage = async () => {};
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
  setMockFixtures([]);
  modelHooks.languageModel = null;
});

describe('runModelSteps on the eu route', () => {
  const steps = () =>
    runModelSteps({
      system: 'You answer.',
      messages,
      tools: turnTools([]),
      maxSteps: INBOX_MAX_STEPS,
      route: 'eu',
    });

  it('sends the turn to Bedrock in the EU region, signed with AI_BEDROCK_* only', async () => {
    configure();
    const seen = stubFetch('Monday works.');
    const result = await steps();
    expect(seen).toHaveLength(1);
    expect(seen[0]?.url).toBe(`${BEDROCK}/model/${EU_MODEL}/invoke`);
    const auth = seen[0]?.headers.authorization ?? '';
    expect(auth).toMatch(/^AWS4-HMAC-SHA256 /);
    expect(auth).toContain('Credential=AKIDTESTEU/');
    expect(auth).toContain('/eu-central-1/bedrock/aws4_request');
    expect(JSON.stringify(seen[0]?.headers)).not.toMatch(/wrong|bearer/i);
    expect(result).toMatchObject({ text: 'Monday works.', steps: 1, modelId: EU_MODEL });
  });

  it('without the eu settings is refused before any request, never sent to the default route', async () => {
    configure(false);
    const seen = stubFetch('never');
    const error = await steps().catch((e: unknown) => e);
    expect(error).toBeInstanceOf(ModelUnavailableError);
    expect((error as ModelUnavailableError).reason).toBe('route');
    expect(seen).toHaveLength(0);
  });

  it('is ready only with the eu settings; the default route keeps its own rule', () => {
    configure(false);
    expect(stepsModelReady()).toBe(true);
    expect(stepsModelReady('default')).toBe(true);
    expect(stepsModelReady('eu')).toBe(false);
    vi.stubEnv('AI_BEDROCK_REGION', 'eu-central-1');
    vi.stubEnv('AI_BEDROCK_MODEL', 'global.anthropic.claude-opus-5-5');
    vi.stubEnv('AI_BEDROCK_ACCESS_KEY_ID', 'AKIDTESTEU');
    vi.stubEnv('AI_BEDROCK_SECRET_ACCESS_KEY', 'secret-test');
    // A profile that processes outside the EU is no eu model.
    expect(stepsModelReady('eu')).toBe(false);
    configure();
    expect(stepsModelReady('eu')).toBe(true);
  });

  it('keeps every step on Bedrock: a retried call, a tool step and the last no-tool step', async () => {
    configure();
    const seen = stubFetchSequence([
      // A failed call the SDK retries.
      () =>
        new Response(
          JSON.stringify({ type: 'error', error: { type: 'api_error', message: 'x' } }),
          {
            status: 500,
            headers: { 'content-type': 'application/json' },
          },
        ),
      // The first step calls a tool.
      () =>
        messagesReply(
          [
            {
              type: 'tool_use',
              id: 'toolu_1',
              name: 'handoff_to_human',
              input: { reason: 'Asked for the owner.', urgency: 'normal' },
            },
          ],
          'tool_use',
        ),
      // The last step, which may not call a tool.
      () => messagesReply([{ type: 'text', text: 'A person will call you.' }], 'end_turn'),
    ]);
    const actions: Parameters<typeof turnTools>[0] = [];
    const result = await runModelSteps({
      system: 'You answer.',
      messages,
      tools: turnTools(actions),
      maxSteps: 2,
      maxRetries: 1,
      route: 'eu',
    });
    expect(seen).toHaveLength(3);
    for (const request of seen) {
      expect(request.url).toBe(`${BEDROCK}/model/${EU_MODEL}/invoke`);
      expect(request.headers.authorization).toContain('Credential=AKIDTESTEU/');
    }
    expect(seen[2]?.body).toContain(LAST_STEP_NOTE);
    expect(actions.map((a) => a.type)).toEqual(['handoff_to_human']);
    expect(result).toMatchObject({ text: 'A person will call you.', steps: 2, modelId: EU_MODEL });
  }, 30_000);

  it('a default-route turn with only the eu route configured is refused, never the stand-in', async () => {
    vi.stubEnv('AI_BEDROCK_REGION', 'eu-central-1');
    vi.stubEnv('AI_BEDROCK_MODEL', EU_MODEL);
    vi.stubEnv('AI_BEDROCK_ACCESS_KEY_ID', 'AKIDTESTEU');
    vi.stubEnv('AI_BEDROCK_SECRET_ACCESS_KEY', 'secret-test');
    const seen = stubFetch('never');
    setMockFixtures([{ match: 'roof', steps: [{ text: 'We come on Monday.' }] }]);
    expect(stepsModelReady('default')).toBe(false);
    expect(stepsModelReady('eu')).toBe(true);
    const error = await runModelSteps({
      system: 'You answer.',
      messages,
      tools: turnTools([]),
      maxSteps: INBOX_MAX_STEPS,
    }).catch((e: unknown) => e);
    expect(error).toBeInstanceOf(ModelUnavailableError);
    expect((error as ModelUnavailableError).reason).toBe('route');
    expect(seen).toHaveLength(0);
  });

  it('answers with the stand-in offline, without any request', async () => {
    const seen = stubFetch('never');
    setMockFixtures([{ match: 'roof', steps: [{ text: 'We come on Monday.' }] }]);
    expect(await steps()).toMatchObject({ text: 'We come on Monday.', modelId: 'stand-in' });
    expect(seen).toHaveLength(0);
  });
});

describe("the inbox's AI turn takes the tenant's route", () => {
  const runtimeWith = (features: string[]) => ({
    get: async () => ({ limits: {}, features }) as unknown as TenantState,
  });
  const turn = () =>
    inboxModelTurn({
      tenantId: newId(),
      task: 'inbox.reply',
      system: 'You answer.',
      messages,
      tools: turnTools([]),
    });

  it('a tenant with ai.route_eu is answered on Bedrock, not on the default route', async () => {
    configure();
    inboxModelHooks.runtime = runtimeWith(['inbox.core', 'inbox.ai.reply', 'ai.route_eu']);
    const seen = stubFetch('From the EU.');
    expect(await turn()).toMatchObject({ text: 'From the EU.', modelId: EU_MODEL });
    expect(seen.map((s) => s.url)).toEqual([`${BEDROCK}/model/${EU_MODEL}/invoke`]);
  });

  it('a tenant with ai.route_eu and no eu route configured is refused, no request', async () => {
    configure(false);
    inboxModelHooks.runtime = runtimeWith(['inbox.core', 'inbox.ai.reply', 'ai.route_eu']);
    const seen = stubFetch('never');
    const error = await turn().catch((e: unknown) => e);
    expect(error).toBeInstanceOf(ModelUnavailableError);
    expect((error as ModelUnavailableError).reason).toBe('route');
    expect(seen).toHaveLength(0);
  });

  it('a tenant without ai.route_eu stays on the default route (control)', async () => {
    configure();
    inboxModelHooks.runtime = runtimeWith(['inbox.core', 'inbox.ai.reply']);
    const seen = stubFetch('From the default route.');
    expect(await turn()).toMatchObject({ text: 'From the default route.' });
    expect(seen).toHaveLength(1);
    expect(seen[0]?.url.startsWith(ANTHROPIC)).toBe(true);
  });
});

// ---------- the reply job ----------

interface World {
  t: InboxTenant;
  channel: StageChannel;
}

const tenants: string[] = [];

/** A bound tenant with the inbox AI on, a test channel on `auto`, and `features` granted. */
async function world(features: string[]): Promise<World> {
  const t = await inboxTenant('inroute');
  tenants.push(t.tenantId);
  await grantFeatures(t.tenantId, ['inbox.core', 'inbox.ai.reply', ...features]);
  const ai = { enabled: true, business: TEST_BUSINESS, hours: { afterHoursMode: 'normal' } };
  await inChange(t.db, (tx) =>
    tx.query(
      `insert into tenant.inbox_settings (tenant_id, ai) values ($1::uuid, $2::jsonb)
       on conflict (tenant_id) do update set ai = excluded.ai`,
      [tx.tenantId, JSON.stringify(ai)],
    ),
  );
  const channel = await addChannel(t, 'test');
  await inChange(t.db, (tx) =>
    tx.query(
      `update tenant.inbox_channels set ai_mode = 'auto' where tenant_id = $1::uuid and id = $2::uuid`,
      [tx.tenantId, channel.id],
    ),
  );
  return { t, channel };
}

async function inbound(w: World, message: NormalizedInbound): Promise<string> {
  const { messageId } = await stageInbound(w.t.db, w.channel, message);
  await ingestStaged(jobContext(w.t, messageId));
  return (await messageRow(w.t, messageId))?.conversation_id as string;
}

function replyContext(t: InboxTenant, conversationId: string): JobContext {
  const eventId = newId();
  return {
    job: INBOX_REPLY_JOB,
    tenantId: t.tenantId,
    attempt: 1,
    lastAttempt: false,
    signal: new AbortController().signal,
    remainingMs: () => 20_000,
    db: t.db,
    actor: { userId: null, staffId: null, requestId: `job:${eventId}` },
    event: {
      id: eventId,
      topic: INBOX_MESSAGE_STORED,
      payload: { conversationId, messageId: newId(), direction: 'in', author: 'customer' } as Json,
      createdAt: new Date(),
    },
    idempotencyKey: `${INBOX_REPLY_JOB}:${eventId}`,
    commit: (change) => commitChange(t.db, change),
  };
}

const turnsOf = (t: InboxTenant, conversationId: string) =>
  rows<{ outcome: string }>(
    t,
    `select outcome from tenant.inbox_ai_turns
      where tenant_id = $1::uuid and conversation_id = $2::uuid order by created_at, id`,
    [conversationId],
  );

const outOf = (t: InboxTenant, conversationId: string) =>
  rows<{ message_id: string }>(
    t,
    `select message_id from tenant.inbox_messages
      where tenant_id = $1::uuid and conversation_id = $2::uuid and direction = 'out'`,
    [conversationId],
  );

describe('the reply job on the eu route', () => {
  beforeEach(() => {
    // The tenant's real features, so the route comes from its grants.
    inboxModelHooks.runtime = {
      get: async (tenantId) => {
        const row = await platformApi().tenant_runtime(tenantId);
        return { limits: {}, features: row?.features ?? [] } as unknown as TenantState;
      },
    };
    replyHooks.now = () => new Date(Date.now() + 6_000);
    replyHooks.modelBudgetMs = null;
  });

  afterEach(() => {
    replyHooks.now = () => new Date();
  });

  afterAll(async () => {
    await withConn('dispatch', 'tenant', async (c) => {
      await c.query('delete from jobs.failures where tenant_id = any($1::uuid[])', [tenants]);
      await c.query('delete from jobs.due where tenant_id = any($1::uuid[])', [tenants]);
    });
  }, 30_000);

  it('makes no turn for an ai.route_eu tenant when only the default route is configured', async () => {
    const w = await world(['ai.route_eu']);
    const conversationId = await inbound(w, testMessage({ text: 'Is my roof estimate ready?' }));
    configure(false);
    const seen = stubFetch('never');
    await runReply(replyContext(w.t, conversationId));
    expect(seen).toHaveLength(0);
    expect(await turnsOf(w.t, conversationId)).toEqual([]);
    expect(await outOf(w.t, conversationId)).toEqual([]);
  }, 60_000);

  it('answers an ai.route_eu tenant through Bedrock once the eu route is configured', async () => {
    const w = await world(['ai.route_eu']);
    const conversationId = await inbound(w, testMessage({ text: 'Can you come on Monday?' }));
    configure();
    const seen = stubFetch('Yes, Monday morning works for us.');
    await runReply(replyContext(w.t, conversationId));
    expect(seen.length).toBeGreaterThan(0);
    expect(seen.every((s) => s.url.startsWith(`${BEDROCK}/`))).toBe(true);
    expect((await turnsOf(w.t, conversationId)).map((r) => r.outcome)).toEqual(['replied']);
  }, 60_000);

  it('runs the turn on the route of the row it checked, not on a stale cached one', async () => {
    const w = await world(['ai.route_eu']);
    const conversationId = await inbound(w, testMessage({ text: 'Can you come on Tuesday?' }));
    configure();
    // The runtime reader's cache still holds the features from before `ai.route_eu` was granted.
    inboxModelHooks.runtime = {
      get: async () =>
        ({ limits: {}, features: ['inbox.core', 'inbox.ai.reply'] }) as unknown as TenantState,
    };
    const seen = stubFetch('Yes, Tuesday works for us.');
    await runReply(replyContext(w.t, conversationId));
    expect(seen.length).toBeGreaterThan(0);
    expect(seen.every((s) => s.url.startsWith(`${BEDROCK}/`))).toBe(true);
    expect((await turnsOf(w.t, conversationId)).map((r) => r.outcome)).toEqual(['replied']);
  }, 60_000);
});
