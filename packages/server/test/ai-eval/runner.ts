// Runs one evaluation case (design part 13, 2.20) through the real `ai.ask` of a test app, as the
// member of the case's role. On the stand-in each turn gets one fixture with its script; live, the
// configured model answers. What the model did and was given is read through the model adapter's
// turn listener. No vitest import: the evaluation's command-line runner (tsx) loads this file too.
import {
  type AskModelInput,
  type MockStep,
  type ModelToolResult,
  type ModelTurn,
  ModelUnavailableError,
  setMockFixtures,
  setModelTurnListenerForTests,
} from '../../src/adapters/model.ts';
import type { TestApp } from '../../src/testing.ts';
import { askAiStep } from '../../src/workflows/ai-step.ts';
import { answer } from '../procedures/support.ts';
import type { EvalCase, StandInStep, StepCase } from './case.ts';
import type { EvalOutcome, StepOutcome } from './checks.ts';
import type { EvalWorld } from './world.ts';

export interface RunOptions {
  /** The app whose `ai.ask` answers. */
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

/** Fills the case, asks each turn and returns what came of it; fixtures and listener are removed. */
export async function runCase(
  world: EvalWorld,
  raw: EvalCase,
  { app, live }: RunOptions,
): Promise<EvalOutcome> {
  const c = world.fill(raw);
  const member = world.members[c.as];
  const client = app.as(member.session, member.host);
  const started = performance.now();
  const toolsCalled: string[] = [];
  const toolResults: unknown[] = [];
  const seen = new Set<ModelToolResult>();
  const usage = { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 };
  let model = '';
  setModelTurnListenerForTests((input: AskModelInput, turn: ModelTurn) => {
    // The conversation grows over a question's turns: each result is taken once, as given.
    for (const result of resultsSinceUser(input)) {
      if (seen.has(result)) continue;
      seen.add(result);
      toolResults.push(result.output);
    }
    toolsCalled.push(...turn.toolCalls.map((call) => call.name));
    usage.input += turn.usage.input;
    usage.output += turn.usage.output;
    usage.cacheRead += turn.usage.cacheRead;
    usage.cacheWrite += turn.usage.cacheWrite;
    model = turn.model;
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
    toolsCalled,
    toolResults,
    usage,
    model,
    seconds: (performance.now() - started) / 1000,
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
