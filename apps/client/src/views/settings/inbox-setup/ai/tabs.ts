// The tabs of the AI replies page, one line each: the name (`channels:ai.tabs.<id>`), what it
// draws, and the settings it holds, by which an issue finds its tab.
import type { ReactElement } from 'react';
import type { TabProps } from './fields';
import { MannerTab } from './MannerTab';
import { OnOffTab } from './OnOffTab';

interface AiTab {
  readonly id: string;
  readonly Tab: (props: TabProps) => ReactElement;
  /** The dotted keys, or whole sections, of the settings the tab shows. */
  readonly holds: readonly string[];
}

export const TABS = [
  { id: 'onOff', Tab: OnOffTab, holds: ['enabled'] },
  { id: 'manner', Tab: MannerTab, holds: ['persona'] },
] as const satisfies readonly AiTab[];

export type TabId = (typeof TABS)[number]['id'];

/** The tab that holds the setting an issue's path names; undefined for a path of no tab. */
export function tabOfPath(path: string): TabId | undefined {
  return TABS.find(({ holds }) => holds.some((key) => `${path}.`.startsWith(`settings.${key}.`)))
    ?.id;
}
