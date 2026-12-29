// Tells the stories to a home. The small file of a home is:
//   beforeAll(async () => { home = await connect(); });
//   tellFigureStories(() => home, 'platform', ['units']);
import { expect, it } from 'vitest';
import type { FigureStory, FiguresHome } from './home.ts';
import { HANDED } from './totals.ts';
import { UNITS } from './units.ts';
import { VERDICTS } from './verdicts.ts';

export const FIGURE_STORIES: readonly FigureStory[] = [...UNITS, ...HANDED, ...VERDICTS];

/** FS14 stores 2,600 units and settles 7,200 results in slices of 500; a busy machine needs room. */
const TIMEOUT_MS = 120_000;

export const figureStoriesOf = (groups: readonly FigureStory['group'][]): readonly FigureStory[] =>
  FIGURE_STORIES.filter((s) => groups.includes(s.group));

/** Registers `it('<home> <id>: <title>')` for every story of the groups. */
export function tellFigureStories(
  home: () => FiguresHome,
  name: FiguresHome['name'],
  groups: readonly FigureStory['group'][],
): void {
  for (const story of figureStoriesOf(groups)) {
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
