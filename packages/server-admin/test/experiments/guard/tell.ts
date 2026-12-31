// Tells the stories of the guard to a home. The test file of a home holds one call of `tellGuardStories`.
import { expect, test } from 'vitest';
import { applyStories } from './apply.ts';
import { armStories } from './arm.ts';
import type { GuardHome, HomeName } from './home.ts';
import { type Story, tellStory } from './kit.ts';
import { listStories } from './list.ts';
import { startStories } from './start.ts';
import { touchStories } from './touch.ts';
import { watchStories } from './watch.ts';

/** In the order in which a home is connected. */
export const GUARD_GROUPS = ['list', 'start', 'arm', 'touch', 'apply', 'watch'] as const;
export type GuardGroup = (typeof GUARD_GROUPS)[number];

export const GUARD_STORIES: Readonly<Record<GuardGroup, readonly Story[]>> = {
  list: listStories,
  start: startStories,
  arm: armStories,
  touch: touchStories,
  apply: applyStories,
  watch: watchStories,
};

/** The stories of the group that this home can have. */
export const storiesFor = (name: HomeName, group: GuardGroup): readonly Story[] =>
  GUARD_STORIES[group].filter(({ notIn }) => !notIn?.includes(name));

/**
 * Registers one test, `<name> GS<nn>: <title>`, for each story of the groups. `home` is a home, or a function that is
 * asked for one before each story: for a home that a hook makes, and for a tenant's home, which has to be another one
 * after GS43 (the last story of the last group) took the feature away.
 */
export function tellGuardStories(
  home: GuardHome | (() => GuardHome | Promise<GuardHome>),
  name: HomeName,
  groups: readonly GuardGroup[],
): void {
  for (const group of groups) {
    for (const story of storiesFor(name, group)) {
      // Longer than the usual limit: a home in a database does many small calls.
      test(`${name} ${story.id}: ${story.title}`, { timeout: 60_000 }, async () => {
        const one = typeof home === 'function' ? await home() : home;
        expect(one.name).toBe(name);
        await tellStory(story, one);
      });
    }
  }
}
