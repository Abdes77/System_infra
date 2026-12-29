// Who moves a test (design part 43).
import type { Actor } from '@erp/db';

export type By = { origin: 'ai' | 'kind' | 'watch' } | { origin: 'staff'; staffId: string };

/** A tenant's actor with a `staffId` is that staff member; any other actor is a kind. */
export function byOfActor(actor: Actor): By {
  return actor.staffId ? { origin: 'staff', staffId: actor.staffId } : { origin: 'kind' };
}
