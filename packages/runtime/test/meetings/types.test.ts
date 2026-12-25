// The types of `useMeetings()` in `@erp/blocks` and those of the contract are the same both ways:
// blocks import no API contract, so `pnpm typecheck` fails here on a drift.
import type { MeetingInput, MeetingSlot } from '@erp/blocks';
import { expect, it } from 'vitest';
import type { ScheduleApi } from '../../src/data/meetings.ts';

type Same<A, B> = [A] extends [B] ? ([B] extends [A] ? true : false) : false;
type Fn = (...args: never[]) => Promise<unknown>;
type Out<F extends Fn> = Awaited<ReturnType<F>>;
type In<F extends Fn> = NonNullable<Parameters<F>[0]>;
type Booked = In<ScheduleApi['book']>;

const SAME: {
  slot: Same<MeetingSlot, Out<ScheduleApi['slots']>['slots'][number]>;
  input: Same<MeetingInput, Omit<Booked, 'commandId'>>;
  // `Same` lets an optional member be missing on one side, so the names are tied too.
  inputMembers: Same<keyof MeetingInput, keyof Omit<Booked, 'commandId'>>;
  customerMembers: Same<keyof MeetingInput['customer'], keyof Booked['customer']>;
} = { slot: true, input: true, inputMembers: true, customerMembers: true };

it('the types of the meetings are the contract’s', () => {
  expect(Object.values(SAME).every(Boolean)).toBe(true);
});
