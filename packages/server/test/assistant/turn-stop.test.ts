// The stop reaches a turn that is running (TAS1S04b, docs/design/part-46.md section 3, Q46.34): the
// staff's switch within 10 seconds, a key taken from one tenant within 30. Everything runs through the
// API as a browser calls it; workspace, turns, proposals and both caches (the mode's of 5 s, the tenant
// state's of 30 s) are real, on a clock that each test moves by hand. Only the word staff stored is not
// read from the database (its one row is shared by all test files), and the model is scripted.
import type { schemas } from '@erp/api-contract';
import type { ConfigObject } from '@erp/config';
import type { UsageItem } from '@erp/db';
import { newId } from '@erp/db/id';
import { withConn } from '@erp/db/testing';
import { createRoleCache, setUserRoles } from '@erp/permissions/server';
import { APICallError } from 'ai';
import { MockLanguageModelV4 } from 'ai/test';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { z } from 'zod';
import { modelHooks, setMockFixtures } from '../../src/adapters/model.ts';
import type { AssistantMode } from '../../src/assistant/mode.ts';
import { assistantText } from '../../src/assistant/text.ts';
import { registerAssistantTools, type ToolRun } from '../../src/assistant/turns/tools.ts';
import { frontDoor } from '../../src/limits/front-door.ts';
import { testApp } from '../../src/testing.ts';
import { grant } from '../ai/support.ts';
import { givenRow, inTenant, type Space, space, upload } from '../assistant-files/support.ts';
import { useLocalStore } from '../files/support.ts';
import { crmWorkspace, type Member, type Workspace } from '../procedures/support.ts';
import { asOwner } from './turns-support.ts';

/** The clock of both caches, the word staff stored, and what happens while something is read. */
const world = vi.hoisted(() => ({
  now: 0,
  mode: 'on' as string,
  /** Runs once, before the next read of the word ends. */
  onModeRead: null as (() => void) | null,
  /** Runs once, after the next look at a tenant's state. */
  onStateRead: null as (() => void) | null,
  /** Runs once, while the next turn is counted: after the look of `send`, before the first step. */
  onCount: null as (() => void) | null,
}));
const once = vi.hoisted(() => (what: 'onModeRead' | 'onStateRead' | 'onCount') => {
  const run = world[what];
  world[what] = null;
  run?.();
});
vi.mock('../../src/assistant/mode.ts', async (importOriginal) => {
  const real = await importOriginal<typeof import('../../src/assistant/mode.ts')>();
  const reader = real.assistantModeReader({
    read: async () => {
      once('onModeRead');
      return world.mode;
    },
  });
  return { ...real, assistantMode: () => reader(world.now) };
});
vi.mock('../../src/middleware/tenant-state.ts', async (importOriginal) => {
  const real = await importOriginal<typeof import('../../src/middleware/tenant-state.ts')>();
  return {
    ...real,
    runtimeReader: (now?: () => number) => {
      const reader = real.runtimeReader(now);
      return {
        fresh: reader.fresh,
        get: async (tenantId: string) => {
          const state = await reader.get(tenantId);
          once('onStateRead');
          return state;
        },
      };
    },
  };
});
vi.mock('../../src/ai-limit.ts', async (importOriginal) => {
  const real = await importOriginal<typeof import('../../src/ai-limit.ts')>();
  return {
    ...real,
    countDailyKey: async (...args: Parameters<typeof real.countDailyKey>) => {
      once('onCount');
      return real.countDailyKey(...args);
    },
  };
});

const MODES = ['on', 'ask_always', 'read_only', 'off'] as const satisfies AssistantMode[];
const set = (mode: AssistantMode) => {
  world.mode = mode;
};
const pass = (ms: number) => {
  world.now += ms;
};
/** Staff change the word, and every process has read it. */
const switched = (mode: AssistantMode) => {
  set(mode);
  pass(5_000);
};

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
/** Without one of them the assistant does nothing. */
const NEEDED = ['assistant.core', 'ai.chat', 'ai.history', 'ai.actions'];
const PROBE_FEATURE = 'test.turn_stop';
const FEATURES = Object.fromEntries([...NEEDED, PROBE_FEATURE].map((key) => [key, true]));

