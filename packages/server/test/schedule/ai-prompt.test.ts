// The booking part of the reply prompt (step TSCH2S05c; autobuild/SPEC.md Q37.53): it is in the
// system prompt only in a turn that has the booking tools, after the core text; the prompt version
// names it; and one scripted conversation runs through the reply job `runReply`, from the question
// for a time to the booking. Tenant `a` has `schedule.core`, tenant `b` has not.
import { commitChange, type Json } from '@erp/db';
import { newId } from '@erp/db/id';
import { closeConnections, withConn } from '@erp/db/testing';
import type { JobContext } from '@erp/jobs';
import { MockLanguageModelV4 } from 'ai/test';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { modelHooks } from '../../src/adapters/model.ts';
import { publishedSchema } from '../../src/binding/by-keys.ts';
import { inboxModelHooks } from '../../src/inbox/ai/model.ts';
import { buildTurnPrompt, turnPromptVersion } from '../../src/inbox/ai/prompt/build.ts';
import { CURRENT_REPLY_PROMPT } from '../../src/inbox/ai/prompt/core/index.ts';
import { replyHooks } from '../../src/inbox/ai/reply/claim.ts';
import { INBOX_REPLY_JOB, runReply } from '../../src/inbox/ai/reply/job.ts';
import {
  type ProvidedTurn,
  providedForTurn,
  TURN_TOOL_PROVIDERS,
  type TurnToolProvider,
} from '../../src/inbox/ai/tools/providers.ts';
import { scheduleTools } from '../../src/inbox/ai/tools/schedule.ts';
import { MemoryTestTransport } from '../../src/inbox/channels/test/transport.ts';
import { INBOX_MESSAGE_STORED, ingestStaged } from '../../src/inbox/ingest.ts';
import { sendHooks } from '../../src/inbox/send/job.ts';
import { type StageChannel, stageInbound } from '../../src/inbox/stage.ts';
import type { TenantState } from '../../src/middleware/tenant-state.ts';
import { bindSchedule } from '../../src/schedule/binding.ts';
import { callTools, type GenerateResult, say } from '../inbox/ai/conversations.ts';
import { TEST_BUSINESS, testInput } from '../inbox/ai/fixtures.ts';
import {
  addChannel,
  type InboxTenant,
  inboxTenant,
  jobContext,
  messageRow,
  recordsOf,
  testMessage,
} from '../inbox/support.ts';
import {
  actor,
  grantFeatures,
  holdsOf,
  inChange,
  offersOf,
  setRules,
  testRules,
} from './support.ts';

// This file shares its worker: it starts and ends with fresh modules (vitest.config.ts).
vi.hoisted(() => vi.resetModules());
afterAll(async () => {
  await closeConnections();
  vi.resetModules();
});

type CallOptions = MockLanguageModelV4['doGenerateCalls'][number];
type Step = GenerateResult | ((call: CallOptions) => GenerateResult);

const noTool = {} as never;
const provider = (name: string, text: string | null, given: boolean): TurnToolProvider => ({
  name,
  ...(text === null ? {} : { promptPart: { name, text } }),
  tools: async () => (given ? { [name]: noTool } : null),
});
const nowhere = {} as ProvidedTurn;
const suffix = (version: string) => version.slice(turnPromptVersion().length);

