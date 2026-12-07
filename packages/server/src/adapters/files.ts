// Small files (logos and similar) in `tenant.files`: written through commitChange, read through
// the tenant read transaction. PNG, JPEG and WebP only, at most 512 kB.
import {
  type Actor,
  commitChange,
  type TenantDb,
  ValidationError,
  type ValidationIssue,
} from '@erp/db';
import { newId } from '@erp/db/id';

export const MAX_FILE_BYTES = 512 * 1024;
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
export function storeFile(db: TenantDb, actor: Actor, input: StoreFileInput): Promise<string> {
  const id = newId();
  return commitChange(db, {
    actor,
    action: 'file.store',
    object: { kind: 'file', id },
    authorize: async () => {},
    validate: async () => check(input),
    apply: async (tx) => {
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
}

/** One file of this tenant, or null. */
export function readFile(db: TenantDb, id: string): Promise<StoredFile | null> {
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