const usage: UsageItem[] = [];
const door = frontDoor();
const app = testApp({
  usage: async (batch) => {
    usage.push(...batch);
  },
  roles: createRoleCache({ ttlMs: 0 }),
  now: () => world.now,
  frontDoor: door,
});

let ws: Workspace;
let other: Workspace;
let me: Member;
let colleague: Member;
let stranger: Member;

beforeAll(async () => {
  ws = await crmWorkspace('standard', OBJECTS);
  other = await crmWorkspace('standard', OBJECTS);
  me = ws.members.sales;
  colleague = ws.members.admin;
  stranger = other.members.sales;
  const seeder = { userId: null, staffId: null, requestId: 'test.turn-stop' };
  for (const [{ tenantId, db }, member] of [
    [ws, me],
    [ws, colleague],
    [other, stranger],
  ] as const) {
    await grant(tenantId, FEATURES);
    await setUserRoles(db, seeder, member.userId, [SELLER]);
  }
}, 180_000);

beforeEach(() => {
  // Everything that an earlier test left in a cache is too old, and the mode is read again.
  pass(60_000);
  set('on');
  vi.stubEnv('LIMITS_ENFORCE', '');
  vi.stubEnv('AI_FALLBACK_MODEL', '');
  vi.stubEnv('ANTHROPIC_API_KEY', '');
});
afterEach(async () => {
  Object.assign(world, { onModeRead: null, onStateRead: null, onCount: null });
  modelHooks.languageModel = null;
  setMockFixtures([]);
  vi.unstubAllEnvs();
  // No turn of before takes a place of the user.
  await asOwner(ws.tenantId, 'delete from tenant.assistant_turns where tenant_id = $1::uuid');
});

// ---------- calls ----------

type Turn = schemas.AssistantTurn;
interface Reply {
  status: number;
  data: Turn & { code?: string; data?: { issues?: { path: string; code: string }[] } };
}
const call = async (path: string, input: unknown, member = me): Promise<Reply> => {
  const { host } = member === stranger ? other : ws;
  return (await app.as(member.session, host).call(path, input)) as Reply;
};
const turnOf = async (path: string, input: unknown, member = me): Promise<Turn> => {
  const { status, data } = await call(`assistant.${path}`, input, member);
  expect(status, JSON.stringify(data)).toBe(200);
  return data;
};
const message = (text = 'Which firms are there?') => ({
  turnId: newId(),
  conversationId: null,
  text,
});
const STOPPED = { state: 'stopped', code: 'assistant_off' };
const textIn = (turn: Turn) =>
  turn.message?.parts.flatMap((part) => (part.kind === 'text' ? [part.text] : []));
/** The states of the proposals that the answer tells of. */
const told = (turn: Turn) =>
  turn.message?.parts.flatMap((part) => (part.kind === 'proposal' ? [part.state] : []));

/** The proposals of the turn as stored, the oldest first. */
const proposals = (turnId: string) =>
  asOwner<{ id: string; state: string }>(
    ws.tenantId,
    `select id::text as id, state from tenant.ai_proposals
      where tenant_id = $1::uuid and turn_id = $2::uuid order by created_at, id`,
    [turnId],
  );
/** How many saves of records the workspace has seen. */
const saves = async () =>
  Number(
    (
      await asOwner<{ n: number }>(
        ws.tenantId,
        `select count(*)::int as n from tenant.audit_log
          where tenant_id = $1 and action like 'records.%'`,
      )
    )[0]?.n,
  );

// ---------- the model ----------

type Options = Parameters<MockLanguageModelV4['doGenerate']>[0];
type Result = Awaited<ReturnType<MockLanguageModelV4['doGenerate']>>;
type Step = (options: Options) => Result | Promise<Result>;
const REASONS = {
  end_turn: 'stop',
  tool_use: 'tool-calls',
  refusal: 'content-filter',
} as const;
const result = (content: Result['content'], raw: keyof typeof REASONS): Result => ({
  content,
  finishReason: { raw, unified: REASONS[raw] },
  usage: {
    inputTokens: { total: 100, noCache: 100, cacheRead: 0, cacheWrite: 0 },
    outputTokens: { total: 20, text: 20, reasoning: 0 },
  },
  response: { modelId: 'claude-opus-5-5' },
  warnings: [],
});
const says =
  (text: string): Step =>
  () =>
    result([{ type: 'text', text }], 'end_turn');
