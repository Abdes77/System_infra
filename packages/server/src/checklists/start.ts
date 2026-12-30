// Starting a checklist on a record (docs/design/part-50.md 5.1; autobuild/SPEC.md Q50.104).
//
// - Whoever may change the record may start one. The template must be offered for the record's type
//   and class; an exact published version may always be started, also an older one and one of a
//   template archived since, because a device or a module had it already.
// - The checklist keeps the version it was started from, whatever the template becomes. Its title is
//   the template's name at that moment.
// - The id is made by the caller. The same id again with the same record and template starts nothing
//   and answers `repeated`, whatever became of the template; with another record or template it is
//   `NotFoundError`, which tells nothing of the checklist that has the id.
//
// Order of locks: the command, the record, the template (an origin nobody used yet is written now),
// the checklist. Audit rows and events hold ids only.
import {
  type Change,
  claimCommand,
  commitChange,
  completeCommand,
  ForbiddenError,
  type Json,
  type TenantWriteTx,
  ValidationError,
  writeAuditEntry,
  writeEvent,
} from '@erp/db';
import { newId } from '@erp/db/id';
import type { LocalizedText } from '@erp/preparation';
import { createRecordStore, NotFoundError } from '@erp/records';
import { jsonbHolds } from '../share/screen-types.ts';
import {
  type ChecklistCaller,
  type ChecklistPerson,
  holdSubject,
  inside,
  mayChangeSubject,
  readableSubject,
  type Subject,
  storedId,
} from './access.ts';
import {
  type ChecklistChange,
  type StartableTemplate,
  subjectClassOf,
  type TemplateRef,
  templateOf,
} from './origins.ts';
import { offeredFor } from './templates.ts';

/** The object kind of the audit rows about a checklist. */
export const CHECKLIST_KIND = 'checklist';
/** The topic of a start; its payload is `{ id }`. */
export const CHECKLIST_STARTED = 'checklist.started';
const START = 'checklist.start';
const TITLE_MAX = 200;

/** A change of a module and the person in whose name it runs: their rights are asked. */
export type ChecklistWriter = ChecklistChange & ChecklistPerson;

export type StartInput = TemplateRef & {
  /** Made by the caller with `newId()`; absent: made here, and then nothing can be repeated. */
  id?: string;
  subject: Subject;
  /** Who fills it in with the right to read the record alone; a member the caller has checked. */
  fillerId?: string;
  /** Instead of the template's name; 1 to 200 characters. */
  title?: string;
};

const refuse = (path: string, code: string): ValidationError =>
  new ValidationError([{ path, code }]);

/** The id of a caller as it is stored; anything that is no UUID is a fault of the input. */
function givenId(id: string, path: string): string {
  const stored = storedId(id);
  if (stored === null) throw refuse(path, 'invalid_format');
  return stored;
}

/**
 * The template's name in the company's language. No setting names that language: `en` stands in
 * every name and holds what the company itself wrote.
 */
const titleFrom = (name: LocalizedText): string => name.en ?? Object.values(name)[0] ?? '';

function titleOf(given: string | undefined, name: LocalizedText): string {
  const title = given ?? titleFrom(name);
  if (title.trim() === '' || [...title].length > TITLE_MAX || !jsonbHolds(title)) {
    throw refuse('title', 'invalid_title');
  }
  return title;
}

/** Whether the checklist that has the id was started like this; null when none has it. */
async function startedAs(
  tx: TenantWriteTx,
  id: string,
  ref: TemplateRef,
  subject: Subject,
): Promise<boolean | null> {
  const [row] = await tx.query<{
    templateId: string;
    versionId: string;
    originKey: string | null;
    there: boolean;
  }>(
    `select v.template_id::text as "templateId", v.id::text as "versionId",
            t.origin_key as "originKey",
            exists (select 1 from tenant.checklist_subjects s
                     where s.tenant_id = c.tenant_id and s.checklist_id = c.id
                       and s.type_id = $3::uuid and s.record_id = $4::uuid) as there
       from tenant.checklists c
       join tenant.checklist_template_versions v
         on v.tenant_id = c.tenant_id and v.id = c.template_version_id
       join tenant.checklist_templates t on t.tenant_id = v.tenant_id and t.id = v.template_id
      where c.tenant_id = $1::uuid and c.id = $2::uuid`,
    [tx.tenantId, id, subject.typeId, subject.id],
  );
  if (row === undefined) return null;
  if (!row.there) return false;
  if ('versionId' in ref) return row.versionId === storedId(ref.versionId);
  if ('templateId' in ref) return row.templateId === storedId(ref.templateId);
  return row.originKey === ref.originKey;
}

