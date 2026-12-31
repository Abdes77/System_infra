// The templates of checklists (docs/design/part-50.md 4, 5.1 and 6.1; autobuild/SPEC.md Q50.103):
// the only code beside `origins.ts` that writes `tenant.checklist_templates` and
// `tenant.checklist_template_versions`.
//
// - A template has at most one draft, its one version without `published_at`. Publishing gives the
//   document a number, its SHA-256, who and when; from then on the database lets nobody change it.
//   The same document never gets a second version: the one that is there becomes the live one.
// - A key that was published keeps its meaning for good: publishing asks `sameKeys` against every
//   published version (`keys_changed`, the item named in the message).
// - Two changes of one template follow each other under the lock on its row, and the one with the
//   older version is `ChecklistConflictError`. Order of locks: the command, the limit of the
//   workspace, the row of the template. No record row is locked here.
// - The name and where a template is offered stand on its row, so they hold at once; only the
//   document waits for `publishTemplate`.
// - Audit rows, events and errors hold ids, keys, numbers and codes, never a text of the document.
import { createHash } from 'node:crypto';
import { CHECKLIST_TEMPLATES_LIMIT, checklistTemplatesLimitOf } from '@erp/config';
import {
  type Actor,
  type Change,
  claimCommand,
  commitChange,
  completeCommand,
  type TenantDb,
  type TenantReadTx,
  type TenantWriteTx,
  ValidationError,
  type ValidationIssue,
} from '@erp/db';
import { newId } from '@erp/db/id';
import {
  type ChecklistDoc,
  ChecklistDocError,
  checklistSha256Input,
  type LocalizedText,
  parseChecklistDoc,
  sameKeys,
} from '@erp/preparation';
import { NotFoundError, type SchemaView } from '@erp/records';
import { jsonbHolds } from '../share/screen-types.ts';

/** The one topic of a change of a template; its payload is `{ id, version }`. */
export const CHECKLIST_TEMPLATE_CHANGED = 'checklist.template.changed';
/** The object kind of the audit rows about a template. */
export const TEMPLATE_KIND = 'checklist_template';

/** Somebody changed the template, the checklist or its answer meanwhile; `version` is that of now. */
export class ChecklistConflictError extends Error {
  readonly reason = 'version';
  constructor(readonly version: number) {
    super('checklist conflict: version');
    this.name = 'ChecklistConflictError';
  }
}

/** Who changes templates, and with what; the caller has checked the grant `customize`. */
export interface TemplateAdmin {
  db: TenantDb;
  actor: Actor;
  schema: Pick<SchemaView, 'types'>;
  /** The limits of the plan and its overrides (`TenantContext.limits`). */
  limits: Readonly<Record<string, number>>;
}

const refuse = (path: string, code: string, message?: string): ValidationError =>
  new ValidationError([{ path, code, ...(message === undefined ? {} : { message }) }]);

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** The id as it is stored; `NotFoundError` for anything that is no UUID. */
export function templateIdOf(id: string): string {
  if (!UUID.test(id)) throw new NotFoundError();
  return id.toLowerCase();
}

// ---------- the input ----------

// As `localizedTextSchema` of @erp/config and the labels of a document: `en` is always there.
const LANGUAGE = /^[a-z]{2,3}(-[A-Za-z0-9]{2,8})*$/;
const NAME_MAX = 200;
/**
 * Bytes of a name in all its languages as JSON. The column takes 64 kB of its text as `jsonb`, which
 * has two spaces more for each language: with this limit it never refuses one.
 */
export const NAME_BYTES = 32 * 1024;

/** The name of a template, or `invalid_name`, or `too_large`. */
export function checkedName(name: LocalizedText): LocalizedText {
  const entries = Object.entries(name);
  const fine =
    Object.hasOwn(name, 'en') &&
    entries.every(
      ([lang, text]) =>
        LANGUAGE.test(lang) &&
        text.trim() !== '' &&
        [...text].length <= NAME_MAX &&
        jsonbHolds(text),
    );
  if (!fine) throw refuse('name', 'invalid_name');
  if (Buffer.byteLength(JSON.stringify(name)) > NAME_BYTES) throw refuse('name', 'too_large');
  return name;
}

