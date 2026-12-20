// Small files (logos and similar), written through commitChange, read through the tenant read
// transaction. PNG, JPEG and WebP only, at most 512 kB (design part 3, D15). Where an object
// store is available a file of a kind in OBJECT_FILE_KINDS goes there with a `file_objects` row
// (status `clean`, never scanned); otherwise it is a row of `tenant.files`. `readFile` looks in
// `file_objects` first, then in `tenant.files`, so every logo URL that exists keeps answering.
import { createHash } from 'node:crypto';
import {
  type Actor,
  commitChange,
  type TenantDb,
  ValidationError,
  type ValidationIssue,
} from '@erp/db';
import { newId } from '@erp/db/id';
import { type ObjectStore, objectStore } from './object-store.ts';

export const MAX_FILE_BYTES = 512 * 1024;
/**
 * The kinds `storeFile` keeps in the object store and `readFile` reads from it (part 4 adds
 * `app_icon`). The one list: an attachment is never stored or read through this adapter.
 */
export const OBJECT_FILE_KINDS: readonly string[] = ['logo'];
export const FILE_TYPES = ['image/png', 'image/jpeg', 'image/webp'] as const;

export interface StoreFileInput {
  /** What the file is for, for example 'logo'. */
  kind: string;
  contentType: string;
  bytes: Uint8Array;
}
export interface StoredFile {
  id: string;
  kind: string;
  contentType: string;
  size: number;
  bytes: Uint8Array;
}

const startsWith = (b: Uint8Array, at: number, sig: number[]): boolean =>
  sig.every((v, i) => b[at + i] === v);

/** True when the first bytes are those of the declared type. */
function matchesType(contentType: string, b: Uint8Array): boolean {
  switch (contentType) {
    case 'image/png':
      return startsWith(b, 0, [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
    case 'image/jpeg':
      return startsWith(b, 0, [0xff, 0xd8, 0xff]);
    case 'image/webp':
      return (
        startsWith(b, 0, [0x52, 0x49, 0x46, 0x46]) && startsWith(b, 8, [0x57, 0x45, 0x42, 0x50])
      );
    default:
      return false;
  }
}

function check(input: StoreFileInput): void {
  const issues: ValidationIssue[] = [];
  if (!(FILE_TYPES as readonly string[]).includes(input.contentType)) {
    issues.push({ path: 'contentType', code: 'file_type', message: 'PNG, JPEG or WebP only' });
  } else if (!matchesType(input.contentType, input.bytes)) {
    issues.push({
      path: 'bytes',
      code: 'file_content',
      message: 'content does not match the type',
    });
  }
  if (input.bytes.byteLength > MAX_FILE_BYTES) {
    issues.push({ path: 'bytes', code: 'file_size', message: 'at most 512 kB' });
  }
  if (input.bytes.byteLength === 0) issues.push({ path: 'bytes', code: 'file_empty' });
  if (!input.kind) issues.push({ path: 'kind', code: 'required' });
  if (issues.length > 0) throw new ValidationError(issues);
}

/** Stores one file and resolves to its id. */
export async function storeFile(
  db: TenantDb,
  actor: Actor,
  input: StoreFileInput,
): Promise<string> {
  const id = newId();
  const store = OBJECT_FILE_KINDS.includes(input.kind) ? objectStore() : null;
  let written = false;
  try {
    return await commitChange(db, {
      actor,
      action: 'file.store',
      object: { kind: 'file', id },
      authorize: async () => {},
      validate: async () => check(input),
      apply: async (tx) => {
        if (store) {
          // The object first; a failure after this point removes it (below).
          written = true;
          await store.write({
            tenantId: tx.tenantId,
            fileId: id,
            contentType: input.contentType,
            bytes: input.bytes,
          });
          await tx.query(
            `insert into tenant.file_objects
               (tenant_id, id, kind, name, content_type, size, sha256, status, uploaded_by)
             values ($1::uuid, $2::uuid, $3, $3, $4, $5::bigint, $6, 'clean', null)`,
            [
              tx.tenantId,
              id,
              input.kind,
              input.contentType,
              input.bytes.byteLength,
              createHash('sha256').update(input.bytes).digest('hex'),
            ],
          );
          return id;
        }
        await tx.query(
          `insert into tenant.files (tenant_id, id, kind, content_type, size, bytes)
           values ($1::uuid, $2::uuid, $3, $4, $5::int, $6)`,
          [
            tx.tenantId,
            id,
            input.kind,
            input.contentType,
            input.bytes.byteLength,
            Buffer.from(input.bytes),
          ],
        );
        return id;
      },
      audit: () => ({
        kind: input.kind,
        contentType: input.contentType,
        size: input.bytes.byteLength,
      }),
      events: () => [{ topic: 'file.stored', payload: { id } }],
    });
  } catch (e) {
    if (written && store) await removeQuietly(store, db.tenantId, id);
    throw e;
  }
}

/** Removes an object whose row was not written; a failure here must not hide the first error. */
async function removeQuietly(store: ObjectStore, tenantId: string, fileId: string): Promise<void> {
  try {
    await store.remove({ tenantId, fileId });
  } catch {
    // The object is unreachable without its row; a later sweep of the tenant prefix takes it.
  }
}

type ObjectRow = { id: string; kind: string; content_type: string };

/**
 * One file of this tenant, or null. `file_objects` first, only the kinds `storeFile` stores, only
 * `clean` and not deleted, and before any object is read: an attachment id, in any status, is
 * unknown here and its object is never read. Then `tenant.files`.
 */
export async function readFile(db: TenantDb, id: string): Promise<StoredFile | null> {
  const store = objectStore();
  if (store) {
    const [row] = await db.read((tx) =>
      tx.query<ObjectRow>(
        `select id::text as id, kind, content_type, size from tenant.file_objects
          where tenant_id = $1::uuid and id = $2::uuid and kind = any($3::text[])
            and status = 'clean' and deleted_at is null`,
        [tx.tenantId, id, [...OBJECT_FILE_KINDS]],
      ),
    );
    if (row) {
      const bytes = await store.read({ tenantId: db.tenantId, fileId: row.id });
      // A row whose object is gone falls through to `tenant.files` (a moved logo keeps its row).
      if (bytes) {
        return {
          id: row.id,
          kind: row.kind,
          contentType: row.content_type,
          size: bytes.byteLength,
          bytes,
        };
      }
    }
  }
  return db.read(async (tx) => {
    const rows = await tx.query<{
      id: string;
      kind: string;
      content_type: string;
      size: number;
      bytes: Uint8Array;
    }>(`select id, kind, content_type, size, bytes from tenant.files where id = $1::uuid`, [id]);
    const row = rows[0];
    if (!row) return null;
    return {
      id: row.id,
      kind: row.kind,
      contentType: row.content_type,
      size: row.size,
      bytes: new Uint8Array(row.bytes),
    };
  });
}
