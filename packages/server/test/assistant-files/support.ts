// Helpers of the tests of files handed to the assistant (TAS9): workspaces with the two features,
// uploads written straight into the tenant with chosen facts, and the rows the product wrote.
import { getTenantDb } from '@erp/db';
import { newId } from '@erp/db/id';
import { withConn } from '@erp/db/testing';
import { objectStore } from '../../src/adapters/object-store.ts';
import type { FilesContext } from '../../src/assistant/files/store.ts';
import { seedTenant, signInAs, type TestSession } from '../../src/testing.ts';
import { sha256Hex } from '../files/support.ts';

const unique = (prefix: string): string => `${prefix}${newId().replaceAll('-', '').slice(-10)}`;

export const BOTH_FEATURES = ['assistant.files', 'files.attachments'] as const;

export interface Person {
  id: string;
  session: TestSession;
}
export interface Space {
  tenantId: string;
  host: string;
  owner: Person;
  colleague: Person;
}

/** A tenant with two members; `features` are switched on by an override (no plan has them). */
export async function space(features: readonly string[] = BOTH_FEATURES): Promise<Space> {
  const emails = [`${unique('owner')}@example.test`, `${unique('colleague')}@example.test`];
  const seeded = await seedTenant({ subdomain: unique('af'), plan: 'standard', users: emails });
  await withConn('migrator', 'platform', async (c) => {
    for (const key of BOTH_FEATURES) {
      await c.query('insert into platform.features (key) values ($1) on conflict do nothing', [
        key,
      ]);
    }
    await c.query(
      'insert into platform.tenant_overrides (tenant_id, features) values ($1::uuid, $2::jsonb)',
      [seeded.tenantId, JSON.stringify(Object.fromEntries(features.map((key) => [key, true])))],
    );
  });
  const [owner, colleague] = await Promise.all(
    emails.map(async (email) => ({
      id: seeded.users[email] as string,
      session: await signInAs(email, seeded.host),
    })),
  );
  return {
    tenantId: seeded.tenantId,
    host: seeded.host,
    owner: owner as Person,
    colleague: colleague as Person,
  };
}

/** Runs `sql` in the tenant as the owner of the tables. */
export async function inTenant<T>(
  s: { tenantId: string },
  sql: string,
  params: unknown[] = [],
): Promise<T[]> {
  return withConn('migrator', 'tenant', async (c) => {
    await c.query('begin');
    await c.query(`select set_config('app.tenant_id', $1, true)`, [s.tenantId]);
    const rows = await c.query(sql, params);
    await c.query('commit');
    return rows as T[];
  });
}

export interface Upload {
  by: string;
  name?: string;
  contentType?: string;
  bytes?: Uint8Array | null;
  status?: string;
  kind?: string;
  /** Age, as an SQL interval. */
  age?: string;
  deleted?: boolean;
  /** Held by a record. */
  held?: boolean;
  /** `attached_at` alone. */
  attachedOnly?: boolean;
  /** False: the row has no hash. */
  hash?: boolean;
}

const TEXT = new TextEncoder().encode('first line\nsecond line\n');

/** An upload as the scan left it (default: a clean text of now), its bytes stored; its id. */
export async function upload(s: Space, spec: Upload): Promise<string> {
  const id = newId();
  const bytes = spec.bytes === undefined ? TEXT : spec.bytes;
  const held = spec.held ? newId() : null;
  const contentType = spec.contentType ?? 'text/plain';
  await inTenant(
    s,
    `insert into tenant.file_objects
       (tenant_id, id, kind, name, content_type, size, sha256, status, uploaded_by, type_id,
        record_id, field_id, attached_at, deleted_at, created_at)
     values ($1::uuid, $2::uuid, $3, $4, $5, $6::bigint, $7, $8, $9::uuid, $10::uuid, $10::uuid,
             $10::uuid, case when $11 then now() end, case when $12 then now() end,
             now() - $13::interval)`,
    [
      s.tenantId,
      id,
      spec.kind ?? 'attachment',
      spec.name ?? 'note.txt',
      contentType,
      bytes?.byteLength ?? 10,
      bytes && spec.hash !== false ? sha256Hex(bytes) : null,
      spec.status ?? 'clean',
      spec.by,
      held,
      spec.held === true || spec.attachedOnly === true,
      spec.deleted ?? false,
      spec.age ?? '0 seconds',
    ],
  );
  if (bytes) {
    await objectStore()?.write({ tenantId: s.tenantId, fileId: id, contentType, bytes });
  }
  return id;
}

/** A record claims the file, as `claimFiles` of the record store does. */
export const claim = (s: Space, fileId: string) =>
  inTenant(
    s,
    `update tenant.file_objects
        set type_id = $2::uuid, record_id = $2::uuid, field_id = $2::uuid, attached_at = now()
      where id = $1::uuid`,
    [fileId, newId()],
  );

export interface GivenRow {
  user_id: string;
  kind: string;
  state: string;
  code: string | null;
  sha256: string | null;
  pages: number | null;
  lines: [number, string][] | null;
  notices: string[];
  /** Hours from the upload to the expiry. */
  hours: number;
}

/** The assistant's row of a file. */
export async function givenRow(s: Space, fileId: string): Promise<GivenRow | undefined> {
  const rows = await inTenant<GivenRow>(
    s,
    `select a.user_id::text as user_id, a.kind, a.state, a.code, a.sha256, a.pages, a.lines,
            a.notices, (extract(epoch from a.expires_at - f.created_at) / 3600)::float8 as hours
       from tenant.assistant_files a join tenant.file_objects f on f.id = a.file_id
      where a.file_id = $1::uuid`,
    [fileId],
  );
  return rows[0];
}

/** Puts a read text with the assistant, whatever the state of the file. */
export const giveBySql = (s: Space, fileId: string, userId: string, expiresIn = '20 hours') =>
  inTenant(
    s,
    `insert into tenant.assistant_files
       (tenant_id, file_id, user_id, kind, state, pages, lines, expires_at)
     values ($1::uuid, $2::uuid, $3::uuid, 'text', 'ready', 1, '[[1, "kept line"]]',
             now() + $4::interval)`,
    [s.tenantId, fileId, userId, expiresIn],
  );

export interface Written {
  what: string;
  detail: unknown;
}

/** What the assistant's changes wrote into the audit log and the outbox, oldest first. */
export async function written(s: { tenantId: string }): Promise<{
  audit: Written[];
  events: Written[];
}> {
  const audit = await inTenant<Written>(
    s,
    `select action as what, detail from tenant.audit_log
      where action like 'assistantFiles.%' order by at, id`,
  );
  const events = await inTenant<Written>(
    s,
    `select topic as what, payload as detail from tenant.outbox
      where topic like 'assistantFiles.%' order by created_at, id`,
  );
  return { audit, events };
}

/** The context code inside the server gives to the functions of `store.ts`. */
export const contextOf = (s: Space, who: Person): FilesContext =>
  ({
    db: getTenantDb(s.tenantId),
    user: { id: who.id, email: '', name: '' },
    actor: { userId: who.id, staffId: null, requestId: 'assistant-files-test' },
    session: { supportStaffId: null },
    headers: new Headers(),
    features: BOTH_FEATURES,
  }) as unknown as FilesContext;
