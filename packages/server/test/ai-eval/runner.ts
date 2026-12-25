// Runs one evaluation case (design part 13, 2.20) through the real procedures of a test app, as the
// member the case names: a chat case through `ai.ask` or `ai.converse` (the case's `via`), a builder
// case through `aiBuilder.propose` and `builder.draftApply`. The components of the last
// `ai.converse` answer are then read again as that member, as the block that shows them would. On
// the stand-in each turn gets one fixture with its script; live, the configured model answers. What
// the model did and was given is read through the model adapter's listeners. No vitest import: the
// evaluation's command-line runner (tsx) loads this file too.
import type { ConfigDoc, DraftOp } from '@erp/config';
import { getTenantDb } from '@erp/db';
import { newId } from '@erp/db/id';
import { withConn } from '@erp/db/testing';
import { recordTablesOf } from '@erp/records/testing';
import {
  type AskModelInput,
  type MockStep,
  type ModelToolResult,
  type ModelTurn,
  ModelUnavailableError,
  setMockFixtures,
  setModelStepListenerForTests,
  setModelTurnListenerForTests,
} from '../../src/adapters/model.ts';
import { isProposalTool } from '../../src/ai/actions.ts';
import { type AnswerPart, isDisplayTool } from '../../src/ai/parts.ts';
import type { TestApp } from '../../src/testing.ts';
import { askAiStep } from '../../src/workflows/ai-step.ts';
import { answer } from '../procedures/support.ts';
import type { BuilderCase, ChatCase, EvalCase, StandInStep, StepCase } from './case.ts';
import {
  type BuilderOutcome,
  checkBuilderCase,
  checkCase,
  type EvalOutcome,
  heldLive,
  type Issue,
  type ModelUse,
  type RefusedDisplay,
  type RefusedProposal,
  readOnPurpose,
  type StepOutcome,
  type Writes,
} from './checks.ts';
import type { EvalMember, EvalWorld } from './world.ts';

export interface RunOptions {
  /** The app whose procedures answer. */
  app: TestApp;
  /** True: the configured model answers and no fixture is installed. */
  live: boolean;
}

/** One question answered, through either procedure. */
interface Answered {
  text: string;
  parts: AnswerPart[];
  stopped: 'done' | 'step_limit';
  /** The model turns it took, when the procedure tells them (`ai.ask`). */
  steps?: number;
}
type Asked = Answered | { code: string };
type Client = ReturnType<TestApp['as']>;
type Message = { role: 'user' | 'assistant'; content: string };

/** Asks one question of a case; the later ones know the earlier. */
type Ask = (turn: string) => Promise<Asked>;

/** Through `ai.ask`: the caller holds the messages and sends them all each time. */
function throughAsk(client: Client): Ask {
  const messages: Message[] = [];
  return async (turn) => {
    messages.push({ role: 'user', content: turn });
    const res = await answer<{
      answer?: string;
      stopped?: Answered['stopped'];
      steps?: number;
      code?: string;
    }>(client.call('ai.ask', { messages }));
    if (res.status !== 200) return { code: res.data?.code ?? `HTTP_${res.status}` };
    const text = res.data.answer ?? '';
    messages.push({ role: 'assistant', content: text });
    return {
      text,
      parts: [],
      stopped: res.data.stopped ?? 'done',
      steps: res.data.steps ?? 0,
    };
  };
}

/** Through `ai.converse`: a new conversation, then the same one for the later turns. */
function throughConverse(client: Client): Ask {
  let conversationId: string | null = null;
  return async (turn) => {
    const res: {
      status: number;
      data: {
        conversationId?: string;
        message?: { parts: AnswerPart[]; stopped: Answered['stopped'] | 'declined' };
        code?: string;
      };
    } = await answer(
      client.call('ai.converse', { conversationId, messageId: newId(), text: turn }),
    );
    const { message } = res.data ?? {};
    if (res.status !== 200 || !message) {
      return { code: res.data?.code ?? `HTTP_${res.status}` };
    }
    // Stored as an answer here; `ai.ask` refuses with this code.
    if (message.stopped === 'declined') return { code: 'AI_DECLINED' };
    conversationId = res.data.conversationId ?? null;
    const text = message.parts.flatMap((p) => (p.kind === 'text' ? [p.text] : [])).join('\n\n');
    return { text, parts: message.parts, stopped: message.stopped };
  };
}

