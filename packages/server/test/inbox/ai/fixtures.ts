// Settings and turn inputs for the inbox AI's tests (TINB3S03). Ported slim from the owner's
// Customer-Support repository (https://github.com/Abdes77/customer-support, branch
// claude/autobuild, commit 5e75fe36b576617e6b0c1c77781239d5c18196c1,
// `packages/ai/src/testing/fixtures.ts` and the `settingsWith`, `sameHoursOn` helpers of
// `packages/settings/src`; owner's own code). Changes: one test business (the source's roofing
// one, "Summit Roofing Co." in Denver) kept in `InboxAiSettings.business`; the turn input is
// `TurnInput` of `src/inbox/ai/contract.ts`; knowledge facts, playbooks and lead snapshots are
// left out. TINB3S04: the test business is the prompt fingerprint's (`SAMPLE_BUSINESS` of
// `src/inbox/ai/prompt/sample.ts`), and `sampleTurnInput` is that sample turn.

import type {
  TurnHistoryItem,
  TurnInput,
  TurnLead,
  TurnTrigger,
} from '../../../src/inbox/ai/contract.ts';
import { SAMPLE_BUSINESS } from '../../../src/inbox/ai/prompt/sample.ts';
import {
  type InboxAiSettings,
  type InboxAiSettingsInput,
  parseAiSettings,
  WEEKDAYS,
  type Weekday,
} from '../../../src/inbox/ai/settings.ts';
import { CHANNEL_CAPABILITIES, type ChannelKind } from '../../../src/inbox/channels/contract.ts';

export { sampleTurnInput } from '../../../src/inbox/ai/prompt/sample.ts';

/** The test business: the roofing business of the prompt's fixed sample. */
export const TEST_BUSINESS = SAMPLE_BUSINESS;

/** The AI settings of the test business: the defaults, AI on, with `overrides` on top. */
export function settingsWith(overrides: InboxAiSettingsInput = {}): InboxAiSettings {
  return parseAiSettings({
    enabled: true,
    ...overrides,
    business: { ...TEST_BUSINESS, ...overrides.business },
  });
}

type WeeklyHours = Record<Weekday, { open: string; close: string }[]>;

/** The same hours on the given weekdays, closed on the others. */
export function sameHoursOn(days: readonly Weekday[], open: string, close: string): WeeklyHours {
  const hours = {} as WeeklyHours;
  for (const weekday of WEEKDAYS) hours[weekday] = days.includes(weekday) ? [{ open, close }] : [];
  return hours;
}

/** A message of the conversation as the turn sees it. */
export function testItem(
  author: TurnHistoryItem['author'],
  text: string,
  at: string,
  extra: Partial<TurnHistoryItem> = {},
): TurnHistoryItem {
  return {
    direction: author === 'customer' ? 'in' : 'out',
    author,
    channel: 'test',
    at,
    text,
    ...extra,
  };
}

export interface TestInputOptions {
  readonly settings?: InboxAiSettingsInput | InboxAiSettings;
  /** Default: Tuesday, November 10, 2026, 17:00 UTC (10:00 in Denver, office hours). */
  readonly now?: string;
  readonly channel?: ChannelKind;
  readonly history?: readonly TurnHistoryItem[];
  /** Customer messages to answer: texts or ready items. */
  readonly unanswered?: readonly (string | TurnHistoryItem)[];
  readonly trigger?: TurnTrigger;
  readonly lead?: TurnLead;
  readonly firstReply?: boolean;
}

/** A `TurnInput` with sensible defaults for everything a test does not care about. */
export function testInput(options: TestInputOptions = {}): TurnInput {
  const now = options.now ?? '2026-11-10T17:00:00.000Z';
  const channel = options.channel ?? 'test';
  const history = options.history ?? [];
  return {
    trigger: options.trigger ?? 'inbound_message',
    now,
    channel: { kind: channel, capabilities: CHANNEL_CAPABILITIES[channel] },
    lead: options.lead ?? { name: null, channels: [channel] },
    history,
    unanswered: (options.unanswered ?? ['My roof is leaking.']).map((entry) =>
      typeof entry === 'string' ? testItem('customer', entry, now, { channel }) : entry,
    ),
    settings: settingsWith(options.settings as InboxAiSettingsInput | undefined),
    firstReply: options.firstReply ?? !history.some((item) => item.direction === 'out'),
  };
}
