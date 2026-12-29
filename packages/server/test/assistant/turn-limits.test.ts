// The limits of a day of the assistant (TAS1S04c, Q46.33): 200 turns of a user and 5,000 of a
// workspace, counted once a turn, when its row is new and before the model is asked. Everything runs
// through the API as a browser calls it; the day's counters are the real ones, which the tests fill.
// Only a store that is down, and what happens while a turn is counted, are put in between.
import type { schemas } from '@erp/api-contract';
import type { ConfigObject } from '@erp/config';
import type { UsageItem } from '@erp/db';
import { newId } from '@erp/db/id';
import { setUserRoles } from '@erp/permissions/server';
import { APICallError } from 'ai';
import { MockLanguageModelV4 } from 'ai/test';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { modelHooks } from '../../src/adapters/model.ts';
import { countDailyKey, fillDailyKey } from '../../src/ai-limit.ts';
import type { AssistantMode } from '../../src/assistant/mode.ts';
import { testApp } from '../../src/testing.ts';
import { grant } from '../ai/support.ts';
import { sql } from '../auth/support.ts';
import { crmWorkspace, type Member, type Workspace } from '../procedures/support.ts';
import { asOwner, leasedTurn, leaseOver, type TurnUser } from './turns-support.ts';

/** The mode staff set for everyone; the stored row is one for all test files. */
vi.mock('../../src/assistant/mode.ts', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../src/assistant/mode.ts')>()),
  assistantMode: async (): Promise<AssistantMode> => 'on',
}));
/** Runs before each count of the assistant; what it throws is the store's failure. */
const counting = vi.hoisted(() => ({ before: async (_key: string): Promise<void> => {} }));
vi.mock('../../src/ai-limit.ts', async (importOriginal) => {
  const real = await importOriginal<typeof import('../../src/ai-limit.ts')>();
  return {
    ...real,
    countDailyKey: async (...args: Parameters<typeof real.countDailyKey>) => {
      await counting.before(args[0]);
      return real.countDailyKey(...args);
    },
  };
});

// ---------- the workspaces ----------

const [FIRM, FIRM_NAME, SELLER] = [newId(), newId(), newId()];
const ALL = { allow: true };
const object = (kind: string, id: string, key: string, body: unknown) =>
  ({ id, kind, key, rev: 1, body }) as ConfigObject;
const OBJECTS: ConfigObject[] = [
  object('record_type', FIRM, 'x_firm', {
    name: { en: 'Firm' },
    pluralName: { en: 'Firms' },
    storage: 'json',
    labelFieldId: FIRM_NAME,
  }),
  object('field', FIRM_NAME, 'x_firm_name', {
    typeId: FIRM,
    type: 'text',
    name: { en: 'Name' },
    order: 10,
  }),
  object('role', SELLER, 'x_seller', {
    name: { en: 'Seller' },
    grants: {},
    rules: { [FIRM]: { read: ALL, create: ALL, update: ALL, delete: ALL } },
  }),
];
const FEATURES = Object.fromEntries(
  ['assistant.core', 'ai.chat', 'ai.history', 'ai.actions'].map((key) => [key, true]),
);
const [USER_DAY, TENANT_DAY] = ['assistant.user_day', 'assistant.tenant_day'];
const DEFAULTS = { [USER_DAY]: 200, [TENANT_DAY]: 5000 };

const usage: UsageItem[] = [];
/** An app that knows nothing yet: the limits of a workspace are kept for a moment by each one. */
const newApp = () =>
  testApp({
    usage: async (batch) => {
      usage.push(...batch);
    },
  });
type App = ReturnType<typeof newApp>;
let app = newApp();
/** The workspace's own limits from now on. */
async function limit(of: Workspace, limits: Record<string, number>): Promise<void> {
  await grant(of.tenantId, FEATURES, limits);
  app = newApp();
}

let ws: Workspace;
let other: Workspace;
let me: Member;
let colleague: Member;
let stranger: Member;
let user: TurnUser;