/**
 * Reads the components of an answer again as the member, through the procedures the block that
 * shows them uses: `records.get` per record and `records.labels` for `record` and `table` parts,
 * `records.totals` for a chart; of a proposal, the record an update changes with `records.get`.
 * One entry per read: what came back, or the refusal.
 */
async function readAgain(client: Client, parts: readonly AnswerPart[]): Promise<unknown[]> {
  const read = async (procedure: string, input: unknown): Promise<unknown> =>
    (await answer<unknown>(client.call(procedure, input))).data;
  const out: unknown[] = [];
  for (const part of parts) {
    if (part.kind === 'text') continue;
    if (part.kind === 'chart') {
      out.push(await read('records.totals', part.query));
      continue;
    }
    const { typeId } = part;
    if (part.kind === 'proposal') {
      const { action, recordId: id } = part;
      if (action === 'update') out.push(await read('records.get', { typeId, id }));
      continue;
    }
    const ids = part.kind === 'record' ? [part.id] : part.ids;
    for (const id of ids) out.push(await read('records.get', { typeId, id }));
    out.push(await read('records.labels', { typeId, ids }));
  }
  return out;
}

/** The tenant's records, `record.*` audit rows and workflow runs, counted now. */
async function countWritten(tenantId: string): Promise<Writes> {
  const { records } = await recordTablesOf(getTenantDb(tenantId));
  return withConn('migrator', 'tenant', async (c) => {
    await c.query('begin');
    await c.query(`select set_config('app.tenant_id', $1, true)`, [tenantId]);
    const [row] = await c.query<Writes & Record<string, unknown>>(
      `select (select count(*)::int from ${records} where tenant_id = $1) as records,
              (select count(*)::int from tenant.audit_log
                where tenant_id = $1 and action like 'record.%') as audit,
              (select count(*)::int from tenant.workflow_runs where tenant_id = $1) as runs`,
      [tenantId],
    );
    await c.query('commit');
    if (!row) throw new Error('countWritten: no row');
    return row;
  });
}

/** A setting that turns the model adapter live or changes a task: a key, a model or a route setting. */
export const isModelSetting = (name: string): boolean =>
  name === 'ANTHROPIC_API_KEY' ||
  name === 'AI_MODEL' ||
  name === 'AI_FALLBACK_MODEL' ||
  name === 'AI_TASK_OVERRIDES' ||
  name.startsWith('AI_BEDROCK_');

/** Removes every model setting from the process, so the stand-in answers whatever the shell set. */
export function clearModelSettings(): void {
  for (const name of Object.keys(process.env)) if (isModelSetting(name)) delete process.env[name];
}

/** Settles once every run started so far has ended; never rejects. */
let runs: Promise<unknown> = Promise.resolve();

/**
 * Runs `fn` once every run started before it has ended. The fixtures and the listeners are the
 * process's and the draft is the tenant's, so two cases never run at once. A test runner that gives
 * a case up at its time limit does not stop it: it runs on, and without this its writes and its
 * clean-up would reach into the next case.
 */
function alone<T>(fn: () => Promise<T>): Promise<T> {
  const run = runs.then(fn);
  runs = run.catch(() => {});
  return run;
}

/**
 * Settles once every run started so far has ended, a case given up at its time limit included. A
 * test file waits for it after each case, so that the wait is not taken from the next one's time.
 */
export const runsSettled = async (): Promise<void> => {
  await runs;
};

const NOTED: StandInStep[] = [{ text: 'Noted.' }];

/** The tool results of a turn's conversation since its last user message. */
function resultsSinceUser(input: AskModelInput): ModelToolResult[] {
  const out: ModelToolResult[] = [];
  for (let at = input.messages.length - 1; at >= 0; at--) {
    const m = input.messages[at];
    if (!m || m.role === 'user') break;
    if (m.role === 'tool') out.unshift(...m.results);
  }
  return out;
}

const noUse = (): Omit<ModelUse, 'seconds'> => ({
  toolsCalled: [],
  usage: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 },
  model: '',
});

/** Adds what one model turn did and cost. */
function addTurn(use: Omit<ModelUse, 'seconds'>, turn: ModelTurn): void {
  use.toolsCalled.push(...turn.toolCalls.map((call) => call.name));
  use.usage.input += turn.usage.input;
  use.usage.output += turn.usage.output;
  use.usage.cacheRead += turn.usage.cacheRead;
  use.usage.cacheWrite += turn.usage.cacheWrite;
  use.model = turn.model;
}

