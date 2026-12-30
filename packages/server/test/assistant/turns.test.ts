// One call of a turn (TAS1S02e): the AI SDK's own loop runs with a scripted model against the real
// table, and a scripted clock moves the time limits of the SDK: a model that "takes" 21 seconds is cut
// off by the limit itself. A model of this file asks at every request that no transaction is open.
import { setTenantWorkLimit, TenantBusyError, tenantWorkInUse } from '@erp/db';
import { newId } from '@erp/db/id';
import { setTenantWorkWaitMs } from '@erp/db/testing';
import { APICallError } from 'ai';
import { MockLanguageModelV4 } from 'ai/test';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { z } from 'zod';
import { ModelUnavailableError, modelHooks, runModelSteps } from '../../src/adapters/model.ts';
import { collectGrounds } from '../../src/ai/grounds.ts';
import { microUsdOf, TURN_LIMITS } from '../../src/assistant/turns/budget.ts';
import {
  type CallInput,
  type CallOutcome,
  runCall,
  type TurnDeps,
} from '../../src/assistant/turns/call.ts';
import { ASSISTANT_LAST_STEP, assistantSystem } from '../../src/assistant/turns/prompt.ts';
import {
  CALLS_MAX_BYTES,
  cancelTurn,
  type Lease,
  MODEL_CALLS,
  readTurn,
  TurnLostError,
  type TurnRow,
  takeLease,
} from '../../src/assistant/turns/store.ts';
import {
  registerAssistantTools,
  STEP_RESULTS_MAX_BYTES,
  TOOL_RESULT_MAX_BYTES,
  type ToolAnswer,
  type ToolRun,
} from '../../src/assistant/turns/tools.ts';
import type { TenantContext } from '../../src/middleware/context.ts';
import { UsageCounters } from '../../src/usage.ts';
import { contextOf } from '../ai/actions-support.ts';
import { crmWorkspace } from '../procedures/support.ts';
import {
  asOwner,
  changeRow,
  leasedTurn,
  leaseOver,
  storedRow,
  type TurnUser,
  trailOf,
} from './turns-support.ts';

// The real run, watched: what a call asks of the adapter is part of this step.
vi.mock('../../src/adapters/model.ts', async (importOriginal) => {
  const real = await importOriginal<typeof import('../../src/adapters/model.ts')>();
  return { ...real, runModelSteps: vi.fn(real.runModelSteps) };
});

const FEATURE = 'test.turns';
const TYPE = newId();
let user: TurnUser;
let ctx: TenantContext;

// ---------- the probe: a tool whose body each test sets ----------

const read = (output: unknown = 'fine', id = newId()): ToolAnswer => ({
  output,
  outcome: 'read',
  grounds: [{ typeId: TYPE, id }],
});
type Body = (run: ToolRun, input: unknown) => Promise<ToolAnswer>;
let body: Body;
registerAssistantTools({
  name: 'probe',
  description: 'A tool of a test.',
  input: z.object({}).loose(),
  feature: FEATURE,
  kind: 'read',
  execute: (_ctx, input, run) => body(run, input),
});

beforeAll(async () => {
  const ws = await crmWorkspace('standard');
  const { userId } = ws.members.admin;
  ctx = await contextOf(ws, ws.members.admin, [FEATURE]);
  user = {
    tenantId: ws.tenantId,
    db: ws.db,
    userId,
    actor: { userId, staffId: null, requestId: 'test.turns' },
  };
}, 120_000);

// ---------- the clock and the model ----------

/** Milliseconds since the request of the call arrived. */
let clock = 0;
const pass = (ms: number) => {
  clock += ms;
  vi.advanceTimersByTime(ms);
};

beforeEach(() => {
  clock = 0;
  body = async () => read();
  for (const name of ['ANTHROPIC_API_KEY', 'AI_BEDROCK_REGION', 'AI_FALLBACK_MODEL']) {
    vi.stubEnv(name, '');
  }
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
  // The one timer no test can set, on the timers a test can.
  vi.spyOn(AbortSignal, 'timeout').mockImplementation((ms) => {
    const controller = new AbortController();
    const reason = new DOMException('The operation was aborted due to timeout', 'TimeoutError');
    setTimeout(() => controller.abort(reason), ms);
    return controller.signal;
  });
  vi.mocked(runModelSteps).mockClear();
});
afterEach(async () => {
  vi.useRealTimers();
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  modelHooks.languageModel = null;
  // Nothing of one test takes a place of the user in the next.
  await asOwner(
    user.tenantId,
    `update tenant.assistant_turns set updated_at = now() - interval '1 hour',
       lease_until = case when lease_id is not null then now() - interval '1 second' end
      where tenant_id = $1`,
  );
});

type Options = Parameters<MockLanguageModelV4['doGenerate']>[0];
type Result = Awaited<ReturnType<MockLanguageModelV4['doGenerate']>>;
type Step = (options: Options) => Result | Promise<Result>;

