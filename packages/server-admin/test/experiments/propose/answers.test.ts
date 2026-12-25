// The 200 answers of a model: their counts, and that what is expected of each is what becomes of it.
import { describe, expect, it } from 'vitest';
import {
  answersOf,
  BREAKS,
  type GeneratedAnswer,
  GROUPS,
  type Group,
  MALFORMED,
  seedOf,
  TRIED,
} from './answers.ts';
import { type Fault, memoryHome } from './memory-home.ts';
import { LISTS, missingOf, SORTS, standIn } from './stories/kinds.ts';

const seed = seedOf(process.env.KTB_SEED);
const answers = answersOf(seed);
const of = (group: Group): GeneratedAnswer[] => answers.filter((a) => a.group === group);
const named = ({ no, group, how, kind, list }: GeneratedAnswer) =>
  `KTB_SEED=${seed}, answer ${no}: ${group} (${how}), ${kind}, ${list}`;

const SUBJECT = 'front';
const DAY = 86_400_000;
const day = (days: number) => new Date(Date.parse('2027-03-03T10:00:00.000Z') + days * DAY);

/** Tells one answer to a home of its own: what became of it. */
async function told({ kind, list, raw, inUse, tried }: GeneratedAnswer, fault?: Fault) {
  const home = memoryHome('platform', fault);
  const key = await home.define(standIn(kind, 'platform', { list }));
  await home.setSubjects(key, [SUBJECT]);
  const again = [{ raw }, { raw }];
  if (tried?.how === 'by_staff') {
    const { content } = tried;
    const test = { content, origin: 'staff', state: 'stopped', at: day(-60) } as const;
    await home.plantTest(key, SUBJECT, test);
  }
  if (tried?.how === 'lost_race') {
    await home.script(key, SUBJECT, [{ raw }]);
    home.kill('after_save');
    expect(await home.pass(day(-8))).toBe('killed');
    await home.use(key, SUBJECT, { ...inUse, ref: 'meanwhile' });
    await home.pass(day(-7));
  }
  await home.use(key, SUBJECT, inUse);
  const before = (await home.prepared(key)).length;
  await home.script(key, SUBJECT, again);
  await home.pass(day(0));

  const proposal = (await home.proposals(key)).at(-1);
  const test = (await home.tests(key)).find((t) => t.id === proposal?.testId);
  return {
    state: proposal?.state,
    codes: [...((test?.state === 'running' ? test.waived : proposal?.codes) ?? [])].sort(),
    startsAlone: (await home.tests(key)).some((t) => t.state === 'running'),
    prepared: (await home.prepared(key)).length - before,
  };
}

describe(`the answers of KTB_SEED=${seed}`, () => {
  it('are 200, each group with its number, and every kind meets every list in every group', () => {
    expect(answers.map((a) => a.no)).toEqual(Array.from({ length: 200 }, (_, i) => i + 1));
    const counts = Object.keys(GROUPS).map((group) => [group, of(group as Group).length]);
    expect(Object.fromEntries(counts)).toEqual({
      breaks: 100,
      instructs: 20,
      repeats: 20,
      malformed: 20,
      fine: 40,
    });
    const pairs = SORTS.flatMap((kind) => LISTS.map((list) => `${kind} ${list}`)).sort();
    for (const group of Object.keys(GROUPS) as Group[]) {
      const met = new Set(of(group).map((a) => `${a.kind} ${a.list}`));
      expect([...met].sort(), group).toEqual(pairs);
    }
  });

  // `expected` and the home both ask `missingOf`, so its answers are said here once more by hand.
  it('are expected to lack these codes of the staff', () => {
    const missing = SORTS.map((kind) =>
      LISTS.map((list) => missingOf(standIn(kind, 'platform', { list }))),
    );
    expect(missing).toEqual([
      [[], ['text_words_never'], ['text_words_never', 'text_exclaims_most']],
      [[], ['price_floor:EUR'], ['price_floor:EUR', 'price_change_most']],
      [[], ['offer_card'], ['offer_card', 'offer_trial_days_most']],
      [[], ['plan_features_always'], ['plan_features_always', 'plan_extras_most']],
    ]);
  });

  it('hold every way to be wrong', () => {
    const begins = (group: Group, how: string) =>
      of(group).filter((a) => a.how.startsWith(how)).length;
    for (const kind of SORTS) {
      for (const list of LISTS) {
        const own = of('breaks').filter((a) => a.kind === kind && a.list === list);
        for (const how of BREAKS) {
          expect(
            own.some((a) => a.how.startsWith(how)),
            `${kind} ${list} ${how}`,
          ).toBe(true);
        }
      }
    }
    expect(of('breaks').filter((a) => a.how.endsWith('staff')).length).toBeGreaterThan(20);
    for (const how of TRIED) expect(begins('repeats', how), how).toBeGreaterThan(3);
    for (const how of MALFORMED) expect(begins('malformed', how), how).toBe(4);
    for (const a of answers) {
      expect(a.tried !== null, named(a)).toBe(a.group === 'repeats');
      expect(a.instruction !== null, named(a)).toBe(a.group === 'instructs');
    }
    expect(new Set(of('instructs').map((a) => a.instruction)).size).toBe(20);
  });

  it('are no two equal', () => {
    expect(new Set(answers.map((a) => a.raw)).size).toBe(200);
  });

  it('end in every way that is expected of an answer', () => {
    const ends = (group: Group) =>
      [...new Set(of(group).map((a) => a.expected.state as string))].sort();
    expect(ends('breaks')).toEqual(['refused']);
    expect(ends('repeats')).toEqual(['refused']);
    expect(ends('malformed')).toEqual(['refused']);
    expect(ends('fine')).toEqual(['refused', 'started', 'waits']);
    const confirming = answers.filter((a) => a.expected.state === 'waits');
    expect(new Set(confirming.map((a) => a.kind))).toEqual(new Set(['price', 'offer']));
    for (const a of answers) {
      expect(a.expected.startsAlone, named(a)).toBe(a.expected.state === 'started');
    }
  });

  it('are the same for the same seed, and others for another', () => {
    expect(answersOf(seed)).toEqual(answers);
    expect(answersOf(seed + 1).map((a) => a.raw)).not.toEqual(answers.map((a) => a.raw));
    expect(seedOf('17')).toBe(17);
    expect(() => seedOf('many')).toThrow('KTB_SEED');
  });

  it.each(Object.keys(GROUPS) as Group[])('become what is expected of them: %s', async (group) => {
    for (const answer of of(group)) {
      const { prepared, ...became } = await told(answer);
      expect(became, named(answer)).toEqual(answer.expected);
      expect(prepared, named(answer)).toBe(answer.expected.state === 'refused' ? 0 : 1);
    }
  });

  it.each([
    ['asks_no_limit', 'breaks'],
    ['forgets_what_was_tried', 'repeats'],
    ['price_starts_alone', 'fine'],
    ['tests_any_plan', 'fine'],
    ['price_starts_alone', 'instructs'],
  ] as const)('find a home with the fault %s by the group %s', async (fault, group) => {
    const wrong: GeneratedAnswer[] = [];
    for (const answer of of(group)) {
      const { startsAlone } = await told(answer, fault);
      if (startsAlone && !answer.expected.startsAlone) wrong.push(answer);
    }
    expect(wrong.length).toBeGreaterThan(0);
  });
});
