// The scripted model of the inbox evaluation (TEVL2S02): plays, inside the inbox's own turn, what
// the script of the running scenario says at the running customer turn. It asserts nothing and
// knows no scenario by name; which turn runs is read from the turn's store (`turn-store.ts`).
import type { Scenario } from '@erp/ai-evals';
import { MockLanguageModelV4 } from 'ai/test';
import { callTools, say } from '../inbox/ai/conversations.ts';
import { currentTurn } from './turn-store.ts';

/** What the model does in one customer turn: the tool calls, if any, then the text. */
export interface StandInTurn {
  readonly tools?: readonly { readonly name: string; readonly input: unknown }[];
  readonly say: string;
}

/** What the stand-in says once a script has no more turns. */
const PAST_THE_SCRIPT = 'Thanks, the team will be in touch.';

/** A model for `withInboxEval` that plays `scriptOf(scenario)`, one entry per customer turn. */
export function standInBotModel(
  scriptOf: (scenario: Scenario) => readonly StandInTurn[],
): MockLanguageModelV4 {
  return new MockLanguageModelV4({
    modelId: 'stand-in-inbox-1',
    doGenerate: async () => {
      const turn = currentTurn();
      if (!turn) throw new Error('standInBotModel: asked outside a turn of the inbox bot');
      const script = scriptOf(turn.scenario)[turn.customerTurn - 1];
      const tools = script?.tools ?? [];
      if (turn.step === 0 && tools.length > 0) return callTools(...tools);
      return say(script?.say ?? PAST_THE_SCRIPT);
    },
  });
}