/** The document, or every fault of it with its place below `doc`. */
export function checkedDoc(input: unknown): ChecklistDoc {
  let doc: ChecklistDoc;
  try {
    doc = parseChecklistDoc(input);
  } catch (error) {
    if (!(error instanceof ChecklistDocError)) throw error;
    throw new ValidationError(
      error.issues.map(({ path, code }) => ({ path: path === '' ? 'doc' : `doc.${path}`, code })),
    );
  }
  if (!jsonbHolds(doc)) throw refuse('doc', 'characters');
  return doc;
}

export const sha256Of = (doc: ChecklistDoc): string =>
  createHash('sha256').update(checklistSha256Input(doc), 'utf8').digest('hex');

function checkedClassKeys(keys: readonly string[]): string[] {
  if (!keys.every((key) => key.trim() !== '' && jsonbHolds(key))) {
    throw refuse('classKeys', 'invalid_class');
  }
  return [...new Set(keys)];
}

function checkedTypeIds(ids: readonly string[]): string[] {
  if (!ids.every((id) => UUID.test(id))) throw refuse('typeIds', 'unknown_type');
  return [...new Set(ids.map((id) => id.toLowerCase()))];
}

// ---------- the rows ----------

/** A row of `tenant.checklist_templates`. */
export type TemplateRow = {
  id: string;
  name: LocalizedText;
  typeIds: string[];
  classKeys: string[];
  liveVersionId: string | null;
  originKey: string | null;
  /** The document this template last took from its origin. */
  originSha256: string | null;
  /** The company published a version of its own. */
  changed: boolean;
  archived: boolean;
  version: number;
};
type Runner = Pick<TenantReadTx, 'tenantId' | 'query'>;

/** The columns of a `TemplateRow` of `tenant.checklist_templates t`. */
export const TEMPLATE_COLUMNS = `t.id::text as id, t.name, to_jsonb(t.type_ids) as "typeIds",
  to_jsonb(t.class_keys) as "classKeys", t.live_version_id::text as "liveVersionId",
  t.origin_key as "originKey", t.origin_sha256 as "originSha256",
  t.changed_at is not null as changed, t.archived_at is not null as archived, t.version`;

const oneRow = (by: 'id' | 'origin_key', lock: boolean): string =>
  `select ${TEMPLATE_COLUMNS} from tenant.checklist_templates t
    where t.tenant_id = $1::uuid and t.${by} = $2${by === 'id' ? '::uuid' : '::text'}${
      lock ? ' for update' : ''
    }`;

export async function templateRow(
  tx: Runner,
  by: { id: string } | { originKey: string },
  lock = false,
): Promise<TemplateRow | null> {
  const [sql, value] =
    'id' in by ? [oneRow('id', lock), by.id] : [oneRow('origin_key', lock), by.originKey];
  const [row] = await tx.query<TemplateRow>(sql, [tx.tenantId, value]);
  return row ?? null;
}

/** A published version with its document. */
type PublishedVersion = {
  id: string;
  number: number;
  sha256: string;
  doc: ChecklistDoc;
};

export const publishedVersions = (tx: Runner, templateId: string): Promise<PublishedVersion[]> =>
  tx.query<PublishedVersion>(
    `select id::text as id, number, sha256, doc from tenant.checklist_template_versions
      where tenant_id = $1::uuid and template_id = $2::uuid and published_at is not null
      order by number`,
    [tx.tenantId, templateId],
  );

export async function draftOf(tx: Runner, templateId: string): Promise<ChecklistDoc | null> {
  const [row] = await tx.query<{ doc: ChecklistDoc }>(
    `select doc from tenant.checklist_template_versions
      where tenant_id = $1::uuid and template_id = $2::uuid and published_at is null`,
    [tx.tenantId, templateId],
  );
  return row?.doc ?? null;
}

/** Writes the one draft of the template, in the place of the one that is there. */
export async function writeDraft(
  tx: TenantWriteTx,
  templateId: string,
  doc: ChecklistDoc,
): Promise<void> {
  await tx.query(
    `insert into tenant.checklist_template_versions (tenant_id, id, template_id, doc)
     values ($1::uuid, $2::uuid, $3::uuid, $4::jsonb)
     on conflict (tenant_id, template_id) where published_at is null
       do update set doc = excluded.doc`,
    [tx.tenantId, newId(), templateId, JSON.stringify(doc)],
  );
}

