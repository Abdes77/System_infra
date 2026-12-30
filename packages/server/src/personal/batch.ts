// One batch of the sweep or of a forgetting (autobuild/SPEC.md Q47.9): the one form of its change.
// The audit row and the event say what was done and nothing of whom or how many, and the event
// carries no `feed`. sweep.ts, forget.ts and the parts' own `sweep` write through it, so that no
// batch tells more than another. It imports no part, so that each part may import it.
import type { Actor, Change, TenantWriteTx } from '@erp/db';

/** What a batch did: the whole detail of its audit row. */
export type PersonalDid = 'mark' | 'delete' | 'forget' | 'stamp';
/** Who asked for the batch: the daily sweep, or the erasure of a person. */
export type PersonalBatchId = 'sweep' | 'erasure';

const SYSTEM: Actor = Object.freeze({ userId: null, staffId: null, requestId: 'personal' });

/**
 * The change of one batch, for `commit` of the sweep's input or `commitChange`; `apply` writes at
 * most `PERSONAL_LIMITS.batchRows` rows. `actor` names no user: a job's own, or the default.
 */
export function personalBatch<T>(
  did: PersonalDid,
  apply: (tx: TenantWriteTx) => Promise<T>,
  { id = 'sweep', actor = SYSTEM }: { id?: PersonalBatchId; actor?: Actor } = {},
): Change<T> {
  return {
    actor,
    action: 'personal.changed',
    object: { kind: 'personal', id },
    authorize: async () => {},
    validate: async () => {},
    apply,
    audit: () => ({ did }),
    events: () => [{ topic: 'personal.swept', payload: {} }],
  };
}
