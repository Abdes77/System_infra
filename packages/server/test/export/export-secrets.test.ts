// What an export of a workspace never holds (chain F): the secrets the product keeps sealed or
// hashed, and who of the staff did something. The secrets are made by the product's own functions
// (a connection, an API key, a directory token, a portal code and its session, a webhook), a real
// export runs, and every entry of its file is searched for the clear text, the hash and the box.
// The columns an archive may hold are named (`export-columns.ts`), so a column nobody named is out:
// the lists are compared with the database's catalog here and are red after a migration that adds
// a table or a column. (Here and not beside the export: staff code may import nothing that opens a
// secret box, `staff-opens-no-box` of the imports check.)
import { createHash } from 'node:crypto';
import type { ConfigObject } from '@erp/config';
import { commitVersion } from '@erp/config/server';
import { getTenantDb, TRANSIENT_TABLES, UNEXPORTED_PERSONAL_TABLES } from '@erp/db';
import { newId } from '@erp/db/id';
import { closeConnections, restoreProcessEnv, withConn } from '@erp/db/testing';
import { setUserRoles } from '@erp/permissions/server';
import { commitStaffRead } from '@erp/server/experiments';
import { seedPortalUser, seedTenant } from '@erp/server/testing';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { AUTH_COLUMNS } from '../../../server-admin/src/auth/tenant-data.ts';
import {
  createExportRunner,
  DERIVED_TABLES,
  type ExportSource,
  exportKeyOf,
  liveSource,
  PLATFORM_COLUMNS_LEFT_OUT,
  RECORDINGS_TABLE,
} from '../../../server-admin/src/lifecycle/export.ts';
import {
  COLUMNS_LEFT_OUT,
  EXPORT_RULE,
  REPLACED_VALUES,
  TENANT_COLUMNS,
} from '../../../server-admin/src/lifecycle/export-columns.ts';
import { createOperation } from '../../../server-admin/src/lifecycle/operations.ts';
import { opsStore } from '../../../server-admin/src/lifecycle/ops-store.ts';
import { tarEntry } from '../../../server-admin/src/lifecycle/tar.ts';
import { openWriter } from '../../../server-admin/src/lifecycle/writer.ts';
import {
  inTenant,
  stubStores,
  unique,
} from '../../../server-admin/test/lifecycle/delete-support.ts';
import {
  type Archive,
  exportedFile,
  lines,
  readArchive,
  runExport,
} from '../../../server-admin/test/lifecycle/export-support.ts';
import { createApiKey } from '../../src/api-keys/store.ts';
import { createConnection } from '../../src/connectors/store.ts';
import { startSignIn, verifySignIn } from '../../src/portal/signin.ts';
import { createScimToken } from '../../src/scim/tokens.ts';
import { createEndpoint } from '../../src/webhooks/store.ts';

// This file shares its worker: it starts and ends with fresh modules (vitest.config.ts).
const envBefore = vi.hoisted(() => {
  vi.resetModules();
  return { ...process.env };
});
afterAll(async () => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
  restoreProcessEnv(envBefore);
  await closeConnections();
  vi.resetModules();
});

const START = new Date('2026-12-23T09:00:00.000Z');
const STAFF = newId();
const STAFF_NAME = 'Kim Staff';
const sha256 = (text: string) => createHash('sha256').update(text).digest('hex');

