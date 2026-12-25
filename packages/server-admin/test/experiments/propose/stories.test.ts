// The 22 stories of a proposal, told to the home in memory for both scopes, and the proof that they bite.
import { readdirSync, readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { FAULTS, type Fault, memoryHome } from './memory-home.ts';
import { STORIES } from './stories/stories.ts';
import { storiesOf, tellStories } from './stories/tell.ts';

const SCOPES = ['platform', 'tenant'] as const;
for (const scope of SCOPES) {
  tellStories(async () => memoryHome(scope), { name: `memory ${scope}`, scope });
}

describe('the stories', () => {
  it('are PS01 to PS22, and each home is told its own', () => {
    const all = Array.from({ length: 22 }, (_, i) => `PS${String(i + 1).padStart(2, '0')}`);
    const without = (...ids: string[]) => all.filter((id) => !ids.includes(id));
    expect(STORIES.map((s) => s.id)).toEqual(all);
    expect(storiesOf('platform').map((s) => s.id)).toEqual(without('PS21', 'PS22'));
    expect(storiesOf('tenant').map((s) => s.id)).toEqual(without('PS04', 'PS12', 'PS19', 'PS20'));
  });

  it('know a home only through ProposalStoryHome', () => {
    const folder = new URL('./stories/', import.meta.url);
    const allowed = ['@erp/experiments', '@erp/server/experiments', 'vitest', 'zod'];
    for (const file of readdirSync(folder)) {
      const source = readFileSync(new URL(file, folder), 'utf8');
      const imports = [...source.matchAll(/\b(?:from|import)\s*\(?\s*'([^']+)'/g)].map((m) => m[1]);
      const beyond = imports.filter((i) => !i?.startsWith('./') && !allowed.includes(i ?? ''));
      expect(beyond, file).toEqual([]);
      // Of the product only types: a story is no test of a function.
      expect(source, file).not.toMatch(/import \{[^}]*\} from '@erp\//);
    }
  });
});

/** The stories that find each faulty copy of the home. */
const FOUND_BY: Record<Fault, readonly string[]> = {
  key_of_its_own: ['PS01'],
  share_not_from_the_list: ['PS02'],
  waives_nothing: ['PS03'],
  price_starts_alone: ['PS04', 'PS11', 'PS19', 'PS20'],
  asks_no_limit: ['PS05', 'PS08'],
  tells_no_problem: ['PS06'],
  asks_a_third_time: ['PS07'],
  // PS15 is answered with the version in use.
  forgets_what_was_tried: ['PS08', 'PS15'],
  starts_too_small: ['PS09'],
  starts_without_figures: ['PS10'],
  rests_a_day_less: ['PS11'],
  no_most_of_a_day: ['PS12'],
  asks_while_off: ['PS13'],
  spends_on: ['PS14'],
  unknown_cost_is_nothing: ['PS14', 'PS15'],
  asks_a_lost_one_again: ['PS16'],
  makes_a_version_again: ['PS16'],
  makes_a_second_test: ['PS16'],
  starts_an_old_draft: ['PS17'],
  tests_any_plan: ['PS18'],
  waits_for_ever: ['PS19', 'PS22'],
  declined_still_starts: ['PS19'],
  declines_a_running_one: ['PS04', 'PS20'],
  no_week_for_a_tenant: ['PS21'],
  tidies_only_to_ask: ['PS22'],
};

describe('a faulty home', () => {
  const foundBy = async (fault: Fault): Promise<string[]> => {
    const found = new Set<string>();
    for (const scope of SCOPES) {
      for (const story of storiesOf(scope)) {
        try {
          await story.run(memoryHome(scope, fault));
        } catch (error) {
          // A check of the story found it, not a crash of the faulty copy.
          expect((error as Error).name, String(error)).toBe('AssertionError');
          found.add(story.id);
        }
      }
    }
    return [...found].sort();
  };

  it.each(FAULTS)('%s is found, and by no other story than it should be', async (fault) => {
    expect(await foundBy(fault)).toEqual(FOUND_BY[fault]);
  });

  it('is found by every story in one form or another', () => {
    const biting = new Set(Object.values(FOUND_BY).flat());
    expect([...biting].sort()).toEqual(STORIES.map((s) => s.id));
  });
});
