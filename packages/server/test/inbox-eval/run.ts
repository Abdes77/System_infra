// The one run of the inbox's evaluation (TEVL2S04b, Q37.117, Q37.118), of both its tasks: the bot,
// the customer, the judge, the checks and the rubric joined for `runSuite` of `@erp/ai-evals`, for
// the test and the command alike. `inbox.leads` (TEVL2S07b) assesses the lead beside the reply. The
// source's script runner (`packages/ai/src/testing/conversations.ts`) is not ported: `runSuite`
// plays the conversations.
//
// No `vitest` import: tsx loads this file too.
import {
  type BotPort,
  GENERIC_RUBRIC,
  type ProgressEvent,
  type RunResult,
  type RunSuiteOptions,
  runSuite,
  type Scenario,
  standInCustomerModel,
  standInJudgeModel,
  systemClock,
} from '@erp/ai-evals';
import { askModel } from '../../src/adapters/model.ts';
import type { InboxEvalTask } from './args.ts';
import { createInboxBot, withInboxEval } from './bot.ts';
import { INBOX_CHECKS } from './checks.ts';
import { leadSettingsFor } from './fixtures/lead-settings.ts';
import { settingsFor } from './fixtures/profiles.ts';
import { type StandInTurn, standInBotModel } from './stand-in.ts';
import { standInScriptOf } from './stand-in-scripts.ts';

/**
 * The ceiling of one live conversation with its judging. The library's default (120 s) is for the
 * whole of it, too short for ten model turns.
 */
export const LIVE_CONVERSATION_CEILING_MS = 900_000;

export interface InboxEvalInput {
  readonly task: InboxEvalTask;
  readonly scenarios: readonly Scenario[];
  /** The tenant the turns run in the name of (`seedInboxEvalTenant`). */
  readonly tenantId: string;
  /** Live: the platform's models; otherwise stand-ins for bot, customer and judge. */
  readonly live: boolean;
  readonly repeats?: number;
  readonly concurrency?: number;
  readonly signal?: AbortSignal;
  readonly onProgress?: (event: ProgressEvent) => void;
  /** Wraps or replaces the bot (tests). */
  readonly botOf?: (bot: BotPort) => BotPort;
  /** Replaces the script of the stand-in model (tests); a live run has none. */
  readonly scriptOf?: (scenario: Scenario) => readonly StandInTurn[];
}

/** What `runSuite` is asked to do. Building it calls no model. */
export function inboxSuiteOptions(input: InboxEvalInput): RunSuiteOptions {
  const { live, tenantId, botOf } = input;
  const bot = createInboxBot({
    tenantId,
    settingsOf: settingsFor,
    ...(input.task === 'inbox.leads' ? { leads: { settingsOf: leadSettingsFor } } : {}),
  });
  const platform = { label: 'askModel', turn: askModel };
  return {
    scenarios: input.scenarios,
    bot: botOf ? botOf(bot) : bot,
    customer: live ? platform : standInCustomerModel(),
    judge: live ? platform : standInJudgeModel(),
    rubric: GENERIC_RUBRIC,
    checks: INBOX_CHECKS,
    mode: live ? 'live' : 'stand-in',
    clock: systemClock,
    ...(live ? { conversationCeilingMs: LIVE_CONVERSATION_CEILING_MS } : {}),
    ...(input.repeats === undefined ? {} : { repeats: input.repeats }),
    ...(input.concurrency === undefined ? {} : { concurrency: input.concurrency }),
    ...(input.signal === undefined ? {} : { signal: input.signal }),
    ...(input.onProgress === undefined ? {} : { onProgress: input.onProgress }),
  };
}

/**
 * Plays the scenarios. `fatal` names the scenarios in which the bot threw: such a conversation is
 * a row that passes a stand-in run (`bot_completed` counts in a live run only).
 */
export async function runInboxEval(
  input: InboxEvalInput,
): Promise<{ result: RunResult; fatal: string | null }> {
  const options = inboxSuiteOptions(input);
  const scriptOf =
    input.scriptOf ?? ((scenario: Scenario) => standInScriptOf(scenario, input.task).turns);
  const model = input.live ? null : standInBotModel(scriptOf);
  const result = await withInboxEval({ model }, () => runSuite(options));
  const failed = [
    ...new Set(result.rows.filter((row) => row.ended === 'error').map((row) => row.scenarioId)),
  ];
  return {
    result,
    fatal: failed.length === 0 ? null : `The bot failed in: ${failed.join(', ')}.`,
  };
}
