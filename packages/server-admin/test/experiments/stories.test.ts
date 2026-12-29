// The 30 stories of a test's life, told to the reference home in memory, and the proof that they bite.
import { readdirSync, readFileSync } from 'node:fs';
import { checkTest } from '@erp/experiments';
import { describe, expect, it } from 'vitest';
import { type Fault, memoryHome } from './memory-home.ts';
import type { Story } from './stories/home.ts';
import { testInput } from './stories/input.ts';
import { STORIES, storiesOf, tellStories } from './stories/tell.ts';

const home = memoryHome();
tellStories(() => home, 'memory', ['life', 'index', 'units']);

const ids = (stories: readonly Story[]) => stories.map((s) => s.id);
const range = (from: number, to: number) =>
  Array.from({ length: to - from + 1 }, (_, i) => `ST${String(from + i).padStart(2, '0')}`);

describe('the stories', () => {
  it('are ST01 to ST30, and each home is told its own', () => {
    expect(ids(STORIES)).toEqual(range(1, 30));
    expect(ids(storiesOf('platform', ['life', 'index', 'units']))).toEqual([
      ...range(1, 20),
      ...range(23, 30),
    ]);
    expect(ids(storiesOf('tenant', ['life', 'index', 'units']))).toEqual(range(1, 28));
    expect(ids(storiesOf('platform', ['life']))).toEqual(range(1, 20));
  });

  it('begin with a valid test', () => {
    expect(checkTest(testInput('stand_in'))).toEqual([]);
  });

  it('know a home only through StoryHome', () => {
    const folder = new URL('./stories/', import.meta.url);
    const allowed = ['@erp/db/id', '@erp/experiments', 'node:timers/promises', 'vitest'];
    for (const file of readdirSync(folder)) {
      const source = readFileSync(new URL(file, folder), 'utf8');
      const imports = [...source.matchAll(/\b(?:from|import)\s*\(?\s*'([^']+)'/g)].map((m) => m[1]);
      const beyond = imports.filter((i) => !i?.startsWith('./') && !allowed.includes(i ?? ''));
      expect(beyond, file).toEqual([]);
    }
  });
});

/** The stories that find each faulty copy of the home. */
const FOUND_BY: Record<Fault, readonly string[]> = {
  draws_again: ['ST24', 'ST25', 'ST26', 'ST27', 'ST29'],
  start_ignores_rev: ['ST07'],
  event_before_state: ['ST19'],
  second_open_test: ['ST09', 'ST10'],
  stage_moves_stage_1: ['ST12'],
  index_takes_lower_rev: ['ST22'],
};

describe('a faulty home', () => {
  const cases = Object.entries(FOUND_BY) as [Fault, readonly string[]][];
  it.each(cases)('%s is found by %j and by no other story', async (fault, expected) => {
    const found: string[] = [];
    // ST28 waits for a clock and is about none of the faults.
    for (const story of STORIES.filter((s) => s.id !== 'ST28')) {
      try {
        await story.run(memoryHome(fault));
      } catch (error) {
        // A check of the story found it, not a crash of the faulty copy.
        expect((error as Error).name, String(error)).toBe('AssertionError');
        found.push(story.id);
      }
    }
    expect(found).toEqual(expected);
  });
});
