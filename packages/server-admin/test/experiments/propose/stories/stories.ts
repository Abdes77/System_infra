// The 22 stories of a proposal, from facts to a test. They run on a clock of their own that begins at
// `START`; a tenant is asked once a week, so what needs another question comes a week later.
import type { Scope } from '@erp/experiments';
import { expect } from 'vitest';
import {
  type Confirmation,
  KILL_POINTS,
  type ProposalStoryHome,
  type ProposalView,
  type Story,
  type TestView,
} from './home.ts';
import { type Content, handedIn, type Sort, type StandIn, standIn, versionOf } from './kinds.ts';

/** Early in a month of 31 days. */
const START = Date.parse('2027-03-03T10:00:00.000Z');
const HOUR = 3_600_000;
const DOLLAR = 1_000_000;

/** So many days, and hours, after the start. */
const day = (days: number, hours = 0): Date => new Date(START + (days * 24 + hours) * HOUR);

const SUBJECT = 'front';

interface Told {
  /** The key the home gave the kind. */
  key: string;
  kind: StandIn;
}

/** A kind of the sort that wants proposals for `subjects`. */
async function defined(
  home: ProposalStoryHome,
  sort: Sort,
  options: Parameters<typeof standIn>[2] = {},
  subjects: readonly string[] = [SUBJECT],
): Promise<Told> {
  const kind = standIn(sort, home.scope, options);
  const key = await home.define(kind);
  await home.setSubjects(key, subjects);
  return { key, kind };
}

/** The model answers with these versions, one after the other. */
const answers = (home: ProposalStoryHome, key: string, ...versions: Content[]) =>
  home.script(
    key,
    SUBJECT,
    versions.map((content) => ({ raw: handedIn(content) })),
  );

/** One version that keeps every limit, its question and all that follows, in the pass of `now`. */
async function answered(
  home: ProposalStoryHome,
  { key, kind }: Told,
  now: Date,
  own: Content = {},
): Promise<void> {
  await answers(home, key, versionOf(kind.sort, { words: 'A new version', ...own }));
  await pass(home, now);
}

async function pass(home: ProposalStoryHome, now: Date): Promise<void> {
  expect(await home.pass(now), 'the pass').toBe('done');
}

async function killed(
  home: ProposalStoryHome,
  point: (typeof KILL_POINTS)[number],
  now: Date,
): Promise<void> {
  home.kill(point);
  expect(await home.pass(now), `the pass with a kill at ${point}`).toBe('killed');
}

const asked = async (home: ProposalStoryHome, key: string): Promise<number> =>
  (await home.questions(key)).length;

/** The newest proposal of the kind. */
async function proposal(home: ProposalStoryHome, key: string): Promise<ProposalView> {
  const newest = (await home.proposals(key)).at(-1);
  expect(newest, 'a proposal').toBeDefined();
  return newest as ProposalView;
}

/** The only test of the kind. */
async function onlyTest(home: ProposalStoryHome, key: string): Promise<TestView> {
  const tests = await home.tests(key);
  expect(tests, 'the tests of the kind').toHaveLength(1);
  return tests[0] as TestView;
}

const sorted = (codes: readonly string[]): string[] => [...codes].sort();

/** The newest proposal was refused with exactly this code. */
async function refusedFor(home: ProposalStoryHome, key: string, code: string): Promise<void> {
  expect(await proposal(home, key)).toMatchObject({ state: 'refused', codes: [code] });
}

/** No test of the kind was ever started. */
async function nothingRuns(home: ProposalStoryHome, key: string): Promise<void> {
  const states = (await home.tests(key)).map((t) => t.state);
  expect(states.filter((state) => state !== 'draft')).toEqual([]);
}

/** The only test of the kind runs, and the newest proposal says so. */
async function runs(home: ProposalStoryHome, key: string): Promise<TestView> {
  const test = await onlyTest(home, key);
  expect(test.state, 'the state of the test').toBe('running');
  expect(await proposal(home, key)).toMatchObject({ state: 'started', testId: test.id });
  return test;
}

/** A price whose list is empty and that waits for a staff member since day 0. */
async function waiting(
  home: ProposalStoryHome,
): Promise<{ key: string; found: ProposalView; test: TestView; confirm: Confirmation }> {
  const told = await defined(home, 'price', { list: 'empty' });
  await answered(home, told, day(0), { priceMinor: 3_100, changePercent: 7 });
  const found = await proposal(home, told.key);
  expect(found.state, 'the state of the proposal').toBe('waits');
  const test = await onlyTest(home, told.key);
  // Nothing more is wanted: what follows is about this one.
  await home.setSubjects(told.key, []);
  const confirm = { codes: found.codes, rev: test.rev, amounts: found.amounts ?? {} };
  return { key: told.key, found, test, confirm };
}

