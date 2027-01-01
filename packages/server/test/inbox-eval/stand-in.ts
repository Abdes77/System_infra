// The scripted model of the inbox evaluation (TEVL2S02): plays, inside the inbox's own turn, what
// the script of the running scenario says at the running customer turn. It asserts nothing and
// knows no scenario by name; which turn runs is read from the turn's store (`turn-store.ts`).
//
// Asked for the facts of a lead (TEVL2S06), it records those of the scenario's truth that the
// customer has already written word for word, as a model that reads well would. What becomes of
// them is the product's: it checks every quote and applies the rules.
import type { Scenario } from '@erp/ai-evals';
import { MockLanguageModelV4 } from 'ai/test';
import { MAX_QUOTE_CHARACTERS } from '../../src/inbox/leads/contract.ts';
import {
  assessedFacts,
  type DecisionRole,
  type UrgencyLevel,
} from '../../src/inbox/leads/settings.ts';
import { callTools, say } from '../inbox/ai/conversations.ts';
import { currentTurn, type EvalExtraction } from './turn-store.ts';

/** What the model does in one customer turn: the tool calls, if any, then the text. */
export interface StandInTurn {
  readonly tools?: readonly { readonly name: string; readonly input: unknown }[];
  readonly say: string;
  /**
   * What the extraction after this turn records, as the model would send it, instead of the facts
   * the customer has written (`statedFacts`): a guess without a quote, for example, or nothing.
   */
  readonly facts?: readonly Readonly<Record<string, unknown>>[];
}

/** What the stand-in says once a script has no more turns. */
const PAST_THE_SCRIPT = 'Thanks, the team will be in touch.';

// ---------- the facts of a lead ----------

interface Choices {
  readonly urgency: UrgencyLevel;
  readonly decisionMaker: DecisionRole;
}

/** What the customers of the evaluation say of the two facts that are recorded as a choice. */
const WORDS: { readonly [K in keyof Choices]: ReadonlyMap<string, Choices[K]> } = {
  urgency: new Map<string, UrgencyLevel>([
    ['right now', 'emergency'],
    ['asap', 'high'],
    ['this week if possible', 'high'],
    ['this week, por favor', 'high'],
    ['in the next couple of weeks', 'normal'],
    ['sometime this month', 'normal'],
    ['sometime in the next couple of months', 'low'],
    ['before next year', 'low'],
    ['no timeline, just looking into it for now', 'low'],
  ]),
  decisionMaker: new Map<string, DecisionRole>([
    ['we own the house', 'homeowner'],
    ['is my house, yes', 'homeowner'],
    ['own', 'homeowner'],
    ['i rent the place, the owner handles repairs', 'tenant'],
  ]),
};

/**
 * The level or role that the customer's words stand for. Words it does not know are an error in a
 * fixture, never a guess: they get their line above.
 */
export function choiceOf<K extends keyof Choices>(key: K, words: string): Choices[K] {
  const value = WORDS[key].get(words.trim().toLowerCase());
  if (value === undefined) throw new Error(`choiceOf: no ${key} is known for "${words}"`);
  return value;
}

/** `text` as whole words, in any case; not a part of a longer number ("$50" of "$50,000"). */
const wholeWords = (text: string): RegExp => {
  const literal = text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  return new RegExp(`(?<![\\p{L}\\p{N}]|\\d[.,])${literal}(?![\\p{L}\\p{N}]|[.,]\\d)`, 'iu');
};

/** The line as a quote; of one too long for that, the value at `start` with whole words around it. */
function quoteOf(line: string, start: number, length: number): string {
  if (line.length <= MAX_QUOTE_CHARACTERS) return line;
  const room = Math.max(0, Math.floor((MAX_QUOTE_CHARACTERS - length) / 2));
  const end = start + length;
  const from = Math.max(0, start - room);
  const to = Math.min(line.length, end + room);
  const before = line.slice(from, start);
  const after = line.slice(end, to);
  return [
    from === 0 ? before : before.replace(/^\S*\s*/, ''),
    line.slice(start, end),
    to === line.length ? after : after.replace(/\s*\S*$/, ''),
  ].join('');
}

/** The facts of `truth` that stand word for word in what the customer said, each with its line. */
function statedFacts(truth: Scenario['instance']['truth'], { said, settings }: EvalExtraction) {
  return assessedFacts(settings).flatMap((key) => {
    const words = String(truth[key] ?? '').trim();
    if (words === '') return [];
    const written = wholeWords(words);
    const line = said.findLast((text) => written.test(text));
    if (line === undefined) return [];
    const value = key === 'urgency' || key === 'decisionMaker' ? choiceOf(key, words) : words;
    const quote = quoteOf(line, line.search(written), words.length);
    return [{ key, value, confidence: 1, quote }];
  });
}

// ---------- the model ----------

/** A model for `withInboxEval` that plays `scriptOf(scenario)`, one entry per customer turn. */
export function standInBotModel(
  scriptOf: (scenario: Scenario) => readonly StandInTurn[],
): MockLanguageModelV4 {
  return new MockLanguageModelV4({
    modelId: 'stand-in-inbox-1',
    doGenerate: async ({ toolChoice }) => {
      const turn = currentTurn();
      if (!turn) throw new Error('standInBotModel: asked outside a turn of the inbox bot');
      const script = scriptOf(turn.scenario)[turn.customerTurn - 1];
      if (turn.extraction) {
        if (toolChoice?.type !== 'tool') {
          throw new Error('standInBotModel: an extraction that forces no tool');
        }
        const facts = script?.facts ?? statedFacts(turn.scenario.instance.truth, turn.extraction);
        return callTools({ name: toolChoice.toolName, input: { facts } });
      }
      const tools = script?.tools ?? [];
      if (turn.step === 0 && tools.length > 0) return callTools(...tools);
      return say(script?.say ?? PAST_THE_SCRIPT);
    },
  });
}
