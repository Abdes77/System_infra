// Templates that come from somewhere else than the company (docs/design/part-50.md 5.1, "A module
// with points of its own", and 10, "Read, not copied"; autobuild/SPEC.md Q50.103).
//
// - A source (`registerChecklistSource`) says which templates there are for a workspace: ours of no
//   trade (`neutral.`, registered here), later those of its packs. They are shown and can be
//   started without a row. The first use or the first change writes the row, once per tenant and
//   `origin_key`: of several at once the unique index lets one write, and the others wait for it.
// - The code of a module writes templates of its own through the handle `registerChecklistModule`
//   gives it. The handle holds the module's name, so no call can name another module's key.
// - A template the company has not changed takes a newer document of its origin when it is next used;
//   one it has changed, or archived, is left alone, and the settings say that there is a newer one.
//
// Order of locks: these functions lock rows of templates only, and run inside the change of their
// caller, who has locked its records before. Whoever ensures several templates in one change takes
// them in the order of their keys.
import {
  type Actor,
  type Json,
  type TenantDb,
  type TenantWriteTx,
  ValidationError,
  writeAuditEntry,
  writeEvent,
} from '@erp/db';
import { newId } from '@erp/db/id';
import { type ChecklistDoc, type LocalizedText, NEUTRAL_CHECKLISTS } from '@erp/preparation';
import { NotFoundError, type RecordStore, type SchemaView } from '@erp/records';
import { jsonbHolds } from '../share/screen-types.ts';
import {
  CHECKLIST_TEMPLATE_CHANGED,
  ChecklistConflictError,
  changeTemplate,
  checkedDoc,
  checkedName,
  draftOf,
  lockTemplateLimit,
  publishDoc,
  roomForOne,
  sha256Of,
  TEMPLATE_COLUMNS,
  TEMPLATE_KIND,
  type TemplateAdmin,
  type TemplateRow,
  templateIdOf,
  templateRow,
  writeDraft,
} from './templates.ts';

// ---------- the sources ----------

export interface OriginTemplate {
  /** `<key of the source>.<name>`: at most 200 characters, for good. */
  key: string;
  name: LocalizedText;
  doc: ChecklistDoc;
  /** Where it is offered when it is first written; absent: everywhere. */
  typeIds?: readonly string[];
  classKeys?: readonly string[];
}
/** What a source may read: the workspace, inside the caller's transaction when there is one. */
export interface ChecklistSourceContext {
  db: TenantDb;
}
export interface ChecklistSource {
  list(ctx: ChecklistSourceContext): readonly OriginTemplate[] | Promise<readonly OriginTemplate[]>;
}

/** The first part of a key: of a source or a module. */
const OWN_NAME = /^[a-z][a-z0-9_]{0,39}$/;
const KEY_MAX = 200;
/** The sources of ours; no module has one of these names. */
const SHARED_NAMES: readonly string[] = ['neutral', 'pack'];

const sources = new Map<string, ChecklistSource>();
const modules = new Set<string>();

/**
 * Adds a source of templates, whose keys all begin with `<key>.`. Answers what removes it again. A
 * key twice is an error of the code.
 */
export function registerChecklistSource(key: string, source: ChecklistSource): () => void {
  if (!OWN_NAME.test(key)) throw new TypeError(`registerChecklistSource: "${key}" is no key`);
  if (sources.has(key)) throw new Error(`registerChecklistSource: "${key}" is there already`);
  sources.set(key, source);
  return () => {
    if (sources.get(key) === source) sources.delete(key);
  };
}

/** An origin whose document was judged, with its SHA-256. */
interface CheckedOrigin extends OriginTemplate {
  sha256: string;
}
/** By document: a source that answers the same object again is judged once. */
const judged = new WeakMap<ChecklistDoc, { doc: ChecklistDoc; sha256: string }>();

function checkedOrigin(origin: OriginTemplate): CheckedOrigin {
  try {
    let known = judged.get(origin.doc);
    if (known === undefined) {
      const doc = checkedDoc(origin.doc);
      known = { doc, sha256: sha256Of(doc) };
      judged.set(origin.doc, known);
    }
    return { ...origin, ...known, name: checkedName(origin.name) };
  } catch (error) {
    // A fault of the source, never of the input of whoever asks.
    if (!(error instanceof ValidationError)) throw error;
    const codes = error.issues.map(({ path, code }) => `${path} ${code}`).join(', ');
    throw new Error(`checklist source: "${origin.key}" is no template (${codes})`);
  }
}

