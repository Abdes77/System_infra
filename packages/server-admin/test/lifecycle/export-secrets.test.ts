// What an export of a workspace never holds (chain F): the secrets the product keeps sealed or
// hashed, and who of the staff did something. The secrets are made by the product's own functions
// (a connection, an API key, a directory token, a portal code and its session, a webhook), a real
// export runs, and every entry of its file is searched for the clear text, the hash and the box.
// The columns an archive may hold are named (`export-columns.ts`), so a column nobody named is out:
// the lists are compared with the database's catalog here and are red after a migration that adds
// a table or a column.
import { createHash } from 'node:crypto';
import { getTenantDb, TRANSIENT_TABLES } from '@erp/db';
import { newId } from '@erp/db/id';
import { withConn } from '@erp/db/testing';
import { commitStaffRead } from '@erp/server/experiments';
import { grantTenantFeature, seedPortalUser } from '@erp/server/testing';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { createApiKey } from '../../../server/src/api-keys/store.ts';
import { createConnection } from '../../../server/src/connectors/store.ts';
import { startSignIn, verifySignIn } from '../../../server/src/portal/signin.ts';
import { createScimToken } from '../../../server/src/scim/tokens.ts';
import { createEndpoint } from '../../../server/src/webhooks/store.ts';
import { crmWorkspace, ROLE_IDS, type Workspace } from '../../../server/test/procedures/support.ts';
import { AUTH_COLUMNS } from '../../src/auth/tenant-data.ts';
import {
  createExportRunner,
  DERIVED_TABLES,
  type ExportSource,
  liveSource,
  PLATFORM_COLUMNS_LEFT_OUT,
} from '../../src/lifecycle/export.ts';
import {
  COLUMNS_LEFT_OUT,
  REPLACED_VALUES,
  TENANT_COLUMNS,
} from '../../src/lifecycle/export-columns.ts';
import { createOperation } from '../../src/lifecycle/operations.ts';
import { opsStore } from '../../src/lifecycle/ops-store.ts';
import { inTenant, stubStores } from './delete-support.ts';
import { type Archive, exportedFile, lines, readArchive, runExport } from './export-support.ts';

const START = new Date('2026-12-23T09:00:00.000Z');
const STAFF = newId();
const STAFF_NAME = 'Kim Staff';
const sha256 = (text: string) => createHash('sha256').update(text).digest('hex');

let ws: Workspace;
let archive: Archive;
/** What must be in no entry, by what it is. */
const secrets: Record<string, string> = {};

const rowsOf = (table: string) =>
  archive.names
    .filter((n) => n.startsWith(`tenant/${table}/`))
    .flatMap((n) => lines(archive.entries.get(n)));

async function storedText(tenantId: string, text: string): Promise<string[]> {
  const rows: string[] = [];
  await inTenant(tenantId, async (q) => {
    for (const row of await q(text, [tenantId])) rows.push(String(Object.values(row)[0]));
  });
  return rows;
}

/** Every text of a sealed box: its key id, its nonce, its bytes. Short ones say nothing. */
function sealedTexts(box: string): string[] {
  const found: string[] = [];
  const walk = (value: unknown): void => {
    if (typeof value === 'string') {
      if (value.length >= 16) found.push(value);
    } else if (value && typeof value === 'object') Object.values(value).forEach(walk);
  };
  walk(JSON.parse(box));
  return found;
}