const MODEL = 'claude-opus-5-5';
interface Spent {
  input?: number;
  output?: number;
  model?: string;
}
const result = (
  content: Result['content'],
  raw: 'end_turn' | 'tool_use' | 'refusal' | 'max_tokens',
  { input = 100, output = 20, model = MODEL }: Spent = {},
): Result => ({
  content,
  finishReason: {
    raw,
    unified: (
      {
        end_turn: 'stop',
        tool_use: 'tool-calls',
        refusal: 'content-filter',
        max_tokens: 'length',
      } as const
    )[raw],
  },
  usage: {
    inputTokens: { total: input, noCache: input, cacheRead: 0, cacheWrite: 0 },
    outputTokens: { total: output, text: output, reasoning: 0 },
  },
  response: { modelId: model },
  warnings: [],
});
const text = (value: string) => [{ type: 'text' as const, text: value }];
const says = (value: string, spent?: Spent) => () => result(text(value), 'end_turn', spent);
const cutShort = (value: string) => () => result(value ? text(value) : [], 'max_tokens');
const declines = () => result([], 'refusal');
const call = (toolName: string, input: string) => ({
  type: 'tool-call' as const,
  toolCallId: newId(),
  toolName,
  input,
});
const probes = (count = 1, spent?: Spent, words = '') => {
  return () =>
    result(
      [
        ...(words ? text(words) : []),
        ...Array.from({ length: count }, (_, i) => call('probe', JSON.stringify({ i }))),
      ],
      'tool_use',
      spent,
    );
};
/** The step after so much time, or cut off by the limit that comes first. */
const after =
  (ms: number, step: Step = says('Late.')): Step =>
  (options) => {
    for (let left = ms; left > 0 && !options.abortSignal?.aborted; left -= 1) pass(1);
    options.abortSignal?.throwIfAborted();
    return step(options);
  };
const refusedWith =
  (statusCode: number | undefined, message = 'SECRET-1', headers?: Record<string, string>): Step =>
  () => {
    throw new APICallError({
      message,
      url: 'https://provider.invalid/v1/messages',
      requestBodyValues: { prompt: 'SECRET-1' },
      ...(statusCode ? { statusCode } : {}),
      ...(headers ? { responseHeaders: headers } : {}),
    });
  };

// ---------- one call ----------

interface Turn {
  row: TurnRow;
  lease: Lease;
}
interface More extends Partial<CallInput> {
  /** When in the call it begins. */
  at?: number;
  deps?: Partial<TurnDeps>;
  ctx?: Partial<TenantContext>;
}
const QUESTION = [{ role: 'user' as const, content: 'Which deals close this week?' }];

/** Runs one call with a model that takes these steps; one request too many throws. */
async function work(turn: Turn, steps: Step[], more: More = {}) {
  const { at = 0, deps, ctx: over, ...input } = more;
  clock = at;
  const requests: Options[] = [];
  modelHooks.languageModel = new MockLanguageModelV4({
    doGenerate: async (options) => {
      requests.push(options);
      expect(tenantWorkInUse(user.tenantId)).toBe(0);
      const step = steps[requests.length - 1];
      if (!step) throw new Error('one request too many');
      return step(options);
    },
  });
  const usage = new UsageCounters();
  const settled = await runCall(
    { ...ctx, usage, ...over },
    { ...turn, messages: QUESTION, grounds: collectGrounds(), startedAt: 0, ...input },
    {
      state: async () => ({ mode: 'on', featuresOn: true }),
      text: async () => 'Stopped.',
      now: () => clock,
      ...deps,
    },
  ).then(
    (outcome) => ({ outcome, error: undefined }),
    (error: unknown) => ({ outcome: undefined, error }),
  );
  const counted = (name: string) =>
    usage.items(user.tenantId, new Date()).find(({ metric }) => metric === name)?.value ?? 0;
  const [tokens, unmetered] = [counted('ai_tokens'), counted('ai_turns_unmetered')];
  return { ...settled, asked: requests.length, requests, tokens, unmetered };
}

const start = (): Promise<Turn> => leasedTurn(user);
/** A new turn with these values in its row. */
async function startWith(sets: string): Promise<Turn> {
  const { row, lease } = await start();
  await changeRow(user, row.id, sets);
  return { row: await now(row.id), lease };
}
const now = async (id: string) => (await readTurn(user.db, user.userId, id)) as TurnRow;
/** The next call of a turn that was given back. */
async function next({ row }: Turn): Promise<Turn> {
  const taken = await takeLease(user.db, user.actor, row.id);
  if (!('lease' in taken)) throw new Error(`no lease: ${taken.none}`);
  return taken;
}
const writes = async ({ row }: Turn) =>
  (await trailOf(user, row.id)).audit.map(({ action }) => action.replace('assistant.turn_', ''));
const lastOf = (outcome: CallOutcome | undefined) => {
  if (!outcome || !('last' in outcome)) throw new Error('no last');
  return outcome.last;
};
/** What a step cut off before its end is counted as, for the first step of a call. */
const firstEstimate = () =>
  Math.ceil((assistantSystem(ctx).length + JSON.stringify(QUESTION).length) / 4);
const attempts = () => vi.mocked(runModelSteps).mock.calls.map(([input]) => input.attempt);

// ---------- an answer ----------

