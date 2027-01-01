// The 17 stories of a test's figures, told to the reference home in memory, and the proof that they bite;
// and the stand-in kinds with which the other homes tell them.
import { readdirSync, readFileSync } from 'node:fs';
import { closeConnections } from '@erp/db/testing';
import { checkTest, type DueUnit, type Goal, type Scope } from '@erp/experiments';
import { afterAll, describe, expect, it, vi } from 'vitest';
import { type GateRun, type GateTest, startGate } from '../../../server/src/experiments/gates.ts';
import { type Reader, testKind } from '../../../server/src/experiments/kinds.ts';
import {
  answerMeasured,
  measuredKinds,
  useMeasuredKinds,
} from '../../../server/test/experiments/measured-kinds.ts';
import { type FigureStory, goal, money } from './figure-stories/home.ts';
import { FIGURE_STORIES, figureStoriesOf, tellFigureStories } from './figure-stories/tell.ts';
import { type FigureFault, figuresMemory } from './figures-memory.ts';
import { version } from './stories/input.ts';

// This file shares its worker: it starts and ends with fresh modules (vitest.config.ts).
vi.hoisted(() => vi.resetModules());
afterAll(async () => {
  await closeConnections();
  vi.resetModules();
});

const home = figuresMemory();
tellFigureStories(() => home, 'memory', ['units', 'handed', 'verdict']);

const ids = (stories: readonly FigureStory[]) => stories.map((s) => s.id);
const range = (from: number, to: number) =>
  Array.from({ length: to - from + 1 }, (_, i) => `FS${String(from + i).padStart(2, '0')}`);

