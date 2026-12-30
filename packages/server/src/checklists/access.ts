// Who may read, change and fill in a checklist (docs/design/part-50.md 5.1, 6 and 7;
// autobuild/SPEC.md Q50.104, Q50.110, Q50.116). The one place that answers it: every function of
// this folder asks here and judges nothing itself.
//
// - Read: whoever may read any of the records it hangs on. All of it then; of a record they may not
//   read they learn that it is one more, never its type, id or title.
// - Change: whoever may change any of these records.
// - Fill in: whoever may change it; and with read the person it was given to (`filler_id`) and whom
//   a registered holder names (`holders.ts`).
//
// There are two forms. Before a transaction the person's own record store and `mayWrite` answer
// (`readableSubject`, `rightsOn`, `accessTo`). Inside a change the same is asked again on its own
// transaction, and the row of the record the right comes from is held until the change ends
// (`holdSubject`, `holdChecklist`), so the right cannot go between the answer and the commit.
//
// The order of locks, everywhere in this folder: (1) rows of records by type and id, (2) checklists
// by id, (3) their files by id. No function here takes a row that comes before one it holds.
//
// An unknown id, one of another workspace and one whose records the person may not read are the same
// `NotFoundError`. `ForbiddenError` comes only to who may read.
import {
  type Actor,
  ForbiddenError,
  type TenantDb,
  type TenantReadTx,
  type TenantWriteTx,
} from '@erp/db';
import {
  createRecordStore,
  GET_MANY_IDS_MAX,
  holdReadable,
  mayWrite,
  NotFoundError,
  type RecordStore,
  type RecordStoreDeps,
} from '@erp/records';
import { type HolderContext, holderAllows } from './holders.ts';

/** A record a checklist hangs on: type id and record id. */
export interface Subject {
  typeId: string;
  id: string;
}

/** Whose rights are asked: a person, a support session in their name, an API key or a service. */
export interface ChecklistPerson {
  /** What the person's record store was made with. */
  access: Pick<RecordStoreDeps, 'schema' | 'policy'>;
  actor: Actor;
}
/** The same outside a change, with their own record store. */
export interface ChecklistCaller extends ChecklistPerson {
  db: TenantDb;
  store: RecordStore;
}

type Runner = Pick<TenantReadTx, 'tenantId' | 'query'>;

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
/** The id as it is stored, or null for anything that is no UUID. */
export const storedId = (id: unknown): string | null =>
  typeof id === 'string' && UUID.test(id) ? id.toLowerCase() : null;

function storedSubject(subject: Subject): Subject {
  const typeId = storedId(subject?.typeId);
  const id = storedId(subject?.id);
  if (typeId === null || id === null) throw new NotFoundError();
  return { typeId, id };
}

/** The handle of a transaction that is open: a second one is never opened while a lock is held. */
export const inside = (tx: TenantWriteTx): TenantDb => ({
  tenantId: tx.tenantId,
  read: (fn) => fn(tx),
});

const keyOf = (s: Subject): string => `${s.typeId} ${s.id}`;

// ---------- the rows ----------

/** A row of `tenant.checklists` with the template its version is of. */
export type ChecklistRow = {
  id: string;
  templateId: string;
  templateVersionId: string;
  title: string;
  state: 'draft' | 'complete';
  locked: boolean;
  fillerId: string | null;
  version: number;
};

/** The checklist, or null; with `lock` its row is held until the change ends. */
export async function checklistRow(
  tx: Runner,
  id: string,
  lock = false,
): Promise<ChecklistRow | null> {
  const [row] = await tx.query<ChecklistRow>(
    `select c.id::text as id, v.template_id::text as "templateId",
            c.template_version_id::text as "templateVersionId", c.title, c.state,
            c.locked_at is not null as locked, c.filler_id::text as "fillerId", c.version
       from tenant.checklists c
       join tenant.checklist_template_versions v
         on v.tenant_id = c.tenant_id and v.id = c.template_version_id
      where c.tenant_id = $1::uuid and c.id = $2::uuid${lock ? ' for update of c' : ''}`,
    [tx.tenantId, id],
  );
  return row ?? null;
}