/** The templates of every source for this workspace, in the order the sources were registered. */
async function originsOf(ctx: ChecklistSourceContext): Promise<Map<string, CheckedOrigin>> {
  const found = new Map<string, CheckedOrigin>();
  for (const [name, source] of sources) {
    for (const origin of await source.list(ctx)) {
      if (!isKeyOf(name, origin.key) || found.has(origin.key)) {
        throw new Error(`checklist source "${name}": the key "${origin.key}" is not its own`);
      }
      found.set(origin.key, checkedOrigin(origin));
    }
  }
  return found;
}

const isKeyOf = (name: string, key: string): boolean =>
  key.startsWith(`${name}.`) &&
  key.length > name.length + 1 &&
  [...key].length <= KEY_MAX &&
  jsonbHolds(key);

// ---------- writing a template of an origin ----------

/** The change of the caller: its transaction and who acts. */
export interface ChecklistChange {
  tx: TenantWriteTx;
  actor: Actor;
}

/** Nothing of the origin is to be written: the same document, or the company decided otherwise. */
const settled = (row: TemplateRow, sha256: string): boolean =>
  row.originSha256 === sha256 || row.changed || row.archived;

async function noteOrigin(
  { tx, actor }: ChecklistChange,
  id: string,
  version: number,
  detail: { [key: string]: Json },
): Promise<void> {
  await writeAuditEntry(tx, {
    actor,
    action: 'checklist.template.origin',
    object: { kind: TEMPLATE_KIND, id },
    detail: { templateId: id, version, ...detail },
  });
  await writeEvent(tx, { topic: CHECKLIST_TEMPLATE_CHANGED, payload: { id, version } });
}

/**
 * Makes sure the template of the origin is there with the origin's document, and answers its row.
 * A row that is `settled` is read without a lock and nothing is written.
 */
async function writeOrigin(c: ChecklistChange, origin: CheckedOrigin): Promise<TemplateRow> {
  const { tx } = c;
  const { key, sha256, doc } = origin;
  const by = { originKey: key };
  const seen = await templateRow(tx, by);
  if (seen !== null && settled(seen, sha256)) return seen;
  if (seen === null) {
    const id = newId();
    // Of several at once one gets the row; the others wait here for its end and get none.
    const made = await tx.query(
      `insert into tenant.checklist_templates
         (tenant_id, id, name, type_ids, class_keys, origin_key, origin_sha256, version)
       values ($1::uuid, $2::uuid, $3::jsonb, $4::uuid[], $5::text[], $6, $7, 1)
       on conflict (tenant_id, origin_key) where origin_key is not null do nothing
       returning 1 as made`,
      [
        tx.tenantId,
        id,
        JSON.stringify(origin.name),
        [...(origin.typeIds ?? [])],
        [...(origin.classKeys ?? [])],
        key,
        sha256,
      ],
    );
    if (made.length > 0) return goLive(c, id, 1, origin);
  }
  const row = await templateRow(tx, by, true);
  if (row === null) throw new Error('checklist origin: the template that was there is gone');
  if (settled(row, sha256)) return row;
  // `publishDoc` refuses changed keys before anything is written.
  return goLive(c, row.id, row.version + 1, { key, sha256, doc });
}

/** The origin's document as the live version of the template, whose row the caller holds. */
async function goLive(
  c: ChecklistChange,
  id: string,
  version: number,
  { key, sha256, doc }: Pick<CheckedOrigin, 'key' | 'sha256' | 'doc'>,
): Promise<TemplateRow> {
  const live = await publishDoc(c.tx, id, doc, null);
  await c.tx.query(
    `update tenant.checklist_templates
        set live_version_id = $3::uuid, origin_sha256 = $4, version = $5::int
      where tenant_id = $1::uuid and id = $2::uuid`,
    [c.tx.tenantId, id, live.id, sha256, version],
  );
  await noteOrigin(c, id, version, { originKey: key, versionId: live.id, number: live.number });
  const row = await templateRow(c.tx, { id });
  if (row === null) throw new Error('checklist origin: the template written now is not there');
  return row;
}

export interface EnsureTemplateInput {
  originKey: string;
  name: LocalizedText;
  doc: ChecklistDoc;
}

