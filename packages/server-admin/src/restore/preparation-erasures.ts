// The replay hook `preparation.erasures` of a tenant restore (docs/design/part-50.md 4, "After a
// restore" point 1; autobuild/SPEC.md Q50.124): what was erased for good stays erased.
// `tenant.preparation_erasures` is kept by a restore and names what was erased and when. After the rows
// are loaded and their versions raised, the hook erases again what was erased after the restore point.
// It goes by the id: what was entered on the same record after an erasure stays.
//
// A row keeps the time it has, so that a second restore finds it again. Rows of the kind `address` are
// not read here: they need a key, which the staff side never has (`../auth/secret.ts`), and are matched
// after the restore by the company's own worker.
//
// Importing this file registers the hook; `engine.ts` does, so every way into a restore has it, and
// `REPLAY_REQUIRED` (replay.ts) refuses a run without it. From `@erp/server` only its small entry is
// imported, as in `intake.ts`.
import type { Actor, TenantWriteTx } from '@erp/db';
import {
  type Erased,
  type ErasedKind,
  eraseChecklistsCore,
  erasuresSince,
} from '@erp/server/checklists/restore';
import {
  type RestoreReplayContext,
  type RestoreReplayHook,
  registerRestoreReplay,
} from './replay.ts';

/** The name `REPLAY_REQUIRED` asks for. */
export const PREPARATION_ERASURES = 'preparation.erasures';
/** The reason in the audit row of what is erased again. */
export const ERASED_AGAIN = 'restored';

interface ErasureHandler {
  kind: ErasedKind;
  /** Erases it once more; what the restore did not bring back is no error and writes nothing. */
  again(tx: TenantWriteTx, erased: Erased, by: Actor): Promise<unknown>;
}

/**
 * One line for each kind of id. The swap holds off every other write of the tenant and has written the
 * rows itself, so no handler waits for a lock.
 */
const HANDLERS: readonly ErasureHandler[] = [
  {
    kind: 'checklist',
    again: (tx, { key, at }, by) =>
      eraseChecklistsCore(tx, { id: key }, { by, reason: ERASED_AGAIN, at }),
  },
];

async function eraseAgain(tx: TenantWriteTx, { runId, at }: RestoreReplayContext): Promise<void> {
  // Nobody of the company asked for it now; the entry of the run names who restored.
  const by: Actor = { userId: null, staffId: null, requestId: runId };
  for (const { kind, again } of HANDLERS) {
    for (const erased of await erasuresSince(tx, kind, at)) await again(tx, erased, by);
  }
}

export const preparationErasures = {
  name: PREPARATION_ERASURES,
  run: eraseAgain,
} satisfies RestoreReplayHook;

/** Takes the hook out again (tests): every restore is then refused `replay_missing:…`. */
export const removePreparationErasures = registerRestoreReplay(preparationErasures);
