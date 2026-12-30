// Who may know the facts of a file (TWS11S05d): when a file is internal, every fact taken from it
// is, whatever version, page or source row made it, archived and person-edited ones too. The words
// of a person stay (F-34 is about words; who may know them is a matter of safety).
//
// Nothing here widens. Making facts internal is always safe, so the job does it before anything
// that can end its run early (`narrowForPage`, called in jobs.ts): the setting `ai.sends`, the
// billing stage, the daily limit, a page that is gone or was read again, a model that fails.
//
// Each fact gets an audit row of its own (`knowledge_item`, `audience`), one that begins internal
// too (extract.ts): when an earlier restore took the fact away, only that row tells a later one that
// it was internal (restore.ts). Audit rows and events carry ids, never the text of a fact.
//
// A file can hold hundreds of facts and a transaction ends after 5 s, so the rows of the facts are
// sent together, not one after the other.
//
// Lock order, as every extraction has it: a page row first where one is held, then the tenant's
// knowledge lock, which `narrowFileFacts` takes itself.
import {
  type Actor,
  type Change,
  commitChange,
  type TenantWriteTx,
  writeAuditEntry,
  writeEvent,
} from '@erp/db';
import type { JobContext } from '@erp/jobs';
import type { FactSource } from './extract.ts';
import { KNOWLEDGE_ITEM_CHANGED, lockActiveItems } from './items.ts';

/** The audit row of one fact that became or began internal, in the transaction that made it so. */
export function auditNarrowed(
  tx: TenantWriteTx,
  actor: Actor,
  id: string,
  fileId: string | null,
): Promise<void> {
  return writeAuditEntry(tx, {
    actor,
    action: 'knowledge.item.narrow',
    object: { kind: 'knowledge_item', id },
    detail: { audience: 'internal', fileId },
  });
}

/** Makes the file's public facts internal with their audit rows; resolves to their ids. */
async function narrow(tx: TenantWriteTx, actor: Actor, fileId: string): Promise<string[]> {
  // A store under way ends first, and the update below sees what it wrote.
  await lockActiveItems(tx);
  const narrowed = await tx.query<{ id: string }>(
    `update tenant.knowledge_items
        set audience = 'internal', version = version + 1, updated_at = now()
      where tenant_id = $1::uuid and file_id = $2::uuid and audience = 'public'
      returning id::text`,
    [tx.tenantId, fileId],
  );
  await Promise.all(narrowed.map(({ id }) => auditNarrowed(tx, actor, id, fileId)));
  return narrowed.map((r) => r.id);
}

const changedEvent = (id: string) => ({ topic: KNOWLEDGE_ITEM_CHANGED, payload: { id } });

const writeChanged = (tx: TenantWriteTx, ids: readonly string[]): Promise<unknown> =>
  Promise.all(ids.map((id) => writeEvent(tx, changedEvent(id))));

/**
 * Makes every public fact of the file internal inside the caller's change (its `apply`), with an
 * audit row and an event `knowledge.item.changed` for each; resolves to their ids. Again, it
 * changes and writes nothing. A caller that writes page rows writes them before it calls this.
 */
export async function narrowFileFacts(
  tx: TenantWriteTx,
  actor: Actor,
  fileId: string,
): Promise<string[]> {
  const ids = await narrow(tx, actor, fileId);
  await writeChanged(tx, ids);
  return ids;
}

/** Thrown inside the change below when no fact is public: a change always has an audit row. */
class NothingToNarrow extends Error {}

const narrowChange = (actor: Actor, fileId: string): Change<string[]> => ({
  actor,
  action: 'knowledge.file.narrow',
  object: { kind: 'knowledge_file', id: fileId },
  authorize: async () => {},
  validate: async () => {},
  apply: async (tx) => {
    const ids = await narrow(tx, actor, fileId);
    if (ids.length === 0) throw new NothingToNarrow();
    await writeChanged(tx, ids.slice(1));
    return ids;
  },
  audit: (ids) => ({ facts: ids.length }),
  // A change has an event of its own: the first fact's. The others are written above.
  events: (ids) => ids.slice(0, 1).map(changedEvent),
});

/** The job's first step for a page of an internal file: a change of its own, before the run. */
export async function narrowForPage(ctx: JobContext, page: FactSource | null): Promise<void> {
  if (page === null || page.audience !== 'internal' || page.fileId === null) return;
  if (ctx.signal.aborted) throw new Error('knowledge.extract: run cut off');
  try {
    // Not `ctx.commit`: that would record the event as done before the page is read.
    await commitChange(ctx.db, narrowChange(ctx.actor, page.fileId));
  } catch (error) {
    if (!(error instanceof NothingToNarrow)) throw error;
  }
}
