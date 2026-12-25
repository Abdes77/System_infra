// The fingerprint of the reply prompt (TINB3S04, QINB.43). Ported from the owner's
// Customer-Support repository (https://github.com/Abdes77/customer-support, branch
// claude/autobuild, commit 5e75fe36b576617e6b0c1c77781239d5c18196c1,
// `packages/ai/src/prompt/fingerprint.ts`, owner's own code). Changes: the sample request is
// `sampleTurnInput` of `./sample.ts` (source code cannot import test fixtures); the renderer is an
// argument (`build.ts` passes its own, so this file does not import it back), and the tools are
// the three kept tools of `../tools/definitions.ts` with their descriptions, JSON schemas and
// result texts, and `look_up_facts` of the knowledge module with the inbox's description and a sample result
// (TKNW2S01).
//
// A fixed, representative request rendered with the current code. Its hash changes when anything
// that reaches the model changes: the core prompt, a tool, the wording of a rule rendered from a
// setting, the layout of the history or the turn context. `render.test.ts` compares it with the
// value recorded for the current `RENDER_VERSION`, so a change to the prompt cannot ship without a
// version that says so; each turn records it in its prompt version.
import { createHash } from 'node:crypto';
import type { ModelMessage } from 'ai';
import { z } from 'zod';
import { LOOK_UP_FACTS, LookUpFactsInput, lookUpFactsResult } from '../../../knowledge/index.ts';
import type { TurnAction, TurnInput } from '../contract.ts';
import { TURN_TOOLS } from '../tools/definitions.ts';
import { LOOK_UP_FACTS_OPTIONS } from '../tools/knowledge.ts';
import { CURRENT_REPLY_PROMPT } from './core/index.ts';
import { SAMPLE_LOOKED_UP_FACTS, sampleTurnInput } from './sample.ts';

/** What a renderer of the prompt gives: the system text and the messages. */
export interface RenderedPrompt {
  readonly system: string;
  readonly messages: ModelMessage[];
}
export type PromptRenderer = (input: TurnInput) => RenderedPrompt;

/** One sample action per kept tool, for the result text the model reads back. */
const SAMPLE_ACTIONS: Readonly<Record<TurnAction['type'], TurnAction>> = {
  handoff_to_human: { type: 'handoff_to_human', reason: 'sample', urgency: 'normal' },
  end_conversation: { type: 'end_conversation', reason: 'sample', disposition: 'completed' },
  mark_not_a_fit: { type: 'mark_not_a_fit', reason: 'sample', category: 'spam' },
};

/** The tools as the model sees them (the kept tools and `look_up_facts`), sorted by name. */
function toolsSeen() {
  return [
    ...TURN_TOOLS.map((spec) => ({
      name: spec.name as string,
      description: spec.description,
      inputSchema: z.toJSONSchema(spec.inputSchema as z.ZodType),
      result: spec.resultText(SAMPLE_ACTIONS[spec.name]),
    })),
    {
      name: LOOK_UP_FACTS,
      description: LOOK_UP_FACTS_OPTIONS.description,
      inputSchema: z.toJSONSchema(LookUpFactsInput),
      result: lookUpFactsResult(SAMPLE_LOOKED_UP_FACTS, LOOK_UP_FACTS_OPTIONS),
    },
  ].sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0));
}

/** The sample request rendered by `render`: tools, system text and messages. */
export function sampleRequest(render: PromptRenderer) {
  return { tools: toolsSeen(), ...render(sampleTurnInput()) };
}

function sha256(value: string): string {
  return createHash('sha256').update(value, 'utf8').digest('hex');
}

/** The hash of the core prompt text alone. */
export function corePromptHash(text: string = CURRENT_REPLY_PROMPT.text): string {
  return sha256(text);
}

/** The hash of the whole sample request: tools, system text and messages. */
export function renderFingerprint(render: PromptRenderer): string {
  const request = sampleRequest(render);
  return sha256(JSON.stringify([request.tools, request.system, request.messages]));
}
