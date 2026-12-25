// What the stories share. Everything goes through `StoryHome`; nothing here knows a home.
import { newId } from '@erp/db/id';
import type { Draw, Stage, TestInput } from '@erp/experiments';
import { expect } from 'vitest';
import type { StoredTest, StoryHome } from './home.ts';
import { testInput } from './input.ts';

export const HOUR = 3_600_000;
export const DAY = 24 * HOUR;
export const STOPPED = { outcome: 'stopped', code: 'by_hand' } as const;

/** The real clock, `ms` back. */
export const ago = (ms: number): Date => new Date(Date.now() - ms);

const CODES = [
  'invalid',
  'unknown_kind',
  'no_guard',
  'subject_busy',
  'changed_since',
  'wrong_state',
  'no_apply',
  'version_dropped',
] as const;
export type Code = (typeof CODES)[number];

const codeOf = (error: unknown): unknown => (error as { code?: unknown } | null)?.code;

/** The call is refused with one of `codes`. */
export async function refused(call: Promise<unknown>, ...codes: Code[]): Promise<void> {
  const [result] = await Promise.allSettled([call]);
  expect(result.status, `a refusal (${codes.join(' or ')})`).toBe('rejected');
  if (result.status === 'rejected') refusedWith(result.reason, ...codes);
}

/** `error` is a refusal with one of `codes`; anything else is shown as it came. */
export function refusedWith(error: unknown, ...codes: Code[]): void {
  expect(error).toBeInstanceOf(Error);
  expect(codes, `the code of: ${String(error)}`).toContain(codeOf(error));
}

export async function read(home: StoryHome, id: string): Promise<StoredTest> {
  const test = await home.read(id);
  expect(test, 'the stored test').not.toBeNull();
  return test as StoredTest;
}

export const eventNames = async (home: StoryHome, id: string): Promise<string[]> =>
  (await home.events(id)).map((e) => e.event);

export const count = (names: readonly string[], name: string): number =>
  names.filter((n) => n === name).length;

/** Answers a check that the test and its events are still exactly what they are now. */
export async function remember(home: StoryHome, id: string): Promise<() => Promise<void>> {
  const look = async () => ({ test: await read(home, id), events: await home.events(id) });
  const before = structuredClone(await look());
  return async () => expect(await look(), 'nothing changed').toEqual(before);
}

/** A running test of its own subject. */
export async function running(
  home: StoryHome,
  over: Partial<TestInput> = {},
  now = new Date(),
  kind = home.kind,
): Promise<string> {
  const id = await home.create(testInput(kind, over));
  await home.start(id, 1, now);
  return id;
}

/** `iso` is an ISO time in UTC and the same moment as `when`. */
export function isMoment(iso: string | null | undefined, when: Date): void {
  expect(iso ?? 'no time').toMatch(/^\d{4}-\d\d-\d\dT[\d:.]+(Z|\+00:00)$/);
  expect(new Date(iso as string).toISOString()).toBe(when.toISOString());
}

/** Shares without the versions that have none: a home may keep `0` or leave the version out. */
export const parts = (shares: Stage['shares'] | undefined): Record<string, number> =>
  Object.fromEntries(Object.entries(shares ?? {}).filter(([, share]) => share !== 0));

/** The test holds exactly the content of `input`, in one stage. */
export function holds(test: StoredTest, input: TestInput): void {
  expect({
    kind: test.kind,
    subject: test.subject,
    name: test.name,
    versions: test.versions,
    goals: test.goals,
    minDays: test.minDays,
    maxDays: test.maxDays,
  }).toEqual({
    kind: input.kind,
    subject: input.subject,
    name: input.name,
    versions: input.versions.map(({ ref, content }, i) => ({
      key: 'abcd'[i],
      ref,
      content,
      droppedAt: null,
      dropCode: null,
    })),
    goals: input.goals,
    minDays: input.minDays,
    maxDays: input.maxDays,
  });
  expect(test.stages.map((s) => [s.no, parts(s.shares)])).toEqual([[1, parts(input.shares)]]);
}

/** The test was never started. */
export function isDraft(test: StoredTest, rev: number): void {
  expect(test).toMatchObject({
    state: 'draft',
    rev,
    outcome: null,
    outcomeCode: null,
    startedAt: null,
    intakeUntil: null,
    endedAt: null,
  });
}

/** `move` is killed after its first write: it fails, and not because the home refused it. */
export async function killed(home: StoryHome, move: () => Promise<unknown>): Promise<void> {
  const outcome = await during((fn) => home.killedAfterFirstWrite(fn), move);
  expect(outcome.status, 'the killed move').toBe('rejected');
  if (outcome.status === 'rejected') expect(CODES).not.toContain(codeOf(outcome.reason));
}

/** Runs `move` inside `around`, which never sees it fail, and answers how it ended. */
export async function during(
  around: (fn: () => Promise<unknown>) => Promise<void>,
  move: () => Promise<unknown>,
): Promise<PromiseSettledResult<unknown>> {
  let ended: PromiseSettledResult<unknown> | undefined;
  await around(async () => {
    [ended] = await Promise.allSettled([move()]);
  });
  expect(ended, 'the move was made').toBeDefined();
  return ended as PromiseSettledResult<unknown>;
}

/** The home with the members of a group, which must all be there. */
export function having<K extends keyof StoryHome>(home: StoryHome, ...members: K[]) {
  for (const member of members) expect(home[member], `the home has ${member}`).toBeDefined();
  return home as StoryHome & Required<Pick<StoryHome, K>>;
}

/** A new unit for which `fits` holds. */
export function unitWhere(sort: 'visitor' | 'user', fits: (unit: string) => boolean): string {
  for (let i = 0; i < 10_000; i += 1) {
    const unit = `${sort}:${newId()}`;
    if (fits(unit)) return unit;
  }
  throw new Error('no unit fits');
}

export const drawOf = ({ version, stage, share }: Draw): Draw => ({ version, stage, share });

/** Each move once, one after the other; `then` is told after each. */
export async function everyMove(
  home: StoryHome,
  then: (id: string, rev: number) => Promise<void> = async () => {},
): Promise<string> {
  const id = await home.create(testInput(home.kind));
  const moves = [
    () => home.replace(id, 1, testInput(home.kind)),
    () => home.start(id, 2, new Date()),
    () => home.setShares(id, { a: 8000, b: 2000 }, new Date()),
    () => home.stop(id, STOPPED, new Date()),
  ];
  await then(id, 1);
  for (const [i, move] of moves.entries()) {
    await move();
    await then(id, 2 + i);
  }
  return id;
}
