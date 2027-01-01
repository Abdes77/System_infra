// A checklist on a second record (docs/design/part-50.md 5.1; autobuild/SPEC.md Q50.106): what was
// inspected in a purchase is then read on the unit too, by whoever may read one of the two. For the
// code of modules only, inside their own change: no procedure offers it, and no right is asked here,
// because the module decides which of its records belong together.
//
// Order of locks: the caller holds the rows of its records already. Here come the checklists in the
// order of their ids and nothing else, so two changes that attach at once wait for each other and
// never in a circle. A locked checklist may be attached as well: nothing on it changes.
import { type TenantWriteTx, ValidationError, writeAuditEntry } from '@erp/db';
import { CHECKLIST_LIMITS } from '@erp/preparation';
import { NotFoundError, recordsGone } from '@erp/records';
import { type Subject, storedId, subjectsOf } from './access.ts';
import type { ChecklistChange } from './origins.ts';
import { CHECKLIST_KIND } from './start.ts';

/** The action of the audit row; its detail names the checklist and the record. */
const ATTACH = 'checklist.attach';

/** The ids of a record as they are stored. */
export function subjectIds({ typeId, id }: Subject): Subject {
  const [type, record] = [storedId(typeId), storedId(id)];
  if (type === null || record === null) throw new NotFoundError();
  return { typeId: type, id: record };
}

/** Holds the checklists of the record in the order of their ids; one that is gone is left out. */
export async function holdThoseOf(tx: TenantWriteTx, { typeId, id }: Subject): Promise<string[]> {
  const rows = await tx.query<{ id: string }>(
    `select c.id::text as id from tenant.checklists c
      where c.tenant_id = $1::uuid
        and c.id in (select s.checklist_id from tenant.checklist_subjects s
                      where s.tenant_id = $1::uuid and s.type_id = $2::uuid
                        and s.record_id = $3::uuid)
      order by c.id for update of c`,
    [tx.tenantId, typeId, id],
  );
  return rows.map((row) => row.id);
}

/**
 * Hangs checklists whose rows the caller holds on the record `to`, and writes one audit row for each
 * that was not there yet; answers how many. More than 10 records on one: `too_many_records`, and
 * nothing is attached. A record that is deleted gets none (`NotFoundError`): its deletion looked for
 * checklists once, and nothing would take one away that comes later (`../jobs/checklists-gone.ts`).
 */
export async function attachHeld(
  { tx, actor }: ChecklistChange,
  checklistIds: readonly string[],
  to: Subject,
): Promise<number> {
  // Read under the locks: nobody attaches without them.
  const subjects = await subjectsOf(tx, checklistIds);
  const missing = checklistIds.filter((id) => {
    const there = subjects.get(id) ?? [];
    if (there.some((s) => s.typeId === to.typeId && s.id === to.id)) return false;
    if (there.length >= CHECKLIST_LIMITS.subjects) {
      throw new ValidationError([{ path: 'to', code: 'too_many_records' }]);
    }
    return true;
  });
  if (missing.length === 0) return 0;
  // The caller holds the row of the record already, so nothing is waited for here.
  const [gone] = await recordsGone(tx, [{ typeId: to.typeId, recordId: to.id }]);
  if (gone !== null) throw new NotFoundError();
  await tx.query(
    `insert into tenant.checklist_subjects
       (tenant_id, type_id, record_id, checklist_id, attached_by)
     select $1::uuid, $2::uuid, $3::uuid, n.id, $5::uuid from unnest($4::uuid[]) as n(id)`,
    [tx.tenantId, to.typeId, to.id, missing, actor.userId],
  );
  for (const id of missing) {
    const detail = { checklistId: id, typeId: to.typeId, recordId: to.id };
    const object = { kind: CHECKLIST_KIND, id };
    await writeAuditEntry(tx, { actor, action: ATTACH, object, detail });
  }
  return missing.length;
}

/**
 * Hangs every checklist of the record `from` on the record `to` as well. Called inside the change of
 * a module that holds the rows of its records already and no file. Asked again it attaches only what
 * is new; `count` is how many that were.
 */
export async function attachChecklists(
  c: ChecklistChange,
  i: { from: Subject; to: Subject },
): Promise<{ count: number }> {
  const [from, to] = [subjectIds(i.from), subjectIds(i.to)];
  const held = await holdThoseOf(c.tx, from);
  return { count: await attachHeld(c, held, to) };
}