describe('an answer', () => {
  it('after three reads: one write for them, and the last step is in `last` alone', async () => {
    const turn = await start();
    const grounds = collectGrounds();
    const { outcome, asked, tokens } = await work(turn, [probes(3), says('Two deals.')], {
      grounds,
    });
    expect(outcome).toEqual({
      kind: 'answer',
      text: 'Two deals.',
      stopped: 'done',
      model: MODEL,
      last: {
        calls: [],
        counters: { steps: 1, toolCalls: 0, tokens: 120, costMicroUsd: 800 },
        grounds: grounds.result(),
        parts: [],
        cutSteps: 0,
        declined: false,
        unused: false,
      },
    });
    expect([asked, tokens]).toEqual([2, 240]);
    expect(await writes(turn)).toEqual(['start', 'calls']);
    const row = await now(turn.row.id);
    expect(row).toMatchObject({ steps: 1, toolCalls: 3, tokens: 120, costMicroUsd: 800 });
    expect(row.calls.map(({ n, outcome: of }) => [n, of])).toEqual(
      [1, 2, 3].map((n) => [n, 'read']),
    );
    expect(row.grounds[TYPE]).toHaveLength(3);
    // The lease is still held.
    expect(row.leaseId).toBe(turn.lease.leaseId);
  });

  it('asks the adapter with the bounds of this call, once', async () => {
    const turn = await startWith('steps = 4');
    const { requests } = await work(turn, [says('Yes.')], { at: 7_000 });
    expect(vi.mocked(runModelSteps).mock.calls).toHaveLength(1);
    expect(vi.mocked(runModelSteps).mock.calls[0]?.[0]).toMatchObject({
      task: 'assistant',
      route: 'default',
      attempt: 'primary',
      maxSteps: TURN_LIMITS.steps - 4,
      stepTimeoutMs: 18_000,
      timeoutMs: 18_000,
      toolCallConcurrency: 1,
      maxRetries: 0,
      onRefusal: 'return',
      lastStepNote: ASSISTANT_LAST_STEP,
    });
    expect(requests[0]?.toolChoice).toEqual({ type: 'auto' });
    const last = await work(await start(), [says('Yes.')], { lastStepOnly: true });
    expect(last.requests[0]?.toolChoice).toEqual({ type: 'none' });
  });

  it('gives a tool the call it runs in, and the parts it shows go with its entry', async () => {
    const turn = await start();
    const part = { kind: 'page' as const, pageId: newId() };
    let seen: ToolRun | undefined;
    body = async (run) => {
      seen = run;
      return { output: { shown: true }, outcome: 'shown', part, grounds: [] };
    };
    const state = vi.fn(async () => ({ mode: 'on' as const, featuresOn: true }));
    await work(turn, [probes(), says('There.')], { deps: { state }, holdsValues: true });
    expect(seen?.deps.state).toBe(state);
    expect(seen).toMatchObject({ holdsValues: true, waiting: [], shown: [] });
    expect(seen?.held.row.parts).toEqual([part]);
    expect((await now(turn.row.id)).parts).toEqual([part]);
  });

  it('cut at the output limit is the text with `step_limit`; without a text it is stopped', async () => {
    expect((await work(await start(), [cutShort('Half an')])).outcome).toMatchObject({
      kind: 'answer',
      text: 'Half an',
      stopped: 'step_limit',
    });
    expect((await work(await start(), [cutShort('')])).outcome).toMatchObject({
      kind: 'stopped',
      code: 'limit_tokens',
    });
  });

  it('of a model without a price costs what the dearest would', async () => {
    const { outcome } = await work(await start(), [says('Yes.', { model: 'new-model' })]);
    const usage = { input: 100, output: 20, cacheRead: 0, cacheWrite: 0 };
    const cost = lastOf(outcome).counters.costMicroUsd;
    expect(cost).toBe(microUsdOf('claude-fable-5-2', usage));
    expect(cost).toBeGreaterThan(microUsdOf(MODEL, usage));
  });
});

// ---------- the time ----------

