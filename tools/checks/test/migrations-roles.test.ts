// The rule of the migrations check about the staff roles (T12HS05): a new tenant file that names
// `erp_admin` or `erp_ops` fails; one that asks `staff_reach.staff_role()`, a comment, a listed file
// and a platform file pass. And the rule about `tenant_fn.rule_of_restore` (T12H repair 8): who makes it
// again asks `staff_role()` in it, in a file behind 4581.
import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

const script = join(import.meta.dirname, '..', 'migrations.mjs');
let root: string;

const put = (rel: string, text: string) => {
  const path = join(root, 'packages/db/migrations', rel);
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, text);
};

const run = () => spawnSync('node', [script, root], { encoding: 'utf8' });
const failing = (stderr: string) =>
  stderr
    .split('\n')
    .filter((l) => l.startsWith('  '))
    .map((l) => l.trim().split(': ')[0] ?? '')
    .sort();

const granted = `do $$
begin
  execute format('grant select on tenant.a to %I', staff_reach.staff_role());
end
$$;
`;

beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), 'migrations-roles-'));
});

afterEach(() => {
  rmSync(root, { recursive: true, force: true });
});

describe('migrations check: the staff roles', () => {
  it('passes staff_role(), comments, listed files and platform files', () => {
    put('tenant/9001_asks.sql', `-- erp_ops in state B, erp_admin in state A.\n${granted}`);
    put(
      'tenant/9002_comments.sql',
      '/* not erp_admin */\ndo $$\nbegin\n  -- nor erp_ops\n  null;\nend\n$$;\n',
    );
    put('tenant/1511_period_locks.sql', 'revoke delete on tenant.a from erp_client, erp_admin;\n');
    put('tenant/0000_staff_reach.sql', 'grant usage on schema a to erp_admin;\n');
    put('platform/9003_platform.sql', 'grant select on platform.a to erp_admin, erp_ops;\n');
    const r = run();
    expect(r.stderr).toBe('');
    expect(r.status).toBe(0);
  });

  it('fails a new tenant file that names a role, wherever in its SQL', () => {
    put('tenant/9001_plain.sql', 'grant select on tenant.a to erp_admin;\n');
    put('tenant/9002_quoted.sql', 'grant select on tenant.a to "erp_ops";\n');
    put(
      'tenant/9003_in_a_body.sql',
      "do $$\nbegin\n  execute 'grant select on tenant.a to ERP_OPS';\nend\n$$;\n",
    );
    const r = run();
    expect(r.status).toBe(1);
    expect(failing(r.stderr)).toEqual(
      [
        'packages/db/migrations/tenant/9001_plain.sql:1',
        'packages/db/migrations/tenant/9002_quoted.sql:1',
        'packages/db/migrations/tenant/9003_in_a_body.sql:3',
      ].sort(),
    );
    expect(r.stderr).toContain("format('… %I', staff_reach.staff_role())");
    expect(r.stderr).toContain('the session that merges main');
  });

  it('fails a file without a transaction that names a role or asks staff_role()', () => {
    put(
      'tenant/9001_asks.sql',
      '-- erp:no-transaction\ncreate index concurrently if not exists a_idx on tenant.a ((staff_reach.staff_role()));\n',
    );
    put(
      'tenant/9002_names.sql',
      "-- erp:no-transaction\ncreate index concurrently if not exists b_idx on tenant.a (id) where owner <> 'erp_admin';\n",
    );
    const r = run();
    expect(r.status).toBe(1);
    expect(failing(r.stderr)).toEqual([
      'packages/db/migrations/tenant/9001_asks.sql',
      'packages/db/migrations/tenant/9002_names.sql',
    ]);
    expect(r.stderr).toContain('may name neither staff role nor staff_role()');
  });
});

describe('migrations check: the rule of the restore functions', () => {
  const rule = (body: string, head = 'create or replace function tenant_fn.rule_of_restore') =>
    `${head}(p_table pg_catalog.text) returns pg_catalog.text\nlanguage plpgsql as $fn$\n` +
    `begin\n${body}\nend\n$fn$;\n`;
  const ASKS = `  return pg_catalog.has_table_privilege(staff_reach.staff_role(), 'tenant.a', 'INSERT')::text;`;
  const ALWAYS = `  return 'replace';`;

  it('passes the seven files before 4581, 4581 itself and a later file that asks staff_role()', () => {
    put('tenant/3811_restore_rule.sql', rule(ALWAYS, 'create function tenant_fn.rule_of_restore'));
    put('tenant/3815_restore_rule_documents.sql', rule(ALWAYS));
    put('tenant/3818_restore_rule_visits.sql', rule(ALWAYS));
    put('tenant/4581_restore_rule_staff_role.sql', rule(ASKS));
    put('tenant/4583_restore_rule_more.sql', rule(ASKS));
    put('tenant/9001_other.sql', rule(ALWAYS, 'create function tenant_fn.rule_of_restore_of'));
    put('tenant/9002_comment.sql', `-- ${rule(ALWAYS).split('\n')[0]}\nselect 1;\n`);
    put('tenant/9003_asks_nothing.sql', `select tenant_fn.rule_of_restore('a');\n`);
    const r = run();
    expect(r.stderr).toBe('');
    expect(r.status).toBe(0);
  });

  it('fails one that does not ask it in the function itself, however it is written', () => {
    put('tenant/9001_always.sql', rule(ALWAYS));
    put('tenant/9002_comment.sql', rule(`  -- staff_reach.staff_role()\n${ALWAYS}`));
    put(
      'tenant/9003_elsewhere.sql',
      `${rule(ALWAYS, 'CREATE FUNCTION "tenant_fn"."rule_of_restore"')}select staff_reach.staff_role();\n`,
    );
    put('tenant/9004_path.sql', rule(ALWAYS, 'create or replace function\n  rule_of_restore'));
    put('tenant/9005_second.sql', `${rule(ASKS)}${rule(ALWAYS)}`);
    const r = run();
    expect(r.status).toBe(1);
    expect(failing(r.stderr)).toEqual([
      'packages/db/migrations/tenant/9001_always.sql:1',
      'packages/db/migrations/tenant/9002_comment.sql:1',
      'packages/db/migrations/tenant/9003_elsewhere.sql:1',
      'packages/db/migrations/tenant/9004_path.sql:1',
      'packages/db/migrations/tenant/9005_second.sql:7',
    ]);
    expect(r.stderr).toContain('without asking staff_reach.staff_role()');
  });

  it('fails one in a file that runs before 4581 on a new database', () => {
    put('tenant/3816_early.sql', rule(ASKS));
    const r = run();
    expect(r.status).toBe(1);
    expect(failing(r.stderr)).toEqual(['packages/db/migrations/tenant/3816_early.sql:1']);
    expect(r.stderr).toContain('in a file before 4581');
  });

  // The six are listed for naming a staff role, not for making the function: none did before 4581.
  it('fails one under the name of a file of main that only names a role', () => {
    const names = [
      '3002_deletion_proof.sql',
      '4322_tenant_experiment_applies.sql',
      '4502_sites.sql',
      '4504_site_approvals.sql',
      '4509_sites_guard.sql',
      '4610_assistant_turns.sql',
    ];
    for (const name of names) put(`tenant/${name}`, rule(ALWAYS));
    const r = run();
    expect(r.status).toBe(1);
    // A file before 4581 gets two findings; each name counts once.
    expect([...new Set(failing(r.stderr))]).toEqual(
      names.map((n) => `packages/db/migrations/tenant/${n}:1`),
    );
  });
});