const declines: Step = () => result([], 'refusal');
type ToolUse = [name: string, input?: unknown];
/** One step with these calls, one after the other. */
const uses =
  (...calls: ToolUse[]): Step =>
  () =>
    result(
      calls.map(([toolName, input = {}]) => ({
        type: 'tool-call',
        toolCallId: newId(),
        toolName,
        input: JSON.stringify(input),
      })),
      'tool_use',
    );
/** Something happens while the model thinks. */
const during =
  (what: () => void, step: Step): Step =>
  (options) => {
    what();
    return step(options);
  };
const overloaded: Step = () => {
  throw new APICallError({
    message: 'overloaded',
    url: 'https://provider.invalid/v1/messages',
    requestBodyValues: {},
    statusCode: 529,
  });
};
/** The word in a question that the second script answers. */
const THEIRS = 'THEIRS';
/** The steps the model takes from now on; the lists hold what it was sent. */
function scripted(steps: Step[], theirs: Step[] = []) {
  const seen = { prompts: [] as string[], theirs: [] as string[] };
  modelHooks.languageModel = new MockLanguageModelV4({
    doGenerate: async (options) => {
      const prompt = JSON.stringify(options.prompt);
      const [list, script] = prompt.includes(THEIRS)
        ? [seen.theirs, theirs]
        : [seen.prompts, steps];
      const step = script[list.length];
      list.push(prompt);
      if (!step) throw new Error('one request too many');
      return step(options);
    },
  });
  return seen;
}
const propose = (name: string): ToolUse => [
  'propose_create',
  { typeId: FIRM, values: { [FIRM_NAME]: name } },
];

// ---------- the probe: a tool whose body each call names ----------

type Body = (run: ToolRun) => unknown;
const bodies: Body[] = [];
registerAssistantTools({
  name: 'probe',
  description: 'A tool of a test.',
  input: z.object({ body: z.number() }),
  feature: PROBE_FEATURE,
  kind: 'read',
  async execute(_ctx, input, run) {
    await bodies[(input as { body: number }).body]?.(run);
    return { output: 'fine', outcome: 'read', grounds: [] };
  },
});
/** A call of a tool in which `body` happens. */
const inTool = (body: Body): ToolUse => ['probe', { body: bodies.push(body) - 1 }];

/** A turn of the caller that is `working`, with one change saved and one proposed. */
async function working(): Promise<string> {
  const input = message();
  scripted([uses(propose('Saved'), propose('Open')), overloaded]);
  expect(await turnOf('send', input)).toMatchObject({ state: 'working' });
  await asOwner(
    ws.tenantId,
    `update tenant.ai_proposals set state = 'confirmed' where tenant_id = $1::uuid and id = $2::uuid`,
    [(await proposals(input.turnId))[0]?.id],
  );
  return input.turnId;
}

// ---------- the staff's switch ----------

