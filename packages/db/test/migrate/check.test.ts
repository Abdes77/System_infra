import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';

const check = new URL('../../../../tools/checks/migrations.mjs', import.meta.url).pathname;
let dir = '';
afterEach(() => rmSync(dir, { recursive: true, force: true }));

function run(files: Record<string, string>) {
  dir = mkdtempSync(join(tmpdir(), 'erp-check-'));
  for (const [name, sql] of Object.entries(files)) {
    mkdirSync(join(dir, 'packages/db/migrations', name.split('/')[0] ?? ''), { recursive: true });
    writeFileSync(join(dir, 'packages/db/migrations', name), sql);
  }
  return spawnSync('node', [check, dir], { encoding: 'utf8' });
}

describe('check:migrations', () => {
  it('accepts the safe forms, including an index on a table made in the same file', () => {
    const r = run({
      'tenant/0001_orders.sql':
        'create table orders (id bigint primary key, note text);\ncreate index orders_note on orders (note);\n',
      'tenant/0002_more.sql':
        "alter table orders add column status text not null default 'new';\nalter table orders add column memo text;\n",
      'tenant/0003_index.sql':
        '-- erp:no-transaction\ncreate index concurrently if not exists orders_status on orders (status);\n',
    });
    expect(r.stdout + r.stderr).toContain('migrations ok: 3 migration files');
    expect(r.status).toBe(0);
  });

  it('asks a no-transaction file for a statement that can run twice', () => {
    const file = (sql: string) => `-- erp:no-transaction\n${sql}\n`;
    const r = run({
      'platform/0001_value.sql': file("alter type mood add value 'ok'; -- if not exists"),
      'platform/0002_detach.sql': file('alter table a detach partition b concurrently;'),
      'platform/0003_drop.sql': file('drop index concurrently a_idx;'),
      'platform/0004_value.sql': file("alter type mood add value if not exists 'ok';"),
      'platform/0005_drop.sql': file('drop index concurrently if exists a_idx;'),
      'platform/0006_vacuum.sql': file('vacuum (analyze) a;'),
      'platform/0007_plain.sql': "alter type mood add value 'ok';\n",
    });
    expect(r.status).toBe(1);
    const refused = r.stderr.split('\n').filter((l) => l.includes('cannot run twice'));
    expect(refused.map((l) => /000\d/.exec(l)?.[0])).toEqual(['0001', '0002', '0003']);
  });

  it('rejects an index on an existing table made inside a transaction, and a plain column drop', () => {
    const r = run({
      'platform/0001_a.sql':
        'create index a_idx on existing (a);\nalter table existing drop column b;\n',
    });
    expect(r.status).toBe(1);
    expect(r.stderr).toContain('without CONCURRENTLY');
    expect(r.stderr).toContain('drops a column');
  });
});