describe('the time of a call', () => {
  it('starts no step from second 13 on, neither the first nor a further one', async () => {
    const late = await start();
    expect(await work(late, [], { at: 13_000 })).toMatchObject({
      outcome: { kind: 'working', why: 'time' },
      asked: 0,
    });
    expect((await now(late.row.id)).leaseId).toBeNull();
    expect((await work(await start(), [says('Just.')], { at: 12_999 })).asked).toBe(1);

    const turn = await start();
    body = async () => {
      pass(3_000);
      return read();
    };
    const { outcome, asked } = await work(turn, [after(10_000, probes())]);
    expect([outcome, asked]).toEqual([{ kind: 'working', why: 'time' }, 1]);
    expect(await writes(turn)).toEqual(['start', 'calls', 'release']);
    expect(await now(turn.row.id)).toMatchObject({ steps: 1, tokens: 120, leaseId: null });
  });

  it('cuts a step of 21 seconds at 20: slow once, then the turn is stopped', async () => {
    const turn = await start();
    const first = await work(turn, [after(21_000)]);
    expect(first.outcome).toEqual({ kind: 'working', why: 'slow' });
    expect(clock).toBe(20_000);
    expect(await now(turn.row.id)).toMatchObject({
      cutSteps: 1,
      steps: 0,
      tokens: firstEstimate(),
      leaseId: null,
    });
    const second = await work(await next(turn), [after(21_000)]);
    expect(second.outcome).toMatchObject({ kind: 'stopped', code: 'slow', last: { cutSteps: 2 } });
  });

  it('cuts everything at second 25, whatever the step still had', async () => {
    const turn = await start();
    const { outcome, tokens } = await work(turn, [after(9_000, probes()), after(21_000)]);
    expect(clock).toBe(25_000);
    expect(outcome).toEqual({ kind: 'working', why: 'slow' });
    // The first step as the provider counted it, the second by estimate, each once.
    expect(tokens).toBeGreaterThan(120 + firstEstimate());
    expect(await now(turn.row.id)).toMatchObject({ tokens, steps: 1, cutSteps: 1 });
  });

  it('does not call a step slow that had 12 seconds', async () => {
    const turn = await start();
    const { outcome, tokens } = await work(turn, [after(21_000)], { at: 12_900 });
    expect(clock).toBe(25_000);
    expect(outcome).toEqual({ kind: 'working', why: 'time' });
    // What it cost is counted all the same.
    expect(tokens).toBe(firstEstimate());
    expect(await now(turn.row.id)).toMatchObject({ cutSteps: 0, tokens: firstEstimate() });
  });

  it('measures the time of the step that was cut, not of the first one', async () => {
    const turn = await start();
    const { outcome } = await work(turn, [after(11_000, probes()), after(21_000)]);
    expect(clock).toBe(25_000);
    expect(outcome).toEqual({ kind: 'working', why: 'time' });
    expect((await now(turn.row.id)).cutSteps).toBe(0);
  });

  it('forgets a slow step after a finished one, also when the call is killed after its write', async () => {
    const turn = await start();
    await work(turn, [after(21_000)]);
    let looks = 0;
    await new Promise<void>((killed) => {
      const state = async () => {
        looks += 1;
        if (looks === 2) {
          killed();
          await new Promise(() => {});
        }
        return { mode: 'on' as const, featuresOn: true };
      };
      void next(turn).then((held) => work(held, [probes()], { deps: { state } }));
    });
    expect((await now(turn.row.id)).cutSteps).toBe(0);
    await leaseOver(user, turn.row.id);
    const { outcome } = await work(await next(turn), [after(21_000)]);
    expect(outcome).toEqual({ kind: 'working', why: 'slow' });
    expect((await now(turn.row.id)).cutSteps).toBe(1);
  });

  it('gives the turn back when a tool outlives the step', async () => {
    const turn = await start();
    body = async () => {
      pass(21_000);
      return read();
    };
    const { outcome, tokens } = await work(turn, [probes()]);
    expect(outcome).toEqual({ kind: 'working', why: 'time' });
    expect(tokens).toBe(120);
    expect(await now(turn.row.id)).toMatchObject({ steps: 1, toolCalls: 1, cutSteps: 0 });
  });

  it('cuts a step between two of its tools: the read that ended is kept, the next one is not run', async () => {
    const turn = await start();
    let ran = 0;
    body = async () => {
      ran += 1;
      pass(21_000);
      return read();
    };
    const { outcome, asked } = await work(turn, [probes(2)]);
    expect(outcome).toEqual({ kind: 'working', why: 'slow' });
    expect([asked, ran]).toEqual([1, 1]);
    const row = await now(turn.row.id);
    expect(row).toMatchObject({
      steps: 0,
      toolCalls: 1,
      tokens: firstEstimate(),
      cutSteps: 1,
      leaseId: null,
    });
    expect(row.calls.map(({ outcome: of }) => of)).toEqual(['read']);
    expect(row.grounds[TYPE]).toHaveLength(1);
  });
});

// ---------- tokens of a step without an end ----------

describe('the tokens of a step without an end', () => {
  it('are estimated once when our own end cut it, though nothing is written, and counted as one estimate', async () => {
    const turn = await start();
    let held: ToolRun | undefined;
    let cutBySignal: boolean | undefined;
    body = async (run) => {
      held = run;
      return read();
    };
    const { outcome, tokens, unmetered } = await work(turn, [
      probes(),
      (options) => {
        held?.end('cancelled');
        cutBySignal = options.abortSignal?.aborted;
        options.abortSignal?.throwIfAborted();
        return says('Too late.')();
      },
    ]);
    expect(cutBySignal).toBe(true);
    expect(outcome).toEqual({ kind: 'cancelled' });
    expect(tokens).toBeGreaterThan(120 + firstEstimate());
    expect(tokens).toBeLessThan(120 + firstEstimate() + 500);
    expect(unmetered).toBe(1);
    expect(await writes(turn)).toEqual(['start', 'calls']);
  });

  it.each([429, 529, 400])('are none when the provider answered %i', async (status) => {
    const turn = await startWith('cut_steps = 1');
    const { tokens, unmetered } = await work(turn, [refusedWith(status)]);
    expect([tokens, unmetered]).toEqual([0, 0]);
    expect(await now(turn.row.id)).toMatchObject({ tokens: 0, cutSteps: 1 });
  });

  it('are counted when the connection broke, and the steps before it only once', async () => {
    const turn = await start();
    const { tokens, error, unmetered } = await work(turn, [probes(), refusedWith(200)]);
    expect(unmetered).toBe(1);
    expect(error).toBeInstanceOf(ModelUnavailableError);
    const row = await now(turn.row.id);
    expect(row.tokens).toBe(tokens);
    expect(tokens).toBeGreaterThan(120 + firstEstimate());
    const again = await work(await start(), [probes(), refusedWith(500)]);
    expect(again.error).toMatchObject({ tokens: 120 });
    expect([again.tokens, again.unmetered]).toEqual([120, 0]);
  });
});

// ---------- a run that must end ----------

type Ending = 'lost' | 'cancelled' | 'off' | 'busy';
const OUTCOMES: Record<Ending, object> = {
  lost: { kind: 'lost' },
  cancelled: { kind: 'cancelled' },
  off: { kind: 'stopped', code: 'assistant_off' },
  busy: { kind: 'working', why: 'busy', retryAfterMs: 1_000 },
};
const ENDINGS = Object.keys(OUTCOMES) as Ending[];

/** Makes it so in the database, or in what `state` answers from now on. */
async function happens(ending: Ending, turn: Turn, set: (state: TurnDeps['state']) => void) {
  if (ending === 'cancelled') await cancelTurn(user.db, user.actor, turn.row.id);
  else if (ending === 'lost') {
    await leaseOver(user, turn.row.id);
    await next(turn);
  } else if (ending === 'off') set(async () => ({ mode: 'off', featuresOn: true }));
  else {
    set(async () => {
      throw new TenantBusyError();
    });
  }
}