describe('the booking part of the prompt', () => {
  const part = scheduleTools.promptPart as { name: string; text: string };

  it('comes with the tools only: a provider that gives none adds no part', async () => {
    const some = await providedForTurn(nowhere, [
      provider('schedule', 'S', true),
      provider('silent', 'Q', false),
      provider('plain', null, true),
      { ...provider('empty', 'E', true), tools: async () => ({}) },
    ]);
    expect(some.parts).toEqual([{ name: 'schedule', text: 'S' }]);
    expect(Object.keys(some.tools)).toEqual(['schedule', 'plain']);
    // The real provider of a tenant without the features.
    const none = await providedForTurn({ features: ['inbox.ai.reply'] } as never);
    expect(none).toEqual({ tools: {}, parts: [] });
  });

  it('stands after the core text and before the data blocks, which stay as they were', () => {
    const base = buildTurnPrompt(testInput());
    const withPart = buildTurnPrompt(testInput(), { parts: [part] });
    const core = CURRENT_REPLY_PROMPT.text;
    expect(withPart.system).toBe(`${core}\n\n${part.text}${base.system.slice(core.length)}`);
    expect(withPart.messages).toEqual(base.messages);
    expect(withPart.system.indexOf(part.text)).toBeLessThan(
      withPart.system.indexOf('<business>\n'),
    );
    expect(base.system).not.toContain('offer_times');
  });

  it('says the rules of the tools and asks for no written reasoning', () => {
    for (const rule of [
      'Offer only times that offer_times returned, written as it returned them.',
      'Book only a time the customer clearly picked',
      'not the ids of the times in them',
      'first call offer_times with that day and time as the preference',
      'only after a result with "status: applied"',
      'one meeting at a time: to change it, cancel it first',
      'When book_meeting is not among your tools, your reply is a draft',
      'never promise one',
    ]) {
      expect(part.text).toContain(rule);
    }
    expect(part.text).not.toMatch(/think step by step|your reasoning/i);
  });

  it('is named in the prompt version, by name order; a changed text changes it', () => {
    const version = (...parts: { name: string; text: string }[]) =>
      buildTurnPrompt(testInput(), { parts }).promptVersion;
    expect(version()).toBe(turnPromptVersion());
    const one = version(part);
    expect(one.startsWith(turnPromptVersion())).toBe(true);
    expect(suffix(one)).toMatch(/^:schedule\.[0-9a-f]{8}$/);
    expect(version({ ...part })).toBe(one);
    expect(version({ ...part, text: `${part.text} ` })).not.toBe(one);
    const two = version({ name: 'b', text: 'B' }, { name: 'a', text: 'A' });
    expect(suffix(two)).toMatch(/^:a\.[0-9a-f]{8}:b\.[0-9a-f]{8}$/);
    expect(version({ name: 'a', text: 'A' }, { name: 'b', text: 'B' })).toBe(two);
    for (const bad of ['', 'Two', 'a.b', 'a:b', '1a', 'abcdefghijklmnopq']) {
      expect(() => version({ name: bad, text: 'x' }), bad).toThrow('prompt part name');
    }
    expect(() => version(part, part)).toThrow('prompt part name');
  });

  it('stays within the 64 characters of a turn row with every provider of the list', () => {
    const parts = TURN_TOOL_PROVIDERS.flatMap((p) => (p.promptPart ? [p.promptPart] : []));
    expect(parts).toContain(part);
    const { promptVersion } = buildTurnPrompt(testInput(), { parts });
    // `PROMPT_VERSION_ID` of reply/generate.ts and the column of migration 3621.
    expect(promptVersion).toMatch(/^[A-Za-z0-9][A-Za-z0-9._:-]{0,63}$/);
  });
});