beforeAll(async () => {
  ws = await crmWorkspace('standard', OBJECTS);
  other = await crmWorkspace('standard', OBJECTS);
  for (const { tenantId } of [ws, other]) await grant(tenantId, FEATURES);
  me = ws.members.admin;
  colleague = ws.members.sales;
  stranger = other.members.admin;
  user = {
    tenantId: ws.tenantId,
    db: ws.db,
    userId: me.userId,
    actor: { userId: me.userId, staffId: null, requestId: 'test.turn-limits' },
  };
  await setUserRoles(ws.db, user.actor, me.userId, [SELLER]);
}, 120_000);

afterEach(async () => {
  counting.before = async () => {};
  modelHooks.languageModel = null;
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  for (const { tenantId } of [ws, other]) {
    await sql('delete from auth.verification where identifier like $1', [
      `rate-limit:assistant-%${tenantId}%`,
    ]);
    // No turn of before takes a place of the user.
    await asOwner(tenantId, 'delete from tenant.assistant_turns where tenant_id = $1::uuid');
  }
});

// ---------- the counters ----------

const userKey = (of = ws, { userId } = me) => `assistant-user-turns:${of.tenantId}:${userId}`;
const tenantKey = (of = ws) => `assistant-turns:${of.tenantId}`;
/** So many turns were counted today already. */
async function used(key: string, turns: number): Promise<void> {
  for (let left = turns; left > 0; left -= 3600) {
    await fillDailyKey(key, turns, Math.min(left, 3600));
  }
}
const countOf = async (key: string): Promise<number> => {
  const day = new Date().toISOString().slice(0, 10);
  const rows = await sql('select value from auth.verification where identifier = $1', [
    `rate-limit:${key}:${day}`,
  ]);
  return Number((rows as { value: string }[])[0]?.value ?? 0);
};
/** The two counts of the caller. */
const counts = async () => [await countOf(userKey()), await countOf(tenantKey())];

// ---------- calls ----------

interface Reply {
  status: number;
  data: schemas.AssistantTurn & {
    data?: { issues?: { path: string; code: string }[] };
  };
}
async function call(path: string, input: unknown, member = me, at: App = app): Promise<Reply> {
  const { host } = member === stranger ? other : ws;
  const response = await at.fetch(
    new Request(`https://${host}/api/rpc/assistant/${path}`, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        origin: `https://${host}`,
        cookie: member.session.cookie,
      },
      body: JSON.stringify({ json: input }),
    }),
  );
  const parsed = (await response.json()) as { json?: Reply['data'] };
  return { status: response.status, data: parsed.json ?? (parsed as Reply['data']) };
}
const message = (over: Partial<schemas.AssistantSend> = {}): schemas.AssistantSend => ({
  turnId: newId(),
  conversationId: null,
  text: 'Which firms are there?',
  ...over,
});
const issueOf = ({ status, data }: Reply) => [status, data.data?.issues];
const refusedAs = (code: string, path = '') => [422, [{ path, code }]];
/** The turns that were counted since `from`, as the usage of their requests says. */
const turnsSince = (from: number): number =>
  usage
    .slice(from)
    .reduce((sum, { metric, value }) => sum + (metric === 'assistant_turns' ? value : 0), 0);
const conversations = async (): Promise<unknown> =>
  (
    await asOwner(
      ws.tenantId,
      `select (select count(*)::int from tenant.ai_conversations where tenant_id = $1) as all,
              (select count(*)::int from tenant.ai_messages where tenant_id = $1) as messages`,
    )
  )[0];
const rowOf = async (turnId: string) =>
  (
    await asOwner(
      ws.tenantId,
      `select state, code, text, attempts from tenant.assistant_turns
        where tenant_id = $1 and id = $2`,
      [turnId],
    )
  )[0];

// ---------- the model ----------

type Options = Parameters<MockLanguageModelV4['doGenerate']>[0];
type Result = Awaited<ReturnType<MockLanguageModelV4['doGenerate']>>;
type Step = (options: Options) => Result | Promise<Result>;
const result = (content: Result['content'], calls = false): Result => ({
  content,
  finishReason: calls
    ? { raw: 'tool_use', unified: 'tool-calls' }
    : { raw: 'end_turn', unified: 'stop' },
  usage: {
    inputTokens: { total: 100, noCache: 100, cacheRead: 0, cacheWrite: 0 },
    outputTokens: { total: 20, text: 20, reasoning: 0 },
  },
  response: { modelId: 'claude-opus-5-5' },
  warnings: [],
});
const says: Step = () => result([{ type: 'text', text: 'Here.' }]);
const busy: Step = () => {
  throw new APICallError({
    message: 'overloaded',
    url: 'https://provider.invalid/v1/messages',
    requestBodyValues: {},
    statusCode: 529,
  });
};
/** The model takes this step whenever it is asked; answers how often that was. */
function model(step: Step = says): { asked: number } {
  const seen = { asked: 0 };
  modelHooks.languageModel = new MockLanguageModelV4({
    doGenerate: async (options) => {
      seen.asked += 1;
      return step(options);
    },
  });
  return seen;
}

