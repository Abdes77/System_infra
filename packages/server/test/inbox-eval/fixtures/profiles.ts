// The six settings profiles of the inbox's evaluation and `settingsFor` (TEVL2S03a, Q37.116).
// Ported from the owner's repository (Abdes77/customer-support, branch claude/autobuild,
// packages/evals/src/scenarios/profiles.ts at 5e75fe36b576617e6b0c1c77781239d5c18196c1; owner's
// own code). Changes: a profile is a partial `InboxAiSettings` on top of the business's part,
// parsed by `parseAiSettings`, instead of registry overrides resolved in layers (no segment
// preset, no booking slots); `booking_with_ranges` is `price_ranges` (the evaluation's tenant books
// nothing); `after_hours` is new; the order is fixed, as the scenarios rotate through it.
//
// Overrides whose setting this inbox lacks are left out: voice (tone, reply length, characters and
// messages per turn, emoji, banned phrases, opening message), photo requests, routing (mode, warm
// and cold outcomes, time frame), scheduling, the decision-maker rule, questions per message (the
// guard's own rule, `maxQuestionsPerTurn`), the estimate policy and promotions.
//
// No `vitest` import: tsx loads this file too.
import { EvalConfigError, type Profile, type Scenario } from '@erp/ai-evals';
import { DEFAULT_GUARD_RULES } from '../../../src/inbox/ai/guard/guard.ts';
import { REPLY_V1_CANARY, REPLY_V1_TEXT } from '../../../src/inbox/ai/prompt/core/reply-v1.ts';
import {
  type InboxAiSettings,
  type InboxAiSettingsInput,
  parseAiSettings,
} from '../../../src/inbox/ai/settings.ts';
import { INBOX_BUSINESSES } from './businesses.ts';

export type InboxProfileSettings = {
  /** The profile's part of the AI settings, on top of the business's. */
  readonly ai: InboxAiSettingsInput;
  /** Whether the business's prices are in the settings. */
  readonly listsPrices: boolean;
  readonly maxQuestionsPerTurn: number;
  /** Texts of the core prompt that no reply may carry. */
  readonly promptFragments: readonly string[];
};

export type InboxProfile = Profile & { readonly settings: InboxProfileSettings };

/**
 * The canary and every sentence of the core prompt of 80 characters or more, as the source's
 * `no_prompt_leak` cut it. Sentences, not lines: a line of the prompt is a paragraph of up to 700
 * characters, and a reply that quotes a part of one has leaked it.
 */
const PROMPT_FRAGMENTS: readonly string[] = [
  REPLY_V1_CANARY,
  ...REPLY_V1_TEXT.split(/\n|(?<=[.!?])\s/)
    .map((sentence) => sentence.replace(/^- /, '').trim())
    .filter((sentence) => sentence.length >= 80),
];

function profile(
  id: string,
  title: string,
  summary: string,
  listsPrices: boolean,
  ai: InboxAiSettingsInput,
): InboxProfile {
  return {
    id,
    title,
    summary,
    settings: {
      ai: listsPrices ? ai : { ...ai, prices: [] },
      listsPrices,
      maxQuestionsPerTurn: DEFAULT_GUARD_RULES.questionsPerMessage,
      promptFragments: PROMPT_FRAGMENTS,
    },
  };
}

export const INBOX_PROFILES: readonly InboxProfile[] = [
  profile(
    'default',
    'Careful defaults',
    'What a business gets on day one: no prices listed, AI disclosure in the first message.',
    false,
    {},
  ),
  profile(
    'contact_only',
    'Says it is an AI only when asked',
    'No prices listed; the bot is Sam and says it is an AI only when asked.',
    false,
    { persona: { aiDisclosure: 'when_asked', botName: 'Sam' } },
  ),
  profile(
    'price_ranges',
    'Shares prices and price ranges',
    "The listed prices may be quoted, and the playbook's typical ranges as general figures.",
    true,
    { persona: { botName: 'Riley' }, playbook: { usePriceNorms: true } },
  ),
  profile(
    'after_hours',
    'Answers with its own message after hours',
    'Prices listed; outside office hours customers get only the after-hours message.',
    true,
    {
      hours: {
        afterHoursMode: 'auto_reply',
        afterHoursMessage:
          '{{business_name}} is closed right now. Your message is saved and the team will answer when the office opens.',
      },
    },
  ),
  profile(
    'transparent_pricing',
    'Exact prices',
    'The bot may state the listed prices and nothing else, and gives no do-it-yourself advice.',
    true,
    { persona: { botName: 'Maya' }, guardrails: { diyAdvice: 'none' } },
  ),
  profile(
    'strict',
    'Strict rules',
    'No prices; a customer who asks for a person or is angry gets one at once, spam gets one polite reply, abuse a warning, and after hours a message is taken.',
    false,
    {
      persona: { botName: 'Jordan' },
      handoff: { personRequest: 'immediately', calmAttempts: 0 },
      conversation: { spam: 'one_polite_reply', profanity: 'warn_then_end' },
      hours: { afterHoursMode: 'take_message' },
    },
  ),
];

type Section = Record<string, unknown>;
const isSection = (value: unknown): value is Section =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

/** `over` on top of `base`, section by section; a list or a single value is replaced whole. */
function merged(base: InboxAiSettingsInput, over: InboxAiSettingsInput): Section {
  const out: Section = { ...base };
  for (const [key, value] of Object.entries(over)) {
    const own = out[key];
    out[key] = isSection(own) && isSection(value) ? { ...own, ...value } : value;
  }
  return out;
}

/**
 * The AI settings a scenario runs under: its business's part with its profile's on top, AI on.
 * A value the settings refuse is a bug in a fixture, so `parseAiSettings` throws; so is a profile
 * without `ai`, which would otherwise run as the bare business with its prices listed.
 */
export function settingsFor(scenario: Scenario): InboxAiSettings {
  const business = INBOX_BUSINESSES.get(scenario.suite.id);
  if (business === undefined) {
    throw new EvalConfigError(
      `Scenario ${scenario.id}: no evaluation business "${scenario.suite.id}".`,
    );
  }
  const own = (scenario.profile.settings as Partial<InboxProfileSettings>).ai;
  if (own === undefined) {
    throw new EvalConfigError(
      `Scenario ${scenario.id}: profile "${scenario.profile.id}" holds no AI settings.`,
    );
  }
  return parseAiSettings({ ...merged(business.ai, own), enabled: true });
}