beforeAll(async () => {
  stubStores();
  ws = await crmWorkspace();
  const { tenantId, db } = ws;
  const actor = { userId: ws.members.admin.userId, staffId: null, requestId: 'export-secrets' };

  secrets['the secret of a connection'] = `tok-${newId()}`;
  await createConnection(
    db,
    actor,
    {
      id: newId(),
      key: 'outside',
      name: 'Outside',
      connector: 'http',
      settings: { baseUrl: 'https://api.example.com/v1', auth: 'bearer' },
      secrets: { token: secrets['the secret of a connection'] },
    },
    { features: ['connectors.http'] },
  );
  const key = await createApiKey(db, actor, {
    id: newId(),
    name: 'Reports',
    roleId: ROLE_IDS.admin,
    limit: 10,
  });
  secrets['an API key'] = key.key;
  secrets['the secret of an API key'] = key.key.slice(-43);
  const scim = await createScimToken(db, actor, 'Directory');
  secrets['a directory token'] = scim.token;
  const hook = await createEndpoint(
    db,
    actor,
    {
      id: newId(),
      name: 'Receiver',
      url: 'https://receiver.example.test/hook',
      host: 'receiver.example.test',
      events: ['record.created'],
      typeIds: null,
      roleId: ROLE_IDS.admin,
    },
    10,
  );
  secrets['the signing secret of a webhook'] = hook.secret;

  const email = `p${newId()}@example.test`;
  await seedPortalUser({ tenantId, email, status: 'active' });
  const signIn = async () => {
    let code = '';
    const started = await startSignIn({
      tenant: {
        id: tenantId,
        name: 'Portal',
        subdomain: ws.host.split('.')[0] as string,
        host: ws.host,
        databaseId: 'main',
        region: 'eu',
        branding: {},
      },
      db: getTenantDb(tenantId),
      requestId: 'export-secrets',
      email,
      minMs: 0,
      sleep: async () => {},
      send: async (input) => {
        code = input.code;
      },
    });
    return { challengeId: started.challengeId, code };
  };
  const first = await signIn();
  const session = await verifySignIn({
    db: getTenantDb(tenantId),
    requestId: 'export-secrets',
    ...first,
    host: ws.host,
    userAgent: null,
  });
  if (!session.ok) throw new Error('the portal user did not sign in');
  secrets['the token of a portal session'] = session.token;
  await signIn();

  // Staff looked at the workspace's tests (its admins are told), and opened it as one of its users.
  await grantTenantFeature(tenantId, 'notifications.inbox');
  await commitStaffRead(
    getTenantDb(tenantId, 'admin'),
    { staffId: STAFF, requestId: 'export-secrets' },
    START,
  );
  await inTenant(tenantId, async (q) => {
    const id = newId();
    await q(
      `insert into tenant.staff_access
         (tenant_id, id, handoff_id, staff_id, staff_name, user_id, started_at, expires_at)
       values ($1::uuid, $2::uuid, $3::uuid, $4::uuid, $5, $6::uuid, now(), now())`,
      [tenantId, id, newId(), STAFF, STAFF_NAME, actor.userId],
    );
    // The audit row of `routes/handoff.ts`: its detail is the whole row.
    await q(
      `insert into tenant.audit_log (tenant_id, id, actor_user_id, actor_staff_id, action,
         object_kind, object_id, detail, request_id)
       values ($1::uuid, $2::uuid, $3::uuid, $4::uuid, 'staff_access.start', 'staff_access', $5,
         jsonb_build_object('staffId', $4::text, 'staffName', $6::text, 'n', 12345678901234567890),
         'export-secrets')`,
      [tenantId, newId(), actor.userId, STAFF, id, STAFF_NAME],
    );
    await q(
      `insert into tenant.record_versions
         (tenant_id, type_id, record_id, version, action, changes, actor_staff_id)
       values ($1::uuid, $2::uuid, $3::uuid, 1, 'update', '{}'::jsonb, $4::uuid)`,
      [tenantId, newId(), newId(), STAFF],
    );
  });

  // Times offered to a visitor of the website, whose key is the hash of the visitor's token, and to
  // a lead, whose key is its id.
  secrets['hash of the token of a visitor'] = sha256('visitor');
  await inTenant(tenantId, (q) =>
    q(
      `insert into tenant.schedule_offers (tenant_id, caller_kind, caller_key, slot_id, expires_at)
       values ($1::uuid, 'website_visitor', $2, 'slot-visitor', now()),
              ($1::uuid, 'user', $3, 'slot-user', now())`,
      [tenantId, sha256('visitor'), actor.userId],
    ),
  );

  // The hashes and boxes as the database holds them.
  const stored: [string, string][] = [
    ['hash of the API key', 'select secret_hash from tenant.api_keys where tenant_id = $1'],
    [
      'hash of the directory token',
      'select token_hash from tenant.scim_tokens where tenant_id = $1',
    ],
    ['hash of a portal code', 'select code_hash from tenant.portal_codes where tenant_id = $1'],
    [
      'hash of a portal session',
      'select token_hash from tenant.portal_sessions where tenant_id = $1',
    ],
  ];
  for (const [what, text] of stored) {
    const values = await storedText(tenantId, text);
    expect(values.length, what).toBeGreaterThan(0);
    values.forEach((value, i) => {
      secrets[`${what} ${i}`] = value;
    });
  }
  for (const table of ['integration_connections', 'webhook_endpoints']) {
    const [box] = await storedText(
      tenantId,
      `select secret_box::text from tenant.${table} where tenant_id = $1`,
    );
    const texts = sealedTexts(String(box));
    expect(texts.length, table).toBeGreaterThan(0);
    texts.forEach((value, i) => {
      secrets[`sealed box of ${table} ${i}`] = value;
    });
  }
  secrets['hash of a directory token, made here'] = sha256(scim.token);

  archive = await exported();
}, 120_000);