/** A message that finds no room in the day: refused, nothing run or kept of it, now and again. */
async function refuses(code: 'user_day' | 'tenant_day', member = me): Promise<void> {
  const [input, seen, was, from] = [message(), model(), await conversations(), usage.length];
  expect(issueOf(await call('send', input, member))).toEqual(refusedAs(code));
  const counted = await counts();
  expect(issueOf(await call('send', input, member))).toEqual(refusedAs(code));
  for (const path of ['continue', 'turn']) {
    const { data } = await call(path, { turnId: input.turnId }, member);
    expect(data).toEqual({
      turnId: input.turnId,
      conversationId: null,
      state: 'failed',
      code,
      progress: [],
    });
  }
  expect(await rowOf(input.turnId)).toMatchObject({ state: 'failed', code, text: '' });
  expect([seen.asked, turnsSince(from)]).toEqual([0, 0]);
  expect([await conversations(), await counts()]).toEqual([was, counted]);
}
/** A message that is answered, and counted once. */
async function answers(member = me): Promise<void> {
  const from = usage.length;
  const seen = model();
  const { status, data } = await call('send', message(), member);
  expect([status, data.state, seen.asked, turnsSince(from)]).toEqual([200, 'done', 1, 1]);
}

// ---------- the limits ----------

describe('the day of a user', () => {
  it('has 200 turns: the 201st is refused, asks no model and leaves no conversation, now and again', async () => {
    await used(userKey(), 199);
    await answers();
    await refuses('user_day');
    // The workspace is asked only for a user who has room.
    expect(await counts()).toEqual([201, 1]);
  });

  it('is their own: a colleague and another workspace go on', async () => {
    await used(userKey(), 200);
    await answers(colleague);
    await answers(stranger);
    await refuses('user_day');
  });

  it('raised for one workspace holds for all its users and for no other; 0 allows none', async () => {
    try {
      await limit(ws, { [USER_DAY]: 201 });
      await used(userKey(), 200);
      await used(userKey(other, stranger), 200);
      await answers();
      await refuses('user_day');
      expect(issueOf(await call('send', message(), stranger))).toEqual(refusedAs('user_day'));
      await limit(ws, { [USER_DAY]: 0 });
      await refuses('user_day', colleague);
    } finally {
      await limit(ws, DEFAULTS);
    }
  });

  it('holds whether the other limits are enforced or only observed', async () => {
    await used(userKey(), 200);
    try {
      for (const enforce of [0, 1]) {
        await limit(ws, { 'limits.enforce': enforce });
        await refuses('user_day');
      }
    } finally {
      await limit(ws, { 'limits.enforce': 0 });
    }
  });
});

describe('the day of a workspace', () => {
  it('has 5,000 turns: the 5,001st is refused for every user, and another workspace goes on', async () => {
    await used(tenantKey(), 4999);
    await answers();
    await refuses('tenant_day');
    await refuses('tenant_day', colleague);
    await answers(stranger);
  });

  it('raised for one workspace holds for it alone', async () => {
    try {
      await limit(ws, { [TENANT_DAY]: 5001 });
      await used(tenantKey(), 5000);
      await used(tenantKey(other), 5000);
      await answers();
      await refuses('tenant_day');
      expect(issueOf(await call('send', message(), stranger))).toEqual(refusedAs('tenant_day'));
    } finally {
      await limit(ws, DEFAULTS);
    }
  });
});

// ---------- once a turn ----------

