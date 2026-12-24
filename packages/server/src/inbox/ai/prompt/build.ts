// The reply prompt of one turn (TINB3S04, QINB.43, QINB.53). Ported from the owner's
// Customer-Support repository (https://github.com/Abdes77/customer-support, branch
// claude/autobuild, commit 5e75fe36b576617e6b0c1c77781239d5c18196c1,
// `packages/ai/src/prompt/build.ts`, owner's own code). Changes: the input is `TurnInput`; the
// result is the AI SDK's form for `inboxModelTurn` (`system` one string, `messages` the SDK's
// `ModelMessage`s) plus the prompt version; the tools are not part of it (`turnTools` of
// `../tools/definitions.ts` gives them to the turn); the knowledge facts are the business's core
// facts in the business section when knowledge is on (TKNW2S01), the rest reach the model through
// the tool `look_up_facts`, not the turn context; the history is
// the lead's last `conversation.historyMessages` messages; the turn context is always the last
// block of the final user message (the AI SDK's Anthropic provider takes no system message after
// the conversation started), so `withOperatorNote` and the system channel are not ported, and
// the last-step note of the SDK loop is the adapter's (TINB3S02); the system text has no cache
// breakpoints of its own (a string), the history keeps its one. A tool provider of the turn may
// add a prompt part after the core text (TSCH2S05c); the prompt version then names it.
//
// The request, in the order the prompt cache needs:
//
//   system  core prompt                  the same for every business
//           prompt parts                 of the turn's tool providers, by name; usually none
//           playbook                     the same for the businesses of a trade
//           business section             the same until the business's settings change
//   messages  history (cache breakpoint) the lead's last messages, grows by one turn at a time
//             newest customer messages   never cached
//             turn context               never cached, last
//
// Customer text, names and lead fields reach the model only inside data blocks: the messages in
// `<customer_message>` tags and the name in the turn context, both with `dataText`/`dataLine`.
import type { ModelMessage } from 'ai';
import type { PromptFact } from '../../../knowledge/index.ts';
import type { TurnInput } from '../contract.ts';
import type { InboxAiSettings } from '../settings.ts';
import { renderBusinessBlock } from './business-block.ts';
import { renderHistory, renderIncomingTurns } from './conversation.ts';
import { type CorePrompt, CURRENT_REPLY_PROMPT, PROMPT_VERSION } from './core/index.ts';
import { type RenderedPrompt, renderFingerprint } from './fingerprint.ts';
import { type PlaybookSnapshot, renderPlaybookBlock } from './playbook-block.ts';
import { describeSituation, type TurnSituation } from './situation.ts';
import { renderTurnContext } from './turn-context.ts';

/** A text a tool provider adds to the system prompt when the turn has its tools. */
export interface PromptPart {
  /** Unique among the providers; it is written into the prompt version. */
  readonly name: string;
  /** The same for every business and turn: nothing of a tenant or a customer goes in. */
  readonly text: string;
}

export interface RenderOptions {
  /** The situation of the turn; worked out from the input when not given. */
  readonly situation?: TurnSituation;
  /** The core prompt; the current one when not given. */
  readonly core?: CorePrompt;
  /** The business's playbook; the built-in placeholder of its trade when null or not given. */
  readonly playbook?: PlaybookSnapshot | null;
  /** The parts of the providers that gave the turn tools. */
  readonly parts?: readonly PromptPart[];
}

export interface TurnPrompt extends RenderedPrompt {
  /**
   * The code-level version of the prompt: `turnPromptVersion()`, then `:name.hash` per prompt
   * part, by name.
   */
  readonly promptVersion: string;
}

const NO_NEW_MESSAGE =
  '<conversation_note>There is no new customer message. The turn context says what this turn is for.</conversation_note>';

/** What the system text is built from besides the settings. */
export interface SystemBlockOptions {
  readonly core?: CorePrompt | undefined;
  readonly playbook?: PlaybookSnapshot | null | undefined;
  /** The business's core facts when knowledge is on (TKNW2S01); null or absent: off. */
  readonly coreFacts?: readonly PromptFact[] | null | undefined;
}

/** The three parts of the system text: core prompt, playbook, business section. */
export function buildSystemBlocks(
  settings: InboxAiSettings,
  options: SystemBlockOptions = {},
): [core: string, playbook: string, business: string] {
  return [
    (options.core ?? CURRENT_REPLY_PROMPT).text,
    renderPlaybookBlock(options.playbook ?? null, settings),
    renderBusinessBlock(settings, options.coreFacts ?? null),
  ];
}

const PART_NAME = /^[a-z][a-z0-9]{0,15}$/;

/** `parts` in the order of their names; a malformed or repeated name throws. */
function byName(parts: readonly PromptPart[]): PromptPart[] {
  const sorted = [...parts].sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0));
  sorted.forEach(({ name }, i) => {
    if (!PART_NAME.test(name) || name === sorted[i - 1]?.name) {
      throw new Error(`inbox ai: bad or repeated prompt part name "${name}"`);
    }
  });
  return sorted;
}

/** The system text and the messages of a turn, without the version. */
export function renderTurnPrompt(input: TurnInput, options: RenderOptions = {}): RenderedPrompt {
  const { settings } = input;
  const situation = options.situation ?? describeSituation(input);
  const timeZone = settings.business.timeZone;
  const history = input.history.slice(-settings.conversation.historyMessages);
  const messages = renderHistory(history, timeZone, true);
  const newest =
    input.unanswered.length > 0 ? renderIncomingTurns(input.unanswered, timeZone) : NO_NEW_MESSAGE;
  messages.push({
    role: 'user',
    content: [
      { type: 'text', text: newest },
      { type: 'text', text: renderTurnContext(input, situation) },
    ],
  } satisfies ModelMessage);
  const coreFacts = input.coreFacts ?? null;
  const [core, ...blocks] = buildSystemBlocks(settings, {
    core: options.core,
    playbook: options.playbook,
    coreFacts,
  });
  const parts = byName(options.parts ?? []).map((part) => part.text);
  return { system: [core, ...parts, ...blocks].join('\n\n'), messages };
}

let version: string | undefined;

/** The prompt version every turn records: the same for every tenant, worked out once. */
export function turnPromptVersion(): string {
  version ??= `${PROMPT_VERSION}.${renderFingerprint(renderTurnPrompt).slice(0, 12)}`;
  return version;
}

const partHashes = new Map<string, string>();

/** The first 8 hex of the fingerprint of a prompt that is `text`, worked out once per text. */
function partHash(text: string): string {
  let hash = partHashes.get(text);
  if (hash === undefined) {
    hash = renderFingerprint(() => ({ system: text, messages: [] })).slice(0, 8);
    partHashes.set(text, hash);
  }
  return hash;
}

/** The prompt of one reply turn: `{ system, messages, promptVersion }` for `inboxModelTurn`. */
export function buildTurnPrompt(input: TurnInput, options: RenderOptions = {}): TurnPrompt {
  const suffix = byName(options.parts ?? []).map(({ name, text }) => `:${name}.${partHash(text)}`);
  return {
    ...renderTurnPrompt(input, options),
    promptVersion: `${turnPromptVersion()}${suffix.join('')}`,
  };
}
