// Saving a checklist through a link (docs/design/part-50.md 5.1 and 6.2; autobuild/SPEC.md Q50.105):
// the save of `save.ts` with the link in the place of the person. It runs behind the action of a link
// and imports nothing of `auth/`, `billing/` or `procedures/`.
import { writeAuditEntry, writeEvent } from '@erp/db';
import { NotFoundError } from '@erp/records';
import { checklistRow, storedId } from './access.ts';
import type { ChecklistChange } from './origins.ts';
import type { PhotoContext } from './photos.ts';
import {
  auditOf,
  CHECKLIST_SAVED,
  checkSize,
  type NotComplete,
  SAVE,
  type SaveInput,
  saveIn,
} from './save.ts';
import { CHECKLIST_KIND } from './start.ts';

/**
 * Saves answers and photos that came through a link, inside the change of the module whose link it
 * is. The right comes from the link and from no record: the module has asked for it, holds the link,
 * has claimed the command of the page, and names only the checklist the link is for. Every answer of
 * one link is that of one giver. Photos are the files of the link (`addPhotos`).
 *
 * A locked checklist is answered `locked` and takes nothing. One that is complete is refused with
 * `complete`, as for a person, so that nobody believes an answer was kept; so is an input that does
 * not fit. A refusal is thrown and ends the caller's change.
 */
export async function saveChecklistAnswers(
  c: ChecklistChange & PhotoContext,
  i: SaveInput & { id: string; linkId: string },
): Promise<{ complete: boolean; reason: NotComplete | 'locked' }> {
  const { tx, actor } = c;
  const linkId = storedId(i.linkId);
  if (linkId === null) throw new TypeError('saveChecklistAnswers: the link has no id');
  const id = storedId(i.id);
  const checklist = id === null ? null : await checklistRow(tx, id, true);
  if (checklist === null) throw new NotFoundError();
  // Only a complete one is ever locked.
  if (checklist.locked) return { complete: true, reason: 'locked' };
  checkSize(i);
  const saved = await saveIn(c, { checklist, from: { linkId }, save: i });
  if (saved.changed) {
    const object = { kind: CHECKLIST_KIND, id: checklist.id };
    const detail = { ...auditOf(checklist.id, saved), linkId };
    await writeAuditEntry(tx, { actor, action: SAVE, object, detail });
    await writeEvent(tx, { topic: CHECKLIST_SAVED, payload: { id: checklist.id } });
  }
  const { complete, reason } = saved;
  return { complete, reason };
}