describe('a turn is counted', () => {
  it('once, however often it goes on', async () => {
    const [from, input] = [usage.length, message()];
    const seen = model(busy);
    expect((await call('send', input)).data.state).toBe('working');
    for (let i = 1; i < 6; i += 1) {
      expect((await call('continue', { turnId: input.turnId })).data.state).toBe('working');
    }
    const last = model();
    expect((await call('continue', { turnId: input.turnId })).data.state).toBe('done');
    expect([seen.asked, last.asked, turnsSince(from)]).toEqual([6, 1, 1]);
    expect(await counts()).toEqual([1, 1]);
  });

  it('once when it is sent twice, one after the other and at the same moment', async () => {
    const seen = model();
    const [from, input] = [usage.length, message()];
    const first = await call('send', input);
    expect(await call('send', input)).toEqual(first);
    expect([seen.asked, turnsSince(from), await counts()]).toEqual([1, 1, [1, 1]]);
    const again = message();
    await Promise.all([call('send', again), call('send', again)]);
    expect([seen.asked, turnsSince(from), await counts()]).toEqual([2, 2, [2, 2]]);
  });

  it('never when it is refused before it is stored, shown or cancelled', async () => {
    const seen = model(busy);
    const { turnId } = (await call('send', message())).data;
    const [from, asked] = [usage.length, seen.asked];
    expect(issueOf(await call('send', message({ text: ' ' })))).toEqual(refusedAs('empty', 'text'));
    expect((await call('send', message({ conversationId: newId() }))).status).toBe(404);
    for (const path of ['turn', 'cancel']) {
      expect((await call(path, { turnId })).status).toBe(200);
    }
    expect([seen.asked, turnsSince(from), await counts()]).toEqual([asked, 0, [1, 1]]);
  });

  it('at `send` when it has to wait for room, and not when it goes on', async () => {
    for (let i = 0; i < 3; i += 1) await leasedTurn(user);
    const seen = model();
    const [from, input] = [usage.length, message()];
    expect((await call('send', input)).data).toMatchObject({ state: 'working' });
    expect([seen.asked, turnsSince(from), await counts()]).toEqual([0, 1, [1, 1]]);
    await freePlaces(input.turnId);
    expect((await call('continue', { turnId: input.turnId })).data.state).toBe('done');
    expect([seen.asked, turnsSince(from), await counts()]).toEqual([1, 1, [1, 1]]);
  });
});

/** Every other turn of the workspace gives its place back. */
const freePlaces = (turnId: string) =>
  asOwner(
    ws.tenantId,
    'delete from tenant.assistant_turns where tenant_id = $1::uuid and id <> $2::uuid',
    [turnId],
  );

// ---------- at the same moment ----------

describe('at the same moment', () => {
  it('ten messages with one place left in the day: exactly one is counted and runs', async () => {
    await used(userKey(), 199);
    const [from, was] = [usage.length, (await conversations()) as { all: number }];
    const seen = model();
    const inputs = Array.from({ length: 10 }, () => message());
    const replies = await Promise.all(inputs.map((input) => call('send', input)));
    const refused = replies.filter(({ status }) => status !== 200);
    expect(refused.map(issueOf)).toEqual(Array(9).fill(refusedAs('user_day')));
    // The others may have held the three places while they were counted: then it waits, and goes on.
    const ran = replies.filter(({ status }) => status === 200);
    expect(ran).toHaveLength(1);
    const { turnId } = (ran[0] as Reply).data;
    expect((await call('continue', { turnId })).data.state).toBe('done');
    expect([seen.asked, turnsSince(from)]).toEqual([1, 1]);
    for (const input of inputs) await call('continue', { turnId: input.turnId });
    expect(seen.asked).toBe(1);
    expect(await conversations()).toMatchObject({ all: was.all + 1 });
  });

  it.each([
    ['refused', 200],
    ['given', 0],
  ])(
    'a `continue` while a turn without room is counted asks no model; the count is %s',
    async (_, turns) => {
      await used(userKey(), turns);
      for (let i = 0; i < 3; i += 1) await leasedTurn(user);
      const [seen, input] = [model(), message()];
      let early: Reply | undefined;
      counting.before = async () => {
        if (early) return;
        await freePlaces(input.turnId);
        early = await call('continue', { turnId: input.turnId });
      };
      const sent = await call('send', input);
      expect(early?.data.state).toBe('working');
      expect(seen.asked).toBe(0);
      const later = await call('continue', { turnId: input.turnId });
      if (turns > 0) {
        expect(issueOf(sent)).toEqual(refusedAs('user_day'));
        expect(later.data).toMatchObject({ state: 'failed', code: 'user_day' });
        expect(seen.asked).toBe(0);
        return;
      }
      expect(sent.data).toMatchObject({ state: 'working', retryAfterMs: 5_000 });
      expect(later.data.state).toBe('done');
      expect([seen.asked, await counts()]).toEqual([1, [1, 1]]);
    },
  );

  it('a `continue` that takes a turn whose count outlasts its lease and is refused: the turn ends, and gives no answer', async () => {
    await used(userKey(), 200);
    for (let i = 0; i < 3; i += 1) await leasedTurn(user);
    const [from, was, input] = [usage.length, await conversations(), message()];
    let release = () => {};
    const held = new Promise<void>((resolve) => {
      release = resolve;
    });
    const seen = model(async (options) => {
      await held;
      return says(options);
    });
    let early: Promise<Reply> | undefined;
    counting.before = async () => {
      await freePlaces(input.turnId);
      await leaseOver(user, input.turnId);
      early = call('continue', { turnId: input.turnId });
      await vi.waitFor(() => expect(seen.asked).toBe(1), { timeout: 10_000 });
    };
    expect(issueOf(await call('send', input))).toEqual(refusedAs('user_day'));
    release();
    const { data } = (await early) as Reply;
    expect(data).toMatchObject({ state: 'failed', code: 'user_day' });
    expect(data).not.toHaveProperty('message');
    expect(issueOf(await call('send', input))).toEqual(refusedAs('user_day'));
    expect([seen.asked, turnsSince(from), await conversations()]).toEqual([1, 0, was]);
  });
});