describe('a run that must end', () => {
  const later = vi.fn();
  beforeEach(() => later.mockReset());

  it.each(ENDINGS)(
    '%s, found in a tool: no further tool and no further request',
    async (ending) => {
      const turn = await start();
      body = async (run, input) => {
        if ((input as { i: number }).i > 0) later();
        if (ending === 'off') run.end('off');
        else if (ending === 'busy') throw new TenantBusyError();
        else throw new TurnLostError(ending === 'lost' ? 'lease' : 'cancelled');
        return read();
      };
      const { outcome, asked } = await work(turn, [probes(2), says('No.')]);
      expect(outcome).toMatchObject(OUTCOMES[ending]);
      expect(asked).toBe(1);
      expect(later).not.toHaveBeenCalled();
      expect(await writes(turn)).toEqual(ending === 'busy' ? ['start', 'release'] : ['start']);
    },
  );

  it.each(ENDINGS)('%s, between tool and step: no further request', async (ending) => {
    const turn = await start();
    let state: TurnDeps['state'] = async () => ({ mode: 'on', featuresOn: true });
    let then: unknown;
    body = async () => {
      await happens(ending, turn, (value) => {
        state = value;
      });
      then = await storedRow(user, turn.row.id);
      return read();
    };
    const { outcome, asked, tokens } = await work(turn, [probes(), says('No.')], {
      deps: { state: () => state() },
    });
    expect(outcome).toMatchObject(OUTCOMES[ending]);
    expect([asked, tokens]).toEqual([1, 120]);
    if (ending === 'lost' || ending === 'cancelled') {
      expect(await storedRow(user, turn.row.id)).toEqual(then);
    } else {
      // The step was stored before `state` was asked; `last` does not hold it again.
      expect(await now(turn.row.id)).toMatchObject({ steps: 1, tokens: 120, attempts: 1 });
    }
    if (ending === 'off') expect(lastOf(outcome).counters.tokens).toBe(0);
  });

  it.each(ENDINGS)('%s, before the first step: no request at all', async (ending) => {
    const turn = await start();
    let state: TurnDeps['state'] = async () => ({ mode: 'on', featuresOn: true });
    await happens(ending, turn, (value) => {
      state = value;
    });
    const before = await storedRow(user, turn.row.id);
    const { outcome, asked } = await work(turn, [], { deps: { state } });
    expect(outcome).toMatchObject(OUTCOMES[ending]);
    expect(asked).toBe(0);
    if (ending === 'busy') {
      // Such a call does not count.
      expect(await now(turn.row.id)).toMatchObject({ attempts: 0, leaseId: null });
    } else expect(await storedRow(user, turn.row.id)).toEqual(before);
  });

  it('ends too when the features are gone', async () => {
    const state = async () => ({ mode: 'on' as const, featuresOn: false });
    const { outcome, asked } = await work(await start(), [], { deps: { state } });
    expect(outcome).toMatchObject({ kind: 'stopped', code: 'assistant_off' });
    expect(asked).toBe(0);
  });

  it('an unknown error of a tool: `internal`, reported by its kind only', async () => {
    const sent = vi.fn(async (_url: string, _init: { body: string }) => new Response('{}'));
    vi.stubGlobal('fetch', sent);
    vi.stubEnv('SENTRY_DSN', 'https://k@report.invalid/1');
    body = async () => {
      throw new RangeError('SECRET-1');
    };
    const { outcome, asked } = await work(await start(), [probes()]);
    expect(outcome).toMatchObject({
      kind: 'failed',
      code: 'internal',
      last: { counters: { steps: 1, tokens: 120 } },
    });
    expect(asked).toBe(1);
    expect(sent).toHaveBeenCalledTimes(1);
    expect(sent.mock.calls[0]?.[1].body).toContain('RangeError');
    expect(sent.mock.calls[0]?.[1].body).not.toContain('SECRET-1');
  });

  it('a turn without room for its entries: `calls_full`, from the write and from the release', async () => {
    const full = `calls = jsonb_build_array(jsonb_build_object('n', 1, 'name', 'probe',
      'input', repeat('x', ${CALLS_MAX_BYTES - 100}), 'outcome', 'read'))`;
    const turn = await startWith(full);
    const written = await work(turn, [probes()]);
    expect(written.outcome).toMatchObject({ kind: 'stopped', code: 'calls_full' });
    expect(lastOf(written.outcome)).toMatchObject({ counters: { steps: 1, toolCalls: 1 } });
    expect(written.asked).toBe(1);

    const other = await startWith(full);
    let ran = 0;
    body = async () => {
      ran += 1;
      if (ran === 2) throw new TenantBusyError();
      return read();
    };
    const released = await work(other, [probes(2)]);
    expect(released.outcome).toMatchObject({ kind: 'stopped', code: 'calls_full' });
    expect(lastOf(released.outcome).calls).toHaveLength(1);
    expect((await now(other.row.id)).leaseId).toBe(other.lease.leaseId);
  });

  it('a database with no place left, also for giving the lease back: still `working`', async () => {
    vi.useRealTimers();
    setTenantWorkWaitMs(20);
    const turn = await start();
    let free = () => {};
    let holding: Promise<void> | undefined;
    body = async () => {
      setTenantWorkLimit(user.tenantId, { max: 1, enforce: true });
      await new Promise<void>((held) => {
        const gate = new Promise<void>((open) => {
          free = open;
        });
        holding = user.db.read(async () => {
          held();
          await gate;
        });
      });
      return read();
    };
    try {
      const { outcome, asked } = await work(turn, [probes()]);
      expect(outcome).toEqual({ kind: 'working', why: 'busy', retryAfterMs: 10_000 });
      expect(asked).toBe(1);
    } finally {
      free();
      await holding;
      setTenantWorkLimit(user.tenantId, { max: 4, enforce: false });
      setTenantWorkWaitMs(null);
    }
    expect(await now(turn.row.id)).toMatchObject({ steps: 0, leaseId: turn.lease.leaseId });
  });
});