describe('the stories of the figures', () => {
  it('are FS01 to FS17, in three groups', () => {
    expect(ids(FIGURE_STORIES)).toEqual(range(1, 17));
    expect(ids(figureStoriesOf(['units']))).toEqual(range(1, 7));
    expect(ids(figureStoriesOf(['handed']))).toEqual(range(8, 10));
    expect(ids(figureStoriesOf(['verdict']))).toEqual(range(11, 17));
  });

  it('have goals a test can have', () => {
    const versions = ['first', 'second'].map((ref) => ({ ref, content: null }));
    const input = { kind: 'stand_in', subject: 'x', name: 'x', versions };
    const goals = [goal('chosen_1d'), money('paid_1d', { role: 'guard' })];
    const rest = { shares: { a: 5000, b: 5000 }, goals, minDays: 14, maxDays: 60 };
    expect(checkTest({ ...input, ...rest })).toEqual([]);
  });

  it('know a home only through FiguresHome', () => {
    const folder = new URL('./figure-stories/', import.meta.url);
    const allowed = ['@erp/db/id', '@erp/experiments', 'vitest'];
    const files = readdirSync(folder);
    expect(files.sort()).toEqual(['home.ts', 'tell.ts', 'totals.ts', 'units.ts', 'verdicts.ts']);
    for (const file of files) {
      const source = readFileSync(new URL(file, folder), 'utf8');
      const imports = [...source.matchAll(/\b(?:from|import)\s*\(?\s*'([^']+)'/g)].map((m) => m[1]);
      const beyond = imports.filter((i) => !i?.startsWith('./') && !allowed.includes(i ?? ''));
      expect(beyond, file).toEqual([]);
    }
  });
});

/** The stories that find each faulty copy of the home. */
const FOUND_BY: Record<FigureFault, readonly string[]> = {
  unit_counted_twice: ['FS05'],
  second_total_cut_like_the_first: ['FS02', 'FS12', 'FS14'],
  missing_in_the_totals: ['FS04', 'FS13'],
  lower_seq_wins: ['FS08'],
  leads_from_before_watching: ['FS14'],
  uncut_from_before_watching: ['FS14'],
  guards_from_before_watching: ['FS14'],
  counts_from_before_watching: ['FS14'],
  dropped_version_judged: ['FS17'],
  no_new_verdict_after_a_drop: ['FS17'],
  counts_of_the_moment: ['FS14', 'FS15'],
  ended_test_counts_days: ['FS16'],
  amount_below_zero_counts: ['FS03'],
  unnamed_unit_never_missing: ['FS04'],
  unit_not_counted_is_waited_for: ['FS12', 'FS13'],
  missing_of_every_goal: ['FS13'],
  rate_with_28_days: ['FS11'],
  no_new_verdict_after_a_result: ['FS17'],
  no_new_verdict_on_a_new_day: ['FS11'],
  no_new_verdict_when_complete: ['FS12'],
};

describe('a faulty home', () => {
  const cases = Object.entries(FOUND_BY) as [FigureFault, readonly string[]][];
  it.each(cases)('%s is found by %j and by no other story', async (fault, expected) => {
    const found: string[] = [];
    for (const story of FIGURE_STORIES) {
      try {
        await story.run(figuresMemory(fault));
      } catch (error) {
        // A check of the story found it, not a crash of the faulty copy.
        expect((error as Error).name, String(error)).toBe('AssertionError');
        found.push(story.id);
      }
    }
    expect(found).toEqual(expected);
  });
});

describe('the measured stand-in kinds', () => {
  const unit = (name: string): DueUnit => ({
    unit: name,
    seenAt: '2026-03-02T00:00:00.000Z',
    userId: null,
    version: 'a',
  });
  // The stand-ins read nothing, so no database stands behind it.
  const read = {} as Reader;

  /** A test whose version `a` is in use, and a start by staff with nothing missing on the list. */
  const gateTest = (kind: string, scope: Scope): GateTest => ({
    ...{ id: 'id', scope, kind, subject: 'x', name: 'x', origin: 'staff', delivery: 'drawn' },
    ...{ watchedBy: 'engine', goals: [goal('chosen_1d')], minDays: 1, maxDays: 30, rev: 1 },
    versions: (['a', 'b'] as const).map((key, i) => ({
      ...version(['first', 'second'][i] as string),
      ...{ key, droppedAt: null, dropCode: null },
    })),
    stages: [{ no: 1, from: '', shares: { a: 5000, b: 5000 } }],
  });
  const run: GateRun = {
    by: { origin: 'staff', staffId: 'staff' },
    read,
    off: async () => false,
    policy: async () => ({
      mode: 'staff_first',
      limits: { rev: 0, values: {}, complete: true },
    }),
    openTestsOfAi: async () => 0,
  };

  it('are there and pass the real gates until the last user is done, and answer what a test sets', async () => {
    const { platform, tenant } = measuredKinds();
    expect([platform.key, tenant.key]).toEqual([
      'standin.platform.measured',
      'standin.tenant.measured',
    ]);
    const undo = [useMeasuredKinds(), useMeasuredKinds()];
    undo[0]?.();
    undo[0]?.();
    for (const kind of [platform, tenant]) {
      expect(testKind(kind.key)).toBe(kind);
      expect(await startGate(gateTest(kind.key, kind.scope), run)).toMatchObject({ ok: true });
    }

    const [chosen] = platform.goals('x') as [Goal];
    const answers: Record<string, number | null> = { one: 1, two: null };
    answerMeasured(['one', 'two', 'three'], (key, name) =>
      key === chosen.key ? answers[name] : undefined,
    );
    const due = ['one', 'two', 'three', 'of nobody'].map(unit);
    // `three` has the answer undefined and the last one no answer at all: neither is named.
    const named = await tenant.measure?.(read, chosen, due);
    expect([...(named ?? [])]).toEqual([
      ['one', 1],
      ['two', null],
    ]);

    undo[1]?.();
    for (const kind of [platform, tenant]) {
      expect(testKind(kind.key)).toBeUndefined();
      expect(await startGate(gateTest(kind.key, kind.scope), run)).toMatchObject({ ok: false });
    }
    expect([...((await tenant.measure?.(read, chosen, due)) ?? [])]).toEqual([]);
  });
});
