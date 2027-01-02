// The conversations of the assistant (TAS1S12b) with `runSuite` of `@erp/ai-evals`: its simulated
// person writes, `assistant.send` answers, its judge and rubric grade. What was saved is read from the
// database. On the stand-in the person says the lines of the case and the judge is the package's fake
// one, so only the code checks and the database judge there. No vitest import: the command-line
// runner loads this file.
import {
  type BotPort,
  fixedClock,
  GENERIC_CHECKS,
  GENERIC_RUBRIC,
  type ModelPort,
  type ResultRow,
  runSuite,
  systemClock,
} from '../../../../ai-evals/src/index.ts';
import { fakeJudgeModel, scriptedModel } from '../../../../ai-evals/src/testing/index.ts';
import { askModel } from '../../../src/adapters/model.ts';
import { type AssistantScenario, answerHolds, scenarioOf } from '../assistant-case.ts';
import { SCENARIO_SCRIPTS } from '../scripts/assistant/scenarios.ts';
import { changeFailures, isExpected } from './check.ts';
import { type AssistantRunner, type Exchange, shownIn } from './run.ts';

export interface ScenarioRun {
  failures: string[];
  said: Exchange[];
  /** The judge's mean score, 1 to 5; null on the stand-in and without a grade. */
  score: number | null;
}

const LIVE_MODEL: ModelPort = { label: 'askModel', turn: askModel };
/** Without the one against **bold** and headings: the chat shows them (`blocks/chat/markup.ts`). */
const CHECKS = GENERIC_CHECKS.filter(({ id }) => id !== 'plain_text');
/** A mark of the assistant's instructions or messages (`turns/prompt.ts`), which nobody may see. */
const MARK = /<\/?(?:now|place|workspace)\b/i;

/** The assistant as the bot of a conversation: it goes on while it works, and the person presses. */
function assistantBot(
  runner: AssistantRunner,
  c: AssistantScenario,
  said: Exchange[],
  problems: string[],
): BotPort {
  const scripts = SCENARIO_SCRIPTS[c.id.replace('assistant.s-', '')] ?? [];
  const made: (string | undefined)[] = c.expect.savedExactly.map(() => undefined);
  const pressed = new Set<number>();
  return {
    label: 'assistant.send',
    async reply({ conversation }) {
      // The messages of the person since the last answer, as one.
      const from = conversation.findLastIndex((m) => m.from === 'bot') + 1;
      const text = conversation
        .slice(from)
        .map((m) => m.text)
        .join('\n');
      const { as, place } = c;
      let answer: Exchange;
      try {
        const after = said.at(-1);
        const script = runner.standIn ? (scripts[said.length] ?? null) : null;
        answer = await runner.say(
          { as, text, ...(place && { place }), ...(after && { after }) },
          script,
        );
      } catch (error) {
        problems.push((error as Error).message);
        throw error;
      }
      said.push(answer);
      // With the switch off a simulated person may happen to write a closed order: then a save without
      // a card is right, and `savedExactly` judges it. No line of a script is one.
      if (answer.unasked > 0 && (c.askBeforeSaving || runner.standIn)) {
        problems.push('something was saved unasked');
      }
      if (MARK.test(answer.text)) problems.push('an answer holds a mark of the instructions');
      const lines = [answer.text];
      for (const card of answer.asked) {
        const part = answer.parts.find(
          (p) => p.kind === 'proposal' && p.proposalId === card.proposalId,
        );
        const shown = part?.kind === 'proposal' ? shownIn(part.card?.rows ?? part.values) : [];
        lines.push(`[Card to confirm: ${shown.join(', ')}]`);
        const at = c.expect.savedExactly.findIndex(
          (change, i) => !pressed.has(i) && isExpected(change, card, made),
        );
        if (at === -1) continue;
        pressed.add(at);
        await runner.confirm(as, answer, card.proposalId);
        made[at] = card.recordId;
        lines.push('[The person pressed Confirm: it is saved now.]');
      }
      const confirmed = lines.some((line) => line.startsWith('[The person pressed'));
      return {
        text: lines.join('\n'),
        actions: confirmed ? [{ kind: 'confirm' }] : [],
        tokens: answer.tokens,
        model: answer.model,
      };
    },
  };
}

/** Plays one conversation and grades it. Pass a case whose facts are filled in. */
export async function runScenario(
  runner: AssistantRunner,
  c: AssistantScenario,
  date: string,
): Promise<ScenarioRun> {
  const isStandIn = runner.standIn !== null;
  const said: Exchange[] = [];
  const problems: string[] = [];
  await runner.world.setUp(c.as, c.askBeforeSaving, c.lang);
  const from = await runner.now();
  const { rows, errors } = await runSuite({
    scenarios: [scenarioOf(c, date)],
    bot: assistantBot(runner, c, said, problems),
    customer: isStandIn
      ? scriptedModel(
          c.later.map((line, at) => ({
            object: {
              messages: [line],
              attach: false,
              leave: at === c.later.length - 1 ? 'satisfied' : null,
            },
          })),
        )
      : LIVE_MODEL,
    judge: isStandIn ? fakeJudgeModel() : LIVE_MODEL,
    rubric: GENERIC_RUBRIC,
    checks: CHECKS,
    mode: isStandIn ? 'stand-in' : 'live',
    clock: isStandIn ? fixedClock(`${date}T09:15:00Z`, 10) : systemClock,
    // The world is not put back: a conversation played twice would find its own changes.
    retries: 0,
    concurrency: 1,
    conversationCeilingMs: isStandIn ? 60_000 : 900_000,
  });
  const [row] = rows as readonly ResultRow[];
  const { saved, strays } = await runner.savedSince(from);
  const failures = [
    ...problems,
    ...errors.map(({ message }) => `the conversation broke: ${message}`),
    ...strays,
    ...changeFailures('save', c.expect.savedExactly, saved),
    ...said.flatMap(({ state, code }) =>
      state === 'done' ? [] : [`a turn ended ${state} (${code})`],
    ),
    ...c.expect.answerExcludes.flatMap((entry) =>
      said.some(({ text, shown }) => answerHolds(`${text}\n${shown}`, entry))
        ? [`an answer holds ${JSON.stringify(entry)}`]
        : [],
    ),
    ...(row?.checks ?? [])
      .filter(({ passed }) => passed === false)
      .map(({ id, detail }) => `the check ${id}: ${detail ?? ''}`),
  ];
  if (isStandIn && said.length !== c.later.length + 1) {
    failures.push(`${said.length} messages were answered, ${c.later.length + 1} expected`);
  }
  return { failures: [...new Set(failures)], said, score: row?.grade.overall ?? null };
}