// ---------- the store of the counters is down ----------

describe('the store of the counters is down', () => {
  it.each([
    ['for the user', 'assistant-user-turns:'],
    ['for the workspace', 'assistant-turns:'],
  ])(
    '%s: the turn is answered and not counted, reported once, and a change is only proposed',
    async (_, prefix) => {
      const sent = vi.fn(async (_url: string, _init: { body: string }) => new Response('{}'));
      vi.stubGlobal('fetch', sent);
      vi.stubEnv('SENTRY_DSN', 'https://k@report.invalid/1');
      const asked: string[] = [];
      counting.before = async (key) => {
        asked.push(key);
        if (key.startsWith(prefix)) throw new RangeError('SECRET-1');
      };
      const [from, input] = [usage.length, message({ text: 'Create the firm Alder' })];
      let steps = 0;
      const seen = model((options) => {
        steps += 1;
        if (steps > 1) return says(options);
        const values = { [FIRM_NAME]: 'Alder' };
        return result(
          [
            {
              type: 'tool-call',
              toolCallId: newId(),
              toolName: 'propose_create',
              input: JSON.stringify({ typeId: FIRM, values }),
            },
          ],
          true,
        );
      });
      const { status, data } = await call('send', input);
      expect([status, data.state]).toEqual([200, 'done']);
      expect(data.message?.parts).toContainEqual(
        expect.objectContaining({ kind: 'proposal', state: 'proposed' }),
      );
      const saved = await asOwner(
        ws.tenantId,
        'select id from tenant.records where tenant_id = $1::uuid and type_id = $2::uuid',
        [FIRM],
      );
      expect(saved).toEqual([]);
      expect(sent).toHaveBeenCalledTimes(1);
      expect(sent.mock.calls[0]?.[1].body).toContain('RangeError');
      expect(sent.mock.calls[0]?.[1].body).not.toContain('SECRET-1');
      // The same message again is neither run nor counted, also when the store is back.
      const calls = asked.length;
      counting.before = async (key) => {
        asked.push(key);
      };
      expect((await call('send', input)).data.state).toBe('done');
      expect([seen.asked, asked.length, turnsSince(from)]).toEqual([2, calls, 0]);
    },
  );
});

it('the counters are those of `countDailyKey`, one a user and one a workspace', async () => {
  await answers();
  await answers(colleague);
  expect(await countDailyKey(userKey(), 2)).toBe(true);
  expect(await countDailyKey(userKey(), 2)).toBe(false);
  expect(await countOf(tenantKey())).toBe(2);
});