// ---------- the provider ----------

describe('the provider', () => {
  it('that is overloaded leaves the turn working after one request; the call does not count', async () => {
    const turn = await start();
    const { outcome, asked } = await work(turn, [
      refusedWith(429, 'slow down', { 'retry-after': '30' }),
    ]);
    expect(outcome).toEqual({ kind: 'working', why: 'busy', retryAfterMs: 10_000 });
    expect(asked).toBe(1);
    expect(await now(turn.row.id)).toMatchObject({
      state: 'working',
      attempts: 0,
      cutSteps: 0,
      leaseId: null,
    });
    const other = await start();
    await work(other, [probes(), refusedWith(529)]);
    expect((await now(other.row.id)).attempts).toBe(1);
  });

  it.each([500, undefined])(
    'that is down (%s): thrown on, the lease given back',
    async (status) => {
      const turn = await start();
      const { error, asked } = await work(turn, [refusedWith(status)]);
      expect(error).toBeInstanceOf(ModelUnavailableError);
      expect(error).toMatchObject({ reason: 'provider' });
      expect(String(error)).not.toContain('SECRET-1');
      expect(asked).toBe(1);
      expect(await now(turn.row.id)).toMatchObject({ state: 'working', leaseId: null });
    },
  );

  it('that has no route: failed, without a request', async () => {
    vi.stubEnv('AI_BEDROCK_REGION', 'us-east-1');
    const turn = await start();
    const running = work(turn, [], { ctx: { features: [FEATURE, 'ai.route_eu'] } });
    // `work` sets the model of the test, which would answer for every route.
    modelHooks.languageModel = null;
    expect(await running).toMatchObject({
      outcome: { kind: 'failed', code: 'ai_route' },
      asked: 0,
    });
  });

  it.each([1, 3])(
    'that refuses a prompt as too long in step %i: `ai_request`, nothing thrown',
    async (at) => {
      const sent = vi.fn(async (_url: string, _init: { body: string }) => new Response('{}'));
      vi.stubGlobal('fetch', sent);
      vi.stubEnv('SENTRY_DSN', 'https://k@report.invalid/1');
      const turn = await start();
      const steps = [probes(), probes()].slice(0, at - 1);
      const { outcome, error, asked } = await work(turn, [
        ...steps,
        refusedWith(400, 'prompt is too long: SECRET-1'),
      ]);
      expect(error).toBeUndefined();
      expect(outcome).toMatchObject({ kind: 'failed', code: 'ai_request' });
      expect(asked).toBe(at);
      const row = await now(turn.row.id);
      expect(row.calls).toHaveLength(at - 1);
      expect(row.leaseId).toBe(turn.lease.leaseId);
      expect(sent).toHaveBeenCalledTimes(1);
      expect(sent.mock.calls[0]?.[1].body).toContain('status 400');
      expect(sent.mock.calls[0]?.[1].body).not.toMatch(/SECRET-1|too long/);
    },
  );
});

// ---------- declined ----------

describe('a model that declines', () => {
  beforeEach(() => vi.stubEnv('AI_FALLBACK_MODEL', 'fallback-model'));

  it('on an empty turn: the fallback model is asked in the same call', async () => {
    const turn = await start();
    const { outcome, tokens } = await work(turn, [declines, says('Yes.')]);
    expect(outcome).toMatchObject({ kind: 'answer', text: 'Yes.', stopped: 'done' });
    expect(attempts()).toEqual(['primary', 'fallback']);
    expect(tokens).toBe(240);
    expect(await now(turn.row.id)).toMatchObject({ steps: 1, tokens: 120 });
  });

  it('is not followed by the fallback model after a stop, a cancel or the time', async () => {
    let looks = 0;
    const state = async () => {
      looks += 1;
      return { mode: looks > 1 ? ('off' as const) : ('on' as const), featuresOn: true };
    };
    const off = await work(await start(), [declines], { deps: { state } });
    expect([off.outcome, off.asked]).toMatchObject([{ code: 'assistant_off' }, 1]);
    const turn = await start();
    const cancelled = await work(turn, [
      async () => {
        await cancelTurn(user.db, user.actor, turn.row.id);
        return declines();
      },
    ]);
    expect([cancelled.outcome, cancelled.asked]).toEqual([{ kind: 'cancelled' }, 1]);
    const late = await start();
    const { outcome, asked } = await work(late, [after(13_000, declines)]);
    expect([outcome, asked]).toEqual([{ kind: 'working', why: 'declined' }, 1]);
    expect((await now(late.row.id)).code).toBe('declined');
  });

  it('after a tool: the next call asks the fallback model, and so does every later one', async () => {
    const turn = await start();
    const { outcome } = await work(turn, [probes(), declines]);
    expect(outcome).toEqual({ kind: 'working', why: 'declined' });
    expect(await now(turn.row.id)).toMatchObject({ code: 'declined', steps: 2, leaseId: null });
    vi.mocked(runModelSteps).mockClear();
    const second = await work(await next(turn), [after(13_000, probes())]);
    expect(second.outcome).toEqual({ kind: 'working', why: 'time' });
    const last = await work(await next(turn), [says('Yes.')]);
    expect(last.outcome).toMatchObject({ kind: 'answer', stopped: 'done' });
    expect(attempts()).toEqual(['fallback', 'fallback']);
  });

  it('twice, or without a fallback model: an answer that says so', async () => {
    const twice = await work(await start(), [declines, declines]);
    expect(twice.outcome).toMatchObject({ kind: 'answer', stopped: 'declined', model: MODEL });
    expect(twice.asked).toBe(2);
    vi.stubEnv('AI_FALLBACK_MODEL', '');
    const alone = await work(await start(), [declines]);
    expect(alone.outcome).toMatchObject({ kind: 'answer', stopped: 'declined' });
    expect(alone.asked).toBe(1);
    const gone = await work(await startWith(`code = 'declined'`), []);
    expect(gone.outcome).toMatchObject({ kind: 'answer', stopped: 'declined' });
    expect(gone.asked).toBe(0);
  });

  it('then slow: the turn remembers both, and the fallback model answers', async () => {
    const turn = await start();
    const { outcome } = await work(turn, [declines, after(26_000)]);
    expect(outcome).toEqual({ kind: 'working', why: 'slow' });
    expect(await now(turn.row.id)).toMatchObject({ code: 'declined', cutSteps: 1 });
    vi.mocked(runModelSteps).mockClear();
    const { outcome: answer } = await work(await next(turn), [says('Yes.')]);
    expect(answer).toMatchObject({ kind: 'answer', text: 'Yes.', last: { cutSteps: 0 } });
    expect(attempts()).toEqual(['fallback']);
  });

  it('then busy: the turn remembers it', async () => {
    const turn = await start();
    await work(turn, [declines, refusedWith(529)]);
    expect(await now(turn.row.id)).toMatchObject({ code: 'declined', attempts: 1 });
  });

  it('between two slow steps does not make them one: the turn is stopped', async () => {
    const turn = await start();
    await work(turn, [after(21_000)]);
    const { outcome } = await work(await next(turn), [declines, after(26_000)]);
    expect(outcome).toMatchObject({ kind: 'stopped', code: 'slow', last: { declined: true } });
  });
});

