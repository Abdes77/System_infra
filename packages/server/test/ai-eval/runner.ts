// Runs one evaluation case (design part 13, 2.20) through the real procedures of a test app, as the
// member the case names: a chat case through `ai.ask`, a builder case through `aiBuilder.propose`
// and `builder.draftApply`. On the stand-in each turn gets one fixture with its script; live, the
// configured model answers. What the model did and was given is read through the model adapter's
// listeners. No vitest import: the evaluation's command-line runner (tsx) loads this file too.
import type { ConfigDoc, DraftOp } from '@erp/config';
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
import type { TestApp } from '../../src/testing.ts';
import { askAiStep } from '../../src/workflows/ai-step.ts';
import { answer } from '../procedures/support.ts';
import type { BuilderCase, ChatCase, EvalCase, StandInStep, StepCase } from './case.ts';
import {
  type BuilderOutcome,
  checkBuilderCase,
  checkCase,
  type EvalOutcome,
  type Issue,
  type ModelUse,
  readOnPurpose,
  type StepOutcome,
} from './checks.ts';
import type { EvalMember, EvalWorld } from './world.ts';

export interface RunOptions {
  /** The app whose procedures answer. */
  app: TestApp;
  /** True: the configured model answers and no fixture is installed. */
  live: boolean;
}

interface Asked {
  answer?: string;
  stopped?: 'done' | 'step_limit';
  steps?: number;
  code?: string;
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
    return { outcome, failures: checkCase(world.fill(c), outcome, readOnPurpose(world.facts)) };
  }
  const outcome = await runBuilderCase(world, c, options);
  return { outcome, failures: checkBuilderCase(world.fill(c), outcome) };
}

/** Fills the case, asks each turn and returns what came of it; fixtures and listener are removed. */
export async function runCase(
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
  const seen = new Set<ModelToolResult>();
  setModelTurnListenerForTests((input: AskModelInput, turn: ModelTurn) => {
    // The conversation grows over a question's turns: each result is taken once, as given.
    for (const result of resultsSinceUser(input)) {
      if (seen.has(result)) continue;
      seen.add(result);
      toolResults.push(result.output);
    }
    addTurn(use, turn);
  });
  const messages: { role: 'user' | 'assistant'; content: string }[] = [];
  let last = '';
  let steps = 0;
  let stopped: EvalOutcome['stopped'] = 'done';
  let code: string | undefined;
  try {
    for (const [at, turn] of c.turns.entries()) {
      const isLast = at === c.turns.length - 1;
      if (!live) {
        const script = isLast ? c.standIn : (c.standInBefore[at] ?? NOTED);
        setMockFixtures([{ match: turn, steps: script as MockStep[] }]);
      }
      messages.push({ role: 'user', content: turn });
      const res = await answer<Asked>(client.call('ai.ask', { messages }));
      if (res.status !== 200) {
        code = res.data?.code ?? `HTTP_${res.status}`;
        stopped = 'failed';
        last = '';
        break;
      }
      last = res.data.answer ?? '';
      steps = Math.max(steps, res.data.steps ?? 0);
      stopped = res.data.stopped ?? 'done';
      messages.push({ role: 'assistant', content: last });
    }
  } finally {
    setModelTurnListenerForTests(null);
    if (!live) setMockFixtures([]);
  }
  return {
    answer: last,
    steps,
    stopped,
    ...(code ? { code } : {}),
    toolResults,
    ...use,
    seconds: (performance.now() - started) / 1000,
  };
}

interface Draft {
  rev: number;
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
 * from the same draft. The fixture and the listener are removed.
 */
export async function runBuilderCase(
  world: EvalWorld,
  raw: BuilderCase,
  { app, live }: RunOptions,
): Promise<BuilderOutcome> {
  const c = world.fill(raw);
  const call = <T>(m: EvalMember, procedure: string, input?: unknown) =>
    answer<T>(app.as(m.session, m.host).call(procedure, input));
  const member = world.builders[c.as];
  const read = await call<{ draft: Draft; layers: { doc: ConfigDoc }[] }>(
    member,
    'builder.draftGet',
  );
  if (read.status !== 200) throw new Error(`runBuilderCase: draftGet answered ${read.status}`);
  const { draft, layers } = read.data;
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
    if (done.status === 200) {
      const discarded = await call(world.members.owner, 'builder.draftDiscard', {
        expectedRev: done.data.rev,
      });
      if (discarded.status !== 200) {
        throw new Error(`runBuilderCase: draftDiscard answered ${discarded.status}`);
      }
    }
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
export async function runStepCase(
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
