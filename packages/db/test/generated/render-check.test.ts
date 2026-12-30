// TS10AS05: rendered migrations obey the same migration rules as the files (design part 33, 2.6).
// A sample set of every kind and column kind is written as migration files under a temporary
// root and `tools/checks/migrations.mjs <root>` (squawk) is run on it; a planted bad file fails.
import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterAll, describe, expect, it } from 'vitest';
import {
  type BaseColumn,
  COLUMN_KINDS,
  generatedTableName,
  type RenderedMigration,
  renderColumns,
  renderCreate,
  renderIndex,
  renderParity,
  type TypeTablePlan,
} from '../../src/index.ts';

const REPO = fileURLToPath(new URL('../../../../', import.meta.url));
const CHECK = join(REPO, 'tools', 'checks', 'migrations.mjs');
const TENANT = '0190a1b2-c3d4-7e5f-8a9b-0c1d2e3f4a5b';
const TYPE = '0190a1b2-c3d4-7e5f-8a9b-1c1d2e3f4a5b';
const TYPE_BIG = '0190a1b2-c3d4-7e5f-8a9b-2c1d2e3f4a5b';

/** The columns of the json records table today, without `data` and `data_long` (0251). */
const BASE: BaseColumn[] = [
  { name: 'tenant_id', type: 'uuid', notNull: true, default: null },
  { name: 'id', type: 'uuid', notNull: true, default: null },
  { name: 'type_id', type: 'uuid', notNull: true, default: null },
  { name: 'owner_id', type: 'uuid', notNull: false, default: null },
  { name: 'created_at', type: 'timestamp with time zone', notNull: true, default: 'now()' },
  { name: 'created_by', type: 'uuid', notNull: false, default: null },
  { name: 'updated_at', type: 'timestamp with time zone', notNull: true, default: 'now()' },
  { name: 'updated_by', type: 'uuid', notNull: false, default: null },
  { name: 'version', type: 'integer', notNull: true, default: '1' },
  { name: 'deleted_at', type: 'timestamp with time zone', notNull: false, default: null },
];

function field(n: number): string {
  return `0190a1b2-c3d4-7e5f-8a9b-${n.toString(16).padStart(12, '0')}`;
}
function column(n: number, kind: string, over: Record<string, unknown> = {}) {
  return { fieldId: field(n), kind, text: false, indexed: false, ...over };
}

// A type with every column kind (text with both indexes, money), first created with half of them;
// the rest come by a `columns` migration, their indexes by `index` migrations, then parity.
const all = COLUMN_KINDS.map((kind, i) =>
  column(i + 1, kind, { indexed: true, text: kind === 'text' }),
);
const PLAN = { v: 1, typeId: TYPE, columns: all } as TypeTablePlan;
const FIRST = { v: 1, typeId: TYPE, columns: all.slice(0, 1) } as TypeTablePlan;
const BIG = {
  v: 1,
  typeId: TYPE_BIG,
  columns: Array.from({ length: 400 }, (_, i) => {
    const kind = COLUMN_KINDS[i % COLUMN_KINDS.length] as string;
    return column(1000 + i, kind, { indexed: i % 3 === 0, text: kind === 'text' });
  }),
} as TypeTablePlan;

function samples(): RenderedMigration[] {
  const later = all.slice(1).map((c) => c.fieldId);
  return [
    renderCreate({ tenantId: TENANT, plan: FIRST, base: BASE, n: 1 }),
    renderColumns({ tenantId: TENANT, plan: PLAN, fieldIds: later, n: 2 }),
    ...later.flatMap((fieldId, k) => {
      const kind = all[k + 1]?.kind;
      if (kind === 'boolean' || kind === 'jsonb') return [];
      return [renderIndex({ tenantId: TENANT, plan: PLAN, fieldId, n: 3 + k })];
    }),
    renderIndex({ tenantId: TENANT, plan: PLAN, fieldId: field(1), n: 20, variant: 'whole' }),
    renderParity({
      tenantId: TENANT,
      typeId: TYPE,
      missing: [
        { name: 'archived_at', type: 'timestamp with time zone', notNull: false, default: null },
        { name: 'rank', type: 'bigint', notNull: true, default: '0' },
        { name: 'meta', type: 'jsonb', notNull: true, default: "'{}'::jsonb" },
      ],
      n: 21,
    }),
    renderCreate({ tenantId: TENANT, plan: BIG, base: BASE, n: 1 }),
  ];
}

const roots: string[] = [];
afterAll(() => {
  for (const root of roots) rmSync(root, { recursive: true, force: true });
});

/** Writes the migrations as `packages/db/migrations/tenant/NNNN_<name>.sql` and runs the check. */
function check(files: { name: string; sql: string }[]) {
  const root = mkdtempSync(join(tmpdir(), 'erp-render-check-'));
  roots.push(root);
  const dir = join(root, 'packages', 'db', 'migrations', 'tenant');
  mkdirSync(dir, { recursive: true });
  files.forEach((f, i) => {
    writeFileSync(join(dir, `${String(9000 + i).padStart(4, '0')}_${f.name}.sql`), f.sql);
  });
  return spawnSync(process.execPath, [CHECK, root], { cwd: REPO, encoding: 'utf8' });
}

describe('rendered migrations pass the migration check', () => {
  it('a sample of every kind and column kind, a 400-column plan, money and text with both indexes', () => {
    const set = samples();
    expect(new Set(set.map((m) => m.kind))).toEqual(
      new Set(['create', 'columns', 'index', 'parity']),
    );
    expect(
      set
        .filter((m) => m.kind === 'index')
        .every((m) => m.sql.startsWith('-- erp:no-transaction\n')),
    ).toBe(true);
    const r = check(set);
    expect(r.stdout + r.stderr).toContain(`${set.length} migration files`);
    expect(r.status, r.stdout + r.stderr).toBe(0);
  });

  it('a planted index without concurrently on an existing table fails it', () => {
    const table = generatedTableName(TENANT, TYPE);
    const create = renderCreate({ tenantId: TENANT, plan: FIRST, base: BASE, n: 1 });
    const bad = {
      name: 'planted',
      sql: `create index "${table}_i1" on "tenant"."${table}" ("tenant_id", "type_id", "id") where "deleted_at" is null;\n`,
    };
    const r = check([create, bad]);
    expect(r.status).not.toBe(0);
    expect(r.stdout + r.stderr).toContain('without CONCURRENTLY');
  });
});
