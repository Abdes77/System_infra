// The end of a checklist (docs/design/part-50.md 5.1 and 6.1; autobuild/SPEC.md Q50.106, Q50.109,
// Q50.117): a complete one is opened again, a module locks it for good, or a draft that is only
// one's own is removed. Completing is part of a save (`save.ts`).
//
// - Opening again asks for a reason and for a person, and is over with the lock. While a holder says
//   `finished` it is refused: what was finished with the checklist is opened first. The reason is
//   kept with the checklist (`reopenings.ts`) and shown to who may read it.
// - The lock is a module's, for one of its records, and nothing undoes it: from then on no answer
//   and no photo changes. So what is missing is asked once more under it: a photo the virus check
//   refused after completing could never be repaired afterwards, nor one it has still to judge.
// - A draft goes only while nothing on it is from anybody else and no holder has it.
//
// Order of locks: the command, the record, the checklist, the files (`access.ts`). A holder is asked
// after the checklist is held and takes no lock. It holds its own row and then the checklist when it
// takes one, so one of the two sees the other. Audit rows, events and refusals hold ids, the keys of
// points, versions, codes and counts: never the reason.
import {
  type Change,
  claimCommand,
  commitChange,
  completeCommand,
  ForbiddenError,
  type TenantWriteTx,
  ValidationError,
  writeAuditEntry,
  writeEvent,
} from '@erp/db';
import { NotFoundError } from '@erp/records';
import {
  accessTo,
  type ChecklistCaller,
  checklistRow,
  holdChecklist,
  type Subject,
  storedId,
} from './access.ts';
import { attachHeld, subjectIds } from './attach.ts';
import { CHECKLIST_REMOVE, type RemovedChecklist, removeChecklistRows } from './erase.ts';
import { heldBy } from './holders.ts';
import type { ChecklistChange } from './origins.ts';
import { checkedReason, type PhotoContext } from './photos.ts';
import { keepReopening, REOPEN_REASON_MAX } from './reopenings.ts';
import { openAtLock } from './save.ts';
import { CHECKLIST_KIND } from './start.ts';
import { ChecklistConflictError } from './templates.ts';

/** The topics; the payload of each is `{ id }`, the checklist's. */
export const CHECKLIST_REOPENED = 'checklist.reopened';
export const CHECKLIST_LOCKED = 'checklist.locked';
export const CHECKLIST_REMOVED = 'checklist.removed';

const REOPEN = 'checklist.reopen';
const LOCK = 'checklist.lock';

const refuse = (path: string, code: string): ValidationError =>
  new ValidationError([{ path, code }]);

// ---------- opening again ----------

export interface ReopenInput {
  commandId: string;
  id: string;
  reason: string;
  /** The version of the checklist as it was shown. */
  expectedVersion: number;
}
/** The checklist as it is now; of a repeated command it may be complete again. */
export type Reopened = { version: number; complete: boolean };

/** Ends a change that has nothing to write: the transaction rolls back and the state is answered. */
class ReopenedBefore extends Error {
  constructor(readonly answer: Reopened) {
    super('the checklist was opened again before');
    this.name = 'ReopenedBefore';
  }
}

async function openAgain(tx: TenantWriteTx, id: string): Promise<number> {
  const [row] = await tx.query<{ version: number }>(
    `update tenant.checklists
        set state = 'draft', completed_by = null, completed_at = null, version = version + 1
      where tenant_id = $1::uuid and id = $2::uuid returning version`,
    [tx.tenantId, id],
  );
  if (row === undefined) throw new Error('checklist: the row that is held is not there');
  return Number(row.version);
}

/**
 * `checklists.reopen`: a complete checklist is a draft again, by a person who may change it. A
 * repeated command writes nothing and answers the state as it is now, to whoever may read it.
 */
