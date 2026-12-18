// The two script functions of platform migration 1901 (T19AS10, docs/design/part-19.md 2.10 and
// 3.1; docs/contracts/tenancy.md §3): `script_run_target` and `scripts_of_tenant`, called as
// erp_client through `platformApi()`. They find a script of the tenant they are given (by id or by
// key) and nothing of another tenant; their version members come from the active version only;
// `deployed_as` only while a deployment of that version is live; `blocked` and `killed` from the
// policy and the script. Neither returns a script's source or compiled code, and erp_client reads
// no `platform.script*` table itself.
import { describe, expect, it } from 'vitest';
import { type DbRole, type JsonObject, PlatformApiError } from '../src/contract.ts';
import { newId } from '../src/id.ts';
import { platformApi } from '../src/platform-api.ts';
import { createTestTenant, newTenantId, withConn } from '../src/testing.ts';

const NAMES = ['script_run_target', 'scripts_of_tenant'];
const pa = (role: DbRole = 'client') => platformApi(role);
const sql = (text: string, params: unknown[] = [], role: DbRole = 'migrator') =>
  withConn(role, 'platform', (c) => c.query(text, params));
/** The PlatformApiError code a call fails with, the SQLSTATE of another error, or 'resolved'. */
const failure = (p: Promise<unknown>): Promise<string> =>
  p.then(
    () => 'resolved',
    (e: unknown) =>
      e instanceof PlatformApiError ? e.code : String((e as { code?: unknown }).code ?? e),
  );

/** Inserts a `platform.<table>` row given as JSON (columns cast by PostgreSQL), as the migrator. */
const put = async (table: string, row: JsonObject): Promise<void> => {
  const cols = Object.keys(row).join(', ');
  await sql(
    `insert into platform.${table} (${cols})
     select ${cols} from jsonb_populate_record(null::platform.${table}, $1::jsonb)`,
    [JSON.stringify(row)],
  );
};

/** A script of the tenant; returns its id. */
async function seedScript(tenantId: string, key: string, over: JsonObject = {}): Promise<string> {
  const id = newId();
  await put('scripts', {
    id,
    tenant_id: tenantId,
    key,
    name: `Script ${key}`,
    purpose: `What ${key} is for.`,
    created_by: newId(),
    updated_by: newId(),
    ...over,
  });
  return id;
}

/** A version of the script; returns its id. Its code is marked so a leak would show. */
async function seedVersion(
  scriptId: string,
  tenantId: string,
  number: number,
  state: string,
  over: JsonObject = {},
): Promise<string> {
  const id = newId();
  await put('script_versions', {
    id,
    script_id: scriptId,
    tenant_id: tenantId,
    number,
    state,
    source: `export default () => 'SOURCE-${id}'`,
    compiled: `module.exports = () => 'COMPILED-${id}'`,
    author_id: newId(),
    author_name: 'Ada',
    ...over,
  });
  return id;
}

const deploy = (tenantId: string, versionId: string): Promise<void> =>
  put('script_deployments', {
    name: `erp-s-${versionId.replaceAll('-', '')}`,
    tenant_id: tenantId,
    version_id: versionId,
  });

const activeMembers = (over: JsonObject = {}): JsonObject => ({
  role_id: newId(),
  role_key: 'warehouse_sync',
  role_hash: 'a'.repeat(64),
  connections: [
    { key: 'erp_a', host: 'a.example.test' },
    { key: 'erp_b', host: 'b.example.test' },
  ],
  limits: { wallMs: 10000, calls: 50 },
  submitted_at: new Date().toISOString(),
  approval: 'second_staff',
  activated_at: new Date().toISOString(),
  ...over,
});

/** The columns `returns table (...)` names for a function, in order. */
const resultColumns = async (name: string): Promise<string[]> =>
  (
    await sql(
      `select u.n::text as n
         from pg_proc p join pg_namespace s on s.oid = p.pronamespace,
              unnest(p.proargnames, p.proargmodes::text[]) with ordinality u(n, m, i)
        where s.nspname = 'platform_api' and p.proname = $1 and u.m = 't'
        order by u.i`,
      [name],
    )
  ).map((r) => String(r.n));

