// Tells the stories to a home. The small file of a home is:
//   tellStories(() => connect(), { name: 'platform', scope: 'platform' });
import type { Scope } from '@erp/experiments';
import { expect, it } from 'vitest';
import type { ProposalStoryHome, Story } from './home.ts';
import { STORIES } from './stories.ts';

/** PS22 makes more than 30 passes; on a real database a busy machine needs room. */
const TIMEOUT_MS = 120_000;

export const storiesOf = (scope: Scope): readonly Story[] =>
  STORIES.filter((s) => !s.not?.includes(scope));

/** Registers `it('<name> <id>: <title>')` for every story of the scope, each told to a home of its own. */
export function tellStories(
  home: () => Promise<ProposalStoryHome>,
  { name, scope }: { name: string; scope: Scope },
): void {
  for (const story of storiesOf(scope)) {
    it(
      `${name} ${story.id}: ${story.title}`,
      async () => {
        const own = await home();
        try {
          expect(own.scope).toBe(scope);
          await story.run(own);
        } finally {
          await own.close();
        }
      },
      TIMEOUT_MS,
    );
  }
}