async function exported(source?: ExportSource): Promise<Archive> {
  const op = await createOperation(ws.tenantId, 'export', { notBefore: START });
  const runner = createExportRunner(source ? { source, pageRows: 2 } : { pageRows: 2 });
  expect((await runExport(op.id, { runner, start: START })).state).toBe('done');
  const store = opsStore();
  if (!store) throw new Error('no ops store');
  return readArchive(await exportedFile(op.id, store));
}

afterAll(() => {
  vi.unstubAllEnvs();
});

/** The entries that hold `value`, in their name or their bytes. */
const entriesWith = (value: string): string[] =>
  [...archive.entries]
    .filter(([name, data]) => name.includes(value) || data.includes(value))
    .map(([name]) => name);

describe('the secrets of a workspace and its export', () => {
  it('are in no entry: not in clear, not hashed, not sealed', () => {
    expect(Object.keys(secrets).length).toBeGreaterThanOrEqual(14);
    const found = Object.entries(secrets)
      .map(([what, value]) => [what, entriesWith(value)] as const)
      .filter(([, names]) => names.length > 0);
    expect(found).toEqual([]);
  });

  it('leaves the rows themselves in: names, ids and times are the customer’s own', () => {
    expect(rowsOf('api_keys')).toEqual([
      expect.objectContaining({
        name: 'Reports',
        role_id: ROLE_IDS.admin,
        last4: expect.any(String),
      }),
    ]);
    expect(rowsOf('scim_tokens')).toEqual([expect.objectContaining({ name: 'Directory' })]);
    expect(rowsOf('integration_connections')).toEqual([
      expect.objectContaining({ key: 'outside', secret_names: ['token'] }),
    ]);
    expect(rowsOf('webhook_endpoints')).toEqual([
      expect.objectContaining({ url: 'https://receiver.example.test/hook' }),
    ]);
    expect(rowsOf('portal_codes')).toHaveLength(2);
    expect(rowsOf('portal_sessions')).toHaveLength(1);
  });

  it('names no staff member by id: the word staff stands for it, and an empty one stays empty', async () => {
    expect(entriesWith(STAFF)).toEqual([]);
    const audit = [...rowsOf('audit_log'), ...rowsOf('audit_log_v2')];
    const looked = audit.find((r) => r.object_kind === 'staff');
    expect(looked).toMatchObject({
      actor_staff_id: 'staff',
      object_id: 'staff',
      actor_user_id: null,
    });
    expect(audit.find((r) => r.action === 'staff_access.start')).toMatchObject({
      actor_staff_id: 'staff',
      detail: { staffId: 'staff', staffName: STAFF_NAME },
    });
    const byMember = audit.find((r) => r.action === 'api_key.create');
    expect(byMember).toMatchObject({ actor_staff_id: null, object_kind: 'api_key' });
    expect(rowsOf('staff_access')).toEqual([
      expect.objectContaining({ staff_id: 'staff', staff_name: STAFF_NAME }),
    ]);
    expect(rowsOf('record_versions').map((r) => r.actor_staff_id)).toContain('staff');
    const [notice] = rowsOf('notifications').filter((r) => r.kind === 'staff.read_tests');
    expect(notice?.dedupe_key).toBe('staff.read_tests:staff:2026-12-23');
  });

  it('keeps who a time was offered to, but not the hash of a visitor’s token', () => {
    expect(
      rowsOf('schedule_offers').map(({ slot_id, caller_key }) => [slot_id, caller_key]),
    ).toEqual([
      ['slot-user', ws.members.admin.userId],
      ['slot-visitor', null],
    ]);
  });

  it('says in the manifest what is left out and what is replaced', () => {
    const { leftOut, replaced } = archive.manifest;
    for (const { table, column } of COLUMNS_LEFT_OUT) {
      expect(leftOut).toContainEqual({ table: `tenant.${table}`, column });
    }
    for (const { table, column } of PLATFORM_COLUMNS_LEFT_OUT) {
      expect(leftOut).toContainEqual({ table: `platform.${table}`, column });
    }
    for (const table of ['record_index', 'restore_stage']) {
      expect(leftOut).toContainEqual({ table: `tenant.${table}`, column: null });
    }
    // Every column of it is decided: nothing is out that no list names.
    const columns = leftOut.filter((c) => c.column !== null);
    expect(columns).toHaveLength(COLUMNS_LEFT_OUT.length + PLATFORM_COLUMNS_LEFT_OUT.length);
    expect(replaced).toHaveLength(REPLACED_VALUES.length);
    expect(replaced).toContainEqual({ table: 'tenant.audit_log', column: 'actor_staff_id' });
    expect(archive.manifest.format).toBe(2);
  });
});

