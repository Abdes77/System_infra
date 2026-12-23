// Stored files of posted documents (docs/design/part-15.md D10 and 4.4): per document and kind of
// file (`pdf`, `einvoice`) one object in the object store, its `tenant.file_objects` row of kind
// `document` and its `tenant.document_renders` row, written in one `commitChange`. The first file
// of a kind is the only one (`document_renders_document_kind_key`), and the app roles cannot change
// or delete the row.
//
// The kind `document` is in no list of files that a route serves by id (`OBJECT_FILE_KINDS`,
// attachments): a caller gets a file only after `renderDownloadAllowed`.
import { createHash } from 'node:crypto';
import {
  type Actor,
  commitChange,
  ForbiddenError,
  type Json,
  type TenantDb,
  ValidationError,
  type ValidationIssue,
} from '@erp/db';
import { newId } from '@erp/db/id';
import {
  documentStatus,
  NotFoundError,
  type RecordStore,
  type RecordTypeDef,
  type TypePolicy,
} from '@erp/records';
import { type ObjectStore, objectStore } from '../adapters/object-store.ts';

/** The kind of the `tenant.file_objects` row. */
const FILE_KIND = 'document';

/** One stored file of a document. */
export interface DocumentRender {
  id: string;
  typeId: string;
  documentId: string;
  kind: string;
  fileId: string;
  contentType: string;
  bytes: number;
  /** Lower-case hex SHA-256 of the bytes. */
  sha256: string;
  pdfa: boolean | null;
  /** The fields of the document's type whose values the file shows. */
  usedFieldIds: string[];
  issues: Json;
  renderedBy: string | null;
  createdAt: string;
}

export interface StoreDocumentFileInput {
  typeId: string;
  documentId: string;
  kind: string;
  contentType: string;
  fileName: string;
  bytes: Uint8Array;
  pdfa?: boolean | null;
  usedFieldIds: string[];
  issues?: Json;
}

/** The document already has a file of this kind; it stays the only one. */
export class DocumentRenderConflict extends Error {
  readonly code = 'CONFLICT';
  readonly reason = 'already_rendered';
  constructor() {
    super('document render conflict: already_rendered');
    this.name = 'DocumentRenderConflict';
  }
}

