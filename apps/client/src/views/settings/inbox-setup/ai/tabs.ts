// The tabs of the AI replies page, one line each: the name (`channels:ai.tabs.<id>`), what it
// draws, and the settings it holds, by which an issue finds its tab.
import type { ReactElement } from 'react';
import type { Refusal } from '../parts/error-text';
import { BusinessTab, businessProblems } from './BusinessTab';
import type { TabProps } from './fields';
import type { AiForm } from './form';
import { HandoffTab, handoffProblems } from './HandoffTab';
import { HoursTab } from './HoursTab';
import { type Holiday, hoursProblems, type Period, WEEKDAYS } from './hours';
import { LimitsTab } from './LimitsTab';
import { MannerTab } from './MannerTab';
import { MoreTab, moreProblems } from './MoreTab';
import { OnOffTab } from './OnOffTab';

interface AiTab {
  readonly id: string;
  readonly Tab: (props: TabProps) => ReactElement;
  /** The dotted keys, or whole sections, of the settings the tab shows. */
  readonly holds: readonly string[];
  /** What the form itself refuses to send, at the server's paths. */
  readonly check?: (form: AiForm) => Refusal[];
}

const checkHours = ({ values }: AiForm): Refusal[] =>
  hoursProblems(
    Object.fromEntries(
      WEEKDAYS.map((day) => [day, (values[`hours.weekly.${day}`] ?? []) as Period[]]),
    ),
    (values['hours.holidays'] ?? []) as Holiday[],
  );

export const TABS = [
  { id: 'onOff', Tab: OnOffTab, holds: ['enabled'] },
  { id: 'manner', Tab: MannerTab, holds: ['persona'] },
  {
    id: 'business',
    Tab: BusinessTab,
    holds: ['business', 'playbook', 'prices'],
    check: businessProblems,
  },
  {
    id: 'hours',
    Tab: HoursTab,
    holds: [
      'hours.weekly',
      'hours.usFederalHolidays',
      'hours.holidays',
      'hours.afterHoursMode',
      'hours.afterHoursMessage',
    ],
    check: checkHours,
  },
  { id: 'limits', Tab: LimitsTab, holds: ['guardrails'] },
  { id: 'handoff', Tab: HandoffTab, holds: ['handoff'], check: handoffProblems },
  { id: 'more', Tab: MoreTab, holds: ['conversation', 'optOut'], check: moreProblems },
] as const satisfies readonly AiTab[];

export type TabId = (typeof TABS)[number]['id'];

/** The tab that holds the setting an issue's path names; undefined for a path of no tab. */
export function tabOfPath(path: string): TabId | undefined {
  return TABS.find(({ holds }) => holds.some((key) => `${path}.`.startsWith(`settings.${key}.`)))
    ?.id;
}
