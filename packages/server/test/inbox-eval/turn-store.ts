// The turn a model step belongs to (TEVL2S02). `runSuite` plays several conversations at once
// while the seams of the model adapter are module-wide, so every reply of the bot (`bot.ts`) runs
// inside a store of its own: the stand-in model reads here which scenario and which customer turn
// it answers, and the step listener writes here what each step cost and how it ended. The extraction
// of a lead's facts (TEVL2S06) is a turn of its own, so its steps are never the reply's.
import { AsyncLocalStorage } from 'node:async_hooks';
import type { Scenario } from '@erp/ai-evals';
import type { ModelStop, ModelTurn, ModelUsage } from '../../src/adapters/model.ts';
import type { InboxLeadSettings } from '../../src/inbox/leads/settings.ts';

/** What an extraction of a lead's facts is made from. */
export interface EvalExtraction {
  /** The texts of the customer's messages it is given, oldest first. */
  readonly said: readonly string[];
  readonly settings: InboxLeadSettings;
}

/** One model turn of the bot while it runs: its reply, or the extraction after it. */
export interface EvalTurn {
  readonly scenario: Scenario;
  /** The customer turn this reply answers, counted from 1. */
  readonly customerTurn: number;
  /** Set when the steps belong to the extraction; null when they belong to the reply. */
  readonly extraction: EvalExtraction | null;
  /** Model steps finished so far: the index of the step that runs now. */
  step: number;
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
export function newTurn(
  scenario: Scenario,
  customerTurn: number,
  extraction: EvalExtraction | null = null,
): EvalTurn {
  return {
    scenario,
    customerTurn,
    extraction,
    step: 0,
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
  turn.usage.input += step.usage.input;
  turn.usage.output += step.usage.output;
  turn.usage.cacheRead += step.usage.cacheRead;
  turn.usage.cacheWrite += step.usage.cacheWrite;
  // Of a declined run asked again of a fallback model, the answer that counts is the last one.
  turn.stop = step.stop;
  turn.model = step.model;
}