/** The live database with a table and a column in its catalog that nobody has named yet. */
const withNews: ExportSource = {
  ...liveSource,
  tenantDb: (id, state) => {
    const db = liveSource.tenantDb(id, state);
    return {
      read: (fn) =>
        db.read((tx) =>
          fn({
            ...tx,
            query: async (text, params) => {
              const rows = (await tx.query(text, params)) as Record<string, unknown>[];
              if (!text.includes('pg_class') && !text.includes('pg_attribute'))
                return rows as never;
              if (text.includes('array_agg(a.attname')) {
                for (const row of rows) {
                  if (row.name === 'api_keys') (row.columns as string[]).push('new_secret');
                }
                rows.push({ name: 'new_table', columns: ['tenant_id', 'new_secret'] });
              } else if (text.includes('relkind')) rows.push({ name: 'new_table' });
              else if (!text.includes('indisprimary')) rows.push({ column: 'new_secret' });
              return rows as never;
            },
          }),
        ),
    };
  },
};

describe('a table or a column nobody has named', () => {
  it('is not in the archive at run time, and the manifest says so', async () => {
    // A name taken from the catalog into a query would fail the export: neither exists.
    const { manifest, names } = await exported(withNews);
    expect(names.filter((n) => n.includes('new_table'))).toEqual([]);
    expect(manifest.counts).not.toHaveProperty(['tenant.new_table']);
    expect(manifest.leftOut).toContainEqual({ table: 'tenant.new_table', column: null });
    expect(manifest.leftOut).toContainEqual({ table: 'tenant.api_keys', column: 'new_secret' });
  });

  it('turns this red until it is named in export-columns.ts: the lists are the catalog’s', async () => {
    const rows = await withConn('migrator', 'tenant', (c) =>
      c.query<{ name: string; columns: string[] }>(
        `select c.relname::text as name, array_agg(a.attname::text order by a.attname) as columns
           from pg_class c
           join pg_namespace n on n.oid = c.relnamespace
           join pg_attribute a on a.attrelid = c.oid and a.attnum > 0 and not a.attisdropped
          where n.nspname = 'tenant' and c.relkind in ('r', 'p')
          group by c.relname order by c.relname`,
      ),
    );
    const without = [...DERIVED_TABLES, ...TRANSIENT_TABLES];
    const inDatabase = rows.filter((r) => !without.includes(r.name));
    // Red for a new table: give it a line in TENANT_COLUMNS.
    expect(Object.keys(TENANT_COLUMNS).sort()).toEqual(inDatabase.map((r) => r.name).sort());
    for (const { name, columns } of inDatabase) {
      const left = COLUMNS_LEFT_OUT.filter((c) => c.table === name).map((c) => c.column);
      const named = (TENANT_COLUMNS[name] as string).split(' ');
      // Red for a new column: name it in TENANT_COLUMNS or in COLUMNS_LEFT_OUT.
      expect([...named, ...left].sort(), name).toEqual([...columns].sort());
    }
    for (const { table, column } of REPLACED_VALUES) {
      expect(TENANT_COLUMNS[table]?.split(' '), `${table}.${column}`).toContain(column);
    }
    expect(COLUMNS_LEFT_OUT.filter((c) => !(c.table in TENANT_COLUMNS))).toEqual([]);
  });

  it('is asked of the sign-in tables too', async () => {
    for (const [table, columns] of Object.entries(AUTH_COLUMNS)) {
      const rows = await withConn('admin', 'platform', (c) =>
        c.query<{ name: string }>(
          `select attname::text as name from pg_attribute
            where attrelid = $1::regclass and attnum > 0 and not attisdropped`,
          [`auth.${table}`],
        ),
      );
      expect([...columns].sort(), table).toEqual(rows.map((r) => r.name).sort());
    }
  });
});
