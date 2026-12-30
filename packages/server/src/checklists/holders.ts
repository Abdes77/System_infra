// Who else has to do with a checklist than the records it hangs on (docs/design/part-50.md 5.1,
// `registerChecklistHolder`): a module that gives checklists to its own things (the step of a
// card) answers two questions about them. `mayFill` counts only for a person who may read the
// checklist, which `access.ts` asks first; `holds` says whether the checklist belongs to a thing
// that still runs or is finished, and is asked before one is opened again or removed.
//
// Neither may take a lock: both are asked while rows of records and of the checklist are held.
import type { Actor, TenantDb, TenantReadTx } from '@erp/db';

/** Who asks. Inside a change `db` reads in that change's transaction. */
export interface HolderContext {
  db: TenantDb;
  actor: Actor;
}

export interface ChecklistHolder {
  /** Whether this person may fill the checklist in, on top of whoever may change its records. */
  mayFill(ctx: HolderContext, checklistId: string): Promise<boolean>;
  /**
   * `open`: an unfinished thing that still runs has it; `finished`: a finished one has it, or it
   * is complete and what it belonged to has ended; null: nothing of this module has it.
   */
  holds(
    tx: Pick<TenantReadTx, 'tenantId' | 'query'>,
    checklistId: string,
  ): Promise<null | 'open' | 'finished'>;
}

const HOLDER_KEY = /^[a-z][a-z0-9_]{0,39}$/;
const holders = new Map<string, ChecklistHolder>();

/** Adds a holder. Answers what removes it again; a key twice is an error of the code. */
export function registerChecklistHolder(key: string, holder: ChecklistHolder): () => void {
  if (!HOLDER_KEY.test(key)) throw new TypeError(`registerChecklistHolder: "${key}" is no key`);
  if (holders.has(key)) throw new Error(`registerChecklistHolder: "${key}" is there already`);
  holders.set(key, holder);
  return () => {
    if (holders.get(key) === holder) holders.delete(key);
  };
}

/** Whether a holder lets the person fill the checklist in. */
export async function holderAllows(ctx: HolderContext, checklistId: string): Promise<boolean> {
  for (const holder of holders.values()) {
    if ((await holder.mayFill(ctx, checklistId)) === true) return true;
  }
  return false;
}

/** What the holders say of the checklist: `finished` before `open` before null. */
export async function heldBy(
  tx: Pick<TenantReadTx, 'tenantId' | 'query'>,
  checklistId: string,
): Promise<null | 'open' | 'finished'> {
  let found: null | 'open' = null;
  for (const holder of holders.values()) {
    const answer = await holder.holds(tx, checklistId);
    if (answer === 'finished') return 'finished';
    if (answer === 'open') found = 'open';
  }
  return found;
}