async function ensureFor(
  names: readonly string[],
  c: ChecklistChange,
  i: EnsureTemplateInput,
): Promise<{ templateId: string }> {
  if (!names.some((name) => isKeyOf(name, i.originKey))) {
    throw new ValidationError([{ path: 'originKey', code: 'foreign_key' }]);
  }
  // Judged at every call: the caller may have changed the object since.
  const doc = checkedDoc(i.doc);
  const origin = { key: i.originKey, name: checkedName(i.name), doc, sha256: sha256Of(doc) };
  return { templateId: (await writeOrigin(c, origin)).id };
}

/**
 * Makes sure a template with this key and document exists, inside the caller's change: the same
 * document twice is one version, another one is a new version while the company has not changed the
 * template (`keys_changed` when a key would mean something else). The name holds from the first
 * writing on; afterwards it is the company's. This one is for the shared keys `pack.` and
 * `neutral.`; a module calls the function of its own handle.
 */
export const ensureChecklistTemplate = (
  c: ChecklistChange,
  i: EnsureTemplateInput,
): Promise<{ templateId: string }> => ensureFor(SHARED_NAMES, c, i);

export interface ChecklistModule {
  /** `ensureChecklistTemplate` for the keys `<name>.…` too; any other module's: `foreign_key`. */
  ensureChecklistTemplate: typeof ensureChecklistTemplate;
  /** Gives the name back. */
  remove(): void;
}

/** The handle of one module's code, called once when the module is loaded. */
export function registerChecklistModule(name: string): ChecklistModule {
  if (!OWN_NAME.test(name) || SHARED_NAMES.includes(name)) {
    throw new TypeError(`registerChecklistModule: "${name}" is no name of a module`);
  }
  if (modules.has(name)) throw new Error(`registerChecklistModule: "${name}" is there already`);
  modules.add(name);
  const names = [name, ...SHARED_NAMES];
  return {
    ensureChecklistTemplate: (c, i) => {
      if (!modules.has(name)) throw new Error(`the checklist module "${name}" was removed`);
      return ensureFor(names, c, i);
    },
    remove: () => {
      modules.delete(name);
    },
  };
}

// ---------- the template a checklist is started from ----------

/** A template by id (its live version), one published version, or a template of an origin. */
export type TemplateRef = { templateId: string } | { versionId: string } | { originKey: string };

export interface StartableTemplate {
  templateId: string;
  versionId: string;
  doc: ChecklistDoc;
  name: LocalizedText;
  /** For `offeredFor`. */
  typeIds: string[];
  classKeys: string[];
  archived: boolean;
}

/** The handle of a transaction that is open, for what only reads. */
const inside = (tx: TenantWriteTx): TenantDb => ({
  tenantId: tx.tenantId,
  read: (fn) => fn(tx),
});

const isKeysChanged = (error: unknown): boolean =>
  error instanceof ValidationError && error.issues.every((issue) => issue.code === 'keys_changed');

/** `writeOrigin`; a template whose origin gave a key another meaning keeps the version it has. */
async function followOrigin(
  c: ChecklistChange,
  origin: CheckedOrigin,
  row: TemplateRow | null,
): Promise<TemplateRow> {
  try {
    return await writeOrigin(c, origin);
  } catch (error) {
    // Nothing was written then. A pack must not stop the work of who only starts a checklist.
    if (row !== null && isKeysChanged(error)) return row;
    throw error;
  }
}

const VERSION = `select ${TEMPLATE_COLUMNS}, v.id::text as "versionId", v.doc
    from tenant.checklist_template_versions v
    join tenant.checklist_templates t on t.tenant_id = v.tenant_id and t.id = v.template_id
   where v.tenant_id = $1::uuid and v.id = $2::uuid and v.published_at is not null`;

/**
 * The version a checklist is started from, in the caller's change; null for a reference to nothing
 * here, and for a template without a published version. A template of an origin that nobody used yet
 * is written now, and one the company has not changed takes the origin's newer document first. An
 * exact version is answered as it is, also an older one and one of an archived template. Whether the
 * template may be started on a record is `offeredFor`'s to say.
 */
