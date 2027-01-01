// Who moves a test (design part 43).
import type { Actor } from '@erp/db';

export type By = { origin: 'ai' | 'kind' | 'watch' } | { origin: 'staff'; staffId: string };

/** What a process of the system says it is; a process that says nothing is a kind. */
export type SystemOrigin = Exclude<By['origin'], 'staff'>;

/**
 * Who a tenant's actor is. One with a `staffId` is that staff member, whatever `by` says; `by` is read
 * for the system alone, which has neither a user nor a staff id. A person moves no test: the home
 * refuses him, and here he is no more than a kind.
 */
export function byOfActor({ userId, staffId }: Actor, by: SystemOrigin = 'kind'): By {
  if (staffId) return { origin: 'staff', staffId };
  return { origin: userId === null && (by === 'ai' || by === 'watch') ? by : 'kind' };
}
