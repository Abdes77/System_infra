// The meetings in the data layer (TUI17): the member `meetings` of the runtime, over `schedule.*`.
// This file is in the shell of the app and says which members there are; what they do is
// `meetings/access.ts`, loaded when a block first uses one.
import type { MeetingRefusal, MeetingsAccess } from '@erp/blocks';
import { type AheadInput, offerAhead } from './ahead.ts';
import { ownCache } from './cache.ts';
import { later } from './live/later.ts';
import { browserTimeZone } from './print.ts';
import type { RuntimeApi } from './RuntimeDataProvider.tsx';

/** The `schedule` procedures the runtime calls. */
export type ScheduleApi = NonNullable<RuntimeApi['schedule']>;

export interface MeetingsAccessInput extends AheadInput {
  /** `me.grants.customize`: it chooses a sentence or a link, the server decides every right. */
  mayCustomize: boolean;
}

const layer = later(() => import('./meetings/access.ts'));
/** The answer of `book` when its layer could not be loaded: nothing was sent. */
const refused = (error: MeetingRefusal) => ({ result: 'refused' as const, error });

offerAhead('meetings.upcoming', async (input, staleTime) => {
  const { schedule } = input.api;
  if (schedule === undefined) return;
  const cache = ownCache(input.client);
  const { createMeetingsMembers } = await layer.load();
  if (!cache.mine()) return;
  await createMeetingsMembers({ ...input, schedule, cache }).readUpcoming(staleTime);
});

/** The meetings; undefined without the feature `schedule.core` or the client's `schedule`. */
export function createMeetingsAccess(input: MeetingsAccessInput): MeetingsAccess | undefined {
  const { api, features, mayCustomize } = input;
  const schedule = api.schedule;
  if (!features.includes('schedule.core') || schedule === undefined) return undefined;
  // Made now, not when the layer is loaded: the client may be another user's by then.
  const cache = ownCache(input.client);
  const { hook, call } = layer(
    (module) => module.createMeetingsMembers({ ...input, schedule, cache }),
    cache.mine,
  );
  return {
    timeZoneOfMember: browserTimeZone() ?? 'UTC',
    mayCustomize,
    useUpcoming: hook('useUpcoming'),
    useBooking: hook('useBooking'),
    useFreeTimes: hook('useFreeTimes'),
    useForm: hook('useForm'),
    book: call('book', refused),
    cancel: call('cancel'),
  };
}
