// What a person decides about an entry (track TWS8, autobuild/SPEC.md Q45.804, Q45.806): a doubtful form
// is accepted, one that waits is tried again, and what nobody wants is deleted, as long as no lead is
// fixed for it. Both hold the entry first and judge what they then read, as every step of the job
// `sites.entry` does, so of several at the same moment one wins. They take no other lock: the entry is
// the fourth in the order of `store.ts`, and nobody who holds it waits for them.
// The audit row and the events hold the id alone.
import {
  type Actor,
  commitChange,
  type OutboxEvent,
  type TenantDb,
  type TenantWriteTx,
} from '@erp/db';
import { jobEvent } from '@erp/jobs';
import { NotFoundError } from '@erp/records';
import { type EntryRow, readEntry } from './match.ts';
import { ask, SITES_ENTRY_JOB, SITES_TELL_JOB } from './store.ts';

/** Why an entry cannot be discarded. */
export type KeptCode = 'site_entry_in_work' | 'site_entry_done' | 'site_entry_held';
export class EntryKeptError extends Error {
  constructor(readonly code: KeptCode) {
    super(`site entry: it stays (${code})`);
    this.name = 'EntryKeptError';
  }
}

/** There was nothing to do: thrown inside the change, which then writes nothing. */
class NothingToDo extends Error {}

async function decide(
  db: TenantDb,
  actor: Actor,
  entryId: string,
  act: {
    action: string;
    apply: (tx: TenantWriteTx, entry: EntryRow) => Promise<void>;
    jobs: OutboxEvent[];
  },
): Promise<void> {
  await commitChange<void>(db, {
    actor,
    action: act.action,
    object: { kind: 'site_entry', id: entryId },
    // Who may is asked before a handler runs: the grant and the feature of the procedure.
    authorize: async () => {},
    validate: async () => {},
    apply: async (tx) => {
      const entry = await readEntry(tx, entryId, { lock: true });
      if (!entry) throw new NotFoundError();
      await act.apply(tx, entry);
    },
    audit: () => ({}),
    events: () => [{ topic: act.action, payload: { id: entryId } }, ...act.jobs],
  });
}

/**
 * Takes the mark off a doubtful form and has its lead looked for; of one that waits with a code the
 * job tries again. Any other is left as it is. True: something was queued.
 */
export async function acceptEntry(db: TenantDb, actor: Actor, entryId: string): Promise<boolean> {
  try {
    await decide(db, actor, entryId, {
      action: 'site.entry.accepted',
      apply: async (tx, { state, suspect, error_code }) => {
        if (state !== 'received' || (!suspect && error_code === null)) throw new NothingToDo();
        await ask(
          tx,
          `update tenant.site_entries set suspect = false
            where tenant_id = $1::uuid and id = $2::uuid`,
          [tx.tenantId, entryId],
        );
      },
      jobs: [jobEvent(SITES_ENTRY_JOB, { entryId })],
    });
    return true;
  } catch (error) {
    if (error instanceof NothingToDo) return false;
    throw error;
  }
}

/** Why it stays; null: it may go. */
function keptFor({ state, record_id }: EntryRow): KeptCode | null {
  if (state === 'done') return 'site_entry_done';
  // Its booking or order still releases or closes it.
  if (state === 'held') return 'site_entry_held';
  // What is there now, or is being made, is the lead, which has a deletion of its own.
  return record_id === null ? null : 'site_entry_in_work';
}

/** Deletes an entry for which no lead is fixed: `EntryKeptError` for any other. */
export async function discardEntry(db: TenantDb, actor: Actor, entryId: string): Promise<void> {
  await decide(db, actor, entryId, {
    action: 'site.entry.discarded',
    apply: async (tx, entry) => {
      const kept = keptFor(entry);
      if (kept !== null) throw new EntryKeptError(kept);
      await ask(
        tx,
        'delete from tenant.site_entries where tenant_id = $1::uuid and id = $2::uuid',
        [tx.tenantId, entryId],
      );
    },
    // The figures of what waits are one less.
    jobs: [jobEvent(SITES_TELL_JOB, {})],
  });
}