describe('the booking conversation through the reply job', () => {
  const tenants: string[] = [];
  let a: World;
  let b: World;

  interface World {
    t: InboxTenant;
    channel: StageChannel;
  }

  async function world(schedule: boolean): Promise<World> {
    const t = await inboxTenant('schaip');
    tenants.push(t.tenantId);
    await grantFeatures(t.tenantId, ['inbox.ai.reply', ...(schedule ? ['schedule.core'] : [])]);
    const ai = { enabled: true, hours: { afterHoursMode: 'normal' }, business: TEST_BUSINESS };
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
        `update tenant.inbox_channels set ai_mode = 'auto'
          where tenant_id = $1::uuid and id = $2::uuid`,
        [tx.tenantId, channel.id],
      ),
    );
    return { t, channel };
  }

  beforeAll(async () => {
    a = await world(true);
    b = await world(false);
    const schema = await publishedSchema(a.t.tenantId);
    const bindings = await bindSchedule(a.t.db, actor, schema);
    await setRules(
      { tenantId: a.t.tenantId, db: a.t.db, schema, bindings },
      testRules({ maxDaysAhead: 14 }, { open: '09:00', close: '17:00' }),
    );
  }, 60_000);
  beforeEach(() => {
    sendHooks.testTransport = new MemoryTestTransport();
    inboxModelHooks.writeUsage = async () => {};
    inboxModelHooks.runtime = { get: async () => ({ limits: {} }) as unknown as TenantState };
    // Past the debounce.
    replyHooks.now = () => new Date(Date.now() + 6_000);
  });
  afterEach(() => {
    modelHooks.languageModel = null;
    sendHooks.testTransport = null;
    replyHooks.now = () => new Date();
  });
  afterAll(async () => {
    await withConn('dispatch', 'tenant', async (c) => {
      await c.query('delete from jobs.failures where tenant_id = any($1::uuid[])', [tenants]);
      await c.query('delete from jobs.due where tenant_id = any($1::uuid[])', [tenants]);
    });
  }, 30_000);

  /** The customer writes `text`, and the reply job runs for it with the scripted `steps`. */
  async function exchange(w: World, from: string, text: string, steps: Step[]) {
    const { messageId } = await stageInbound(w.t.db, w.channel, testMessage({ from, text }));
    await ingestStaged(jobContext(w.t, messageId));
    const conversationId = (await messageRow(w.t, messageId))?.conversation_id as string;
    let at = 0;
    const model = new MockLanguageModelV4({
      doGenerate: async (call) => {
        const step = steps[at];
        at += 1;
        if (step === undefined) throw new Error('no step left');
        return typeof step === 'function' ? step(call) : step;
      },
    });
    modelHooks.languageModel = model;
    const eventId = newId();
    const context: JobContext = {
      job: INBOX_REPLY_JOB,
      tenantId: w.t.tenantId,
      attempt: 1,
      lastAttempt: false,
      signal: new AbortController().signal,
      db: w.t.db,
      actor: { userId: null, staffId: null, requestId: `job:${eventId}` },
      event: {
        id: eventId,
        topic: INBOX_MESSAGE_STORED,
        payload: { conversationId, messageId, direction: 'in', author: 'customer' } as Json,
        createdAt: new Date(),
      },
      idempotencyKey: `${INBOX_REPLY_JOB}:${eventId}`,
      commit: (change) => commitChange(w.t.db, change),
    };
    expect(await runReply(context)).toBeUndefined();
    expect(model.doGenerateCalls).toHaveLength(steps.length);
    return { conversationId, calls: model.doGenerateCalls };
  }

  const turnsOf = (w: World, conversationId: string) =>
    w.t.db.read((tx) =>
      tx.query<{ outcome: string; prompt_version: string }>(
        `select outcome, prompt_version from tenant.inbox_ai_turns
          where tenant_id = $1::uuid and conversation_id = $2::uuid order by created_at, id`,
        [tx.tenantId, conversationId],
      ),
    );

  /** The times of the `offer_times` result the model sees. */
  function seen(call: CallOptions): { id: string; label: string }[] {
    for (const message of call.prompt) {
      if (message.role !== 'tool') continue;
      for (const part of message.content) {
        if (part.type !== 'tool-result' || part.toolName !== 'offer_times') continue;
        const data = /^data: (.*)$/m.exec(String((part.output as { value?: unknown }).value));
        if (data?.[1]) return (JSON.parse(data[1]) as { slots: never[] }).slots;
      }
    }
    throw new Error('no times seen');
  }

  it('offers times, books the one picked, and both turns carry the schedule version', async () => {
    const from = 'visitor-booking';
    let offered: { id: string; label: string }[] = [];
    const first = await exchange(a, from, 'Can someone come and look at my roof?', [
      callTools({ name: 'offer_times', input: { preference: null, count: 2 } }),
      (call) => {
        offered = seen(call);
        return say(`I can do ${offered.map((s) => s.label).join(' or ')}. Which suits you?`);
      },
    ]);
    const system = first.calls[0]?.prompt.find((m) => m.role === 'system');
    expect(JSON.stringify(system)).toContain('# Booking a meeting');
    const { conversationId } = first;
    const offers = await offersOf(a.t.tenantId);
    expect(offers.map((o) => o.caller_key)).toEqual([conversationId, conversationId]);
    expect(await holdsOf(a.t.tenantId)).toEqual([]);

    // The next turn sees the words of the offer and no id, so the model does what the part says.
    let picked = '';
    const second = await exchange(a, from, 'The second one, please.', [
      (call) => {
        const own = JSON.stringify(call.prompt.filter((m) => m.role === 'assistant'));
        const [, time] = [...own.matchAll(/, (\w+ \d+) at (\d+:\d\d [AP]M)/g)];
        const preference = `${time?.[1]} from ${time?.[2]}`;
        return callTools({ name: 'offer_times', input: { preference, count: 1 } });
      },
      (call) => {
        picked = seen(call).find((s) => s.label === offered[1]?.label)?.id ?? '';
        return callTools({ name: 'book_meeting', input: { slot_id: picked } });
      },
      say('You are booked. See you then!'),
    ]);
    expect(second.conversationId).toBe(conversationId);
    const before = JSON.stringify(second.calls[0]?.prompt);
    expect(before).toContain(offered[1]?.label);
    for (const { id } of offered) expect(before).not.toContain(id);
    expect(picked).toBe(offered[1]?.id);
    const [lead, ...others] = await recordsOf(a.t, 'lead');
    expect(others).toEqual([]);
    const holds = await holdsOf(a.t.tenantId);
    expect(holds).toEqual([
      expect.objectContaining({
        state: 'confirmed',
        source: 'ai',
        caller_kind: 'inbox_lead',
        caller_key: lead?.id,
        starts_at: new Date(offered[1]?.id ?? ''),
      }),
    ]);
    const turns = await turnsOf(a, conversationId);
    expect(turns.map((t) => t.outcome)).toEqual(['replied', 'replied']);
    const version = buildTurnPrompt(testInput(), {
      parts: [scheduleTools.promptPart as never],
    }).promptVersion;
    expect(version).toContain(':schedule.');
    expect(turns.map((t) => t.prompt_version)).toEqual([version, version]);
  }, 30_000);

  it('a tenant without schedule.core: no part, and the base version', async () => {
    const { conversationId, calls } = await exchange(b, 'visitor-plain', 'Can someone come?', [
      say('The team will get back to you to find a time.'),
    ]);
    expect(JSON.stringify(calls[0]?.prompt)).not.toContain('offer_times');
    expect((await turnsOf(b, conversationId)).map((t) => t.prompt_version)).toEqual([
      turnPromptVersion(),
    ]);
  });
});
