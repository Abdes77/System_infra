// The turn a model step belongs to (TEVL2S02). `runSuite` plays several conversations at once
// while the seams of the model adapter are module-wide, so every reply of the bot (`bot.ts`) runs
// inside a store of its own: the stand-in model reads here which scenario and which customer turn
// it answers, and the step listener writes here what each step called and cost and how it ended.
import { AsyncLocalStorage } from 'node:async_hooks';
import type { Scenario } from '@erp/ai-evals';
import type { ModelStop, ModelToolCall, ModelTurn, ModelUsage } from '../../src/adapters/model.ts';

/** One reply of the bot while it runs. */
export interface EvalTurn {
  readonly scenario: Scenario;
  /** The customer turn this reply answers, counted from 1. */
  readonly customerTurn: number;
  /** Model steps finished so far: the index of the step that runs now. */
  step: number;
  /** Every tool call of the finished steps, in order, with its input. */
  readonly toolCalls: ModelToolCall[];
  readonly usage: ModelUsage;
  /** Why the last finished step ended (`refusal`: the model declined); null before the first. */
  stop: ModelStop | null;
  /** The model that answered the last finished step; null before the first. */
  model: string | null;
}

const turns = new AsyncLocalStorage<EvalTurn>();

/** Runs `work` as one turn: everything it awaits sees `turn`, and nothing else does. */
export function runInTurn<T>(turn: EvalTurn, work: () => Promise<T>): Promise<T> {
  return turns.run(turn, work);
}

/** A turn before its first model step. */
export function newTurn(scenario: Scenario, customerTurn: number): EvalTurn {
  return {
    scenario,
    customerTurn,
    step: 0,
    toolCalls: [],
    usage: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 },
    stop: null,
    model: null,
  };
}

/** The turn the caller runs in; undefined outside a reply. */
export function currentTurn(): EvalTurn | undefined {
  return turns.getStore();
}

/** The step listener (`setModelStepListenerForTests`): one finished step, live or stand-in. */
export function recordStep(step: ModelTurn): void {
  const turn = currentTurn();
  if (!turn) return;
  turn.step += 1;
  turn.toolCalls.push(...step.toolCalls);
  turn.usage.input += step.usage.input;
  turn.usage.output += step.usage.output;
  turn.usage.cacheRead += step.usage.cacheRead;
  turn.usage.cacheWrite += step.usage.cacheWrite;
  // Of a declined run asked again of a fallback model, the answer that counts is the last one.
  turn.stop = step.stop;
  turn.model = step.model;
}