/** No object store in this environment (production without `FILES_S3_BUCKET`). */
export class DocumentStoreMissingError extends Error {
  readonly code = 'files_not_configured';
  constructor() {
    super('document files: no object store is configured');
    this.name = 'DocumentStoreMissingError';
  }
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
/** The column check of `tenant.document_renders`. */
const KIND_FORM = /^[a-z][a-z0-9_]{0,19}$/;
/** A plain media type, as the object store takes it. */
const MEDIA_TYPE = /^[a-z0-9][a-z0-9!#$&^_.+-]{0,126}\/[a-z0-9][a-z0-9!#$&^_.+-]{0,126}$/;

const isUuid = (value: unknown): value is string => typeof value === 'string' && UUID.test(value);

/** The input with its ids in lower case, or a `ValidationError` naming every member that is wrong. */
function checked(input: StoreDocumentFileInput): StoreDocumentFileInput {
  const issues: ValidationIssue[] = [];
  const refuse = (path: string, code: string) => issues.push({ path, code });
  if (!isUuid(input.typeId)) refuse('typeId', 'invalid_id');
  if (!isUuid(input.documentId)) refuse('documentId', 'invalid_id');
  if (typeof input.kind !== 'string' || !KIND_FORM.test(input.kind)) {
    refuse('kind', 'invalid_value');
  }
  if (typeof input.contentType !== 'string' || !MEDIA_TYPE.test(input.contentType)) {
    refuse('contentType', 'invalid_value');
  }
  // A NUL or half of a surrogate pair is not stored as given.
  const name = input.fileName;
  if (typeof name !== 'string' || name.trim() === '') refuse('fileName', 'required');
  else if (name.includes('\u0000') || /\p{Cs}/u.test(name)) refuse('fileName', 'invalid_value');
  if (!(input.bytes instanceof Uint8Array) || input.bytes.byteLength === 0) {
    refuse('bytes', 'file_empty');
  }
  if (!Array.isArray(input.usedFieldIds) || !input.usedFieldIds.every(isUuid)) {
    refuse('usedFieldIds', 'invalid_id');
  }
  if (issues.length > 0) throw new ValidationError(issues);
  return {
    ...input,
    typeId: input.typeId.toLowerCase(),
    documentId: input.documentId.toLowerCase(),
    usedFieldIds: input.usedFieldIds.map((id) => id.toLowerCase()),
  };
}

const COLUMNS = `id::text as id, type_id::text as "typeId", document_id::text as "documentId",
  kind, file_id::text as "fileId", content_type as "contentType", bytes, sha256, pdfa,
  used_field_ids::text[] as "usedFieldIds", issues, rendered_by::text as "renderedBy",
  created_at as "createdAt"`;

type RenderRow = Omit<DocumentRender, 'bytes' | 'createdAt'> & {
  bytes: string | number;
  createdAt: Date | string;
};

const renderOf = (row: RenderRow): DocumentRender => ({
  ...row,
  bytes: Number(row.bytes),
  createdAt: new Date(row.createdAt).toISOString(),
});

/** True when `error` is the refusal of the one file per document and kind. */
function isSecondRender(error: unknown): boolean {
  if (typeof error !== 'object' || error === null) return false;
  const e = error as { code?: unknown; constraint_name?: unknown; message?: unknown };
  const constraint = 'document_renders_document_kind_key';
  if (e.code !== '23505') return false;
  return (
    e.constraint_name === constraint ||
    (typeof e.message === 'string' && e.message.includes(constraint))
  );
}

/** Removes an object whose rows were not written; a failure here must not hide the first error. */
async function removeQuietly(store: ObjectStore, tenantId: string, fileId: string): Promise<void> {
  try {
    await store.remove({ tenantId, fileId });
  } catch {
    // The object is unreachable without its row; deleting the tenant takes it with the prefix.
  }
}

/**
 * Whether the render `id` is stored; true too when the database does not say, so that a file whose
 * row may exist is never taken away (a second one is refused for ever).
 */
async function mayBeStored(db: TenantDb, id: string): Promise<boolean> {
  try {
    const rows = await db.read((tx) =>
      tx.query(
        `select 1 as done from tenant.document_renders
          where tenant_id = $1::uuid and id = $2::uuid`,
        [tx.tenantId, id],
      ),
    );
    return rows.length > 0;
  } catch {
    return true;
  }
}

/**
 * Keeps `bytes` as the file of this kind of a posted or reversed document, once. Throws
 * `ValidationError` (`documentId`, `not_posted`) for anything else, one answer for a draft and for
 * an id the tenant has no such document for, and `DocumentRenderConflict` when the kind has its
 * file. It judges no permission: platform code calls it.
 */
export async function storeDocumentFile(
  db: TenantDb,
  actor: Actor,
  input: StoreDocumentFileInput,
): Promise<DocumentRender> {
  const file = checked(input);
  const store = objectStore();
  if (!store) throw new DocumentStoreMissingError();
  const id = newId();
  const sha256 = createHash('sha256').update(file.bytes).digest('hex');
  const size = file.bytes.byteLength;
  /** The object's id and its write, once begun; `applied` once both rows were taken. */
  let written: { fileId: string; done: Promise<void> } | null = null;
  let applied = false;
  try {
    return await commitChange(db, {
      actor,
      action: 'finance.document.render',
      object: { kind: 'document_render', id },
      authorize: async () => {},
      validate: async (tx) => {
        const status = await documentStatus(tx, file.typeId, file.documentId);
        if (status !== 'posted' && status !== 'reversed') {
          throw new ValidationError([{ path: 'documentId', code: 'not_posted' }]);
        }
        const stored = await tx.query(
          `select 1 as done from tenant.document_renders
            where tenant_id = $1::uuid and document_id = $2::uuid and kind = $3`,
          [tx.tenantId, file.documentId, file.kind],
        );
        if (stored.length > 0) throw new DocumentRenderConflict();
      },
      apply: async (tx) => {
        const fileId = newId();
        // The object first; a failure after this point removes it (below).
        const done = store.write({
          tenantId: tx.tenantId,
          fileId,
          contentType: file.contentType,
          bytes: file.bytes,
        });
        written = { fileId, done };
        await done;
        await tx.query(
          `insert into tenant.file_objects
             (tenant_id, id, kind, name, content_type, size, sha256, status, uploaded_by,
              type_id, record_id)
           values ($1::uuid, $2::uuid, $3, $4, $5, $6::bigint, $7, 'clean', null,
                   $8::uuid, $9::uuid)`,
          [
            tx.tenantId,
            fileId,
            FILE_KIND,
            file.fileName,
            file.contentType,
            size,
            sha256,
            file.typeId,
            file.documentId,
          ],
        );
        const [row] = await tx.query<RenderRow>(
          `insert into tenant.document_renders
             (tenant_id, id, type_id, document_id, kind, file_id, content_type, bytes, sha256,
              pdfa, used_field_ids, issues, rendered_by)
           values ($1::uuid, $2::uuid, $3::uuid, $4::uuid, $5, $6::uuid, $7, $8::bigint, $9,
                   $10::boolean, $11::uuid[], $12::text::jsonb, $13::uuid)
           returning ${COLUMNS}`,
          [
            tx.tenantId,
            id,
            file.typeId,
            file.documentId,
            file.kind,
            fileId,
            file.contentType,
            size,
            sha256,
            file.pdfa ?? null,
            file.usedFieldIds,
            JSON.stringify(file.issues ?? []),
            actor.userId,
          ],
        );
        applied = true;
        return renderOf(row as RenderRow);
      },
      // Never the file's name: it can carry a value of the document.
      audit: (render) => ({
        typeId: render.typeId,
        documentId: render.documentId,
        kind: render.kind,
        fileId: render.fileId,
        bytes: render.bytes,
        sha256: render.sha256,
      }),
      events: (render) => [
        {
          topic: 'finance.document.rendered',
          payload: { typeId: render.typeId, documentId: render.documentId, kind: render.kind },
        },
      ],
    });
  } catch (error) {
    // TypeScript does not see the assignment inside `apply`.
    const begun = written as { fileId: string; done: Promise<void> } | null;
    if (begun) {
      // The transaction's time limit can end the change while the store still writes: an object
      // removed before it is there would stay.
      await begun.done.catch(() => {});
      // Before `applied` nothing was committed. After it the commit itself may have reached the
      // database and only its answer been lost: then the file stays.
      if (!applied || !(await mayBeStored(db, id))) {
        await removeQuietly(store, db.tenantId, begun.fileId);
      }
    }
    // Two calls at once both pass `validate`; the unique key decides.
    if (isSecondRender(error)) throw new DocumentRenderConflict();
    throw error;
  }
}

/**
 * The stored files of one document of this tenant, by kind. It checks no permission: show or hand
 * out one only after `renderDownloadAllowed`.
 */
export async function documentRenders(db: TenantDb, documentId: string): Promise<DocumentRender[]> {
  if (!isUuid(documentId)) return [];
  return db.read(async (tx) => {
    const rows = await tx.query<RenderRow>(
      `select ${COLUMNS} from tenant.document_renders
        where tenant_id = $1::uuid and document_id = $2::uuid order by kind`,
      [tx.tenantId, documentId],
    );
    return rows.map(renderOf);
  });
}

/**
 * Whether the caller may have this file: their own `store` finds the document, and no field the
 * file shows is hidden from them. `policy` is the caller's effective entry for the type
 * (`ctx.policy.types[type.id] ?? ctx.policy.all`), because the record the store answers does not
 * tell a hidden field from an empty one; without an entry nothing is allowed. A used field that the
 * type no longer has counts as hidden.
 */
export async function renderDownloadAllowed(
  store: Pick<RecordStore, 'get'>,
  type: RecordTypeDef,
  policy: Pick<TypePolicy, 'hidden'> | undefined,
  documentId: string,
  render: DocumentRender,
): Promise<boolean> {
  if (!policy) return false;
  if (render.typeId !== type.id || render.documentId !== documentId) return false;
  const known = new Set(type.fields.map((f) => f.id));
  const hidden = new Set(policy.hidden);
  if (render.usedFieldIds.some((id) => !known.has(id) || hidden.has(id))) return false;
  // The `export` action of design D10 is asked here once it exists (track T12D, step of T15S).
  try {
    return (await store.get(type.id, documentId)) !== null;
  } catch (error) {
    // No read rule for the type, or a type the caller's schema does not have.
    if (error instanceof ForbiddenError || error instanceof NotFoundError) return false;
    throw error;
  }
}