describe('staff switch the assistant off while a turn works', () => {
  const off = () => switched('off');
  const MOMENTS: [when: string, steps: () => Step[], proposed: number, before?: () => void][] = [
    ['before the first step', () => [], 0, off],
    ['in a tool, a proposal after it in the same step', () => [uses(inTool(off), propose('C'))], 0],
    ['after a proposal', () => [uses(propose('C'), inTool(off), propose('D'))], 1],
    [
      'between two steps, as the next one is asked for',
      () => {
        const last = () => {
          pass(5_000);
          world.onModeRead = () => set('off');
        };
        return [uses(inTool(last))];
      },
      0,
    ],
    ['while the model thinks', () => [during(off, uses(propose('C')))], 0],
  ];
  it.each(MOMENTS)(
    '%s: no further request, nothing proposed, and the end tells what was saved and what is open',
    async (_, steps, proposed, before) => {
      const turnId = await working();
      const script = steps();
      const model = scripted(script);
      before?.();
      const ended = await turnOf('continue', { turnId });
      expect(ended).toMatchObject(STOPPED);
      expect(model.prompts).toHaveLength(script.length);
      const states = ['confirmed', 'proposed', ...Array(proposed).fill('proposed')];
      expect((await proposals(turnId)).map(({ state }) => state)).toEqual(states);
      expect(textIn(ended)).toEqual([assistantText('assistant.turn.stopped')]);
      expect(told(ended)).toEqual(states);
      // Going on asks nobody either, also once the assistant is on again.
      switched('on');
      expect(await turnOf('continue', { turnId })).toEqual(ended);
      expect(model.prompts).toHaveLength(script.length);
    },
  );

  it('between the look of `send` and the first step: no request at all', async () => {
    const model = scripted([]);
    world.onCount = off;
    expect(await turnOf('send', message())).toMatchObject(STOPPED);
    expect(model.prompts).toEqual([]);
  });

  it('during a request that is declined: the second model is not asked', async () => {
    vi.stubEnv('AI_FALLBACK_MODEL', 'fallback-model');
    const asked = scripted([declines, says('Second.')]);
    expect(textIn(await turnOf('send', message()))).toEqual(['Second.']);
    expect(asked.prompts).toHaveLength(2);

    const model = scripted([during(off, declines)]);
    const input = message();
    expect(await turnOf('send', input)).toMatchObject(STOPPED);
    expect(model.prompts).toHaveLength(1);
    expect(await proposals(input.turnId)).toEqual([]);
  });

  it('at the worst moment, right after it was read: the last request starts before 5 seconds', async () => {
    const start = world.now;
    const until = (ms: number) => {
      world.now = start + ms;
    };
    const model = scripted([
      during(() => set('off'), uses(inTool(() => until(4_999)))),
      uses(inTool(() => until(5_000))),
    ]);
    expect(await turnOf('send', message())).toMatchObject(STOPPED);
    expect(model.prompts).toHaveLength(2);
  });

  it('while the state of the tenant is read, slowly: the mode is asked once more', async () => {
    const slow = () => {
      // The features are read again too, so the first look at the mode is seconds old after them.
      pass(30_000);
      world.onStateRead = () => switched('off');
    };
    const model = scripted([uses(inTool(slow))]);
    expect(await turnOf('send', message())).toMatchObject(STOPPED);
    expect(model.prompts).toHaveLength(1);
  });
});

describe('the two other modes, set between two steps', () => {
  it('`read_only`: the turn reads on and answers; nothing is proposed, and the model is told', async () => {
    const input = message();
    const model = scripted([
      uses(
        propose('Before'),
        inTool(() => switched('read_only')),
      ),
      uses(['totals', { typeId: FIRM, measures: [{ fn: 'count' }] }], propose('After')),
      says('It can only read now.'),
    ]);
    const was = await saves();
    const turn = await turnOf('send', input);
    expect(turn).toMatchObject({ state: 'done' });
    expect(textIn(turn)).toEqual(['It can only read now.']);
    expect(told(turn)).toEqual(['proposed']);
    expect(await proposals(input.turnId)).toHaveLength(1);
    expect(model.prompts[1]).not.toContain('assistant_read_only');
    expect(model.prompts[2]).toContain('assistant_read_only');
    expect(await saves()).toBe(was);
  });

  it('`ask_always`: the turn goes on, and every change waits for the user', async () => {
    const input = message();
    scripted([
      uses(
        propose('Before'),
        inTool(() => switched('ask_always')),
      ),
      uses(propose('After')),
      says('Please look.'),
    ]);
    const was = await saves();
    const turn = await turnOf('send', input);
    expect(turn).toMatchObject({ state: 'done' });
    expect(told(turn)).toEqual(['proposed', 'proposed']);
    expect((await proposals(input.turnId)).map(({ state }) => state)).toEqual([
      'proposed',
      'proposed',
    ]);
    expect(await saves()).toBe(was);
  });
});

// ---------- one tenant ----------

const onPlatform = (text: string) =>
  withConn('migrator', 'platform', (c) => c.query(text, [ws.tenantId]));