// ---------- the limits ----------

describe('the limits of a turn', () => {
  it.each([
    ['limit_steps', `steps = ${TURN_LIMITS.steps}`],
    ['limit_calls', `tool_calls = ${TURN_LIMITS.toolCalls + 1}`],
    ['limit_tokens', `tokens = ${TURN_LIMITS.tokens}`],
    ['limit_cost', `cost_micro_usd = ${TURN_LIMITS.costMicroUsd}`],
  ])('%s: no request for a turn that has reached it', async (code, sets) => {
    const { outcome, asked } = await work(await startWith(sets), []);
    expect(outcome).toMatchObject({ kind: 'stopped', code });
    expect(asked).toBe(0);
  });

  it('reached after a step: its text, if it wrote one, is the answer', async () => {
    const sets = `cost_micro_usd = ${TURN_LIMITS.costMicroUsd - 800}`;
    const said = await work(await startWith(sets), [probes(1, {}, 'I looked.')]);
    expect(said.outcome).toMatchObject({
      kind: 'answer',
      text: 'I looked.',
      stopped: 'step_limit',
      code: 'limit_cost',
    });
    const silent = await work(await startWith(sets), [probes()]);
    expect(silent.outcome).toMatchObject({ kind: 'stopped', code: 'limit_cost' });
  });

  it('the twelfth step may call no tool: its text is `done`, a tool call in it stops the turn', async () => {
    const twelfth = `steps = ${TURN_LIMITS.steps - 1}`;
    const { outcome, requests } = await work(await startWith(twelfth), [says('So far.')]);
    expect(outcome).toMatchObject({ kind: 'answer', stopped: 'done' });
    expect(requests[0]?.toolChoice).toEqual({ type: 'none' });
    const ran = vi.fn(async () => read());
    body = ran;
    const { outcome: stopped } = await work(await startWith(twelfth), [probes()]);
    expect(stopped).toMatchObject({ kind: 'stopped', code: 'limit_steps' });
    expect(ran).not.toHaveBeenCalled();
  });

  it('tokens: the next request is counted before it is sent, with the results it will hold', async () => {
    const used = 'tokens = 105000';
    const prompt = { input: 44_980 };
    // The name it stands under and two quotes around it.
    const around = JSON.stringify({ output: '' }).length;
    body = async () => read('x'.repeat(TOOL_RESULT_MAX_BYTES - around));
    const large = await work(await startWith(used), [probes(1, prompt), says('No.')]);
    expect(large.outcome).toMatchObject({ kind: 'stopped', code: 'limit_tokens' });
    expect(large.asked).toBe(1);
    body = async () => read('x'.repeat(10_000));
    const small = await work(await startWith(used), [probes(1, prompt), says('Yes.')]);
    expect(small.outcome).toMatchObject({ kind: 'answer', stopped: 'done' });
    expect(TOOL_RESULT_MAX_BYTES).toBeLessThan(STEP_RESULTS_MAX_BYTES);
  });

  it('tokens: the first request of a call is measured whole', async () => {
    const tokens = TURN_LIMITS.tokens - firstEstimate();
    const { outcome, asked } = await work(await startWith(`tokens = ${tokens}`), []);
    expect(outcome).toMatchObject({ kind: 'stopped', code: 'limit_tokens' });
    expect(asked).toBe(0);
  });

  it('thirty calls run one after the other, the 31st is refused, and the answer is `done`', async () => {
    const turn = await start();
    let [running, most, ran] = [0, 0, 0];
    body = async () => {
      running += 1;
      most = Math.max(most, running);
      await Promise.resolve();
      running -= 1;
      ran += 1;
      return read();
    };
    const { outcome, requests } = await work(turn, [probes(31), says('Enough.')]);
    expect(outcome).toMatchObject({ kind: 'answer', text: 'Enough.', stopped: 'done' });
    expect([ran, most]).toEqual([30, 1]);
    expect(JSON.stringify(requests[1]?.prompt).split('limit_calls')).toHaveLength(2);
    const row = await now(turn.row.id);
    expect(row.toolCalls).toBe(30);
    expect(row.calls.map(({ outcome: of }) => of).lastIndexOf('read')).toBe(29);
  });

  it('counts the calls that the SDK answered itself, never past the thirty', async () => {
    const turn = await start();
    const odd = () =>
      result([call('no_such_tool', '{}'), call('probe', '{}'), call('probe', '{"a":')], 'tool_use');
    await work(turn, [probes(2), odd, says('Yes.')]);
    const row = await now(turn.row.id);
    expect([row.toolCalls, row.calls.length]).toEqual([5, 3]);
    const near = await startWith(`tool_calls = ${TURN_LIMITS.toolCalls - 1}`);
    const { outcome } = await work(near, [odd, says('Yes.')]);
    expect(outcome).toMatchObject({ kind: 'answer', stopped: 'done' });
    expect((await now(near.row.id)).toolCalls).toBe(TURN_LIMITS.toolCalls);
  });
});