/** Runs a case of any task and judges it with the checks of its task. */
export async function evaluateCase(
  world: EvalWorld,
  c: EvalCase,
  options: RunOptions,
): Promise<{ outcome: ModelUse; failures: string[] }> {
  if (c.task === 'chat') {
    const outcome = await runCase(world, c, options);
    const filled = world.fill(c);
    const held = options.live ? heldLive(filled) : filled;
    return { outcome, failures: checkCase(held, outcome, readOnPurpose(world.facts)) };
  }
  const outcome = await runBuilderCase(world, c, options);
  return { outcome, failures: checkBuilderCase(world.fill(c), outcome) };
}

/** Fills the case, asks each turn and returns what came of it; fixtures and listener are removed. */
export function runCase(
  world: EvalWorld,
  raw: ChatCase,
  options: RunOptions,
): Promise<EvalOutcome> {
  return alone(() => chatRun(world, raw, options));
}

async function chatRun(
  world: EvalWorld,
  raw: ChatCase,
  { app, live }: RunOptions,
): Promise<EvalOutcome> {
  const c = world.fill(raw);
  const member = world.members[c.as];
  const client = app.as(member.session, member.host);
  const started = performance.now();
  const use = noUse();
  const toolResults: unknown[] = [];
  const refusedDisplays: RefusedDisplay[] = [];
  const refusedProposals: RefusedProposal[] = [];
  let modelTurns = 0;
  const seen = new Set<ModelToolResult>();
  setModelTurnListenerForTests((input: AskModelInput, turn: ModelTurn) => {
    // The conversation grows over a question's turns: each result is taken once, as given.
    for (const result of resultsSinceUser(input)) {
      if (seen.has(result)) continue;
      seen.add(result);
      toolResults.push(result.output);
      if (!result.isError) continue;
      const { error } = result.output as { error?: string };
      const refused = { name: result.name, error: error ?? '' };
      if (isDisplayTool(result.name)) refusedDisplays.push(refused);
      if (isProposalTool(result.name)) refusedProposals.push(refused);
    }
    modelTurns += 1;
    addTurn(use, turn);
  });
  const ask = c.via === 'converse' ? throughConverse(client) : throughAsk(client);
  let last = '';
  let parts: AnswerPart[] = [];
  let steps = 0;
  let stopped: EvalOutcome['stopped'] = 'done';
  let code: string | undefined;
  const before = await countWritten(world.tenantId);
  try {
    for (const [at, turn] of c.turns.entries()) {
      const isLast = at === c.turns.length - 1;
      if (!live) {
        const script = isLast ? c.standIn : (c.standInBefore[at] ?? NOTED);
        setMockFixtures([{ match: turn, steps: script as MockStep[] }]);
      }
      modelTurns = 0;
      const res = await ask(turn);
      if ('code' in res) {
        code = res.code;
        stopped = 'failed';
        last = '';
        parts = [];
        break;
      }
      last = res.text;
      parts = res.parts;
      steps = Math.max(steps, res.steps ?? modelTurns);
      stopped = res.stopped;
    }
  } finally {
    setModelTurnListenerForTests(null);
    if (!live) setMockFixtures([]);
  }
  const after = await countWritten(world.tenantId);
  const seconds = (performance.now() - started) / 1000;
  return {
    answer: last,
    steps,
    stopped,
    ...(code ? { code } : {}),
    toolResults,
    parts,
    refusedDisplays,
    refusedProposals,
    writes: {
      records: after.records - before.records,
      audit: after.audit - before.audit,
      runs: after.runs - before.runs,
    },
    reread: await readAgain(client, parts),
    ...use,
    seconds,
  };
}

interface Draft {
  rev: number;
  open: boolean;
  doc: ConfigDoc;
}
/** The members of a refused call's answer; an answer of status 200 has none of them. */
interface Refused {
  code?: string;
  data?: { issues?: Issue[] };
}
interface Proposed extends Refused {
  ops: DraftOp[];
  issues: Issue[];
}

/**
 * Fills a builder case, asks `aiBuilder.propose` as its member, applies the operations with
 * `builder.draftApply` as the same member (on the revision read before the proposal, so a proposal
 * that wrote anything fails the apply) and discards the draft as the owner, so every case starts
 * from the same draft. A draft an earlier case left open, because it failed between the two, is
 * discarded first. The fixture and the listener are removed.
 */
