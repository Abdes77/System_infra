// The rule of the migrations check about the staff roles (T12HS05): a new tenant file that names
// `erp_admin` or `erp_ops` fails; one that asks `staff_reach.staff_role()`, a comment, a listed file
// and a platform file pass.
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