const removeDraft = (tx: TenantWriteTx, templateId: string) =>
  tx.query(
    `delete from tenant.checklist_template_versions
      where tenant_id = $1::uuid and template_id = $2::uuid and published_at is null`,
    [tx.tenantId, templateId],
  );

/** What a published key meant and `next` changes, each item or option once, by its key. */
function changedKeys(published: readonly PublishedVersion[], next: ChecklistDoc) {
  const found = new Map<string, ValidationIssue>();
  for (const { doc } of published) {
    for (const { path, code } of sameKeys(doc, next)) {
      if (found.has(path)) continue;
      const [, section, , item, , option] = path.split('.');
      const at = next.sections[Number(section)]?.items[Number(item)];
      const chosen = code === 'option_reused' ? at?.options?.[Number(option)] : undefined;
      const named = [at?.key, chosen?.key].filter((key) => key !== undefined).join('.');
      found.set(path, {
        path: `doc.${path}`,
        code: 'keys_changed',
        message: `${code}: ${named}`,
      });
    }
  }
  return [...found.values()];
}

/**
 * Makes `doc` a published version of the template, whose row the caller holds, and answers it: the
 * one with the same document when there is one, else a new one with the next number. Refused with
 * `keys_changed` before anything is written. `by`: null for one that code of a module writes.
 */
export async function publishDoc(
  tx: TenantWriteTx,
  templateId: string,
  doc: ChecklistDoc,
  by: string | null,
): Promise<{ id: string; number: number; sha256: string; written: boolean }> {
  const published = await publishedVersions(tx, templateId);
  const sha256 = sha256Of(doc);
  const same = published.find((version) => version.sha256 === sha256);
  if (same) return { id: same.id, number: same.number, sha256, written: false };
  const issues = changedKeys(published, doc);
  if (issues.length > 0) throw new ValidationError(issues);
  const id = newId();
  const number = (published.at(-1)?.number ?? 0) + 1;
  await tx.query(
    `insert into tenant.checklist_template_versions
       (tenant_id, id, template_id, number, doc, sha256, published_at, published_by)
     values ($1::uuid, $2::uuid, $3::uuid, $4::int, $5::jsonb, $6, now(), $7::uuid)`,
    [tx.tenantId, id, templateId, number, JSON.stringify(doc), sha256, by],
  );
  return { id, number, sha256, written: true };
}

// ---------- where a template is offered ----------

/**
 * Whether a new checklist on a record of `typeId` may be started from the template: an archived one
 * nowhere; without record types everywhere; with classes only on a record of one of them.
 * `classKey` is what `subjectClassOf` says of the record; null where nobody knows its class.
 */
export function offeredFor(
  template: Pick<TemplateRow, 'typeIds' | 'classKeys' | 'archived'>,
  typeId: string,
  classKey: string | null,
): boolean {
  if (template.archived) return false;
  if (template.typeIds.length > 0 && !template.typeIds.includes(typeId.toLowerCase())) return false;
  return (
    template.classKeys.length === 0 || (classKey !== null && template.classKeys.includes(classKey))
  );
}

// ---------- the limit ----------

/**
 * One after the other until the transaction ends, so two new templates cannot both be the last one
 * that is allowed. Taken before the row of a template, never after it.
 */
export const lockTemplateLimit = (tx: TenantWriteTx) =>
  tx.query('select pg_advisory_xact_lock(hashtextextended($1::text, 0))', [
    `checklists.templates:${tx.tenantId}`,
  ]);

/** Refuses one more template that is not archived at the workspace's limit. */
export async function roomForOne(
  tx: TenantWriteTx,
  limits: TemplateAdmin['limits'],
): Promise<void> {
  const limit = checklistTemplatesLimitOf(limits);
  const [count] = await tx.query<{ n: number }>(
    `select count(*)::int as n from tenant.checklist_templates
      where tenant_id = $1::uuid and archived_at is null`,
    [tx.tenantId],
  );
  if (Number(count?.n ?? 0) >= limit) {
    throw refuse(
      'templates',
      'too_large',
      `at most ${limit} templates (${CHECKLIST_TEMPLATES_LIMIT.key})`,
    );
  }
}