describe('the script functions, as erp_client', () => {
  it('are security definer with pg_temp last, granted to erp_client and erp_admin by name only', async () => {
    const rows = await sql(
      `select p.proname::text as name, p.prosecdef as definer,
              pg_get_userbyid(p.proowner)::text as owner,
              array_to_string(p.proconfig, ';') as config,
              has_function_privilege('erp_client', p.oid, 'EXECUTE') as client,
              has_function_privilege('erp_admin', p.oid, 'EXECUTE') as admin,
              coalesce((select bool_or(a.grantee = 0) from aclexplode(p.proacl) a), false)
                as public
         from pg_proc p join pg_namespace n on n.oid = p.pronamespace
        where n.nspname = 'platform_api' and p.proname = any($1::text[]) order by 1`,
      [`{${NAMES.join(',')}}`],
    );
    expect(rows.map((r) => r.name)).toEqual(NAMES);
    for (const r of rows) {
      expect(r, String(r.name)).toMatchObject({
        definer: true,
        owner: 'erp_migrator',
        config: 'search_path=pg_catalog, platform, pg_temp',
        client: true,
        admin: true,
        public: false,
      });
    }
  });

  it('return exactly the expected columns: never source or compiled', async () => {
    expect(await resultColumns('script_run_target')).toEqual([
      'script_id',
      'key',
      'name',
      'version_id',
      'number',
      'deployed_as',
      'role_id',
      'role_key',
      'role_hash',
      'connections',
      'limits',
      'killed',
      'blocked',
    ]);
    expect(await resultColumns('scripts_of_tenant')).toEqual([
      'key',
      'name',
      'purpose',
      'role_key',
      'hosts',
      'number',
      'approval',
      'activated_at',
      'killed',
      'blocked',
    ]);
    // Neither body reads the code columns at all.
    const bodies = await sql(
      `select p.prosrc::text as src from pg_proc p join pg_namespace n on n.oid = p.pronamespace
        where n.nspname = 'platform_api' and p.proname = any($1::text[])`,
      [`{${NAMES.join(',')}}`],
    );
    expect(bodies).toHaveLength(2);
    for (const b of bodies) expect(String(b.src)).not.toMatch(/\b(source|compiled)\b/);
  });

  it('erp_client gets 42501 on every platform.script* table and may execute both functions', async () => {
    const tables = (
      await sql(
        `select c.relname::text as t from pg_class c join pg_namespace n on n.oid = c.relnamespace
          where n.nspname = 'platform' and c.relkind = 'r' and c.relname like 'script%'
          order by 1`,
      )
    ).map((r) => String(r.t));
    expect(tables).toEqual([
      'script_deployments',
      'script_operations',
      'script_settings',
      'script_tenant_policy',
      'script_versions',
      'scripts',
    ]);
    for (const t of tables) {
      expect(await failure(sql(`select 1 from platform.${t}`, [], 'client')), t).toBe('42501');
    }
    const tenant = newTenantId();
    expect(await pa('client').script_run_target(tenant, null, 'nothing_here')).toBeNull();
    expect(await pa('client').scripts_of_tenant(tenant)).toEqual([]);
    expect(await pa('admin').scripts_of_tenant(tenant)).toEqual([]);
  });

  it('finds the script by id and by key, nothing of another tenant, nothing for an unknown one', async () => {
    const [a, b] = [await createTestTenant(), await createTestTenant()];
    const sa = await seedScript(a.tenantId, 'sync_orders');
    const sb = await seedScript(b.tenantId, 'sync_orders');
    const sbOnly = await seedScript(b.tenantId, 'b_only');

    const byId = await pa().script_run_target(a.tenantId, sa, null);
    expect(byId).toMatchObject({ scriptId: sa, key: 'sync_orders', name: 'Script sync_orders' });
    const byKey = await pa().script_run_target(a.tenantId, null, 'sync_orders');
    expect(byKey).toEqual(byId);
    // The id wins over the key when both are given.
    expect((await pa().script_run_target(a.tenantId, sa, 'other_key'))?.scriptId).toBe(sa);

    // B's script id, or a key only B has, with A's tenant: no row; the same key is A's own script.
    expect(await pa().script_run_target(a.tenantId, sb, null)).toBeNull();
    expect(await pa().script_run_target(a.tenantId, sbOnly, 'sync_orders')).toBeNull();
    expect(await pa().script_run_target(a.tenantId, null, 'b_only')).toBeNull();
    expect((await pa().script_run_target(b.tenantId, null, 'sync_orders'))?.scriptId).toBe(sb);

    // Unknown script, unknown tenant, neither id nor key: no row.
    expect(await pa().script_run_target(a.tenantId, newId(), null)).toBeNull();
    expect(await pa().script_run_target(a.tenantId, null, 'no_such_key')).toBeNull();
    expect(await pa().script_run_target(newTenantId(), sa, null)).toBeNull();
    expect(await pa().script_run_target(a.tenantId, null, null)).toBeNull();
  });

  it('gives the active version members, and nulls while the script has only a draft', async () => {
    const t = await createTestTenant();
    const s = await seedScript(t.tenantId, 'draft_only');
    await seedVersion(s, t.tenantId, 1, 'draft', { role_key: 'x', limits: { calls: 5 } });
    expect(await pa().script_run_target(t.tenantId, s, null)).toEqual({
      scriptId: s,
      key: 'draft_only',
      name: 'Script draft_only',
      versionId: null,
      number: null,
      deployedAs: null,
      roleId: null,
      roleKey: null,
      roleHash: null,
      connections: null,
      limits: null,
      killed: false,
      blocked: false,
    });

    const s2 = await seedScript(t.tenantId, 'with_active');
    const members = activeMembers();
    await seedVersion(s2, t.tenantId, 1, 'superseded', activeMembers({ role_key: 'old_role' }));
    const v2 = await seedVersion(s2, t.tenantId, 2, 'active', members);
    await seedVersion(s2, t.tenantId, 3, 'draft', { role_key: 'draft_role' });
    const target = await pa().script_run_target(t.tenantId, null, 'with_active');
    expect(target).toEqual({
      scriptId: s2,
      key: 'with_active',
      name: 'Script with_active',
      versionId: v2,
      number: 2,
      deployedAs: null,
      roleId: members.role_id,
      roleKey: 'warehouse_sync',
      roleHash: 'a'.repeat(64),
      connections: members.connections,
      limits: members.limits,
      killed: false,
      blocked: false,
    });
    expect(JSON.stringify(target)).not.toMatch(/SOURCE-|COMPILED-/);
  });

  it('names the deployment only while one of the active version is live', async () => {
    const t = await createTestTenant();
    const s = await seedScript(t.tenantId, 'deployed');
    const old = await seedVersion(s, t.tenantId, 1, 'superseded', activeMembers());
    const v = await seedVersion(s, t.tenantId, 2, 'active', activeMembers());
    // A live deployment of a superseded version does not count.
    await deploy(t.tenantId, old);
    expect((await pa().script_run_target(t.tenantId, s, null))?.deployedAs).toBeNull();

    await deploy(t.tenantId, v);
    const hex = v.replaceAll('-', '');
    expect(hex).toMatch(/^[0-9a-f]{32}$/);
    expect((await pa().script_run_target(t.tenantId, s, null))?.deployedAs).toBe(`erp-s-${hex}`);

    await sql(
      'update platform.script_deployments set removed_at = now() where version_id = $1::uuid',
      [v],
    );
    expect((await pa().script_run_target(t.tenantId, s, null))?.deployedAs).toBeNull();
  });

  it('ignores a version or a deployment under the script that names another tenant', async () => {
    // `script_versions.tenant_id` has no key tying it to its script's tenant (design 3.1); a row
    // written with another tenant's id under this script (a writer's slip) is not its version.
    const [t, other] = [await createTestTenant(), await createTestTenant()];
    const s = await seedScript(t.tenantId, 'mixed_rows');
    await seedVersion(s, other.tenantId, 2, 'active', activeMembers({ role_key: 'foreign_role' }));
    const alone = await pa().script_run_target(t.tenantId, s, null);
    expect(alone).toMatchObject({ scriptId: s, versionId: null, number: null, roleKey: null });
    expect(await pa().scripts_of_tenant(t.tenantId)).toEqual([]);
    // Nor does the other tenant reach the script through it.
    expect(await pa().script_run_target(other.tenantId, s, null)).toBeNull();
    expect(await pa().scripts_of_tenant(other.tenantId)).toEqual([]);

    // The script's own active version counts, even below the foreign row's number; a deployment
    // of it written under the other tenant does not.
    const own = await seedVersion(s, t.tenantId, 1, 'active', activeMembers());
    await deploy(other.tenantId, own);
    const target = await pa().script_run_target(t.tenantId, s, null);
    expect(target).toMatchObject({
      versionId: own,
      number: 1,
      roleKey: 'warehouse_sync',
      deployedAs: null,
    });
    const listed = await pa().scripts_of_tenant(t.tenantId);
    expect(listed.map((r) => [r.key, r.number, r.roleKey])).toEqual([
      ['mixed_rows', 1, 'warehouse_sync'],
    ]);
    expect(JSON.stringify([target, listed])).not.toMatch(/foreign_role|SOURCE-|COMPILED-/);
  });

  it('reads blocked from the tenant policy and killed from the script', async () => {
    const t = await createTestTenant();
    const s = await seedScript(t.tenantId, 'flags');
    await seedVersion(s, t.tenantId, 1, 'active', activeMembers());
    const flags = async () => {
      const r = await pa().script_run_target(t.tenantId, s, null);
      const [listed] = await pa().scripts_of_tenant(t.tenantId);
      expect({ killed: listed?.killed, blocked: listed?.blocked }).toEqual({
        killed: r?.killed,
        blocked: r?.blocked,
      });
      return { killed: r?.killed, blocked: r?.blocked };
    };
    expect(await flags()).toEqual({ killed: false, blocked: false });

    await put('script_tenant_policy', {
      tenant_id: t.tenantId,
      blocked: true,
      reason: 'A runaway script, stopped for review.',
      set_by: newId(),
    });
    expect(await flags()).toEqual({ killed: false, blocked: true });
    await sql(
      'update platform.script_tenant_policy set blocked = false where tenant_id = $1::uuid',
      [t.tenantId],
    );
    expect(await flags()).toEqual({ killed: false, blocked: false });

    await sql(
      `update platform.scripts set killed_at = now(), killed_by = $2::uuid,
              kill_reason = 'stopped' where id = $1::uuid`,
      [s, newId()],
    );
    expect(await flags()).toEqual({ killed: true, blocked: false });

    // Another tenant's policy changes nothing here.
    const other = await createTestTenant();
    await put('script_tenant_policy', {
      tenant_id: other.tenantId,
      blocked: true,
      reason: 'Blocked for another tenant only.',
      set_by: newId(),
    });
    expect(await flags()).toEqual({ killed: true, blocked: false });
  });

  it('lists the scripts that have or had an active version, by key, with hosts', async () => {
    const [t, other] = [await createTestTenant(), await createTestTenant()];
    // Inserted out of key order; listed by key.
    const zeta = await seedScript(t.tenantId, 'zeta_sync', { purpose: 'Zeta purpose.' });
    const activatedAt = '2026-12-01T10:00:00.000Z';
    await seedVersion(
      zeta,
      t.tenantId,
      1,
      'active',
      activeMembers({ activated_at: activatedAt, approval: 'step_up' }),
    );
    const draft = await seedScript(t.tenantId, 'beta_draft');
    await seedVersion(draft, t.tenantId, 1, 'draft');
    // Once active, now superseded with no active version: listed, with null version members.
    const once = await seedScript(t.tenantId, 'alpha_once');
    await seedVersion(once, t.tenantId, 1, 'superseded', activeMembers());
    const noHosts = await seedScript(t.tenantId, 'gamma_plain');
    await seedVersion(noHosts, t.tenantId, 1, 'active', activeMembers({ connections: [] }));
    await seedScript(t.tenantId, 'no_versions');
    const theirs = await seedScript(other.tenantId, 'other_tenant');
    await seedVersion(theirs, other.tenantId, 1, 'active', activeMembers());

    const listed = await pa().scripts_of_tenant(t.tenantId);
    expect(listed.map((s) => s.key)).toEqual(['alpha_once', 'gamma_plain', 'zeta_sync']);
    expect(listed[0]).toEqual({
      key: 'alpha_once',
      name: 'Script alpha_once',
      purpose: 'What alpha_once is for.',
      roleKey: null,
      hosts: [],
      number: null,
      approval: null,
      activatedAt: null,
      killed: false,
      blocked: false,
    });
    expect(listed[1]?.hosts).toEqual([]);
    expect(listed[2]).toEqual({
      key: 'zeta_sync',
      name: 'Script zeta_sync',
      purpose: 'Zeta purpose.',
      roleKey: 'warehouse_sync',
      hosts: ['a.example.test', 'b.example.test'],
      number: 1,
      approval: 'step_up',
      activatedAt: new Date(activatedAt),
      killed: false,
      blocked: false,
    });
    expect(JSON.stringify(listed)).not.toMatch(/SOURCE-|COMPILED-|other_tenant/);
    expect((await pa().scripts_of_tenant(other.tenantId)).map((s) => s.key)).toEqual([
      'other_tenant',
    ]);
    expect(await pa().scripts_of_tenant(newTenantId())).toEqual([]);
  });
});