/** A role that may make API keys. */
const ADMIN = newId();
let ws: { tenantId: string; subdomain: string; host: string; adminId: string };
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
  const address = `${unique('admin')}@example.test`;
  const made = await seedTenant({
    subdomain: unique('xsec'),
    plan: 'standard',
    users: [address],
  });
  ws = { ...made, adminId: made.users[address] as string };
  const { tenantId } = ws;
  const db = getTenantDb(tenantId);
  const system = { userId: null, staffId: null, requestId: 'export-secrets' };
  const role = {
    id: ADMIN,
    kind: 'role',
    key: 'x_admin',
    rev: 1,
    body: { name: { en: 'Admin' }, grants: { manageMembers: true }, rules: {} },
  };
  await commitVersion(db, system, {
    source: 'provision',
    expectedVersion: null,
    pins: [],
    doc: { schemaVersion: 1, objects: [role as unknown as ConfigObject] },
  });
  await setUserRoles(db, system, ws.adminId, [ADMIN]);
  const actor = { ...system, userId: ws.adminId };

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
    roleId: ADMIN,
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
      roleId: ADMIN,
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
        subdomain: ws.subdomain,
        host: ws.host,
        databaseId: 'main',
        region: 'eu',
        branding: {},
      },
      db: getTenantDb(tenantId),
      requestId: 'export-secrets',
      email,
      network: null,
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
  await withConn('migrator', 'platform', (c) =>
    c.query(
      `insert into platform.tenant_overrides (tenant_id, features)
       values ($1::uuid, '{"notifications.inbox": true}'::jsonb)
       on conflict (tenant_id) do update
         set features = platform.tenant_overrides.features || excluded.features`,
      [tenantId],
    ),
  );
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
    // The audit row of `routes/handoff.ts`: its detail is the whole row. In both logs: a database
    // whose log was moved writes to the second.
    for (const log of ['audit_log', 'audit_log_v2']) {
      await q(
        `insert into tenant.${log} (tenant_id, id, actor_user_id, actor_staff_id, action,
         object_kind, object_id, detail, request_id)
       values ($1::uuid, $2::uuid, $3::uuid, $4::uuid, 'staff_access.start', 'staff_access', $5,
         jsonb_build_object('staffId', $4::text, 'staffName', $6::text, 'n', 12345678901234567890),
         'export-secrets')`,
        [tenantId, newId(), actor.userId, STAFF, id, STAFF_NAME],
      );
      // A member's row that names something else than the staff member.
      await q(
        `insert into tenant.${log} (tenant_id, id, actor_user_id, action, object_kind, object_id,
           detail, request_id)
         values ($1::uuid, $2::uuid, $3::uuid, 'test.kept', 'test', 'the-object',
           '{"kept":true}', 'export-secrets')`,
        [tenantId, newId(), actor.userId],
      );
    }
    await q(
      `insert into tenant.record_versions
         (tenant_id, type_id, record_id, version, action, changes, actor_staff_id)
       values ($1::uuid, $2::uuid, $3::uuid, 1, 'update', '{}'::jsonb, $4::uuid)`,
      [tenantId, newId(), newId(), STAFF],
    );
  });

  // Times offered to a user, whose key is the id, and to four visitors of the website, whose key is
  // the hash of the visitor's token. The later the key, the earlier the time: pages (2 rows) that
  // went by the empty value the file has for the key would leave rows out.
  const visitors = ['a', 'b', 'c', 'd'].map((v) => sha256(`visitor ${v} ${tenantId}`)).sort();
  visitors.forEach((hash, i) => {
    secrets[`hash of the token of visitor ${i}`] = hash;
  });
  await inTenant(tenantId, (q) =>
    q(
      `insert into tenant.schedule_offers (tenant_id, caller_kind, caller_key, slot_id, expires_at)
       select $1::uuid, 'website_visitor', hash, '2026-12-24T1' || (4 - n) || ':00Z', now()
         from unnest($2::text[]) with ordinality v (hash, n)
       union all
       select $1::uuid, 'user', $3, '2026-12-24T09:00Z', now()`,
      [tenantId, visitors, actor.userId],
    ),
  );
  // What one of them sent to book a time, and an order, whose name is whole.
  const siteId = newId();
  await inTenant(tenantId, async (q) => {
    await q(`insert into tenant.sites (tenant_id, id, name) values ($1::uuid, $2::uuid, 'Site')`, [
      tenantId,
      siteId,
    ]);
    await q(
      `insert into tenant.site_entries (tenant_id, id, site_id, version_id, page_key, section_id, kind,
         reference, command_id, answers, state, suspect, person_keys, consent)
       select $1::uuid, v.id, $2::uuid, v.id, 'home', 's1', v.kind, v.reference, v.id, '{}'::jsonb,
         'held', false, '{}', 'unknown'
         from (values ($3::uuid, 'booking', $4), ($5::uuid, 'order', 'order 17 b')) v (id, kind, reference)`,
      [tenantId, siteId, newId(), `2026-12-24T13:00Z ${visitors[0]}`, newId()],
    );
  });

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

