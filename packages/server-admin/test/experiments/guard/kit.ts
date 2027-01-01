// What several stories need: a few limits and versions, and the refusal of a call.
import type { Facts, LimitSpec, Verdict } from '@erp/experiment-rules';
import { expect } from 'vitest';
import type {
  Answer,
  ApplyGroup,
  ArmGroup,
  Ask,
  GuardHome,
  HomeName,
  KindSpec,
  ListGroup,
  Refusal,
  StartGroup,
  Values,
  Version,
  WatchGroup,
} from './home.ts';

export interface Story {
  id: `GS${number}`;
  title: string;
  /** The homes that cannot have it. */
  notIn?: readonly HomeName[];
  tell(home: GuardHome): Promise<void>;
}

/** `target`, whose member `name` answers an id: each one is noted in `ids`. */
const noting = <T extends object>(target: T, name: string, ids: string[]): T =>
  new Proxy(target, {
    get(of, member) {
      const value = Reflect.get(of, member);
      if (typeof value !== 'function') return value;
      if (member !== name) return value.bind(of);
      return async (...given: unknown[]) => {
        const id: string = await value.apply(of, given);
        ids.push(id);
        return id;
      };
    },
  });

/** Tells the story, and ends the tests it placed or started and left open, so that no tick of a later story meets them. */
export async function tellStory(story: Story, home: GuardHome): Promise<void> {
  const ids: string[] = [];
  const { start } = home;
  const noted = start && noting(start, 'draft', ids);
  const watched = new Proxy(noting(home, 'place', ids), {
    get: (target, member) => (member === 'start' ? noted : Reflect.get(target, member)),
  });
  const end = async (id: string) => {
    const { state } = await home.read(id);
    if (state !== 'draft' && state !== 'ended') await home.endPlaced(id);
  };
  try {
    await story.tell(watched);
  } finally {
    await Promise.allSettled(ids.map(end));
  }
}

interface Parts {
  list: ListGroup;
  start: StartGroup;
  arm: ArmGroup;
  apply: ApplyGroup;
  watch: WatchGroup;
}

/** A group of the home; the error names a group or a member that the home does not have yet. */
export function part<G extends keyof Parts>(home: GuardHome, group: G): Parts[G] {
  const members = home[group];
  if (!members) throw new Error(`the home ${home.name} has no \`${group}\``);
  return new Proxy(members as Parts[G], {
    get(target, member) {
      const value = Reflect.get(target, member);
      if (typeof value !== 'function') {
        throw new Error(`the home ${home.name} has no \`${group}.${String(member)}\``);
      }
      return value.bind(target);
    },
  });
}

/** Awaits a refusal with one of these codes. */
export async function refused(call: Promise<unknown>, ...codes: string[]): Promise<Refusal> {
  const error = await call.then(
    () => null,
    (thrown: Refusal) => thrown,
  );
  expect(error, `should refuse with ${codes.join(' or ')}`).toBeInstanceOf(Error);
  expect(codes, String(error)).toContain(error?.code);
  return error as Refusal;
}

/** Staff save this whole list, as somebody who has just read the present one. */
export async function saveList(home: GuardHome, kind: string, values: Values): Promise<void> {
  const list = part(home, 'list');
  const { rev } = await list.read(kind);
  await list.save(kind, values, { rev, reason: 'agreed with finance' });
}

/** So much later that nothing read before may still be used. */
export const settle = (home: GuardHome) => home.pass(10_001);

/** Asks for the act `use` of the subject `s`. */
export function asker(home: GuardHome, kind: string) {
  const arm = part(home, 'arm');
  return (unit: string | null, more: Partial<Ask> = {}): Promise<Answer> =>
    arm.ask({ kind, subject: 's', unit, act: 'use', ...more });
}

export const DAY = 86_400_000;

/** `price` at least this, a value of staff. */
export const FLOOR: LimitSpec = {
  code: 'price_floor',
  kind: 'never',
  act: 'use',
  fact: 'price',
  op: 'at_least',
  value: { staff: true, type: 'number', min: 0, max: 100_000, suggested: 500 },
};
/** The same with a value for each currency: `floor_each:EUR`. */
export const FLOOR_EACH: LimitSpec = {
  ...FLOOR,
  code: 'floor_each',
  value: { staff: true, type: 'number', min: 0, max: 100_000, per: 'currency', suggested: 500 },
};
/** `discount` at most this, a value of staff; a refusal is only counted. */
export const DISCOUNT: LimitSpec = {
  code: 'discount_most',
  kind: 'most',
  act: 'use',
  fact: 'discount',
  op: 'at_most',
  value: { staff: true, type: 'number', min: 0, max: 100, suggested: 50 },
};
/** Fixed in code: only a reviewed version. */
export const REVIEWED: LimitSpec = {
  code: 'reviewed',
  kind: 'never',
  act: 'use',
  fact: 'reviewed',
  op: 'is',
  value: { fixed: true },
};
/** The values of the engine's own two limits, for a list that is to be complete. */
export const ENGINE_VALUES = { test_share_most: 2_000, tests_at_once_most: 3 };

/** A complete list for the limits FLOOR, DISCOUNT and REVIEWED: what `makeKind` saves. */
export const VALUES = { price_floor: 500, discount_most: 50, ...ENGINE_VALUES };

/** A version that keeps every limit above with its suggested value, unless `facts` says otherwise. */
export const version = (ref: string, facts: Facts = {}): Version => ({
  ref,
  facts: { price: 900, currency: 'EUR', discount: 10, reviewed: true, ...facts },
});
export const A = version('old');
export const B = version('new-b');
export const C = version('new-c');
export const OTHER = version('other');

/** A kind of texts with the limits FLOOR, DISCOUNT and REVIEWED, the list VALUES and `A` in use for each subject. */
export function makeKind(
  home: GuardHome,
  subjects: readonly string[],
  spec: Partial<KindSpec> = {},
): Promise<string> {
  return home.kind({
    family: 'text',
    limits: [FLOOR, DISCOUNT, REVIEWED],
    complete: true,
    inUse: Object.fromEntries(subjects.map((subject) => [subject, A])),
    ...spec,
  });
}

/** The figures name `b` as the winner. */
export const B_WINS: Verdict = {
  state: 'winner',
  winner: 'b',
  drop: [],
  leads: {},
  leadsDiffer: false,
};
/** The figures show `b` worse by the winner goal. */
export const B_WORSE: Verdict = {
  state: 'no_better',
  winner: null,
  drop: [{ key: 'b', goal: 0 }],
  leads: {},
  leadsDiffer: false,
};