// ---------- one change of a template ----------

/** Ends a change that has nothing to write: the transaction rolls back and the state is answered. */
export class NothingToWrite extends Error {
  constructor(readonly templateId: string) {
    super('checklist template: nothing to write');
    this.name = 'NothingToWrite';
  }
}

interface Written {
  id: string;
  version: number;
  /** Ids, keys and numbers for the audit row. */
  detail: Record<string, string | number | boolean | null>;
}

/**
 * Runs one change of a template under its command and answers the template's id. A command seen
 * before, and `NothingToWrite` thrown in `apply`, write nothing: whoever asks reads the present
 * state of the template.
 */
export async function changeTemplate(
  c: Pick<TemplateAdmin, 'db' | 'actor'>,
  i: {
    action: string;
    commandId: string;
    /** The object of the command and of the audit row. */
    object: { kind: string; id: string };
    apply(tx: TenantWriteTx): Promise<Written>;
  },
): Promise<string> {
  const { actor } = c;
  const { action, object, commandId } = i;
  const change: Change<Written> = {
    actor,
    action,
    object,
    authorize: async () => {},
    validate: async (tx) => {
      const claim = await claimCommand(tx, { commandId, actor, action, object });
      if (!claim.replay) return;
      const id = (claim.result as { id?: unknown } | null)?.id;
      if (typeof id !== 'string') throw refuse('commandId', 'key_reused');
      throw new NothingToWrite(id);
    },
    apply: async (tx) => {
      const written = await i.apply(tx);
      const { id, version } = written;
      // A template has no record type: its own id stands for the `typeId` the log asks for.
      await completeCommand(tx, commandId, { typeId: id, id, version });
      return written;
    },
    audit: ({ id, version, detail }) => ({ templateId: id, version, ...detail }),
    events: ({ id, version }) => [{ topic: CHECKLIST_TEMPLATE_CHANGED, payload: { id, version } }],
  };
  try {
    return (await commitChange(c.db, change)).id;
  } catch (error) {
    if (error instanceof NothingToWrite) return error.templateId;
    throw error;
  }
}

/** The row under its lock, at the version the caller saw. */
async function lockedRow(tx: TenantWriteTx, id: string, expected: number): Promise<TemplateRow> {
  const row = await templateRow(tx, { id }, true);
  if (row === null) throw new NotFoundError();
  if (row.version !== expected) throw new ChecklistConflictError(row.version);
  return row;
}

const templateObject = (id: string) => ({ kind: TEMPLATE_KIND, id });

export interface SaveTemplateInput {
  commandId: string;
  id: string;
  /** Null: a new template with this `id`. */
  expectedVersion: number | null;
  name: LocalizedText;
  typeIds: readonly string[];
  classKeys: readonly string[];
  doc: unknown;
}

/**
 * Writes the draft, and the name and where the template is offered. A document equal to the live
 * version is no draft: the one that was there goes.
 */
