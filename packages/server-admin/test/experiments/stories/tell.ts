// Tells the stories to a home. The small file of a home is:
//   beforeAll(async () => { home = await connect(); });
//   tellStories(() => home, 'platform', ['life']);
import { expect, it } from 'vitest';
import type { Story, StoryHome } from './home.ts';
import { INDEX } from './index-row.ts';
import { LIFE } from './life.ts';
import { UNITS } from './units.ts';

export const STORIES: readonly Story[] = [...LIFE, ...INDEX, ...UNITS];

/** ST25 notes 1,450 times and ST28 waits for the end of a day of intake; a busy machine needs room. */
const TIMEOUT_MS = 120_000;

/** The stories of the groups that the home has. */
export const storiesOf = (
  name: StoryHome['name'],
  groups: readonly Story['group'][],
): readonly Story[] => STORIES.filter((s) => groups.includes(s.group) && !s.not?.includes(name));

/** Registers `it('<home> <id>: <title>')` for every story of the groups the home has. */
export function tellStories(
  home: () => StoryHome,
  name: StoryHome['name'],
  groups: readonly Story['group'][],
): void {
  for (const story of storiesOf(name, groups)) {
    it(
      `${name} ${story.id}: ${story.title}`,
      async () => {
        expect(home().name).toBe(name);
        await story.run(home());
      },
      TIMEOUT_MS,
    );
  }
}
