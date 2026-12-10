// pnpm files:move-logos [--target dev|test|split|e2e|perf] [--tenant <id>]
// Design part 3, D15: copies the logos in `tenant.files` to the object store, with a
// `tenant.file_objects` row of the same id (status `clean`), so that they follow the files to
// object storage. Per tenant, one `commitChange` per file (event `files.logo.moved`). Nothing is
// deleted: `tenant.files` keeps its rows, and `readFile` looks in `file_objects` first. A file
// whose id is already in `file_objects` is skipped, so the command can be run again or resumed.
// Only the kinds `storeFile` keeps in the store (`OBJECT_FILE_KINDS`) are copied. Every read and
// write goes through the handle of the tenant being moved. Without an object store (production
// without a bucket) it does nothing and says so.
import { createHash } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { commandEnv, targetFromArgs } from '../../packages/db/src/env.ts';
import {
  commitChange,
  getTenantDb,
  platformApi,
  type TenantDb,
} from '../../packages/db/src/index.ts';
import { OBJECT_FILE_KINDS } from '../../packages/server/src/adapters/files.ts';
import { type ObjectStore, objectStore } from '../../packages/server/src/adapters/object-store.ts';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const TENANT_PAGE = 500;
const ACTOR = { userId: null, staffId: null, requestId: 'files:move-logos' };

export interface MoveResult {
  /** Files copied now. */
  moved: number;
  /** Files whose id was in `file_objects` already. */
  skipped: number;
}

export interface MoveArgs {
  target: string | undefined;
  tenantId: string | undefined;
}

/** Reads the command line; throws on an unknown or incomplete option. */
export function parseMoveArgs(argv: string[]): MoveArgs {
  const target = targetFromArgs(argv);
  let tenantId: string | undefined;
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i] as string;
    if (arg === '--target') {
      i++;
    } else if (arg.startsWith('--target=')) {
      // read by targetFromArgs
    } else if (arg === '--tenant') {
      const value = argv[++i];
      if (!value) throw new Error('--tenant needs a value');
      tenantId = value;
    } else if (arg.startsWith('--tenant=')) {
      tenantId = arg.slice('--tenant='.length);
    } else {
      throw new Error(`unknown option "${arg}"`);
    }
  }
  if (tenantId !== undefined && !UUID.test(tenantId)) {
    throw new Error(`"${tenantId}" is not a tenant id`);
  }
  return { target, tenantId };
}

interface FileRow {
  id: string;
  kind: string;
  content_type: string;
  bytes: Uint8Array;
}

/**
 * Copies the files of one tenant. `db` is the handle of that tenant, so no other tenant's row is
 * read or written. One `commitChange` per file; an object already written for a file whose row
 * did not commit is written again (same bytes, same key).
 */
export async function moveTenantLogos(db: TenantDb, store: ObjectStore): Promise<MoveResult> {
  const result: MoveResult = { moved: 0, skipped: 0 };
  const todo = await db.read((tx) =>
    tx.query<{ id: string; there: boolean }>(
      `select f.id::text as id,
              exists (select 1 from tenant.file_objects o
                       where o.tenant_id = f.tenant_id and o.id = f.id) as there
         from tenant.files f
        where f.tenant_id = $1::uuid and f.kind = any($2::text[])
        order by f.id`,
      [db.tenantId, [...OBJECT_FILE_KINDS]],
    ),
  );
  for (const item of todo) {
    if (item.there) {
      result.skipped++;
      continue;
    }
    const [file] = await db.read((tx) =>
      tx.query<FileRow>(
        `select id::text as id, kind, content_type, bytes from tenant.files
          where tenant_id = $1::uuid and id = $2::uuid and kind = any($3::text[])`,
        [tx.tenantId, item.id, [...OBJECT_FILE_KINDS]],
      ),
    );
    if (!file) continue;
    const bytes = new Uint8Array(file.bytes);
    let written = false;
    try {
      const copied = await commitChange(db, {
        actor: ACTOR,
        action: 'files.logo.moved',
        object: { kind: 'file', id: file.id },
        authorize: async () => {},
        validate: async () => {},
        apply: async (tx) => {
          const claimed = await tx.query(
            `insert into tenant.file_objects
               (tenant_id, id, kind, name, content_type, size, sha256, status, uploaded_by)
             values ($1::uuid, $2::uuid, $3, $3, $4, $5::bigint, $6, 'clean', null)
             on conflict (tenant_id, id) do nothing
             returning id`,
            [
              tx.tenantId,
              file.id,
              file.kind,
              file.content_type,
              bytes.byteLength,
              createHash('sha256').update(bytes).digest('hex'),
            ],
          );
          if (claimed.length === 0) return false;
          written = true;
          await store.write({
            tenantId: tx.tenantId,
            fileId: file.id,
            contentType: file.content_type,
            bytes,
          });
          return true;
        },
        audit: (done) => ({ kind: file.kind, size: bytes.byteLength, moved: done }),
        events: (done) =>
          done ? [{ topic: 'files.logo.moved', payload: { id: file.id, kind: file.kind } }] : [],
      });
      if (copied) result.moved++;
      else result.skipped++;
    } catch (e) {
      // The row did not commit: the object is not reachable, and the next run writes it again.
      if (written) await store.remove({ tenantId: db.tenantId, fileId: file.id }).catch(() => {});
      throw e;
    }
  }
  return result;
}

async function main(argv: string[]): Promise<void> {
  const args = parseMoveArgs(argv);
  // The connections of `@erp/db` read the process environment when they open: set it first.
  if (args.target !== undefined) Object.assign(process.env, commandEnv(args.target));
  const store = objectStore();
  if (!store) {
    console.log('files:move-logos: no object store (no bucket in production); nothing to do');
    return;
  }
  const api = platformApi('client');
  const ids: string[] = [];
  if (args.tenantId) {
    ids.push(args.tenantId.toLowerCase());
  } else {
    let after: string | null = null;
    for (;;) {
      const page: string[] = await api.sweep_tenants(after, TENANT_PAGE);
      ids.push(...page);
      if (page.length < TENANT_PAGE) break;
      after = page[page.length - 1] ?? null;
    }
  }
  let moved = 0;
  let skipped = 0;
  for (const id of ids) {
    const r = await moveTenantLogos(getTenantDb(id), store);
    if (r.moved > 0 || r.skipped > 0) {
      console.log(`files:move-logos tenant ${id}: ${r.moved} moved, ${r.skipped} skipped`);
    }
    moved += r.moved;
    skipped += r.skipped;
  }
  console.log(
    `files:move-logos ok (${store.kind}): ${ids.length} tenant(s), ${moved} moved, ${skipped} skipped`,
  );
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  try {
    await main(process.argv.slice(2));
    process.exit(0);
  } catch (e) {
    console.error(`files:move-logos: ${(e as Error).message}`);
    process.exit(1);
  }
}
