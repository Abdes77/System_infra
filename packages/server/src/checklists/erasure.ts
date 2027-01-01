// Erasing checklists at once (docs/design/part-50.md 4 and 5.1; autobuild/SPEC.md Q50.111): who may
// ask for it, and the rows that are held before the core of `erase.ts` works.
//
// - A module erases every checklist of one of its records, or one, inside its own change. It holds the
//   rows of its records already, and no right is asked here.
// - A person does it with the grant `manageMembers`, which the request path asks for, and read on one
//   of the records. No holder is asked and the lock does not matter: a person who must be forgotten is
//   forgotten also where something was finished with the checklist.
//
// The whole checklist goes, whatever else it hangs on. So the answer says how many records that were.
import {
  type Change,
  claimCommand,
  commitChange,
  completeCommand,
  ForbiddenError,
  type TenantWriteTx,
} from '@erp/db';
import { NotFoundError } from '@erp/records';
import {
  type ChecklistCaller,
  checklistRow,
  holdChecklist,
  type Subject,
  storedId,
  subjectsOf,
} from './access.ts';
import { holdThoseOf, subjectIds } from './attach.ts';
import { eraseRows } from './erase.ts';
import { CHECKLIST_REMOVED } from './finish.ts';
import type { ChecklistChange } from './origins.ts';
import { CHECKLIST_KIND } from './start.ts';

/** The reasons a person chooses from; the texts are `assistant:card.eraseReasons`. */
export const ERASE_REASONS = ['person_asked', 'by_mistake', 'not_needed', 'other'] as const;
export type EraseReason = (typeof ERASE_REASONS)[number];

/** The action of a person's change; each checklist has its own row `checklist.remove` beside it. */
const ERASE = 'checklist.erase';

async function holdOne(tx: TenantWriteTx, asked: string): Promise<string[]> {
  const id = storedId(asked);
  return id !== null && (await checklistRow(tx, id, true)) !== null ? [id] : [];
}

/**
 * Erases every checklist of the record `subject`, or the one with `id`, for a module and inside its
 * change. `reason` is a code of the module (`Erasure` in `erase.ts`), never typed text. `count` is how
 * many went: 0 when there was none, also the second time.
 */
export async function eraseChecklists(
  { tx, actor }: ChecklistChange,
  i: ({ subject: Subject } | { id: string }) & { reason: string },
): Promise<{ count: number }> {
  const held =
    'subject' in i ? await holdThoseOf(tx, subjectIds(i.subject)) : await holdOne(tx, i.id);
  return eraseRows(tx, held, { by: actor, reason: i.reason });
}

/** Ends a change that has nothing to write: the transaction rolls back. */
class ErasedBefore extends Error {
  constructor() {
    super('the checklist was erased before');
    this.name = 'ErasedBefore';
  }
}

/**
 * `checklists.erase`: the checklist goes at once with everything on it, locked or not. `records` is
 * how many records it hung on, those the person may not read included. A repeated command writes
 * nothing and answers 0, for nothing refers to it any more.
 */
export async function eraseChecklist(
  c: ChecklistCaller,
  i: { commandId: string; id: string; reason: EraseReason },
): Promise<{ id: string; records: number }> {
  const { actor, access } = c;
  // An API key is nobody who could answer for it. Nothing of the checklist is said before.
  if (actor.userId === null) throw new ForbiddenError();
  const id = storedId(i.id);
  if (id === null) throw new NotFoundError();
  const { commandId, reason } = i;
  const object = { kind: CHECKLIST_KIND, id };
  let carriedOut = false;
  const change: Change<number> = {
    ...{ actor, action: ERASE, object },
    // The right is asked in `apply`, with the rows it hangs on held.
    authorize: async () => {},
    validate: async (tx) => {
      carriedOut = (await claimCommand(tx, { commandId, actor, action: ERASE, object })).replay;
    },
    apply: async (tx) => {
      // Whoever sent the command erased it then; there is no right left to ask.
      if (carriedOut) throw new ErasedBefore();
      const held = await holdChecklist(tx, { actor, access }, id, 'read');
      const records = ((await subjectsOf(tx, [id])).get(id) ?? []).length;
      const { count } = await eraseRows(tx, [id], { by: actor, reason });
      if (count !== 1) throw new Error('checklist: the row that is held is not there');
      const { typeId } = held.through;
      await completeCommand(tx, commandId, { typeId, id, version: Number(held.version) });
      return records;
    },
    audit: (records) => ({ checklistId: id, records }),
    events: () => [{ topic: CHECKLIST_REMOVED, payload: { id } }],
  };
  try {
    return { id, records: await commitChange(c.db, change) };
  } catch (error) {
    if (error instanceof ErasedBefore) return { id, records: 0 };
    throw error;
  }
}