export async function reopenChecklist(c: ChecklistCaller, i: ReopenInput): Promise<Reopened> {
  const { id } = (await accessTo(c, i.id)).checklist;
  const { actor, access } = c;
  // An API key is nobody who could answer for the reason.
  if (actor.userId === null) throw new ForbiddenError();
  const reason = checkedReason(i.reason, REOPEN_REASON_MAX);
  const by = actor.userId;
  const { commandId } = i;
  const object = { kind: CHECKLIST_KIND, id };
  let carriedOut = false;
  const change: Change<number> = {
    ...{ actor, action: REOPEN, object },
    // The right is asked in `apply`, with the rows it hangs on held.
    authorize: async () => {},
    validate: async (tx) => {
      carriedOut = (await claimCommand(tx, { commandId, actor, action: REOPEN, object })).replay;
    },
    apply: async (tx) => {
      const right = carriedOut ? 'read' : 'change';
      const held = await holdChecklist(tx, { actor, access }, id, right);
      const present = Number(held.version);
      if (carriedOut) {
        throw new ReopenedBefore({ version: present, complete: held.state === 'complete' });
      }
      if (held.locked) throw refuse('id', 'locked');
      if (held.state !== 'complete') throw refuse('id', 'draft');
      if (present !== i.expectedVersion) throw new ChecklistConflictError(present);
      if ((await heldBy(tx, id)) === 'finished') throw refuse('id', 'belongs_to_step');
      const version = await openAgain(tx, id);
      await keepReopening(tx, id, { version, reason, by });
      await completeCommand(tx, commandId, { typeId: held.through.typeId, id, version });
      return version;
    },
    audit: (version) => ({ checklistId: id, version }),
    events: () => [{ topic: CHECKLIST_REOPENED, payload: { id } }],
  };
  try {
    return { version: await commitChange(c.db, change), complete: false };
  } catch (error) {
    if (error instanceof ReopenedBefore) return error.answer;
    throw error;
  }
}

// ---------- the lock ----------

/**
 * Locks a complete checklist for good, for the record `by` of the calling module, and hangs it on
 * that record. For the code of modules only, inside their own change, which holds the rows of its
 * records already: no procedure offers it, and no right is asked here.
 *
 * `not_complete`, with an issue `items.<key>` for each point that is open, for a draft and for one
 * whose photo was refused since. The code `photo_not_checked` there says that a photo the point needs
 * is still being checked for viruses: the module tries again later, and nobody has anything to
 * repair. Called again on a locked one it changes nothing; for another record it hangs the
 * checklist on that one too, and the first stays the one it is locked by.
 *
 * It answers the version of what was locked, to be stored and shown. The number may be a higher one
 * after a restore of the workspace, with the same answers: never compare content by it.
 */
export async function lockChecklist(
  c: ChecklistChange & PhotoContext,
  i: { id: string; by: Subject },
): Promise<{ version: number }> {
  const { tx, actor, features } = c;
  const by = subjectIds(i.by);
  const id = storedId(i.id);
  const held = id === null ? null : await checklistRow(tx, id, true);
  if (id === null || held === null) throw new NotFoundError();
  const version = Number(held.version);
  if (held.locked) {
    await attachHeld(c, [id], by);
    return { version };
  }
  const open = await openAtLock({ tx, features }, held);
  if (held.state !== 'complete' || open.length > 0) {
    throw new ValidationError([
      { path: 'id', code: 'not_complete' },
      ...open.map(({ itemKey, missing }) => ({ path: `items.${itemKey}`, code: missing })),
    ]);
  }
  await attachHeld(c, [id], by);
  await tx.query(
    `update tenant.checklists
        set locked_at = now(), locked_by_type = $3::uuid, locked_by_id = $4::uuid
      where tenant_id = $1::uuid and id = $2::uuid`,
    [tx.tenantId, id, by.typeId, by.id],
  );
  const detail = { checklistId: id, version, typeId: by.typeId, recordId: by.id };
  await writeAuditEntry(tx, { actor, action: LOCK, object: { kind: CHECKLIST_KIND, id }, detail });
  await writeEvent(tx, { topic: CHECKLIST_LOCKED, payload: { id } });
  return { version };
}

