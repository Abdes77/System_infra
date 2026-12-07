// The tenancy milestone as one piece (S013): the parts of S007 to S012 used together, in every
// tenant database of the run, and the static rules that keep tenant data behind getTenantDb,
// commitChange and tenant_fn.protect.
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join, relative, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { Change, OutboxDelivery, TestTenant } from '../../src/contract.ts';
import { newId } from '../../src/id.ts';
import { commitChange, getTenantDb, processOutbox, resolveTenant } from '../../src/index.ts';
import { createTestTenant, purgeTenant, tenantDatabases, withConn } from '../../src/testing.ts';

const REPO = fileURLToPath(new URL('../../../../', import.meta.url));
const MIGRATIONS = join(REPO, 'packages', 'db', 'migrations');

/**
 * Every file under `root` as a path relative to it, without descending into `node_modules`
 * (walking the linked dependencies only to filter them out afterwards took seconds).
 */
function sourceFiles(root: string): string[] {
  const out: string[] = [];
  const walk = (dir: string, rel: string) => {
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      if (entry.name === 'node_modules') continue;
      const path = rel ? join(rel, entry.name) : entry.name;
      if (entry.isDirectory()) walk(join(dir, entry.name), path);
      else out.push(path);
    }
  };
  walk(root, '');
  return out;
}

describe('the tenancy parts used together, in every tenant database', () => {
  const databases = tenantDatabases();
  const tenants = new Map<string, TestTenant>();
  beforeAll(async () => {
    for (const d of databases) tenants.set(d.id, await createTestTenant({ database: d.id }));
  });
  afterAll(async () => {
    for (const t of tenants.values()) await purgeTenant(t.tenantId);
  });

  const roleChange = (userId: string, roleId: string): Change<string> => ({
    actor: { userId, staffId: null, requestId: `req-${roleId}` },
    action: 'role.assign',
    object: { kind: 'user', id: userId },
    authorize: async () => {},
    validate: async () => {},
    apply: async (tx) => {
      await tx.query(
        'insert into tenant.user_roles (tenant_id, user_id, role_id) values ($1::uuid, $2::uuid, $3::uuid)',
        [tx.tenantId, userId, roleId],
      );
      return roleId;
    },
    audit: (result) => ({ roleId: result }),
    events: (result) => [{ topic: `seam.${result}`, payload: { userId, roleId: result } }],
  });

  it.each(databases.map((d) => d.id))(
    'database %s: host to tenant, a change, its audit and outbox rows, delivery, nothing elsewhere',
    async (databaseId) => {
      const t = tenants.get(databaseId);
      if (!t) throw new Error(`no tenant in ${databaseId}`);

      // Hostname to tenant, with the database the tenant lives in.
      const ref = await resolveTenant(`${t.host.toUpperCase()}:443`);
      expect(ref).toMatchObject({ tenantId: t.tenantId, databaseId, status: 'active' });

      // One change through the write path, read back through the tenant context.
      const db = getTenantDb(t.tenantId);
      const userId = newId();
      const roleId = newId();
      await expect(commitChange(db, roleChange(userId, roleId))).resolves.toBe(roleId);
      const read = await db.read((tx) =>
        tx.query('select user_id, role_id from tenant.user_roles where user_id = $1::uuid', [
          userId,
        ]),
      );
      expect(read).toEqual([{ user_id: userId, role_id: roleId }]);

      // The audit row, read as erp_admin (the client may not read it).
      const audit = await withConn('admin', t.target, async (c) => {
        await c.query('begin');
        await c.query(`select set_config('app.tenant_id', $1, true)`, [t.tenantId]);
        const rows = await c.query(
          'select action, object_kind, object_id, detail, request_id, actor_user_id from tenant.audit_log where object_id = $1',
          [userId],
        );
        await c.query('rollback');
        return rows;
      });
      expect(audit).toEqual([
        {
          action: 'role.assign',
          object_kind: 'user',
          object_id: userId,
          detail: { roleId },
          request_id: `req-${roleId}`,
          actor_user_id: userId,
        },
      ]);

      // The outbox row is delivered once, with its tenant and payload.
      const topic = `seam.${roleId}`;
      const seen: OutboxDelivery[] = [];
      const handlers = { [topic]: async (e: OutboxDelivery) => void seen.push(e) };
      await processOutbox({ handlers, tenantId: t.tenantId });
      await processOutbox({ handlers, tenantId: t.tenantId });
      expect(seen).toHaveLength(1);
      expect(seen[0]).toMatchObject({
        tenantId: t.tenantId,
        topic,
        payload: { userId, roleId },
        attempts: 0,
      });

      // The rows live in the tenant's own database and in no other.
      for (const other of databases) {
        const count = await withConn('migrator', other.target, async (c) => {
          await c.query('begin');
          await c.query(`select set_config('app.tenant_id', $1, true)`, [t.tenantId]);
          const [row] = await c.query<{ n: number }>(
            `select (select count(*) from tenant.user_roles)::int
                  + (select count(*) from tenant.audit_log)::int
                  + (select count(*) from tenant.outbox)::int as n`,
          );
          await c.query('rollback');
          return row?.n;
        });
        expect(count, `rows of ${databaseId} in ${other.id}`).toBe(other.id === databaseId ? 3 : 0);
      }
    },
  );

  it('keeps each tenant to its own rows when several databases serve tenants', async () => {
    for (const t of tenants.values()) {
      const rows = await getTenantDb(t.tenantId).read((tx) =>
        tx.query<{ tenant_id: string }>('select distinct tenant_id from tenant.user_roles'),
      );
      expect(rows.map((r) => r.tenant_id)).toEqual([t.tenantId]);
    }
  });
});