export async function templateOf(
  c: ChecklistChange,
  ref: TemplateRef,
): Promise<StartableTemplate | null> {
  const { tx } = c;
  let versionId: string | null;
  if ('versionId' in ref) {
    versionId = idOrNull(ref.versionId);
  } else {
    let by: { id: string } | { originKey: string };
    if ('templateId' in ref) {
      const id = idOrNull(ref.templateId);
      if (id === null) return null;
      by = { id };
    } else {
      if (!jsonbHolds(ref.originKey)) return null;
      by = { originKey: ref.originKey };
    }
    let row = await templateRow(tx, by);
    const key = row === null ? ('originKey' in by ? by.originKey : null) : row.originKey;
    if (key !== null && !(row?.changed || row?.archived)) {
      const origin = (await originsOf({ db: inside(tx) })).get(key);
      if (origin !== undefined) row = await followOrigin(c, origin, row);
    }
    versionId = row?.liveVersionId ?? null;
  }
  if (versionId === null) return null;
  const [found] = await tx.query<TemplateRow & { versionId: string; doc: ChecklistDoc }>(VERSION, [
    tx.tenantId,
    versionId,
  ]);
  if (found === undefined) return null;
  const { id: templateId, name, doc, typeIds, classKeys, archived } = found;
  return { templateId, versionId: found.versionId, doc, name, typeIds, classKeys, archived };
}

/** The id as stored, or null for a text that is no id: a reference to nothing. */
function idOrNull(id: string): string | null {
  try {
    return templateIdOf(id);
  } catch (error) {
    if (error instanceof NotFoundError) return null;
    throw error;
  }
}

// ---------- the class of a record ----------

export interface SubjectClassContext {
  /** The person's own store: a class that is hidden from them is no class. */
  store: RecordStore;
  schema: SchemaView;
}
/** The class key of a record, or null when the reader does not know this type or finds none. */
export type SubjectClassReader = (
  ctx: SubjectClassContext,
  subject: { typeId: string; id: string },
) => string | null | Promise<string | null>;

const classReaders = new Map<string, SubjectClassReader>();

/** Adds a reader of classes (a module's unit has one). Answers what removes it again. */
export function registerSubjectClass(key: string, reader: SubjectClassReader): () => void {
  if (classReaders.has(key)) throw new Error(`registerSubjectClass: "${key}" is there already`);
  classReaders.set(key, reader);
  return () => {
    if (classReaders.get(key) === reader) classReaders.delete(key);
  };
}

/** The class the first reader that knows the record names; null without one. */
export async function subjectClassOf(
  ctx: SubjectClassContext,
  subject: { typeId: string; id: string },
): Promise<string | null> {
  for (const reader of classReaders.values()) {
    const key = await reader(ctx, subject);
    if (key !== null) return key;
  }
  return null;
}

// ---------- what the settings show ----------

/** A template without its document (`checklistTemplateSchema` of the contract). */
export interface TemplateHead {
  id: string | null;
  originKey: string | null;
  name: LocalizedText;
  typeIds: string[];
  classKeys: string[];
  from: 'own' | 'origin';
  changed: boolean;
  newerOrigin: boolean;
  version: number | null;
  live: { id: string; number: number } | null;
  draft: boolean;
  archived: boolean;
}

type ListedRow = TemplateRow & { liveNumber: number | null; draft: boolean };
const listed = (where: string): string => `select ${TEMPLATE_COLUMNS}, v.number as "liveNumber",
    exists (select 1 from tenant.checklist_template_versions d
             where d.tenant_id = t.tenant_id and d.template_id = t.id and d.published_at is null)
      as draft
  from tenant.checklist_templates t
  left join tenant.checklist_template_versions v
    on v.tenant_id = t.tenant_id and v.id = t.live_version_id
 where t.tenant_id = $1::uuid ${where}
 order by t.id`;

function headOf(row: ListedRow, origins: ReadonlyMap<string, CheckedOrigin>): TemplateHead {
  const origin = row.originKey === null ? undefined : origins.get(row.originKey);
  const { id, originKey, name, typeIds, classKeys, version, liveVersionId, liveNumber } = row;
  return {
    ...{ id, originKey, name, typeIds, classKeys, version },
    from: originKey === null ? 'own' : 'origin',
    changed: originKey !== null && row.changed,
    newerOrigin: origin !== undefined && origin.sha256 !== row.originSha256,
    live:
      liveVersionId === null || liveNumber === null
        ? null
        : { id: liveVersionId, number: liveNumber },
    draft: row.draft,
    archived: row.archived,
  };
}

const unwritten = (origin: CheckedOrigin): TemplateHead => ({
  id: null,
  originKey: origin.key,
  name: origin.name,
  typeIds: [...(origin.typeIds ?? [])],
  classKeys: [...(origin.classKeys ?? [])],
  from: 'origin',
  changed: false,
  newerOrigin: false,
  version: null,
  live: null,
  draft: false,
  archived: false,
});