// ---------- removing a draft ----------

/** Ends a change that has nothing to write: the transaction rolls back. */
class RemovedBefore extends Error {
  constructor() {
    super('the draft was removed before');
    this.name = 'RemovedBefore';
  }
}

/**
 * Whether anything on the checklist is from somebody else than this person: an answer, the one
 * beside it, an earlier answer, a photo, or the reason for setting one aside or for opening the
 * checklist again. What came through a link or an API key is nobody's own.
 */
async function hasOthers(tx: TenantWriteTx, id: string, userId: string | null): Promise<boolean> {
  const [row] = await tx.query<{ others: boolean }>(
    `select exists (select 1 from tenant.checklist_answers a
                     where a.tenant_id = $1::uuid and a.checklist_id = $2::uuid
                       and ((a.answered_by = $3::uuid) is not true
                            or (a.rival is not null
                                and ((a.rival ->> 'by')::uuid = $3::uuid) is not true)))
         or exists (select 1 from tenant.checklist_answer_history h
                     where h.tenant_id = $1::uuid and h.checklist_id = $2::uuid
                       and (h.answered_by = $3::uuid) is not true)
         or exists (select 1 from tenant.checklist_photos p
                     where p.tenant_id = $1::uuid and p.checklist_id = $2::uuid
                       and ((p.added_by = $3::uuid) is not true
                            or (p.set_aside_at is not null
                                and (p.set_aside_by = $3::uuid) is not true)))
         or exists (select 1 from tenant.checklist_reopenings r
                     where r.tenant_id = $1::uuid and r.checklist_id = $2::uuid
                       and (r.reopened_by = $3::uuid) is not true) as others`,
    [tx.tenantId, id, userId],
  );
  return row?.others !== false;
}

/**
 * `checklists.removeDraft`: the draft goes with its rows, and its files with the next sweep. By who
 * may change it, while nothing on it is from anybody else (`not_only_yours`) and no holder has it
 * (`belongs_to_step`). A repeated command answers the same, although the checklist is gone.
 */
export async function removeDraft(
  c: ChecklistCaller,
  i: { commandId: string; id: string },
): Promise<{ id: string }> {
  const id = storedId(i.id);
  if (id === null) throw new NotFoundError();
  const { actor, access } = c;
  const { commandId } = i;
  const object = { kind: CHECKLIST_KIND, id };
  let carriedOut = false;
  const change: Change<RemovedChecklist> = {
    ...{ actor, action: CHECKLIST_REMOVE, object },
    // The right is asked in `apply`, with the rows it hangs on held.
    authorize: async () => {},
    validate: async (tx) => {
      const claim = { commandId, actor, action: CHECKLIST_REMOVE, object };
      carriedOut = (await claimCommand(tx, claim)).replay;
    },
    apply: async (tx) => {
      // Whoever sent the command removed it then; there is no right left to ask.
      if (carriedOut) throw new RemovedBefore();
      const held = await holdChecklist(tx, { actor, access }, id, 'change');
      if (held.locked) throw refuse('id', 'locked');
      if (held.state !== 'draft') throw refuse('id', 'complete');
      if (await hasOthers(tx, id, actor.userId)) throw refuse('id', 'not_only_yours');
      if ((await heldBy(tx, id)) !== null) throw refuse('id', 'belongs_to_step');
      const [removed] = await removeChecklistRows(tx, [id]);
      if (removed === undefined) throw new Error('checklist: the row that is held is not there');
      const { version } = removed;
      await completeCommand(tx, commandId, { typeId: held.through.typeId, id, version });
      return removed;
    },
    audit: ({ version, answers, photos }) => ({
      ...{ checklistId: id, why: 'draft', version, answers, photos },
    }),
    events: () => [{ topic: CHECKLIST_REMOVED, payload: { id } }],
  };
  try {
    await commitChange(c.db, change);
  } catch (error) {
    if (!(error instanceof RemovedBefore)) throw error;
  }
  return { id };
}