export async function saveTemplate(c: TemplateAdmin, i: SaveTemplateInput): Promise<string> {
  const id = templateIdOf(i.id);
  const name = checkedName(i.name);
  const typeIds = checkedTypeIds(i.typeIds);
  const classKeys = checkedClassKeys(i.classKeys);
  const doc = checkedDoc(i.doc);
  const { expectedVersion } = i;
  /** A type that is gone may stay on the template that names it; a new one must be there. */
  const checkTypes = (stored: readonly string[]): void => {
    const known = new Set([...stored, ...c.schema.types.map((type) => type.id)]);
    if (!typeIds.every((typeId) => known.has(typeId))) throw refuse('typeIds', 'unknown_type');
  };
  return changeTemplate(c, {
    action: 'checklist.template.save',
    commandId: i.commandId,
    object: templateObject(id),
    apply: async (tx) => {
      const params = [tx.tenantId, id, JSON.stringify(name), typeIds, classKeys];
      if (expectedVersion === null) {
        await lockTemplateLimit(tx);
        const there = await templateRow(tx, { id });
        if (there !== null) throw new ChecklistConflictError(there.version);
        checkTypes([]);
        await roomForOne(tx, c.limits);
        await tx.query(
          `insert into tenant.checklist_templates
             (tenant_id, id, name, type_ids, class_keys, version)
           values ($1::uuid, $2::uuid, $3::jsonb, $4::uuid[], $5::text[], 1)`,
          params,
        );
        await writeDraft(tx, id, doc);
        return { id, version: 1, detail: { created: true, draft: true } };
      }
      const row = await lockedRow(tx, id, expectedVersion);
      if (row.archived) throw refuse('id', 'archived');
      checkTypes(row.typeIds);
      const [live] = await tx.query<{ sha256: string }>(
        `select sha256 from tenant.checklist_template_versions
          where tenant_id = $1::uuid and id = $2::uuid`,
        [tx.tenantId, row.liveVersionId],
      );
      const draft = live?.sha256 !== sha256Of(doc);
      if (draft) await writeDraft(tx, id, doc);
      else await removeDraft(tx, id);
      const version = row.version + 1;
      await tx.query(
        `update tenant.checklist_templates
            set name = $3::jsonb, type_ids = $4::uuid[], class_keys = $5::text[], version = $6::int
          where tenant_id = $1::uuid and id = $2::uuid`,
        [...params, version],
      );
      return { id, version, detail: { created: false, draft } };
    },
  });
}

export interface TemplateChangeInput {
  commandId: string;
  id: string;
  expectedVersion: number;
}

/**
 * Makes the draft the live version. Without a draft the version that is live is the answer. A
 * template of an origin counts as changed from the first document on that is not the one its origin
 * gave last, and stays so (migration 5000): from then on only a person takes the origin's document.
 */
export async function publishTemplate(c: TemplateAdmin, i: TemplateChangeInput): Promise<string> {
  const id = templateIdOf(i.id);
  return changeTemplate(c, {
    action: 'checklist.template.publish',
    commandId: i.commandId,
    object: templateObject(id),
    apply: async (tx) => {
      const row = await lockedRow(tx, id, i.expectedVersion);
      if (row.archived) throw refuse('id', 'archived');
      const draft = await draftOf(tx, id);
      if (draft === null) {
        if (row.liveVersionId !== null) throw new NothingToWrite(id);
        throw refuse('id', 'nothing_to_publish');
      }
      const live = await publishDoc(tx, id, draft, c.actor.userId);
      await removeDraft(tx, id);
      const version = row.version + 1;
      const own = row.originKey !== null && live.sha256 !== row.originSha256;
      await tx.query(
        `update tenant.checklist_templates
            set live_version_id = $3::uuid, version = $4::int,
                changed_at = coalesce(changed_at, case when $5::boolean then now() end)
          where tenant_id = $1::uuid and id = $2::uuid`,
        [tx.tenantId, id, live.id, version, own],
      );
      return {
        id,
        version,
        detail: { versionId: live.id, number: live.number, written: live.written },
      };
    },
  });
}

/** Hides the template from starting, or brings it back. Its versions and checklists stay. */
export async function archiveTemplate(
  c: TemplateAdmin,
  i: TemplateChangeInput & { archived: boolean },
): Promise<string> {
  const id = templateIdOf(i.id);
  const { archived } = i;
  return changeTemplate(c, {
    action: 'checklist.template.archive',
    commandId: i.commandId,
    object: templateObject(id),
    apply: async (tx) => {
      if (!archived) await lockTemplateLimit(tx);
      const row = await lockedRow(tx, id, i.expectedVersion);
      if (row.archived === archived) throw new NothingToWrite(id);
      if (!archived) await roomForOne(tx, c.limits);
      const version = row.version + 1;
      await tx.query(
        `update tenant.checklist_templates
            set archived_at = case when $3::boolean then now() end, version = $4::int
          where tenant_id = $1::uuid and id = $2::uuid`,
        [tx.tenantId, id, archived, version],
      );
      return { id, version, detail: { archived } };
    },
  });
}