describe('static rules of the tenancy milestone', () => {
  const sqlFiles = (): { file: string; text: string }[] =>
    ['platform', 'tenant'].flatMap((kind) => {
      const dir = join(MIGRATIONS, kind);
      if (!existsSync(dir)) return [];
      return readdirSync(dir)
        .filter((n) => n.endsWith('.sql'))
        .map((n) => ({ file: `${kind}/${n}`, text: readFileSync(join(dir, n), 'utf8') }));
    });

  it('every migration that creates a table in schema tenant protects it in the same file (§2.2)', () => {
    const create =
      /create\s+(?:unlogged\s+)?table\s+(?:if\s+not\s+exists\s+)?"?tenant"?\s*\.\s*"?([a-z0-9_]+)"?/gi;
    const missing: string[] = [];
    let tables = 0;
    for (const { file, text } of sqlFiles()) {
      const sql = text.replace(/--[^\n]*/g, '');
      for (const m of sql.matchAll(create)) {
        tables++;
        const name = m[1]?.toLowerCase();
        const protect = new RegExp(
          `tenant_fn\\.protect\\(\\s*'(?:tenant\\.)?"?${name}"?'(?:::regclass)?\\s*\\)`,
          'i',
        );
        if (!protect.test(sql)) missing.push(`${file}: tenant.${name}`);
      }
    }
    expect(tables).toBeGreaterThanOrEqual(4);
    expect(missing).toEqual([]);
  });

  it('only test code imports the test helpers of @erp/db (§9)', () => {
    const roots = ['packages', 'apps'].map((d) => join(REPO, d)).filter(existsSync);
    const offenders: string[] = [];
    for (const root of roots) {
      const files = sourceFiles(root).filter((f) => /\.(ts|tsx|mts|js|mjs)$/.test(f));
      for (const f of files) {
        const path = relative(REPO, join(root, f)).split(sep).join('/');
        const isTestCode =
          /(^|\/)(test|tests|e2e)\//.test(path) ||
          /\.test\.(ts|tsx)$/.test(path) ||
          /\/src\/testing\.ts$/.test(path);
        if (isTestCode) continue;
        const text = readFileSync(join(root, f), 'utf8');
        if (/from\s+['"]@erp\/db\/testing['"]|import\(\s*['"]@erp\/db\/testing['"]/.test(text)) {
          offenders.push(path);
        }
      }
    }
    expect(offenders).toEqual([]);
  });

  it('no code outside packages/db opens a writable transaction or writes the audit log by hand (§5.1)', () => {
    const roots = ['packages', 'apps'].map((d) => join(REPO, d)).filter(existsSync);
    const offenders: string[] = [];
    for (const root of roots) {
      const files = sourceFiles(root).filter((f) => /\.(ts|tsx)$/.test(f));
      for (const f of files) {
        const path = relative(REPO, join(root, f)).split(sep).join('/');
        if (path.startsWith('packages/db/') || /(^|\/)(test|e2e)\//.test(path)) continue;
        if (/\.test\.(ts|tsx)$/.test(path)) continue;
        const text = readFileSync(join(root, f), 'utf8');
        if (
          /read\s+write|runWriteTransaction|runOutboxTransaction|insert\s+into\s+tenant\.audit_log/i.test(
            text,
          )
        ) {
          offenders.push(path);
        }
      }
    }
    expect(offenders).toEqual([]);
  });
});