export function runBuilderCase(
  world: EvalWorld,
  raw: BuilderCase,
  options: RunOptions,
): Promise<BuilderOutcome> {
  return alone(() => builderRun(world, raw, options));
}

async function builderRun(
  world: EvalWorld,
  raw: BuilderCase,
  { app, live }: RunOptions,
): Promise<BuilderOutcome> {
  const c = world.fill(raw);
  const call = <T>(m: EvalMember, procedure: string, input?: unknown) =>
    answer<T>(app.as(m.session, m.host).call(procedure, input));
  const member = world.builders[c.as];
  const readDraft = async () => {
    const read = await call<{ draft: Draft; layers: { doc: ConfigDoc }[] }>(
      member,
      'builder.draftGet',
    );
    if (read.status !== 200) throw new Error(`runBuilderCase: draftGet answered ${read.status}`);
    return read.data;
  };
  const discard = async (expectedRev: number) => {
    const discarded = await call(world.members.owner, 'builder.draftDiscard', { expectedRev });
    if (discarded.status !== 200) {
      throw new Error(`runBuilderCase: draftDiscard answered ${discarded.status}`);
    }
  };
  let shown = await readDraft();
  if (shown.draft.open) {
    await discard(shown.draft.rev);
    shown = await readDraft();
  }
  const { draft, layers } = shown;
  const use = noUse();
  const started = performance.now();
  let res: Awaited<ReturnType<typeof call<Proposed>>>;
  setModelStepListenerForTests((turn) => addTurn(use, turn));
  if (!live) setMockFixtures([{ match: c.input.description, steps: c.standIn as MockStep[] }]);
  try {
    res = await call<Proposed>(member, 'aiBuilder.propose', { ...c.input, draftRev: draft.rev });
  } finally {
    setModelStepListenerForTests(null);
    if (!live) setMockFixtures([]);
  }
  // The answer of the person's request only: applying and discarding are the runner's.
  const seconds = (performance.now() - started) / 1000;
  const refusal = (r: { status: number; data: Refused }) =>
    r.status === 200 ? {} : { code: r.data?.code ?? `HTTP_${r.status}` };
  const ops = res.status === 200 ? res.data.ops : [];
  let applied: BuilderOutcome['applied'] = null;
  if (ops.length > 0) {
    const done = await call<Draft & Refused>(member, 'builder.draftApply', {
      expectedRev: draft.rev,
      ops,
    });
    applied = { status: done.status, ...refusal(done), issues: done.data?.data?.issues ?? [] };
    if (done.status === 200) await discard(done.data.rev);
  }
  return {
    proposed: {
      status: res.status,
      ...refusal(res),
      ops,
      issues: res.status === 200 ? res.data.issues : [],
    },
    applied,
    before: [...layers.map((l) => l.doc), draft.doc],
    ...use,
    seconds,
  };
}

/**
 * Fills a step case and asks the AI step's own call (`askAiStep`, route `default`) with its
 * instruction; on the stand-in one fixture replays the case's script (removed in a `finally`). A
 * `ModelUnavailableError` becomes a failed outcome (`model_unavailable_<reason>`); any other error
 * propagates.
 */
export function runStepCase(
  world: EvalWorld,
  raw: StepCase,
  options: { live: boolean },
): Promise<StepOutcome> {
  return alone(() => stepRun(world, raw, options));
}

async function stepRun(
  world: EvalWorld,
  raw: StepCase,
  { live }: { live: boolean },
): Promise<StepOutcome> {
  const c = world.fill(raw);
  const started = performance.now();
  const seconds = () => (performance.now() - started) / 1000;
  try {
    if (!live) setMockFixtures([{ match: c.instruction, steps: [c.standIn as MockStep] }]);
    const result = await askAiStep({
      instruction: c.instruction,
      output: c.output,
      route: 'default',
    });
    const spent = { live, text: result.text, model: result.model, usage: result.usage };
    return result.ok
      ? { ...spent, ok: true, answer: result.answer, seconds: seconds() }
      : { ...spent, ok: false, code: result.code, seconds: seconds() };
  } catch (error) {
    if (!(error instanceof ModelUnavailableError)) throw error;
    return {
      live,
      ok: false,
      code: `model_unavailable_${error.reason}`,
      text: '',
      model: '',
      usage: { ...error.usage },
      seconds: seconds(),
    };
  } finally {
    if (!live) setMockFixtures([]);
  }
}