/** The workspace's templates, the oldest first, then those of the origins that have no row yet. */
export async function listTemplates(db: TenantDb): Promise<TemplateHead[]> {
  const origins = await originsOf({ db });
  const rows = await db.read((tx) => tx.query<ListedRow>(listed(''), [tx.tenantId]));
  const written = new Set(rows.map((row) => row.originKey));
  return [
    ...rows.map((row) => headOf(row, origins)),
    ...[...origins.values()].filter((origin) => !written.has(origin.key)).map(unwritten),
  ];
}

export interface TemplateView {
  template: TemplateHead;
  /** The document of the live version, or of the origin while there is no row. */
  doc: ChecklistDoc | null;
  draft: ChecklistDoc | null;
}

/** One template with its documents; `NotFoundError` for one that is not of this workspace. */
export async function readTemplate(
  db: TenantDb,
  ref: { id: string } | { originKey: string },
): Promise<TemplateView> {
  const byId = 'id' in ref;
  const value = byId ? templateIdOf(ref.id) : ref.originKey;
  // A text the database cannot take names nothing.
  if (!jsonbHolds(value)) throw new NotFoundError();
  const origins = await originsOf({ db });
  const view = await db.read(async (tx): Promise<TemplateView | null> => {
    const where = byId ? 'and t.id = $2::uuid' : 'and t.origin_key = $2::text';
    const [row] = await tx.query<ListedRow>(listed(where), [tx.tenantId, value]);
    if (row === undefined) return null;
    const [live] = await tx.query<{ doc: ChecklistDoc }>(
      `select doc from tenant.checklist_template_versions
        where tenant_id = $1::uuid and id = $2::uuid`,
      [tx.tenantId, row.liveVersionId],
    );
    return {
      template: headOf(row, origins),
      doc: live?.doc ?? null,
      draft: row.draft ? await draftOf(tx, row.id) : null,
    };
  });
  if (view !== null) return view;
  const origin = byId ? undefined : origins.get(value);
  if (origin === undefined) throw new NotFoundError();
  return { template: unwritten(origin), doc: origin.doc, draft: null };
}

// ---------- taking the origin's document ----------

export interface TakeOriginInput {
  commandId: string;
  originKey: string;
  /** Null: only when there is no draft and no version of the company's own to go. */
  expectedVersion: number | null;
}

/**
 * Takes the present document of the origin as the draft of its template, which is written first
 * when it is not there. A draft that was there goes; the live version of a changed template stays
 * until the draft is published.
 */
export async function takeOrigin(c: TemplateAdmin, i: TakeOriginInput): Promise<string> {
  const { originKey, expectedVersion } = i;
  const origin = (await originsOf({ db: c.db })).get(originKey);
  if (origin === undefined) throw new NotFoundError();
  return changeTemplate(c, {
    action: 'checklist.template.take_origin',
    commandId: i.commandId,
    // The template may have no id yet: the key names it for the command and the audit row.
    object: { kind: 'checklist_origin', id: originKey },
    apply: async (tx) => {
      await lockTemplateLimit(tx);
      const row = await templateRow(tx, { originKey }, true);
      if (row === null) {
        if (expectedVersion !== null) throw new NotFoundError();
        await roomForOne(tx, c.limits);
      } else {
        if (row.archived) throw new ValidationError([{ path: 'originKey', code: 'archived' }]);
        const unseen =
          expectedVersion === null
            ? row.changed || (await draftOf(tx, row.id)) !== null
            : row.version !== expectedVersion;
        if (unseen) throw new ChecklistConflictError(row.version);
      }
      const { id, version: before } = await followOrigin({ tx, actor: c.actor }, origin, row);
      if (row === null) {
        // Another change may have written the template since it was looked for, and somebody a draft.
        const now = await templateRow(tx, { id }, true);
        const touched =
          now === null ||
          now.version !== before ||
          now.changed ||
          now.archived ||
          (await draftOf(tx, id)) !== null;
        if (touched) throw new ChecklistConflictError(now?.version ?? before);
      }
      await writeDraft(tx, id, origin.doc);
      const version = before + 1;
      await tx.query(
        `update tenant.checklist_templates set origin_sha256 = $3, version = $4::int
          where tenant_id = $1::uuid and id = $2::uuid`,
        [tx.tenantId, id, origin.sha256, version],
      );
      return { id, version, detail: { originKey } };
    },
  });
}

registerChecklistSource('neutral', { list: () => NEUTRAL_CHECKLISTS });