/** The records each of these checklists hangs on, by type and id. */
export async function subjectsOf(
  tx: Runner,
  checklistIds: readonly string[],
): Promise<Map<string, Subject[]>> {
  const rows = await tx.query<{ checklistId: string; typeId: string; id: string }>(
    `select checklist_id::text as "checklistId", type_id::text as "typeId", record_id::text as id
       from tenant.checklist_subjects
      where tenant_id = $1::uuid and checklist_id = any($2::uuid[])
      order by checklist_id, type_id, record_id`,
    [tx.tenantId, [...checklistIds]],
  );
  const found = new Map<string, Subject[]>();
  for (const { checklistId, typeId, id } of rows) {
    const list = found.get(checklistId) ?? [];
    list.push({ typeId, id });
    found.set(checklistId, list);
  }
  return found;
}

// ---------- the rules ----------

/** The keys of those records that the person's store answers. */
async function readableAmong(
  store: RecordStore,
  subjects: readonly Subject[],
): Promise<ReadonlySet<string>> {
  const byType = new Map<string, Set<string>>();
  for (const { typeId, id } of subjects) {
    byType.set(typeId, (byType.get(typeId) ?? new Set()).add(id));
  }
  const found = new Set<string>();
  for (const [typeId, ids] of byType) {
    const wanted = [...ids];
    for (let at = 0; at < wanted.length; at += GET_MANY_IDS_MAX) {
      try {
        const rows = await store.getMany(typeId, wanted.slice(at, at + GET_MANY_IDS_MAX));
        for (const row of rows) found.add(keyOf({ typeId, id: row.id }));
      } catch (error) {
        // A type that is no longer there, or none of theirs: nothing of it is readable.
        if (error instanceof NotFoundError || error instanceof ForbiddenError) break;
        throw error;
      }
    }
  }
  return found;
}

const mayChange = (
  person: ChecklistPerson,
  db: TenantDb,
  { typeId, id }: Subject,
): Promise<boolean> =>
  mayWrite({ db, actor: person.actor, ...person.access }, typeId, id, 'update');

/** Whether who may read the checklist may fill it in without the right to change it. */
async function mayFillOnly(
  ctx: HolderContext,
  checklist: Pick<ChecklistRow, 'id' | 'fillerId'>,
): Promise<boolean> {
  const user = storedId(ctx.actor.userId);
  if (user !== null && user === checklist.fillerId) return true;
  return holderAllows(ctx, checklist.id);
}

// ---------- before a transaction ----------

/**
 * The record as the person's own store answers it, or `NotFoundError`: also for a type they may not
 * read at all.
 */
export async function readableSubject(c: ChecklistCaller, subject: Subject): Promise<Subject> {
  const own = storedSubject(subject);
  try {
    if ((await c.store.get(own.typeId, own.id)) !== null) return own;
  } catch (error) {
    if (!(error instanceof ForbiddenError)) throw error;
  }
  throw new NotFoundError();
}

/** Whether the person may change this record, and so start a checklist on it. */
export const mayChangeSubject = (c: ChecklistCaller, subject: Subject): Promise<boolean> =>
  mayChange(c, c.db, subject);

/** What the person may do with one checklist they may read. */
export interface ChecklistRights {
  /** The records it hangs on that the person may read, by type and id; at least one. */
  subjects: Subject[];
  /** How many more there are. */
  hiddenSubjects: number;
  change: boolean;
  fill: boolean;
}

/** The rights on each of these checklists; one the person may not read is not in the answer. */
export async function rightsOn(
  c: ChecklistCaller,
  checklists: readonly (Pick<ChecklistRow, 'id' | 'fillerId'> & { subjects: readonly Subject[] })[],
): Promise<Map<string, ChecklistRights>> {
  const readable = await readableAmong(
    c.store,
    checklists.flatMap((checklist) => checklist.subjects),
  );
  // Checklists of one record mostly hang on that record alone: each record is asked once.
  const asked = new Map<string, boolean>();
  const changeable = async (subject: Subject): Promise<boolean> => {
    const key = keyOf(subject);
    const known = asked.get(key);
    if (known !== undefined) return known;
    const answer = await mayChange(c, c.db, subject);
    asked.set(key, answer);
    return answer;
  };
  const found = new Map<string, ChecklistRights>();
  for (const checklist of checklists) {
    const subjects = checklist.subjects.filter((subject) => readable.has(keyOf(subject)));
    if (subjects.length === 0) continue;
    let change = false;
    for (const subject of subjects) {
      change = await changeable(subject);
      if (change) break;
    }
    found.set(checklist.id, {
      subjects,
      hiddenSubjects: checklist.subjects.length - subjects.length,
      change,
      fill: change || (await mayFillOnly({ db: c.db, actor: c.actor }, checklist)),
    });
  }
  return found;
}