/** The template of the reference, when it may be started on this record. */
async function startable(
  c: ChecklistWriter,
  ref: TemplateRef,
  subject: Subject,
): Promise<StartableTemplate> {
  const template = await templateOf({ tx: c.tx, actor: c.actor }, ref);
  if (template === null) throw new NotFoundError();
  if ('versionId' in ref) return template;
  // The class is read with the person's rights, in this transaction: the record is held.
  const classKey =
    template.classKeys.length === 0
      ? null
      : await subjectClassOf(
          {
            store: createRecordStore({ db: inside(c.tx), actor: c.actor, ...c.access }),
            schema: c.access.schema,
          },
          subject,
        );
  if (!offeredFor(template, subject.typeId, classKey)) throw refuse('template', 'not_offered');
  return template;
}

interface Started {
  id: string;
  repeated: boolean;
  /** Ids for the audit row; empty when nothing was started. */
  detail: { [key: string]: Json };
}

/** The start itself, in the caller's change, without its audit row and event. */
async function startIn(
  c: ChecklistWriter,
  i: StartInput,
  { carriedOut = false }: { carriedOut?: boolean } = {},
): Promise<Started> {
  const { tx, actor } = c;
  const subject = await holdSubject(tx, c, i.subject);
  const id = i.id === undefined ? newId() : givenId(i.id, 'id');
  const repeated = (same: boolean): Started => {
    if (!same) throw new NotFoundError();
    return { id, repeated: true, detail: {} };
  };
  const seen = await startedAs(tx, id, i, subject);
  if (seen !== null) return repeated(seen);
  // The command started it, and it was removed since: it is not started a second time.
  if (carriedOut) throw new NotFoundError();

  const template = await startable(c, i, subject);
  const { templateId, versionId } = template;
  const made = await tx.query(
    `insert into tenant.checklists
       (tenant_id, id, template_version_id, title, filler_id, created_by)
     values ($1::uuid, $2::uuid, $3::uuid, $4, $5::uuid, $6::uuid)
     on conflict (tenant_id, id) do nothing
     returning 1 as made`,
    [
      tx.tenantId,
      id,
      versionId,
      titleOf(i.title, template.name),
      i.fillerId === undefined ? null : givenId(i.fillerId, 'fillerId'),
      actor.userId,
    ],
  );
  if (made.length === 0) {
    // Another start with this id was under way, and committed while the insert waited for it.
    const other = await startedAs(tx, id, i, subject);
    if (other === null) throw new Error('checklist: the id is taken by a row that is not there');
    return repeated(other);
  }
  await tx.query(
    `insert into tenant.checklist_subjects
       (tenant_id, type_id, record_id, checklist_id, attached_by)
     values ($1::uuid, $2::uuid, $3::uuid, $4::uuid, $5::uuid)`,
    [tx.tenantId, subject.typeId, subject.id, id, actor.userId],
  );
  const detail = { checklistId: id, templateId, versionId, typeId: subject.typeId };
  return { id, repeated: false, detail: { ...detail, recordId: subject.id } };
}

/**
 * Starts a checklist inside the change of a module, with the rights of the person it runs for. The
 * module holds no checklist yet, and the rows of records it holds come by type and id.
 */
export async function startChecklist(
  c: ChecklistWriter,
  i: StartInput,
): Promise<{ id: string; repeated: boolean }> {
  const { id, repeated, detail } = await startIn(c, i);
  if (!repeated) {
    const object = { kind: CHECKLIST_KIND, id };
    await writeAuditEntry(c.tx, { actor: c.actor, action: START, object, detail });
    await writeEvent(c.tx, { topic: CHECKLIST_STARTED, payload: { id } });
  }
  return { id, repeated };
}

/** Ends a change that has nothing to write: the transaction rolls back. */
class NothingStarted extends Error {
  constructor() {
    super('the checklist was started before');
    this.name = 'NothingStarted';
  }
}

/** `checklists.start`: one start in a change of its own, once per command and once per id. */
export async function startOnRecord(
  c: ChecklistCaller,
  i: { commandId: string; id: string; template: TemplateRef; subject: Subject },
): Promise<{ id: string; repeated: boolean }> {
  const subject = await readableSubject(c, i.subject);
  if (!(await mayChangeSubject(c, subject))) throw new ForbiddenError();
  const { actor, access } = c;
  const id = givenId(i.id, 'id');
  const object = { kind: CHECKLIST_KIND, id };
  let carriedOut = false;
  const change: Change<Started> = {
    actor,
    action: START,
    object,
    authorize: async () => {},
    validate: async (tx) => {
      const claim = await claimCommand(tx, {
        commandId: i.commandId,
        actor,
        action: START,
        object,
      });
      carriedOut = claim.replay;
    },
    apply: async (tx) => {
      const input: StartInput = { ...i.template, id, subject };
      const started = await startIn({ tx, actor, access }, input, { carriedOut });
      if (started.repeated) throw new NothingStarted();
      await completeCommand(tx, i.commandId, { typeId: subject.typeId, id, version: 1 });
      return started;
    },
    audit: ({ detail }) => detail,
    events: () => [{ topic: CHECKLIST_STARTED, payload: { id } }],
  };
  try {
    await commitChange(c.db, change);
    return { id, repeated: false };
  } catch (error) {
    if (error instanceof NothingStarted) return { id, repeated: true };
    throw error;
  }
}
