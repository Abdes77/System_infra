// `tenants.export` (docs/ARCHITECTURE.md section 13): everything one tenant has, as a `.tar.gz`
// stream. The archive holds one JSON-lines file per table of schema `tenant` (the list comes from
// the catalog, so a table added later is included at once, except the tables of `DERIVED_TABLES`:
// the index tables are rebuilt from the records by the fill and the copy bookkeeping of the split
// table is no tenant content, so an archive holds none of their rows; nor the `TRANSIENT_TABLES`
// of `@erp/db`, the restore stage: a run's working rows that the admin role may not read; of the
// two record tables it holds the one of the tenant's storage state only, `records_v2` for `split`
// and `records` otherwise, so a split tenant's archive never holds the stale old rows), the
// tenant's platform rows, its
// sign-in rows (read through `../auth/tenant-data.ts`), every file as an entry of its own (the
// bytes of `tenant.files` as `files/<id>`, those of the object store as `file_objects/<id>`), and
// `manifest.json` with the row count of each table. It is the one staff procedure that returns
// record data, so it is audited.
//
// The archive is not complete in one point, on purpose (TAS3S05): kept voice recordings are for the
// person who spoke alone, so neither staff nor whoever gets the archive hears or reads of them. Left
// out are the table `voice_recordings`, the sound of every file of kind `voice_recording` and the
// rows about one: its `file_objects` row, its audit rows and its events (`ROWS_KEPT_OUT`).
//
// The contract's output of `tenants.export` is an opaque object; the archive cannot travel in an
// oRPC answer, so `createAdminApp` answers a call of the procedure with `exportResponse` (the same
// path, the same gate and audit) and the handler below is only what the router itself says.
import { once } from 'node:events';
import { PassThrough, Readable, type Writable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { createGzip } from 'node:zlib';
import { authDb, type Row, type TenantDb, type TenantReadTx, TRANSIENT_TABLES } from '@erp/db';
import { VOICE_RECORDING_KIND } from '@erp/server';
import { objectStore } from '@erp/server/adapters';
import { exportAuthRows } from '../auth/tenant-data.ts';
import { staffTenantDb } from '../tenant-access.ts';
import type { AdminContext } from './base.ts';
import { impl } from './base.ts';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** The platform tables of a tenant that the archive holds, with the column that names the tenant. */
const PLATFORM_TABLES = [
  { table: 'tenants', column: 'id', order: 'id' },
  { table: 'tenant_domains', column: 'tenant_id', order: 'hostname' },
  { table: 'portal_domains', column: 'tenant_id', order: 'hostname' },
  { table: 'tenant_overrides', column: 'tenant_id', order: 'tenant_id' },
  { table: 'tenant_billing', column: 'tenant_id', order: 'tenant_id' },
  { table: 'usage_daily', column: 'tenant_id', order: 'day, metric' },
] as const;

export const ARCHIVE_CONTENT_TYPE = 'application/gzip';
export const archiveName = (subdomain: string): string => `tenant-${subdomain}.tar.gz`;

// ---------- the tar writer (ustar, entries of at most 100 characters in the name) ----------

const BLOCK = 512;

function header(name: string, size: number, mtime: number): Buffer {
  const nameBytes = Buffer.from(name, 'utf8');
  if (nameBytes.length > 100) throw new Error(`tar entry name too long: ${name}`);
  const h = Buffer.alloc(BLOCK);
  nameBytes.copy(h, 0);
  const octal = (value: number, width: number): string =>
    `${value.toString(8).padStart(width - 1, '0')}\0`;
  h.write(octal(0o644, 8), 100, 'ascii');
  h.write(octal(0, 8), 108, 'ascii');
  h.write(octal(0, 8), 116, 'ascii');
  h.write(octal(size, 12), 124, 'ascii');
  h.write(octal(mtime, 12), 136, 'ascii');
  h.write('        ', 148, 'ascii');
  h.write('0', 156, 'ascii');
  h.write('ustar\0', 257, 'ascii');
  h.write('00', 263, 'ascii');
  let sum = 0;
  for (const byte of h) sum += byte;
  h.write(`${sum.toString(8).padStart(6, '0')}\0 `, 148, 'ascii');
  return h;
}

/** Writes tar entries to `gzip`, waiting for room when it is full. */
function tarWriter(gzip: Writable, mtime: number) {
  const send = async (chunk: Buffer): Promise<void> => {
    if (!gzip.write(chunk)) await once(gzip, 'drain');
  };
  return {
    async entry(name: string, data: Buffer): Promise<void> {
      await send(header(name, data.length, mtime));
      if (data.length > 0) await send(data);
      const pad = (BLOCK - (data.length % BLOCK)) % BLOCK;
      if (pad > 0) await send(Buffer.alloc(pad));
    },
    async end(): Promise<void> {
      await send(Buffer.alloc(BLOCK * 2));
    },
  };
}

// ---------- the content ----------

/** JSON text of a value: big integers as strings, binary columns as base64. */
function jsonText(row: Row): string {
  return JSON.stringify(row, function (this: Record<string, unknown>, key, value: unknown) {
    const original = this[key];
    if (original instanceof Uint8Array) return Buffer.from(original).toString('base64');
    return typeof value === 'bigint' ? value.toString() : value;
  });
}

const jsonLines = (rows: Row[]): Buffer =>
  Buffer.from(rows.map((row) => `${jsonText(row)}\n`).join(''), 'utf8');

const quote = (name: string): string => `"${name.replaceAll('"', '""')}"`;

/** Tables derived from the records and rebuilt by the fill; the archive leaves both out together. */
export const DERIVED_TABLES: readonly string[] = [
  'record_index',
  'record_index_v2',
  'record_index_fields',
  // Bookkeeping of the move to the split table (design part-02 2.15), not tenant content; the
  // admin role may not read it.
  'records_copy_dirty',
];

/**
 * The record table the tenant's layout does not use (design part-02 2.15): `records` once its
 * records are `split`, `records_v2` while they are `legacy` or `copying`. Its rows of the tenant,
 * if any, are left over or not yet live, so the archive leaves the table out.
 */
function unusedRecordTable(storage: TenantReadTx['storage']): string {
  return storage.records === 'split' ? 'records' : 'records_v2';
}

/** The table of the kept voice recordings: only the person who spoke knows of one. */
const RECORDINGS_TABLE = 'voice_recordings';

/** The rows about a kept voice recording in the tables that hold other rows too. */
const ABOUT_RECORDING = {
  file: `kind = '${VOICE_RECORDING_KIND}'`,
  audit: `object_kind = '${VOICE_RECORDING_KIND}'`,
  event: `topic like 'voice.recording%'`,
};
const ROWS_KEPT_OUT: ReadonlyMap<string, string> = new Map([
  ['file_objects', ABOUT_RECORDING.file],
  ['audit_log', ABOUT_RECORDING.audit],
  ['audit_log_v2', ABOUT_RECORDING.audit],
  ['outbox', ABOUT_RECORDING.event],
  ['outbox_v2', ABOUT_RECORDING.event],
]);

/** The tenant's own tables, from the catalog: name, primary key columns, columns to write as text. */
async function catalogTables(
  tx: TenantReadTx,
): Promise<{ name: string; order: string; columns: string }[]> {
  const left = [
    ...DERIVED_TABLES,
    ...TRANSIENT_TABLES,
    RECORDINGS_TABLE,
    unusedRecordTable(tx.storage),
  ];
  const tables = await tx.query<{ name: string; oid: string }>(
    `select c.relname::text as name, c.oid::text as oid
       from pg_class c join pg_namespace n on n.oid = c.relnamespace
      where n.nspname = 'tenant' and c.relkind in ('r', 'p') and c.relname <> all ($1::text[])
      order by c.relname`,
    [left],
  );
  const out: { name: string; order: string; columns: string }[] = [];
  for (const { name, oid } of tables) {
    const key = await tx.query<{ column: string }>(
      `select a.attname::text as "column"
         from pg_index i
         join pg_attribute a on a.attrelid = i.indrelid and a.attnum = any (i.indkey)
        where i.indrelid = $1::oid and i.indisprimary
        order by array_position(i.indkey::int2[], a.attnum)`,
      [oid],
    );
    // The bytes of a file are separate entries, not a column of the table's lines.
    const columns = await tx.query<{ column: string }>(
      `select a.attname::text as "column"
         from pg_attribute a
        where a.attrelid = $1::oid and a.attnum > 0 and not a.attisdropped
          and not ($2 = 'files' and a.attname = 'bytes')
        order by a.attnum`,
      [oid, name],
    );
    out.push({
      name,
      order: (key.length > 0 ? key.map((k) => k.column) : ['tenant_id']).map(quote).join(', '),
      columns: columns.map((c) => quote(c.column)).join(', '),
    });
  }
  return out;
}

/**
 * Writes the archive of one tenant to `stream` (a gzip-compressed tar) and ends it. The tenant's
 * rows are read through `db`, the tenant's database on the admin role (in the staff API the one
 * `staffTenantDb` handed out, after the tenant's log row), one tenant at a time like every other
 * read of tenant data.
 */
export async function exportTenant(
  tenantId: string,
  stream: Writable,
  db: TenantDb,
): Promise<void> {
  if (!UUID.test(tenantId)) throw new TypeError('exportTenant: the tenant id must be a UUID');
  if (db?.tenantId?.toLowerCase() !== tenantId.toLowerCase()) {
    throw new TypeError("exportTenant: the database is not the tenant's");
  }
  const gzip = createGzip();
  const finished = pipeline(gzip, stream);
  finished.catch(() => {});
  const now = new Date();
  const tar = tarWriter(gzip, Math.floor(now.getTime() / 1000));
  const counts: Record<string, number> = {};
  // The files of the object store whose bytes still exist; their bytes are read after the read
  // transaction, so a slow store holds no database connection.
  const storedIds: string[] = [];
  try {
    await db.read(async (tx) => {
      for (const table of await catalogTables(tx)) {
        const keptOut = ROWS_KEPT_OUT.get(table.name);
        const rows = await tx.query(
          `select ${table.columns} from tenant.${quote(table.name)}
            ${keptOut ? `where not (${keptOut})` : ''} order by ${table.order}`,
        );
        counts[`tenant.${table.name}`] = rows.length;
        await tar.entry(`tenant/${table.name}.jsonl`, jsonLines(rows));
        if (table.name === 'files') {
          for (const file of rows) {
            const [bytes] = await tx.query<{ bytes: Uint8Array | null }>(
              'select bytes from tenant.files where id = $1::uuid',
              [file.id],
            );
            await tar.entry(`files/${String(file.id)}`, Buffer.from(bytes?.bytes ?? []));
          }
        }
        if (table.name === 'file_objects') {
          for (const file of rows) {
            if (file.deleted_at === null || file.deleted_at === undefined) {
              storedIds.push(String(file.id));
            }
          }
        }
      }
    });

    // Without an object store the rows are in the archive and the bytes are not.
    const store = objectStore();
    let objects = 0;
    if (store) {
      // Only the exported tenant's objects: the key is `t/<this tenant>/<file>`.
      const owner = tenantId.toLowerCase();
      for (const fileId of storedIds) {
        const bytes = await store.read({ tenantId: owner, fileId });
        if (bytes === null) continue;
        await tar.entry(
          `file_objects/${fileId}`,
          Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength),
        );
        objects += 1;
      }
    }

    const platform = authDb('admin');
    for (const { table, column, order } of PLATFORM_TABLES) {
      const rows = await platform.query(
        `select * from platform.${table} where ${column} = $1::uuid order by ${order}`,
        [tenantId],
      );
      counts[`platform.${table}`] = rows.length;
      await tar.entry(`platform/${table}.jsonl`, jsonLines(rows));
    }

    const auth = await exportAuthRows(platform, tenantId);
    for (const [name, rows] of Object.entries(auth)) {
      counts[`auth.${name}`] = rows.length;
      await tar.entry(`auth/${name}.jsonl`, jsonLines(rows));
    }

    const manifest = { format: 1, tenantId, exportedAt: now.toISOString(), counts, objects };
    await tar.entry('manifest.json', Buffer.from(`${JSON.stringify(manifest, null, 2)}\n`));
    await tar.end();
    gzip.end();
  } catch (error) {
    gzip.destroy(error as Error);
    await finished.catch(() => {});
    throw error;
  }
  await finished;
}

