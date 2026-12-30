// The ops-role check (T12HS05): the reach of a tick named outside the places of the background work
// fails with path and line; comments, other uses of the word and the allowed places pass.
import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

const script = join(import.meta.dirname, '..', 'ops-role.mjs');
let root: string;

const put = (rel: string, text: string) => {
  mkdirSync(dirname(join(root, rel)), { recursive: true });
  writeFileSync(join(root, rel), text);
};

const run = () => spawnSync('node', [script, root], { encoding: 'utf8' });
/** Each finding as `<file>:<line>: <what>`, the way out cut off. */
const findings = (stderr: string) =>
  stderr
    .split('\n')
    .filter((l) => l.startsWith('  '))
    .map((l) =>
      l.trim().replace(/: a staff request opens no tenant database: docs\/HOWTO\.md$/, ''),
    )
    .sort();

beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), 'ops-role-'));
});

afterEach(() => {
  rmSync(root, { recursive: true, force: true });
});

describe('ops-role check', () => {
  it('passes comments, other uses of the word and the allowed places', () => {
    put(
      'packages/server/src/words.ts',
      "// withTickReach, OPS_TENANT_DATABASE_URL and setDbRole('ops') in a comment\n" +
        "/* const tickRole = 'ops'; */\n" +
        "fail('ops', 'out_of_range');\n" +
        "issues.push({ path: 'ops', code: 'out_of_range' });\n" +
        "export type T = Omit<U, 'ops'> & { ops: E['ops'] };\n" +
        "export const a = { ops: [], issues: [{ path: 'ops', code: 'too_many_ops' }] };\n" +
        "export const b = getTenantDb(id).query(['ops']);\n" +
        "export const c = { role: `ops ${x}`, roleName: 'ops' };\n" +
        "const tenantRole = 'reach';\n",
    );
    const reach =
      "withTickReach(() => tenantReach('main'));\nexport const o = { tenantRole: 'reach' };\n";
    for (const rel of [
      'packages/server-admin/src/lifecycle/tick.ts',
      'packages/server-admin/src/fleet/rollouts/tick.ts',
      'packages/server-admin/src/experiments/walk.ts',
      'packages/server-admin/src/restore/engine.ts',
      'packages/server-admin/src/jobs/a.ts',
      'packages/server-admin/src/ops/look.ts',
      'packages/server-admin/src/staff-tasks/count.ts',
      'packages/server-admin/src/app.ts',
      'apps/admin/server/worker.ts',
      'packages/db/src/reach.ts',
      'packages/jobs/src/drain.ts',
    ]) {
      put(rel, reach);
    }
    put('packages/db/src/env.ts', "export const u = 'OPS_PLATFORM_DATABASE_URL';\n");
    put('packages/server/test/a.ts', "setDbRole('ops');\n");
    put('tools/db/a.ts', "setDbRole('ops');\n");
    const r = run();
    expect(r.stderr).toBe('');
    expect(r.stdout).toMatch(/^ops-role ok: \d+ files/);
    expect(r.status).toBe(0);
  });

  it('fails each form of a role, with file and line', () => {
    put(
      'packages/server/src/roles.ts',
      [
        "openTenantPool(id, 'erp_ops', env);",
        "platformApi(`ops`).call('x');",
        "db.withConn({ as: 'ops' }, work);",
        "export const a = { dbRole: flag ? 'ops' : 'admin' };",
        "let role = other ?? ('erp_ops' as const);",
        "export function f(r: DbRole = 'ops') {}",
        "export const all: DbRole[] = ['admin', 'ops'];",
        "options.role = 'ops';",
        "export const g = ({ role = 'ops' }) => role;",
        // A quote inside a regular expression hides nothing that follows it.
        "export const quote = /[']/;",
        "tenantDatabaseIds('ops');",
      ].join('\n'),
    );
    const r = run();
    expect(r.status).toBe(1);
    expect(
      findings(r.stderr)
        .map((l) => Number(l.split(':')[1]))
        .sort((a, b) => a - b),
    ).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9, 11]);
  });

  it('reads the bodies of a class and of a getter, and every way to call', () => {
    put(
      'packages/server/src/bodies.ts',
      [
        'export class A {',
        '  run() { return withTickReach(work); }',
        "  open() { return setDbRole('ops'); }",
        '  get url() { return process.env.OPS_TENANT_DATABASE_URL; }',
        "  get tenantRole() { return 'reach'; }",
        '}',
        "export const o = { get r() { return tenantReach('main'); } };",
        "db?.withConn?.({ as: 'ops' }, work);",
        "db.getTenantDb!(id, { as: 'ops' });",
        "export const r: db.DbRole = 'ops';",
        "type DbRole = 'admin' | 'ops';",
        "export const p = { tenantRole() { return 'reach'; } };",
      ].join('\n'),
    );
    const r = run();
    expect(r.status).toBe(1);
    expect(findings(r.stderr)).toEqual(
      [
        'packages/server/src/bodies.ts:2: withTickReach',
        "packages/server/src/bodies.ts:3: the role 'ops' given to setDbRole()",
        'packages/server/src/bodies.ts:4: OPS_TENANT_DATABASE_URL',
        'packages/server/src/bodies.ts:5: the property tenantRole',
        'packages/server/src/bodies.ts:7: tenantReach',
        "packages/server/src/bodies.ts:8: the role 'ops' given to withConn()",
        "packages/server/src/bodies.ts:9: the role 'ops' given to getTenantDb()",
        "packages/server/src/bodies.ts:10: the role 'ops' in a statement that names DbRole",
        "packages/server/src/bodies.ts:11: the role 'ops' in a statement that names DbRole",
        'packages/server/src/bodies.ts:12: the property tenantRole',
      ].sort(),
    );
  });

  it('fails the names and addresses outside the allowed places', () => {
    put(
      'packages/server-admin/src/procedures/a.ts',
      [
        "import { tenantReachPool } from '@erp/db';",
        "export const a = db['tenantReach']('main');",
        "export const b = { 'tenantRole': 'reach' };",
        'export const c = { tenantRole };',
        'export const d = env[`OPS_PLATFORM_DATABASE_URL_${id}`];',
        'const { tenantRole: e } = options;',
      ].join('\n'),
    );
    put('packages/server-admin/src/fleet/procedures/a.ts', 'withTickReach(work);\n');
    put('packages/server-admin/src/config/a.ts', 'withTickReach(work);\n');
    put('packages/db/lib/src/a.ts', '');
    put('packages/jobs/src/a.ts', "tenantReachPool('main');\nsetDbRole('ops');\n");
    put('apps/admin/server/app.ts', 'export const a = { tenantRole: 1 };\n');
    const r = run();
    expect(r.status).toBe(1);
    expect(findings(r.stderr)).toEqual(
      [
        'apps/admin/server/app.ts:1: the property tenantRole',
        'packages/jobs/src/a.ts:1: tenantReachPool',
        "packages/jobs/src/a.ts:2: the role 'ops' given to setDbRole()",
        'packages/server-admin/src/config/a.ts:1: withTickReach',
        'packages/server-admin/src/fleet/procedures/a.ts:1: withTickReach',
        'packages/server-admin/src/procedures/a.ts:1: tenantReachPool',
        'packages/server-admin/src/procedures/a.ts:2: tenantReach',
        'packages/server-admin/src/procedures/a.ts:3: the property tenantRole',
        'packages/server-admin/src/procedures/a.ts:4: the property tenantRole',
        'packages/server-admin/src/procedures/a.ts:5: OPS_PLATFORM_DATABASE_URL_',
        'packages/server-admin/src/procedures/a.ts:6: the property tenantRole',
      ].sort(),
    );
  });
});