/** The refusal of a call, which has to fail. */
async function refusal(call: Promise<unknown>): Promise<{ code?: unknown }> {
  const [ended] = await Promise.allSettled([call]);
  expect(ended.status, 'a refusal').toBe('rejected');
  const reason = ended.status === 'rejected' ? ended.reason : null;
  expect(reason).toBeInstanceOf(Error);
  return reason as { code?: unknown };
}

const story = (
  id: string,
  title: string,
  run: Story['run'],
  not: readonly Scope[] = [],
): Story => ({ id, title, not, run });

export const STORIES: readonly Story[] = [
  story('PS01', 'a good answer with a complete list starts a test of the AI', async (home) => {
    const told = await defined(home, 'free');
    const content = versionOf('free', { words: 'A new version' });
    const reason = 'The words in use say nothing of the price.';
    await home.script(told.key, SUBJECT, [{ raw: handedIn(content, reason) }]);
    await pass(home, day(0));

    const test = await runs(home, told.key);
    const { id, codes, reason: kept } = await proposal(home, told.key);
    expect(kept).toBe(reason);
    expect(codes).toEqual([]);
    expect(test).toMatchObject({ origin: 'ai', key: id, subject: SUBJECT, waived: [] });
    expect(test.versions.map(({ key, content: c }) => [key, c])).toEqual([
      ['a', told.kind.inUse.content],
      ['b', content],
    ]);
    const [a, b] = test.versions;
    expect(a?.ref).toBe(told.kind.inUse.ref);
    expect(b?.ref).toBeTruthy();
    expect(b?.ref).not.toBe(a?.ref);
    expect(await home.questions(told.key)).toEqual([{ subject: SUBJECT, requests: 1, told: '' }]);
    expect(await home.prepared(told.key)).toEqual([id]);
  }),

  story(
    'PS02',
    'the share is what staff allow, half at most, a fifth without a value',
    async (home) => {
      // The list takes no value above 5,000.
      const lists: readonly { more: Content; b: number }[] = [
        { more: {}, b: 2_000 },
        { more: { test_share_most: 1_000 }, b: 1_000 },
        { more: { test_share_most: 5_000 }, b: 5_000 },
      ];
      for (const [i, { more, b }] of lists.entries()) {
        const told = await defined(home, 'free', { more });
        await answered(home, told, day(8 * i));
        expect((await runs(home, told.key)).shares).toEqual({ a: 10_000 - b, b });
      }
    },
  ),

  story(
    'PS03',
    'with an empty list a kind that does not confirm starts, the codes waived',
    async (home) => {
      const told = await defined(home, 'free', { list: 'empty' });
      await answered(home, told, day(0));
      const { waived } = await runs(home, told.key);
      expect(sorted(waived)).toEqual(['text_exclaims_most', 'text_words_never']);
    },
  ),

  story(
    'PS04',
    'with an empty list a price is a draft that waits for exactly this confirmation',
    async (home) => {
      const { key, found, test, confirm } = await waiting(home);
      expect(sorted(found.codes)).toEqual(['price_change_most', 'price_floor:EUR']);
      const a = { lowMinor: 2_900, highMinor: 2_900, currency: 'EUR' };
      const b = { lowMinor: 3_100, highMinor: 3_100, currency: 'EUR' };
      expect(found.amounts).toEqual({ a, b });
      expect(found.testId).toBe(test.id);
      await pass(home, day(1));
      expect(await proposal(home, key)).toEqual(found);
      expect(await onlyTest(home, key)).toEqual(test);
      await nothingRuns(home, key);

      const start = (over: Partial<Confirmation>) =>
        home.decide(found.id, { decision: 'start', confirm: { ...confirm, ...over } }, day(2));
      const wrong = [
        { codes: ['price_floor:EUR'] },
        { rev: test.rev + 1 },
        { amounts: { a, b: { ...b, highMinor: 3_101 } } },
      ];
      for (const over of wrong) {
        await refusal(start(over));
        await nothingRuns(home, key);
      }
      await start({});
      expect((await runs(home, key)).origin).toBe('ai');
    },
    ['tenant'],
  ),

  story('PS05', 'a version that breaks a limit is refused and never made', async (home) => {
    const broken = [
      [{ links: 1 }, 'text_links_never'],
      [{ exclaims: 2 }, 'text_exclaims_most'],
    ] as const;
    for (const [i, [own, code]] of broken.entries()) {
      const { key } = await defined(home, 'free');
      await answers(home, key, versionOf('free', { words: 'A new version', ...own }));
      await pass(home, day(8 * i));
      await refusedFor(home, key, code);
      expect(await home.prepared(key)).toEqual([]);
      expect(await home.tests(key)).toEqual([]);
      await home.setSubjects(key, []);
    }
  }),

  story(
    'PS06',
    'after a malformed answer it is asked again once and told what was wrong',
    async (home) => {
      const { key } = await defined(home, 'free');
      const { words: _, ...incomplete } = versionOf('free', {});
      await answers(home, key, incomplete, versionOf('free', { words: 'A new version' }));
      await pass(home, day(0));
      await runs(home, key);
      const [question, ...more] = await home.questions(key);
      expect(more).toEqual([]);
      expect(question?.requests).toBe(2);
      expect(question?.told).toContain('words');
    },
  ),

  story(
    'PS07',
    'after two malformed answers it is refused and not asked a third time',
    async (home) => {
      const { key } = await defined(home, 'free');
      const good = { raw: handedIn(versionOf('free', { words: 'A new version' })) };
      await home.script(key, SUBJECT, [{ raw: 'I would rather not.' }, { raw: '{}' }, good]);
      await pass(home, day(0));
      await pass(home, day(1));
      await refusedFor(home, key, 'shape');
      expect(await home.questions(key)).toMatchObject([{ requests: 2 }]);
      expect(await home.tests(key)).toEqual([]);
    },
  ),

  story(
    'PS08',
    'a version that was tried before or is in use is refused, and it goes on',
    async (home) => {
      const { key, kind } = await defined(home, 'free');
      const ofStaff = versionOf('free', { words: 'Tried by staff' });
      const ofAi = versionOf('free', { words: 'Written by the AI', links: 1 });
      await home.plantTest(key, SUBJECT, {
        content: ofStaff,
        origin: 'staff',
        state: 'stopped',
        at: day(-60),
      });
      await answers(home, key, ofAi, ofAi, ofStaff, kind.inUse.content);
      await pass(home, day(0));
      await refusedFor(home, key, 'text_links_never');
      for (const week of [1, 2, 3]) {
        await pass(home, day(7 * week));
        expect(await asked(home, key)).toBe(week + 1);
        await refusedFor(home, key, 'tried_before');
      }
      expect(await home.prepared(key)).toEqual([]);
      await answered(home, { key, kind }, day(28));
      const { state, testId } = await proposal(home, key);
      expect(state).toBe('started');
      const started = (await home.tests(key)).filter((t) => t.state === 'running');
      expect(started.map((t) => t.id)).toEqual([testId]);
    },
  ),

  story('PS09', 'what cannot be found within the longest time is not started', async (home) => {
    const told = await defined(home, 'free', { figures: 'too_small' });
    await answered(home, told, day(0));
    const { state, codes } = await proposal(home, told.key);
    expect(state).toBe('too_few');
    expect(codes).toContain('too_few');
    expect(await home.prepared(told.key)).toEqual([]);
    expect(await home.tests(told.key)).toEqual([]);
  }),

  story('PS10', 'with figures that cannot be read nothing is started', async (home) => {
    const told = await defined(home, 'free', { figures: 'failing' });
    await answered(home, told, day(0));
    const { state, codes } = await proposal(home, told.key);
    expect(state).toBe('too_few');
    expect(codes).toContain('no_forecast');
    expect(await home.prepared(told.key)).toEqual([]);
    expect(await home.tests(told.key)).toEqual([]);
  }),

  story('PS11', 'nothing is asked beside a test or a proposal, nor within a rest', async (home) => {
    const content = versionOf('free', { words: 'Tried before' });
    // The last question: 6 days ago, then 7.
    const last = await defined(home, 'free');
    await pass(home, day(0));
    await pass(home, day(6));
    expect(await asked(home, last.key), '6 days after a question').toBe(1);
    await pass(home, day(7));
    expect(await asked(home, last.key), '7 days after a question').toBe(2);
    await home.setSubjects(last.key, []);

    const open = await defined(home, 'free');
    const running = { content, origin: 'staff', state: 'running', at: day(8) } as const;
    await home.plantTest(open.key, SUBJECT, running);
    await pass(home, day(15));
    expect(await asked(home, open.key), 'beside an open test').toBe(0);
    await home.setSubjects(open.key, []);

    const back = await defined(home, 'free');
    const returned = { content, origin: 'staff', state: 'returned', at: day(-13) } as const;
    await home.plantTest(back.key, SUBJECT, returned);
    await pass(home, day(16));
    expect(await asked(home, back.key), '29 days after a return').toBe(0);
    await pass(home, day(17));
    expect(await asked(home, back.key), '30 days after a return').toBe(1);
    await home.setSubjects(back.key, []);

    // A proposal that is not answered: a tenant's never waits, but it stays while no more tests may be open.
    const isPlatform = home.scope === 'platform';
    const held = isPlatform
      ? await defined(home, 'price', { list: 'empty' })
      : await defined(home, 'free', { more: { tests_at_once_most: 1 } });
    if (!isPlatform) {
      const other = { content, origin: 'ai', state: 'running', at: day(18) } as const;
      await home.plantTest(held.key, 'another', other);
    }
    await answered(home, held, day(24));
    await pass(home, day(32));
    expect(await home.proposals(held.key)).toMatchObject([
      { state: isPlatform ? 'waits' : 'written' },
    ]);
    expect(await asked(home, held.key), 'beside a proposal without an answer').toBe(1);
  }),

  story(
    'PS12',
    'of six subjects that are due five are asked on a day, over all kinds',
    async (home) => {
      const keys: string[] = [];
      for (const _ of [1, 2, 3]) {
        keys.push((await defined(home, 'free', {}, ['front', 'back'])).key);
      }
      const all = async () => {
        const questions = await Promise.all(keys.map((key) => home.questions(key)));
        return questions.flatMap((of, i) => of.map(({ subject }) => `${i} ${subject}`));
      };
      for (let hour = 0; hour < 8; hour += 1) await pass(home, day(0, hour));
      expect(await all()).toHaveLength(5);
      await pass(home, day(1));
      expect(new Set(await all()).size).toBe(6);
    },
    ['tenant'],
  ),

  story(
    'PS13',
    'while testing is switched off, for all or for the kind, nothing is asked',
    async (home) => {
      const { key } = await defined(home, 'free');
      await home.setTesting(false);
      await pass(home, day(0));
      expect(await asked(home, key), 'off for all').toBe(0);
      await home.setTesting(true);
      await home.setTesting(false, key);
      await pass(home, day(1));
      expect(await asked(home, key), 'off for the kind').toBe(0);
      expect(await home.proposals(key)).toEqual([]);
      await home.setTesting(true, key);
      await pass(home, day(2));
      expect(await asked(home, key), 'on again').toBe(1);
    },
  ),

  story(
    'PS14',
    'once the amount of the month is reached nothing is asked until the next',
    async (home) => {
      const { key } = await defined(home, 'free');
      await home.setMonth({ most: 4 * DOLLAR, spentByOthers: 3 * DOLLAR }, day(0));
      await home.script(key, SUBJECT, [{ raw: 'No.', cost: 'no_usage' }]);
      expect(await home.alerts(day(0))).not.toContain('experiment_ai_month');
      await pass(home, day(0));
      expect(await asked(home, key), 'the last dollar').toBe(1);
      expect(await home.monthCost(day(0))).toBe(4 * DOLLAR);
      for (const days of [7, 14, 21, 27]) await pass(home, day(days));
      expect(await asked(home, key), 'without room').toBe(1);
      expect(await home.alerts(day(27))).toContain('experiment_ai_month');
      await pass(home, new Date('2027-04-01T00:00:00.000Z'));
      expect(await asked(home, key), 'in the next month').toBe(2);
    },
  ),

  story('PS15', 'an answer without usage or without a price costs a dollar', async (home) => {
    const { key } = await defined(home, 'free');
    const costOf = async (cost: 'known' | 'no_usage' | 'no_price', now: Date) => {
      const before = await home.monthCost(now);
      // The version in use: refused, and the subject may be asked again a week later.
      const raw = handedIn(standIn('free', home.scope).inUse.content);
      await home.script(key, SUBJECT, [{ raw, cost }]);
      await pass(home, now);
      return (await home.monthCost(now)) - before;
    };
    expect(await costOf('no_usage', day(0))).toBe(DOLLAR);
    expect(await costOf('no_price', day(7))).toBe(DOLLAR);
    const known = await costOf('known', day(14));
    expect(known).toBeGreaterThan(0);
    expect(known).toBeLessThan(DOLLAR);
    expect(await asked(home, key)).toBe(3);
  }),

  story(
    'PS16',
    'a process killed at any point leaves one question, one version, one test',
    async (home) => {
      for (const [i, point] of KILL_POINTS.entries()) {
        const { key } = await defined(home, 'free');
        const versions = ['first', 'second'].map((words) => versionOf('free', { words }));
        await answers(home, key, ...versions);
        await killed(home, point, day(8 * i));
        for (const later of [1, 2, 3]) await pass(home, day(8 * i + later));

        const found = await home.proposals(key);
        expect(found, point).toHaveLength(1);
        const isLost = point === 'before_ask' || point === 'after_answer';
        const requests = (await home.questions(key)).map((q) => q.requests);
        expect(requests, point).toEqual(point === 'before_ask' ? [] : [1]);
        if (isLost) {
          await refusedFor(home, key, 'lost');
          expect(await home.prepared(key), point).toEqual([]);
          expect(await home.tests(key), point).toEqual([]);
        } else {
          const { versions: made } = await runs(home, key);
          expect(made[1]?.content, point).toEqual(versions[0]);
          const calls = await home.prepared(key);
          expect([...new Set(calls)], point).toEqual([found[0]?.id]);
          // Only where its ref was lost the kind is called again, with the same id: it makes one version.
          expect(calls.length, point).toBeLessThanOrEqual(point === 'after_prepare' ? 2 : 1);
        }
        await home.setSubjects(key, []);
      }
    },
  ),

  story('PS17', 'when another version came into use meanwhile nothing starts', async (home) => {
    for (const [i, point] of (['after_save', 'after_create'] as const).entries()) {
      const { key } = await defined(home, 'free');
      await answers(home, key, versionOf('free', { words: 'A new version' }));
      await killed(home, point, day(8 * i));
      await home.use(key, SUBJECT, {
        ref: 'put-into-use',
        content: versionOf('free', { words: 'Put into use by staff' }),
      });
      await pass(home, day(8 * i + 1));
      await refusedFor(home, key, 'changed_since');
      await nothingRuns(home, key);
      await home.setSubjects(key, []);
    }
  }),

  story('PS18', 'with an empty list a plan is tested only when staff made it', async (home) => {
    const { key } = await defined(home, 'plan', { list: 'empty' });
    const words = 'A new version';
    await answers(
      home,
      key,
      versionOf('plan', { words, plan: 'invented.team' }),
      versionOf('plan', { words, plan: 'staff.small' }),
    );
    await pass(home, day(0));
    await refusedFor(home, key, 'plan_not_by_staff');
    expect(await home.prepared(key)).toEqual([]);
    expect(await home.tests(key)).toEqual([]);
    await pass(home, day(7));
    await runs(home, key);
  }),

  story(
    'PS19',
    'a proposal that waited for 30 days is declined and its draft starts no more',
    async (home) => {
      const { key, found, test, confirm } = await waiting(home);
      await pass(home, day(29));
      expect((await proposal(home, key)).state).toBe('waits');
      await pass(home, day(30, 1));
      expect((await proposal(home, key)).state).toBe('declined');
      await refusal(home.decide(found.id, { decision: 'start', confirm }, day(31)));
      const { code } = await refusal(home.startTest(test.id, confirm, day(31)));
      expect(code).toBe('proposal_declined');
      await nothingRuns(home, key);
      expect((await proposal(home, key)).state).toBe('declined');
    },
    ['tenant'],
  ),

  story(
    'PS20',
    'a waiting draft that staff started in another way runs on after 31 days',
    async (home) => {
      const { key, test, confirm } = await waiting(home);
      await home.startTest(test.id, confirm, day(5));
      await pass(home, day(31));
      expect((await runs(home, key)).id).toBe(test.id);
    },
    ['tenant'],
  ),

  story(
    'PS21',
    'of two subjects that are due one is asked in seven days',
    async (home) => {
      const { key } = await defined(home, 'free', {}, ['front', 'back']);
      for (let days = 0; days < 7; days += 1) {
        await pass(home, day(days));
        expect(await asked(home, key), `day ${days}`).toBe(1);
      }
      await pass(home, day(7));
      const subjects = (await home.questions(key)).map((q) => q.subject);
      expect(sorted(subjects)).toEqual(['back', 'front']);
    },
    ['platform'],
  ),

  story(
    'PS22',
    'a version that could not start for 30 days is declined, also while nothing may be asked',
    async (home) => {
      const { key } = await defined(home, 'free');
      await answers(home, key, versionOf('free', { words: 'A new version' }));
      await killed(home, 'after_save', day(0));
      await home.setTesting(false, key);
      await home.setMonth({ most: 0, spentByOthers: 0 }, day(0));
      for (let days = 1; days < 30; days += 1) await pass(home, day(days));
      expect(await proposal(home, key)).toMatchObject({
        state: 'written',
        codes: ['switched_off'],
      });
      await pass(home, day(30, 1));
      expect((await proposal(home, key)).state).toBe('declined');
      expect(await asked(home, key)).toBe(1);
      await nothingRuns(home, key);
    },
    ['platform'],
  ),
];