async function fileOf(id: string): Promise<Archive> {
  const store = opsStore();
  if (!store) throw new Error('no ops store');
  return readArchive(await exportedFile(id, store));
}

async function exported(source?: ExportSource): Promise<Archive> {
  const op = await createOperation(ws.tenantId, 'export', { notBefore: START });
  const runner = createExportRunner(source ? { source, pageRows: 2 } : { pageRows: 2 });
  expect((await runExport(op.id, { runner, start: START })).state).toBe('done');
  return fileOf(op.id);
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
        role_id: ADMIN,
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
    for (const log of ['audit_log', 'audit_log_v2']) {
      const [started, ...more] = rowsOf(log).filter((r) => r.action === 'staff_access.start');
      expect(more, log).toEqual([]);
      expect(started, log).toMatchObject({
        actor_staff_id: 'staff',
        detail: { staffId: 'staff', staffName: STAFF_NAME },
      });
      expect(
        rowsOf(log).find((r) => r.action === 'test.kept'),
        log,
      ).toMatchObject({
        actor_staff_id: null,
        actor_user_id: ws.adminId,
        object_id: 'the-object',
        detail: { kept: true },
      });
    }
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
      ['2026-12-24T09:00Z', ws.adminId],
      ['2026-12-24T13:00Z', null],
      ['2026-12-24T12:00Z', null],
      ['2026-12-24T11:00Z', null],
      ['2026-12-24T10:00Z', null],
    ]);
  });

  it('keeps which time a visitor wanted to book, but not the hash behind it', () => {
    const entries = rowsOf('site_entries').map(({ kind, reference }) => [kind, reference]);
    expect(entries.toSorted()).toEqual([
      ['booking', '2026-12-24T13:00Z'],
      ['order', 'order 17 b'],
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
    const db = liveSource.tenantDb(id, state, newId());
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

describe('an export begun by another release', () => {
  /** An export of a release of before the names began: all tables written, a hash among them. */
  async function oldExport(phase: 'platform' | 'finish', rule?: number) {
    const store = opsStore();
    if (!store) throw new Error('no ops store');
    const op = await createOperation(ws.tenantId, 'export', { notBefore: START });
    const key = exportKeyOf(op);
    const writer = await openWriter(store, key);
    const line = Buffer.from(`{"secret_hash":"${secrets['hash of the API key 0']}"}\n`);
    await writer.append(tarEntry('tenant/api_keys/00001.jsonl', line, 0));
    const at = await writer.checkpoint();
    // A finish that completed before its cursor said so left the whole file.
    if (phase === 'finish') await writer.finish();
    const cursor = {
      phase,
      rule,
      key,
      subdomain: ws.subdomain,
      exportedAt: START.toISOString(),
      snapshot: 'live',
      source: { kind: 'live' },
      writer: at,
      tables: ['api_keys'],
      table: 1,
      after: null,
      entry: 1,
      files: { part: 'objects', after: null },
      counts: { 'tenant.api_keys': 1 },
      entries: { 'tenant.api_keys': 1 },
    };
    await withConn('migrator', 'platform', (c) =>
      c.query('update platform.tenant_operations set cursor = $2::jsonb where id = $1::uuid', [
        op.id,
        JSON.stringify(cursor),
      ]),
    );
    return op;
  }

  it.each([
    ['platform', undefined],
    ['finish', undefined],
    ['platform', EXPORT_RULE + 1],
  ] as const)(
    'starts over from its phase %s when it followed the rule %s, and ends without the hash',
    async (phase, rule) => {
      const op = await oldExport(phase, rule);
      const ran = await runExport(op.id, { runner: createExportRunner(), start: START });
      expect(ran.state).toBe('done');
      const file = await fileOf(op.id);
      expect(file.manifest.counts).toEqual(archive.manifest.counts);
      const hash = secrets['hash of the API key 0'] as string;
      expect([...file.entries].filter(([, data]) => data.includes(hash))).toEqual([]);
    },
  );

  it('goes on past a table that a newer release named and this one does not', async () => {
    const op = await createOperation(ws.tenantId, 'export', { notBefore: START });
    let cut = false;
    const runner = createExportRunner({
      afterAppend: () => {
        if (cut) return;
        cut = true;
        throw new Error('cut');
      },
    });
    await runExport(op.id, { runner, start: START, maxRuns: 1 });
    expect(cut).toBe(true);
    await withConn('migrator', 'platform', (c) =>
      c.query(
        `update platform.tenant_operations
            set cursor = jsonb_set(cursor, '{tables}', '["new_table"]'::jsonb || (cursor->'tables'))
          where id = $1::uuid`,
        [op.id],
      ),
    );
    const later = new Date(START.getTime() + 61_000);
    expect((await runExport(op.id, { runner, start: later })).state).toBe('done');
    expect((await fileOf(op.id)).manifest.counts).toEqual(archive.manifest.counts);
  });
});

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
    // Kept voice recordings are the speaker's alone (server-admin's voice-recordings.test.ts).
    // Who has a personal layer is not told to whoever gets the archive (TUP5).
    const without = [
      ...DERIVED_TABLES,
      ...TRANSIENT_TABLES,
      RECORDINGS_TABLE,
      ...UNEXPORTED_PERSONAL_TABLES,
    ];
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

  // Naming a column is not enough to give it away: whoever adds one that looks like a secret or
  // like a member of staff says here that it is neither, or leaves it out, or replaces it.
  const SUSPECT =
    /secret|token|hash|_box$|staff|waived_by|endpoint|route_key|caller_key|password|credential|signature|nonce|private_key|digest/;
  const HARMLESS = [
    'ai_conversations.tokens', // how many the model used, as in the next three
    'ai_messages.tokens',
    'automation_units.tokens',
    'inbox_ai_turns.tokens',
    'computed_fields.formula_hash', // hashes of plain data or of a definition
    'email_messages.recipient_hash',
    'email_suppressions.address_hash',
    'inbox_lead_assessments.assessment_hash', // of the last assessment, to tell whether it changed
    'inbox_widget_sessions.ip_hash',
    'intake_links.content_hash', // of an imported row
    'knowledge_crawl_pages.content_hash',
    'knowledge_crawl_pages.url_hash',
    'record_unique_keys.value_hash',
    'totals_rollups.def_hash',
    'workflow_definitions.hash',
    'workflow_runs.def_hash',
    'inbox_channels.secret_names', // the names of the secrets
    'integration_connections.secret_names',
    'script_invocations.token_expires_at',
    'sso_domains.token', // stands in the public DNS
    'ai_conversations.access_digest', // of the rights a chat was begun with
    'workflow_hook_receipts.digest', // of a call already used
    'notification_users.digest_hour', // when the daily mail goes out, and last did
    'notification_users.last_digest_on',
    'staff_access.staff_name', // the workspace is shown it
    'webhook_deliveries.endpoint_id', // the id of a row
  ];

  it('is no secret and no member of staff, going by its name, and nothing else is out', () => {
    const suspects = Object.entries(TENANT_COLUMNS)
      .flatMap(([table, names]) => names.split(' ').map((column) => ({ table, column })))
      .filter(({ column }) => SUSPECT.test(column))
      .filter(
        ({ table, column }) =>
          !REPLACED_VALUES.some((r) => r.table === table && r.column === column),
      )
      .map(({ table, column }) => `${table}.${column}`);
    expect(suspects.sort()).toEqual([...HARMLESS].sort());
    // The other way round: what the customer wrote is not left out by mistake.
    expect(
      COLUMNS_LEFT_OUT.filter(({ column }) => !SUSPECT.test(column)).map(
        ({ table, column }) => `${table}.${column}`,
      ),
    ).toEqual([
      'ads_charges.payment_url', // the address of an open payment page
      'ads_funds.note', // the reason staff wrote for a correction, for our own books
      'files.bytes', // the bytes are entries of their own
      'payments.session_url', // the address of an open payment page: who knows it can open it
      'site_entries.command_id', // the id in the ticket of a sending
      'site_entries.person_keys', // hashes of what stands in `answers`
    ]);
  });

  it('is asked of the sign-in tables too', async () => {
    // Of the person behind a member: the name and the address, never the account.
    const members = lines(archive.entries.get('auth/members.jsonl'));
    expect(members.length).toBeGreaterThan(0);
    for (const row of members) {
      expect(Object.keys(row).sort()).toEqual(
        [...AUTH_COLUMNS.member, 'user_email', 'user_name'].sort(),
      );
    }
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
