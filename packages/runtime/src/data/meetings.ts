// The meetings in the data layer (TUI17): the member `meetings` of the runtime, over `schedule.*`.
import type { MeetingsAccess } from '@erp/blocks';
import type { QueryClient } from '@tanstack/react-query';
import { browserTimeZone } from './print.ts';
import type { RuntimeApi } from './RuntimeDataProvider.tsx';

/** The `schedule` procedures the runtime calls. */
export type ScheduleApi = NonNullable<RuntimeApi['schedule']>;

export interface MeetingsAccessInput {
  api: RuntimeApi;
  client: QueryClient;
  tenantId: string;
  userId: string;
  /** The tenant's feature keys. */
  features: readonly string[];
  /** `me.grants.customize`: it chooses a sentence or a link, the server decides every right. */
  mayCustomize: boolean;
}

/** The meetings; undefined without the feature `schedule.core` or the client's `schedule`. */
export function createMeetingsAccess(input: MeetingsAccessInput): MeetingsAccess | undefined {
  const { api, features, mayCustomize } = input;
  if (!features.includes('schedule.core') || api.schedule === undefined) return undefined;
  return { timeZoneOfMember: browserTimeZone() ?? 'UTC', mayCustomize };
}