// ---------- the last call ----------

describe('the last call of a turn', () => {
  beforeEach(() => vi.stubEnv('AI_FALLBACK_MODEL', 'fallback-model'));
  const LAST = `attempts = ${MODEL_CALLS}`;

  const ENDS: [string, Step][] = [
    ['is slow', after(21_000)],
    ['is cut before it was slow', after(26_000)],
    ['is declined', declines],
    ['calls a tool all the same', probes()],
    ['is cut at the output limit without a text', cutShort('')],
    ['has no text', () => result([], 'end_turn')],
    ['loses its connection, which may have cost something', refusedWith(undefined)],
  ];
  it.each(ENDS)(
    'whose step %s: `slow`, after one request, the lease still held',
    async (_, step) => {
      const turn = await startWith(LAST);
      const { outcome, error, asked, requests, tokens } = await work(turn, [step]);
      expect(error).toBeUndefined();
      expect(outcome).toMatchObject({ kind: 'stopped', code: 'slow' });
      expect([asked, requests[0]?.toolChoice]).toEqual([1, { type: 'none' }]);
      // What it used is told, to the counter of the tenant and to the end of the turn.
      expect(lastOf(outcome).counters.tokens).toBe(tokens);
      expect(tokens).toBeGreaterThan(0);
      const row = await now(turn.row.id);
      expect([row.state, row.leaseId]).toEqual(['working', turn.lease.leaseId]);
      expect(await writes(turn)).toEqual(['start']);
    },
  );

  it('with a text is the answer, also one cut at the output limit', async () => {
    const { outcome } = await work(await startWith(LAST), [says('Yes.')]);
    expect(outcome).toMatchObject({ kind: 'answer', text: 'Yes.', stopped: 'done' });
    const cut = await work(await startWith(LAST), [cutShort('Two de')]);
    expect(cut.outcome).toMatchObject({ kind: 'answer', text: 'Two de', stopped: 'step_limit' });
  });

  it('that the fallback model declines too says so', async () => {
    const { outcome } = await work(await startWith(`${LAST}, code = 'declined'`), [declines]);
    expect(outcome).toMatchObject({ kind: 'answer', stopped: 'declined' });
    expect(attempts()).toEqual(['fallback']);
  });

  it('that comes too late for a step ends the turn without a request', async () => {
    const { outcome, asked } = await work(await startWith(LAST), [], { at: 13_000 });
    expect([outcome, asked]).toMatchObject([{ kind: 'stopped', code: 'slow' }, 0]);
  });

  it.each([429, 500])('that got %i does not count and leaves the turn working', async (status) => {
    const turn = await startWith(LAST);
    const { outcome, error } = await work(turn, [refusedWith(status)]);
    if (status === 429) expect(outcome).toMatchObject({ kind: 'working', why: 'busy' });
    else expect(error).toBeInstanceOf(ModelUnavailableError);
    const row = await now(turn.row.id);
    expect(row).toMatchObject({ state: 'working', leaseId: null, attempts: MODEL_CALLS - 1 });
  });

  it('that finds no place in the database does not count either', async () => {
    const turn = await startWith(LAST);
    const state = async () => {
      throw new TenantBusyError();
    };
    const { outcome, asked } = await work(turn, [], { deps: { state } });
    expect([outcome, asked]).toMatchObject([{ kind: 'working', why: 'busy' }, 0]);
    expect((await now(turn.row.id)).attempts).toBe(MODEL_CALLS - 1);
  });

  it('is the sixth no more than any other, and one past the last asks nobody', async () => {
    const sixth = await work(await startWith(`attempts = ${MODEL_CALLS - 1}`), [after(21_000)]);
    expect(sixth.outcome).toEqual({ kind: 'working', why: 'slow' });
    expect(sixth.requests[0]?.toolChoice).toEqual({ type: 'auto' });
    const { outcome, asked } = await work(await startWith(`attempts = ${MODEL_CALLS + 1}`), []);
    expect([outcome, asked]).toMatchObject([{ kind: 'stopped', code: 'slow' }, 0]);
  });
});