/** The subdomain of a tenant, or null when there is none. */
async function subdomainOf(tenantId: string): Promise<string | null> {
  const [row] = await authDb('admin').query<{ subdomain: string }>(
    'select subdomain from platform.tenants where id = $1::uuid',
    [tenantId],
  );
  return row?.subdomain ?? null;
}

/**
 * The answer of `createAdminApp` to `tenants.export`: the archive as a stream, written while it is
 * read. An unknown tenant or an id that is not a UUID is answered as the router answers it.
 */
export async function exportResponse(
  input: unknown,
  context: AdminContext,
  fail: (code: 'VALIDATION' | 'NOT_FOUND') => Response,
): Promise<Response> {
  const tenantId = (input as { tenantId?: unknown } | null | undefined)?.tenantId;
  if (typeof tenantId !== 'string' || !UUID.test(tenantId)) return fail('VALIDATION');
  const subdomain = await subdomainOf(tenantId);
  if (subdomain === null) return fail('NOT_FOUND');
  // The tenant's own log row first: when it cannot be written nothing is read and no archive is
  // answered.
  const db = await staffTenantDb(context, tenantId, 'export', 'admin');
  await context.audit.record(undefined, { target: `tenant:${tenantId}` });
  const body = new PassThrough();
  exportTenant(tenantId, body, db).catch((error) => body.destroy(error as Error));
  return new Response(Readable.toWeb(body) as ReadableStream<Uint8Array>, {
    status: 200,
    headers: {
      'content-type': ARCHIVE_CONTENT_TYPE,
      'content-disposition': `attachment; filename="${archiveName(subdomain)}"`,
      'cache-control': 'no-store',
      'x-request-id': context.requestId,
    },
  });
}

/** What the router says for `tenants.export`: where the archive is (the same path, as a stream). */
export const tenantsExport = impl.tenants.export.handler(async ({ input, errors }) => {
  if (!UUID.test(input.tenantId)) {
    throw errors.VALIDATION({ data: { issues: [{ path: 'tenantId', code: 'invalid_id' }] } });
  }
  const subdomain = await subdomainOf(input.tenantId);
  if (subdomain === null) throw errors.NOT_FOUND();
  return { contentType: ARCHIVE_CONTENT_TYPE, filename: archiveName(subdomain), stream: true };
});