/** The checklist with the person's rights on it, or `NotFoundError`. */
export async function accessTo(
  c: ChecklistCaller,
  checklistId: string,
): Promise<{ checklist: ChecklistRow; rights: ChecklistRights }> {
  const id = storedId(checklistId);
  if (id === null) throw new NotFoundError();
  const seen = await c.db.read(async (tx) => {
    const checklist = await checklistRow(tx, id);
    return checklist && { checklist, subjects: (await subjectsOf(tx, [id])).get(id) ?? [] };
  });
  if (seen === null) throw new NotFoundError();
  const { checklist, subjects } = seen;
  const { id: key, fillerId } = checklist;
  const rights = (await rightsOn(c, [{ id: key, fillerId, subjects }])).get(key);
  if (rights === undefined) throw new NotFoundError();
  return { checklist, rights };
}

// ---------- inside a change ----------

/**
 * Holds the row of a record the person may change, and answers its ids: `NotFoundError` for one
 * they may not read, `ForbiddenError` for one they may only read. The caller holds no checklist yet.
 */
export async function holdSubject(
  tx: TenantWriteTx,
  person: ChecklistPerson,
  subject: Subject,
): Promise<Subject> {
  const own = storedSubject(subject);
  const deps = { db: inside(tx), actor: person.actor, ...person.access };
  if (!(await holdReadable(tx, deps, own.typeId, own.id))) throw new NotFoundError();
  if (!(await mayChange(person, deps.db, own))) throw new ForbiddenError();
  return own;
}

/** A checklist whose row is held, and the record that gave the right, whose row is held too. */
export interface HeldChecklist extends ChecklistRow {
  through: Subject;
}

/**
 * Asks for the right on the checklist in the transaction of a change and holds the two rows it
 * hangs on: first the record that gives the right (of several the first by type and id), then the
 * checklist. What was read before the locks is asked again after them. The caller writes
 * only what this answer allows; whether the checklist is locked or complete is the caller's to ask.
 */
export async function holdChecklist(
  tx: TenantWriteTx,
  person: ChecklistPerson,
  checklistId: string,
  right: 'read' | 'change' | 'fill',
): Promise<HeldChecklist> {
  const id = storedId(checklistId);
  const seen = id === null ? null : await checklistRow(tx, id);
  if (id === null || seen === null) throw new NotFoundError();
  const db = inside(tx);
  const ctx: HolderContext = { db, actor: person.actor };
  const deps = { ...ctx, ...person.access };
  const store = createRecordStore(deps);
  const all = (await subjectsOf(tx, [id])).get(id) ?? [];
  const readable = await readableAmong(store, all);
  const subjects = all.filter((subject) => readable.has(keyOf(subject)));
  if (subjects.length === 0) throw new NotFoundError();

  // The place of the last record held: none before it is taken any more.
  let from = 0;
  const holdFirst = async (gives: (s: Subject) => Promise<boolean>): Promise<Subject | null> => {
    for (let at = from; at < subjects.length; at += 1) {
      const subject = subjects[at] as Subject;
      if (!(await gives(subject))) continue;
      from = at;
      // The hold may have waited for a write of the record: the right is judged by what it left.
      const held = await holdReadable(tx, deps, subject.typeId, subject.id);
      if (held && (await gives(subject))) return subject;
    }
    return null;
  };
  const anyRecord = async () => true;

  let through = await holdFirst(right === 'read' ? anyRecord : (s) => mayChange(person, db, s));
  const only = through === null && right === 'fill' && (await mayFillOnly(ctx, seen));
  if (only) through = await holdFirst(anyRecord);
  if (through === null) {
    // The last record they could read may have gone while the locks were taken.
    if ((await readableAmong(store, subjects)).size === 0) throw new NotFoundError();
    throw new ForbiddenError();
  }

  const checklist = await checklistRow(tx, id, true);
  if (checklist === null) throw new NotFoundError();
  const still = (await subjectsOf(tx, [id])).get(id) ?? [];
  const same = keyOf(through);
  if (!still.some((subject) => keyOf(subject) === same)) throw new NotFoundError();
  if (only && !(await mayFillOnly(ctx, checklist))) throw new ForbiddenError();
  return { ...checklist, through };
}