describe('one tenant loses the assistant one second after its state was read', () => {
  const key = (name: string) =>
    [
      `the key ${name}`,
      () => grant(ws.tenantId, { ...FEATURES, [name]: false }),
      () => grant(ws.tenantId, FEATURES),
    ] as const;
  const LOSSES = [
    ...NEEDED.map(key),
    [
      'the right to write, for a bill that is not paid',
      () =>
        onPlatform(
          `insert into platform.tenant_billing (tenant_id, past_due_since, updated_at)
           values ($1::uuid, now() - interval '15 days', now())
           on conflict (tenant_id) do update set past_due_since = excluded.past_due_since`,
        ),
      () =>
        onPlatform(
          'update platform.tenant_billing set past_due_since = null where tenant_id = $1::uuid',
        ),
    ],
    [
      'the workspace itself, closed',
      () => onPlatform(`update platform.tenants set status = 'closed' where id = $1::uuid`),
      () => onPlatform(`update platform.tenants set status = 'active' where id = $1::uuid`),
    ],
  ] as const;

  it.each(LOSSES)(
    '%s: no request and no proposal after 30 seconds, while another tenant goes on',
    async (_, take, giveBack) => {
      const start = world.now;
      const until = (ms: number) => {
        world.now = start + ms;
      };
      const input = message();
      let theirs: Turn | undefined;
      const model = scripted(
        [
          uses(
            inTool(async () => {
              until(1_000);
              await take();
            }),
          ),
          // From the cache: it may be 30 seconds old.
          uses(
            propose('In time'),
            inTool(() => until(29_999)),
          ),
          uses(
            inTool(async () => {
              until(30_000);
              theirs = await turnOf('send', message(`${THEIRS}: and here?`), stranger);
            }),
            propose('Too late'),
          ),
        ],
        [uses(propose('Theirs')), says('Still here.')],
      );
      try {
        expect(await turnOf('send', input)).toMatchObject(STOPPED);
        expect(model.prompts).toHaveLength(3);
        expect(await proposals(input.turnId)).toHaveLength(1);
        expect(theirs && textIn(theirs)).toEqual(['Still here.']);
        expect(model.theirs).toHaveLength(2);
      } finally {
        await giveBack();
      }
    },
  );

  it('a look before a save passes by the cache, and the next request finds what it read', async () => {
    const looks: unknown[] = [];
    const model = scripted([
      uses(
        inTool(async ({ deps }) => {
          looks.push(await deps.state({ fresh: true }));
          await grant(ws.tenantId, { ...FEATURES, 'ai.actions': false });
          looks.push(await deps.state(), await deps.state({ fresh: true }));
        }),
      ),
    ]);
    try {
      expect(await turnOf('send', message())).toMatchObject(STOPPED);
      expect(looks).toEqual([
        { mode: 'on', featuresOn: true, autosave: false },
        { mode: 'on', featuresOn: true, autosave: false },
        { mode: 'on', featuresOn: false, autosave: false },
      ]);
      expect(model.prompts).toHaveLength(1);
    } finally {
      await grant(ws.tenantId, FEATURES);
    }
  });

  it('a slow read of the mode makes the features no older than 30 seconds', async () => {
    const slow = async () => {
      await grant(ws.tenantId, { ...FEATURES, 'ai.actions': false });
      pass(28_000);
      world.onModeRead = () => pass(4_000);
    };
    const model = scripted([uses(inTool(slow))]);
    try {
      expect(await turnOf('send', message())).toMatchObject(STOPPED);
      expect(model.prompts).toHaveLength(1);
    } finally {
      await grant(ws.tenantId, FEATURES);
    }
  });
});

// ---------- what the switch does not end, and the files ----------

describe('a file for the assistant', () => {
  let s: Space;
  beforeAll(async () => {
    s = await space();
  }, 60_000);
  beforeEach(() => {
    useLocalStore();
  });
  const files = (verb: 'add' | 'get' | 'remove', fileId: string) =>
    app.as(s.owner.session, s.host).call(`assistantFiles.${verb}`, { fileId });
  /** Every row, audit row and event (each job is started by one) of the workspace. */
  const everything = () =>
    inTenant(
      s,
      `select (select count(*)::int from tenant.assistant_files) as files,
              (select count(*)::int from tenant.audit_log) as audits,
              (select count(*)::int from tenant.outbox) as events`,
    );

  it.each(MODES)('with the mode `%s`: `add` is refused in `off` alone', async (mode) => {
    const [given, fresh] = [
      await upload(s, { by: s.owner.id }),
      await upload(s, { by: s.owner.id }),
    ];
    expect((await files('add', given)).status).toBe(200);
    switched(mode);
    const was = await everything();
    const added = await files('add', fresh);
    if (mode === 'off') {
      const refused = {
        status: 422,
        data: { code: 'VALIDATION', data: { issues: [{ path: '', code: 'assistant_off' }] } },
      };
      expect(added).toMatchObject(refused);
      // Nothing is looked up: a file that is not there is refused alike.
      expect(await files('add', newId())).toMatchObject(refused);
      expect(await givenRow(s, fresh)).toBeUndefined();
      expect(await everything()).toEqual(was);
    } else {
      expect(added).toEqual({ status: 200, data: { state: 'ready', kind: 'text' } });
      expect(await givenRow(s, fresh)).toMatchObject({ user_id: s.owner.id });
    }
    expect(await files('get', given)).toMatchObject({ status: 200, data: { state: 'ready' } });
    expect(await files('remove', given)).toEqual({ status: 200, data: { removed: true } });
    expect(await givenRow(s, given)).toBeUndefined();
  });
});

describe('the chat of before is not the assistant', () => {
  const ask = () => call('ai.ask', { messages: [{ role: 'user', content: 'Which firms?' }] });
  const converse = () =>
    call('ai.converse', { conversationId: null, messageId: newId(), text: 'Which firms?' });

  it('`ai.ask` and `ai.converse` answer in every mode: their stop is the key `ai.chat`', async () => {
    setMockFixtures([{ match: 'Which firms?', steps: [{ text: 'None yet.' }] }]);
    for (const mode of MODES) {
      switched(mode);
      expect(await ask(), mode).toMatchObject({
        status: 200,
        data: { answer: 'None yet.', stopped: 'done' },
      });
      expect(await converse(), mode).toMatchObject({
        status: 200,
        data: { message: { parts: [{ kind: 'text', text: 'None yet.' }], stopped: 'done' } },
      });
    }
  });

  it('without `ai.chat` both are refused, whatever the mode', async () => {
    await grant(ws.tenantId, { ...FEATURES, 'ai.chat': false });
    try {
      pass(30_000);
      for (const mode of MODES) {
        switched(mode);
        expect(await ask(), mode).toMatchObject({ status: 404, data: { code: 'NOT_FOUND' } });
        expect(await converse(), mode).toMatchObject({
          status: 422,
          data: { data: { issues: [{ path: '', code: 'feature_off' }] } },
        });
      }
    } finally {
      await grant(ws.tenantId, FEATURES);
    }
  });
});

// ---------- the front door ----------

describe('while four turns of a tenant think', () => {
  it('`cancel` answers at once: limits are observed, so the front door holds nobody back', async () => {
    let release = () => {};
    const held = new Promise<void>((resolve) => {
      release = resolve;
    });
    let thinking = 0;
    modelHooks.languageModel = new MockLanguageModelV4({
      doGenerate: async (options) => {
        thinking += 1;
        await held;
        return says('Done.')(options);
      },
    });
    const from = usage.length;
    const mine = [message(), message()];
    const sent = [me, me, colleague, colleague].map((member, i) =>
      turnOf('send', mine[i] ?? message(), member),
    );
    try {
      await vi.waitFor(() => expect(thinking).toBe(4), { timeout: 15_000 });
      expect(door.inFlight(ws.tenantId)).toBe(4);
      const cancelled = await turnOf('cancel', { turnId: mine[0]?.turnId });
      expect(cancelled).toMatchObject({ state: 'cancelled' });
      expect(thinking).toBe(4);
      expect(door.inFlight(ws.tenantId)).toBeGreaterThanOrEqual(4);
      expect(door.waiting(ws.tenantId)).toBe(0);
    } finally {
      release();
    }
    const states = (await Promise.all(sent)).map(({ state }) => state);
    expect(states).toEqual(['cancelled', 'done', 'done', 'done']);
    // Where limits are enforced, this request would have waited (docs/HUMAN_TODO.md 12.T06C-3).
    await vi.waitFor(() =>
      expect(usage.slice(from).map(({ metric }) => metric)).toContain('over.db.concurrent'),
    );
  });
});
