// TS10AS05: the renderer of generated migrations (design part 33, 2.5, 2.6, 5.1). Pure: no
// database. Fixed cases per kind and per column kind, refusals, the final SQL check, and a
// property test of hostile plans and base columns.
import { describe, expect, it } from 'vitest';
import {
  type BaseColumn,
  COLUMN_KINDS,
  checkRenderedSql,
  fieldColumn,
  GeneratedPlanError,
  generatedTableName,
  planHash,
  renderColumns,
  renderCreate,
  renderIndex,
  renderParity,
  type TypeTablePlan,
  WHOLE_TEXT_LENGTH,
} from '../../src/index.ts';

const TENANT = '0190a1b2-c3d4-7e5f-8a9b-0c1d2e3f4a5b';
const TYPE = '0190a1b2-c3d4-7e5f-8a9b-1c1d2e3f4a5b';
const TABLE = generatedTableName(TENANT, TYPE);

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
function column(n: number, kind: string = 'text', over: Record<string, unknown> = {}) {
  return { fieldId: field(n), kind, text: false, indexed: false, ...over };
}
function plan(columns: unknown[] = [column(1)], over: Record<string, unknown> = {}) {
  return { v: 1, typeId: TYPE, columns, ...over } as TypeTablePlan;
}
const col = (n: number) => fieldColumn(field(n));

function refused(fn: () => unknown): GeneratedPlanError {
  try {
    fn();
  } catch (error) {
    expect(error).toBeInstanceOf(GeneratedPlanError);
    return error as GeneratedPlanError;
  }
  throw new Error('input was accepted');
}

const IDENT_OK = /^(rt_m_[0-9a-f]{40}(_[a-z0-9]+)?|f_[0-9a-f]{32}(_currency)?)$/;
const BASE_NAMES = new Set([...BASE.map((c) => c.name), 'extra', 'tenant', 'C']);
/** Every double-quoted identifier of rendered SQL is a generated name, a base name or a fixed word. */
function identifiersOk(sql: string, base: Set<string> = BASE_NAMES): void {
  for (const [, name] of sql.matchAll(/"([^"]*)"/g)) {
    // The comment's JSON keys and values sit inside a single-quoted string, not identifiers.
    if (['tenantId', 'typeId', 'plan', TENANT, TYPE].includes(name as string)) continue;
    if (/^[0-9a-f]{64}$/.test(name as string)) continue;
    expect(IDENT_OK.test(name as string) || base.has(name as string), name).toBe(true);
    expect((name as string).length).toBeLessThanOrEqual(63);
  }
}

describe('renderCreate', () => {
  it('renders the table of 2.5 with every column kind, the checks, protect, comment and indexes', () => {
    const columns = COLUMN_KINDS.map((kind, i) =>
      column(i + 1, kind, { indexed: true, text: kind === 'text' }),
    );
    const p = plan(columns);
    const m = renderCreate({ tenantId: TENANT, plan: p, base: BASE, n: 1 });
    expect(m.kind).toBe('create');
    expect(m.noTransaction).toBe(false);
    expect(m.tableName).toBe(TABLE);
    expect(m.name).toBe(`g_${TABLE}_create_1`);
    const t = `"tenant"."${TABLE}"`;
    expect(m.sql).toBe(
      [
        `create table ${t} (`,
        '  "tenant_id" uuid not null,',
        '  "id" uuid not null,',
        '  "type_id" uuid not null,',
        '  "owner_id" uuid,',
        '  "created_at" timestamp with time zone not null default now(),',
        '  "created_by" uuid,',
        '  "updated_at" timestamp with time zone not null default now(),',
        '  "updated_by" uuid,',
        '  "version" integer not null default 1,',
        '  "deleted_at" timestamp with time zone,',
        `  "${col(1)}" text,`,
        `  "${col(2)}" numeric,`,
        `  "${col(3)}" bigint,`,
        `  "${col(3)}_currency" text,`,
        `  "${col(4)}" date,`,
        `  "${col(5)}" timestamptz,`,
        `  "${col(6)}" boolean,`,
        `  "${col(7)}" jsonb,`,
        `  "${col(8)}" uuid,`,
        `  "extra" jsonb not null default '{}'::jsonb,`,
        `  constraint "${TABLE}_pkey" primary key ("tenant_id", "id"),`,
        `  constraint "${TABLE}_cv" check ("version" >= 1),`,
        `  constraint "${TABLE}_cx" check (jsonb_typeof("extra") = 'object'),`,
        `  constraint "${TABLE}_c3" check (("${col(3)}" is null) = ("${col(3)}_currency" is null))`,
        ');',
        `select tenant_fn.protect('tenant.${TABLE}');`,
        `comment on table ${t} is '{"tenantId":"${TENANT}","typeId":"${TYPE}","plan":"${planHash(p)}"}';`,
        `create index "${TABLE}_type" on ${t} ("tenant_id", "type_id", "id") where "deleted_at" is null;`,
        `create index "${TABLE}_owner" on ${t} ("tenant_id", "type_id", "owner_id", "id") where "deleted_at" is null;`,
        `create index "${TABLE}_created" on ${t} ("tenant_id", "type_id", "created_at", "id") where "deleted_at" is null;`,
        `create index "${TABLE}_i1" on ${t} ("tenant_id", "type_id", md5("${col(1)}"), "id") where "deleted_at" is null;`,
        `create index "${TABLE}_i1u" on ${t} ("tenant_id", "type_id", "${col(1)}" collate "C", "id") where "deleted_at" is null and 500 >= length("${col(1)}");`,
        `create index "${TABLE}_i2" on ${t} ("tenant_id", "type_id", "${col(2)}", "id") where "deleted_at" is null;`,
        `create index "${TABLE}_i3" on ${t} ("tenant_id", "type_id", "${col(3)}_currency" collate "C", "${col(3)}", "id") where "deleted_at" is null;`,
        `create index "${TABLE}_i4" on ${t} ("tenant_id", "type_id", "${col(4)}", "id") where "deleted_at" is null;`,
        `create index "${TABLE}_i5" on ${t} ("tenant_id", "type_id", "${col(5)}", "id") where "deleted_at" is null;`,
        // boolean (6) and jsonb (7) get no index.
        `create index "${TABLE}_i8" on ${t} ("tenant_id", "type_id", "${col(8)}", "id") where "deleted_at" is null;`,
        '',
      ].join('\n'),
    );
    identifiersOk(m.sql);
  });

  it('keeps base columns in the given order and renders a plan without fields', () => {
    const base = [...BASE].reverse();
    const m = renderCreate({ tenantId: TENANT, plan: plan([]), base, n: 7 });
    expect(m.name).toBe(`g_${TABLE}_create_7`);
    expect(m.sql.indexOf('"deleted_at" timestamp')).toBeLessThan(m.sql.indexOf('"tenant_id" uuid'));
    expect(m.sql).not.toContain('"f_');
  });

  it('renders a 400-column plan with every name at most 63 characters', () => {
    const columns = Array.from({ length: 400 }, (_, i) =>
      column(i + 1, COLUMN_KINDS[i % COLUMN_KINDS.length], {
        indexed: true,
        text: COLUMN_KINDS[i % COLUMN_KINDS.length] === 'text',
      }),
    );
    const m = renderCreate({ tenantId: TENANT, plan: plan(columns), base: BASE, n: 1 });
    expect(m.sql).toContain(`"${TABLE}_i393u"`);
    expect(m.sql).toContain(`"${TABLE}_c395"`);
    identifiersOk(m.sql);
  });
});

describe('renderColumns, renderIndex, renderParity', () => {
  const p = plan([
    column(1, 'text', { text: true, indexed: true }),
    column(2, 'money', { indexed: true }),
    column(3, 'boolean', { indexed: true }),
    column(4, 'date'),
  ]);

  it('columns: add column per field in plan order, money checks not valid', () => {
    const m = renderColumns({ tenantId: TENANT, plan: p, fieldIds: [field(2), field(1)], n: 3 });
    const t = `"tenant"."${TABLE}"`;
    expect(m).toMatchObject({ kind: 'columns', noTransaction: false, tableName: TABLE });
    expect(m.name).toBe(`g_${TABLE}_columns_3`);
    expect(m.sql).toBe(
      [
        `alter table ${t} add column "${col(1)}" text;`,
        `alter table ${t} add column "${col(2)}" bigint;`,
        `alter table ${t} add column "${col(2)}_currency" text;`,
        `alter table ${t} add constraint "${TABLE}_c2" check (("${col(2)}" is null) = ("${col(2)}_currency" is null)) not valid;`,
        '',
      ].join('\n'),
    );
    identifiersOk(m.sql);
  });

  it('index: one concurrent index outside a transaction, named by plan position', () => {
    const t = `"tenant"."${TABLE}"`;
    const a = renderIndex({ tenantId: TENANT, plan: p, fieldId: field(1), n: 4 });
    expect(a).toMatchObject({ kind: 'index', noTransaction: true, name: `g_${TABLE}_index_4` });
    expect(a.sql).toBe(
      `-- erp:no-transaction\ncreate index concurrently if not exists "${TABLE}_i1" on ${t} ("tenant_id", "type_id", md5("${col(1)}"), "id") where "deleted_at" is null;\n`,
    );
    const b = renderIndex({ tenantId: TENANT, plan: p, fieldId: field(1), n: 5, variant: 'whole' });
    expect(b.sql).toBe(
      `-- erp:no-transaction\ncreate index concurrently if not exists "${TABLE}_i1u" on ${t} ("tenant_id", "type_id", "${col(1)}" collate "C", "id") where "deleted_at" is null and 500 >= length("${col(1)}");\n`,
    );
    const c = renderIndex({ tenantId: TENANT, plan: p, fieldId: field(2), n: 6 });
    expect(c.sql).toContain(
      `"${TABLE}_i2" on ${t} ("tenant_id", "type_id", "${col(2)}_currency" collate "C", "${col(2)}", "id")`,
    );
    // The same name as the create migration gives it.
    const create = renderCreate({ tenantId: TENANT, plan: p, base: BASE, n: 1 });
    expect(create.sql).toContain(`create index "${TABLE}_i2" on`);
    for (const m of [a, b, c]) identifiersOk(m.sql);
  });

  it('a text column is indexed by the md5 of its value, and by the whole value up to 500 characters: in a create and alone, and no other kind is', () => {
    expect(WHOLE_TEXT_LENGTH).toBe(500);
    const on = `on "tenant"."${TABLE}" ("tenant_id", "type_id",`;
    const live = 'where "deleted_at" is null';
    const digest = `"${TABLE}_i1" ${on} md5("${col(1)}"), "id") ${live};\n`;
    const whole = `"${TABLE}_i1u" ${on} "${col(1)}" collate "C", "id") ${live} and 500 >= length("${col(1)}");\n`;
    for (const text of [true, false]) {
      const of = plan([column(1, 'text', { text, indexed: true })]);
      const create = renderCreate({ tenantId: TENANT, plan: of, base: BASE, n: 1 }).sql;
      expect(create).toContain(`create index ${digest}`);
      expect(create.match(/md5\(/g)).toHaveLength(1);
      expect(create.includes(`create index ${whole}`)).toBe(text);
      expect(create.includes(`"${TABLE}_i1u"`)).toBe(text);
      expect(create).not.toMatch(/left\(|und-x-icu/);
      const alone = { tenantId: TENANT, plan: of, fieldId: field(1), n: 2 };
      const head = '-- erp:no-transaction\ncreate index concurrently if not exists ';
      expect(renderIndex(alone).sql).toBe(`${head}${digest}`);
      if (text) expect(renderIndex({ ...alone, variant: 'whole' }).sql).toBe(`${head}${whole}`);
      else refused(() => renderIndex({ ...alone, variant: 'whole' }));
    }
    const others = COLUMN_KINDS.filter((kind) => kind !== 'text');
    const of = plan(others.map((kind, i) => column(i + 1, kind, { indexed: true })));
    const create = renderCreate({ tenantId: TENANT, plan: of, base: BASE, n: 1 }).sql;
    expect(create).not.toMatch(/md5\(|length\(|_i[0-9]+u"/);
  });

  it('index: refuses a field not indexed, of a kind without index, or an index on the whole value of a non-text field', () => {
    refused(() => renderIndex({ tenantId: TENANT, plan: p, fieldId: field(4), n: 1 }));
    refused(() => renderIndex({ tenantId: TENANT, plan: p, fieldId: field(3), n: 1 }));
    refused(() =>
      renderIndex({ tenantId: TENANT, plan: p, fieldId: field(2), n: 1, variant: 'whole' }),
    );
    // `sort` was the name of the second variant until TS10BS13a.
    for (const variant of ['x', 'sort', ''] as 'whole'[]) {
      refused(() => renderIndex({ tenantId: TENANT, plan: p, fieldId: field(1), n: 1, variant }));
    }
  });

  it('parity: add column per missing column with its type and default', () => {
    const missing: BaseColumn[] = [
      { name: 'archived_at', type: 'timestamp with time zone', notNull: false, default: null },
      { name: 'rank', type: 'bigint', notNull: true, default: '0' },
      { name: 'meta', type: 'jsonb', notNull: true, default: "'{}'::jsonb" },
      { name: 'seen_at', type: 'timestamp with time zone', notNull: true, default: 'now()' },
    ];
    const m = renderParity({ tenantId: TENANT, typeId: TYPE, missing, n: 9 });
    const t = `"tenant"."${TABLE}"`;
    expect(m).toMatchObject({ kind: 'parity', noTransaction: false, tableName: TABLE });
    expect(m.name).toBe(`g_${TABLE}_parity_9`);
    expect(m.sql).toBe(
      [
        `alter table ${t} add column "archived_at" timestamp with time zone;`,
        `alter table ${t} add column "rank" bigint not null default 0;`,
        `alter table ${t} add column "meta" jsonb not null default '{}'::jsonb;`,
        `alter table ${t} add column "seen_at" timestamp with time zone not null default now();`,
        '',
      ].join('\n'),
    );
    identifiersOk(m.sql, new Set(['tenant', 'archived_at', 'rank', 'meta', 'seen_at']));
    // A not-null column without default would break the migration rule.
    refused(() =>
      renderParity({
        tenantId: TENANT,
        typeId: TYPE,
        missing: [{ name: 'x', type: 'uuid', notNull: true, default: null }],
        n: 1,
      }),
    );
    refused(() => renderParity({ tenantId: TENANT, typeId: TYPE, missing: [], n: 1 }));
  });
});

describe('refusals before any text exists', () => {
  const good = () => ({ tenantId: TENANT, plan: plan([column(1)]), base: BASE, n: 1 });
  const cases: [string, () => unknown][] = [
    [
      'quote in a type id',
      () => renderCreate({ ...good(), plan: plan([], { typeId: `${TYPE}"` }) }),
    ],
    [
      'semicolon in a field id',
      () => renderCreate({ ...good(), plan: plan([{ ...column(1), fieldId: `${field(1)};` }]) }),
    ],
    ['upper case tenant id', () => renderCreate({ ...good(), tenantId: TENANT.toUpperCase() })],
    [
      'upper case field id',
      () =>
        renderCreate({
          ...good(),
          plan: plan([{ ...column(1), fieldId: field(10).toUpperCase() }]),
        }),
    ],
    [
      '64-character base name',
      () =>
        renderCreate({
          ...good(),
          base: [
            ...BASE,
            { name: `a${'b'.repeat(63)}`, type: 'text', notNull: false, default: null },
          ],
        }),
    ],
    ['unknown kind', () => renderCreate({ ...good(), plan: plan([column(1, 'money; drop')]) })],
    [
      '401 columns',
      () =>
        renderCreate({
          ...good(),
          plan: plan(Array.from({ length: 401 }, (_, i) => column(i + 1))),
        }),
    ],
    [
      'duplicate field',
      () => renderCreate({ ...good(), plan: plan([column(1), column(1, 'date')]) }),
    ],
    ['extra member in the plan', () => renderCreate({ ...good(), plan: plan([], { sql: 'x' }) })],
    [
      'extra member in a column',
      () => renderCreate({ ...good(), plan: plan([column(1, 'text', { name: 'x' })]) }),
    ],
    ['extra member in the input', () => renderCreate({ ...good(), extra: 1 } as never)],
    [
      'extra member in a base column',
      () => renderCreate({ ...good(), base: BASE.map((c) => ({ ...c, check: 'true' })) }),
    ],
    [
      'base name with a quote',
      () =>
        renderCreate({
          ...good(),
          base: [...BASE, { name: 'a"b', type: 'text', notNull: false, default: null }],
        }),
    ],
    [
      'base name upper case',
      () =>
        renderCreate({
          ...good(),
          base: [...BASE, { name: 'Abc', type: 'text', notNull: false, default: null }],
        }),
    ],
    [
      'base type outside the map',
      () =>
        renderCreate({
          ...good(),
          base: [
            ...BASE,
            { name: 'x', type: 'text); drop table y; --', notNull: false, default: null },
          ],
        }),
    ],
    [
      'base default outside the set',
      () =>
        renderCreate({
          ...good(),
          base: [...BASE, { name: 'x', type: 'text', notNull: false, default: "'a'" }],
        }),
    ],
    [
      'base default an expression',
      () =>
        renderCreate({
          ...good(),
          base: [
            ...BASE,
            { name: 'x', type: 'integer', notNull: false, default: '1; drop table y' },
          ],
        }),
    ],
    [
      'base name reserved',
      () =>
        renderCreate({
          ...good(),
          base: [...BASE, { name: 'extra', type: 'jsonb', notNull: false, default: null }],
        }),
    ],
    [
      'base name of a field column',
      () =>
        renderCreate({
          ...good(),
          base: [...BASE, { name: col(9), type: 'text', notNull: false, default: null }],
        }),
    ],
    [
      'base name repeated',
      () => renderCreate({ ...good(), base: [...BASE, BASE[3] as BaseColumn] }),
    ],
    [
      'base lacks deleted_at',
      () => renderCreate({ ...good(), base: BASE.filter((c) => c.name !== 'deleted_at') }),
    ],
    [
      'base tenant_id nullable',
      () =>
        renderCreate({
          ...good(),
          base: BASE.map((c) => (c.name === 'tenant_id' ? { ...c, notNull: false } : c)),
        }),
    ],
    ['n is 0', () => renderCreate({ ...good(), n: 0 })],
    ['n is 1.5', () => renderCreate({ ...good(), n: 1.5 })],
    ['n is a string', () => renderCreate({ ...good(), n: '1' as unknown as number })],
    [
      'columns: a field id not in the plan',
      () =>
        renderColumns({ tenantId: TENANT, plan: plan([column(1)]), fieldIds: [field(2)], n: 1 }),
    ],
    [
      'columns: a field twice',
      () =>
        renderColumns({
          tenantId: TENANT,
          plan: plan([column(1)]),
          fieldIds: [field(1), field(1)],
          n: 1,
        }),
    ],
    [
      'columns: no field',
      () => renderColumns({ tenantId: TENANT, plan: plan([column(1)]), fieldIds: [], n: 1 }),
    ],
    [
      'columns: n 0',
      () =>
        renderColumns({ tenantId: TENANT, plan: plan([column(1)]), fieldIds: [field(1)], n: 0 }),
    ],
    [
      'index: a field id not in the plan',
      () =>
        renderIndex({
          tenantId: TENANT,
          plan: plan([column(1, 'text', { indexed: true })]),
          fieldId: field(2),
          n: 1,
        }),
    ],
    [
      'index: a hostile field id',
      () =>
        renderIndex({
          tenantId: TENANT,
          plan: plan([column(1, 'text', { indexed: true })]),
          fieldId: `x" on y; --`,
          n: 1,
        }),
    ],
    [
      'index: n 1.5',
      () =>
        renderIndex({
          tenantId: TENANT,
          plan: plan([column(1, 'text', { indexed: true })]),
          fieldId: field(1),
          n: 1.5,
        }),
    ],
    [
      'parity: bad type id',
      () =>
        renderParity({
          tenantId: TENANT,
          typeId: 'rt_m_x',
          missing: [BASE[3] as BaseColumn],
          n: 1,
        }),
    ],
    [
      'parity: bad missing column',
      () =>
        renderParity({
          tenantId: TENANT,
          typeId: TYPE,
          missing: [{ name: 'x;', type: 'uuid', notNull: false, default: null }],
          n: 1,
        }),
    ],
    [
      'parity: data column',
      () =>
        renderParity({
          tenantId: TENANT,
          typeId: TYPE,
          missing: [{ name: 'data', type: 'jsonb', notNull: true, default: "'{}'::jsonb" }],
          n: 1,
        }),
    ],
  ];
  it.each(cases)('%s', (_, fn) => {
    const error = refused(fn);
    // The message never echoes a value of the input.
    expect(error.message).not.toMatch(/drop|"|;|[A-F]{4}/);
  });
});

describe('the defaults a system column may have', () => {
  const missing = (type: string, fallback: string) => [
    { name: 'probe', type, notNull: true, default: fallback },
  ];
  it.each([
    ['boolean', 'false'],
    ['boolean', 'true'],
    ['text', "''::text"],
  ])('%s default %s is copied as the catalog writes it', (type, fallback) => {
    const m = renderParity({
      tenantId: TENANT,
      typeId: TYPE,
      missing: missing(type, fallback),
      n: 2,
    });
    expect(m.sql).toBe(
      `alter table "tenant"."${TABLE}" add column "probe" ${type} not null default ${fallback};\n`,
    );
    const base = [...BASE, ...missing(type, fallback)];
    expect(renderCreate({ tenantId: TENANT, plan: plan([]), base, n: 1 }).sql).toContain(
      `"probe" ${type} not null default ${fallback},`,
    );
  });
  it.each(["'x'::text", "''", 'FALSE', "''::jsonb", 'null'])('refuses %s', (fallback) => {
    refused(() =>
      renderParity({ tenantId: TENANT, typeId: TYPE, missing: missing('text', fallback), n: 2 }),
    );
    expect(() =>
      checkRenderedSql(
        `alter table "tenant"."${TABLE}" add column "probe" text default ${fallback};\n`,
      ),
    ).toThrow(GeneratedPlanError);
  });
});

describe('checkRenderedSql', () => {
  const p = plan([column(1, 'text', { text: true, indexed: true }), column(2, 'money')]);
  const create = renderCreate({ tenantId: TENANT, plan: p, base: BASE, n: 1 }).sql;
  const index = renderIndex({ tenantId: TENANT, plan: p, fieldId: field(1), n: 2 }).sql;
  const t = `"tenant"."${TABLE}"`;

  const base = BASE.map((c) => c.name);
  const fields = [col(1), col(2), `${col(2)}_currency`];

  // The renderer runs this check itself, so "does not throw" would prove nothing: what is proven
  // is what the check read, statement by statement, with the columns each one makes or uses.
  it('answers what each statement the renderer makes is, and the columns it names', () => {
    expect(checkRenderedSql(create)).toEqual([
      { kind: 'create_table', columns: [...base, ...fields, 'extra'] },
      { kind: 'protect', columns: [] },
      { kind: 'comment', columns: [] },
      { kind: 'index', columns: ['tenant_id', 'type_id', 'id'] },
      { kind: 'index', columns: ['tenant_id', 'type_id', 'owner_id', 'id'] },
      { kind: 'index', columns: ['tenant_id', 'type_id', 'created_at', 'id'] },
      { kind: 'index', columns: ['tenant_id', 'type_id', col(1), 'id'] },
      { kind: 'index', columns: ['tenant_id', 'type_id', col(1), 'id'] },
    ]);
    expect(checkRenderedSql(index)).toEqual([
      { kind: 'index_concurrently', columns: ['tenant_id', 'type_id', col(1), 'id'] },
    ]);
    const added = renderColumns({ tenantId: TENANT, plan: p, fieldIds: [field(2)], n: 2 }).sql;
    expect(checkRenderedSql(added)).toEqual([
      { kind: 'add_field_column', columns: [col(2)] },
      { kind: 'add_field_column', columns: [`${col(2)}_currency`] },
      { kind: 'add_check', columns: [col(2), `${col(2)}_currency`] },
    ]);
    const missing = [{ name: 'rank', type: 'bigint', notNull: true, default: '0' }];
    const parity = renderParity({ tenantId: TENANT, typeId: TYPE, missing, n: 2 }).sql;
    expect(checkRenderedSql(parity)).toEqual([{ kind: 'add_base_column', columns: ['rank'] }]);
  });

  /** The rendered create without the lines (or statements) that match. */
  const without = (pattern: RegExp): string => {
    const cut = create.replace(pattern, '');
    expect(cut).not.toBe(create);
    return cut;
  };

  const bad: [string, string][] = [
    ['a drop', `${create}drop table ${t};\n`],
    ['a drop inside an alter', `alter table ${t} drop column "id";\n`],
    ['a second statement hidden in a comment', `${create}-- ; drop table ${t};\n`],
    ['a block comment', `/* x */ alter table ${t} add column "a" text;\n`],
    [
      'a second statement hidden in a string',
      `comment on table ${t} is '{"tenantId":"${TENANT}","typeId":"${TYPE}","plan":"x''; drop table y; --"}';\n`,
    ],
    ['a protect of another schema', `select tenant_fn.protect('platform.${TABLE}');\n`],
    ['an identifier outside the patterns', `alter table ${t} add column "Robert" text;\n`],
    ['a table outside the pattern', `alter table "tenant"."records" add column "a" text;\n`],
    ['another schema', `alter table "public"."${TABLE}" add column "a" text;\n`],
    ['a 64-character name', `alter table ${t} add column "a${'b'.repeat(63)}" text;\n`],
    [
      'two tables',
      `alter table ${t} add column "a" text;\nalter table "tenant"."rt_m_${'0'.repeat(40)}" add column "a" text;\n`,
    ],
    [
      'an object name of another table',
      `alter table ${t} add constraint "rt_m_${'0'.repeat(40)}_c1" check (("${col(1)}" is null) = ("${col(1)}_currency" is null));\n`,
    ],
    [
      'an unknown suffix',
      `create index concurrently if not exists "${TABLE}_drop" on ${t} ("tenant_id", "type_id", "id") where "deleted_at" is null;\n`,
    ],
    ['a type outside the map', `alter table ${t} add column "a" money;\n`],
    ['a dollar quote', `alter table ${t} add column "a" text default $$x$$;\n`],
    ['an unquoted identifier', `alter table tenant.${TABLE} add column a text;\n`],
    ['no semicolon', `alter table ${t} add column "a" text`],
    [
      'a plain index on an existing table',
      `create index "${TABLE}_i1" on ${t} ("tenant_id", "type_id", "id") where "deleted_at" is null;\n`,
    ],
    ['a concurrent index inside a transaction', index.replace('-- erp:no-transaction\n', '')],
    [
      'two statements without a transaction',
      `${index}${index.replace('-- erp:no-transaction\n', '')}`,
    ],
    [
      'a comment naming another table',
      `comment on table ${t} is '{"tenantId":"${TYPE}","typeId":"${TENANT}","plan":"${'0'.repeat(64)}"}';\n`,
    ],
    ['a tab', `alter table ${t}\tadd column "a" text;\n`],
    ['a quoted escape', `alter table ${t} add column "a""b" text;\n`],
    ['an empty statement', `;\n`],
    ['a select of anything else', `select pg_sleep(10);\n`],
    // Review TS10AS05: a replayed `create` without its protect would leave a tenant table
    // without row security.
    [
      'a create table without its protect',
      create.replace(`select tenant_fn.protect('tenant.${TABLE}');\n`, ''),
    ],
    ['a protect without a create', `select tenant_fn.protect('tenant.${TABLE}');\n`],
    [
      'a protect before the create',
      `select tenant_fn.protect('tenant.${TABLE}');\n${create.replace(`select tenant_fn.protect('tenant.${TABLE}');\n`, '')}`,
    ],
    // Review TS10Adb, S8: accepted until TS10AS17, though no template writes them.
    [
      'the no-transaction line before an alter table',
      `-- erp:no-transaction\nalter table ${t} add column "a" text;\n`,
    ],
    [
      'a comment alone',
      `comment on table ${t} is '{"tenantId":"${TENANT}","typeId":"${TYPE}","plan":"${'0'.repeat(64)}"}';\n`,
    ],
    [
      'a create table of one column with its protect alone',
      `create table ${t} (\n  "tenant_id" uuid\n);\nselect tenant_fn.protect('tenant.${TABLE}');\n`,
    ],
    ['a create without its key', without(/ {2}constraint "[^"]+_pkey"[^\n]+\n/)],
    ['a create without its version check', without(/ {2}constraint "[^"]+_cv"[^\n]+\n/)],
    ['a create without its extra check', without(/ {2}constraint "[^"]+_cx"[^\n]+\n/)],
    ['a create without its comment', without(/comment on table [^\n]+\n/)],
    ['a create without a base index', without(/create index "[^"]+_owner"[^\n]+\n/)],
    [
      'a create that has its key under another name',
      create.replace(`"${TABLE}_pkey"`, `"${TABLE}_i9"`),
    ],
    ['an index under the name of a check', index.replace(`"${TABLE}_i1"`, `"${TABLE}_c1"`)],
    ['a create that also alters', `${create}alter table ${t} add column "a" text;\n`],
    [
      'a check before the columns',
      `alter table ${t} add constraint "${TABLE}_c1" check (("${col(1)}" is null) = ("${col(1)}_currency" is null));\nalter table ${t} add column "${col(1)}" text;\n`,
    ],
  ];
  it.each(bad)('refuses %s', (_, sql) => {
    expect(() => checkRenderedSql(sql)).toThrow(GeneratedPlanError);
  });

  it('the check refuses any other function, column count or number in either index of a text', () => {
    const value = `"${col(1)}"`;
    const digest = `md5(${value})`;
    const whole = `${value} collate "C"`;
    const live = 'where "deleted_at" is null';
    const short = `${live} and 500 >= length(${value})`;
    const wholeIndex = renderIndex({
      tenantId: TENANT,
      plan: p,
      fieldId: field(1),
      n: 3,
      variant: 'whole',
    }).sql;
    const refusedAt = (sql: string, from: string, to: string) => {
      expect(sql.split(from), from).toHaveLength(2);
      const changed = sql.replace(from, () => to);
      expect(changed).not.toBe(sql);
      expect(() => checkRenderedSql(changed), to).toThrow(GeneratedPlanError);
    };
    /** Calls and values neither index may hold. */
    const strange = [
      // The form of TS10BS13, and every other function.
      ...['0', '1', '199', '200', '201', '2000', "'200'"].map((n) => `left(${value}, ${n})`),
      ...[
        'sha256',
        'sha512',
        'lower',
        'upper',
        'length',
        'pg_sleep',
        'md5_',
        'md4',
        'hashtext',
      ].map((fn) => `${fn}(${value})`),
      `"md5"(${value})`,
      `MD5(${value})`,
      `Md5(${value})`,
      `pg_catalog.md5(${value})`,
      `"pg_catalog".md5(${value})`,
      `tenant_fn.md5(${value})`,
      `md5(${value}, 200)`,
      `md5(${value}, ${value})`,
      `md5(${digest})`,
      `md5(left(${value}, 200))`,
      'md5()',
      'md5',
      `md5(${col(1)})`,
      `md5('${col(1)}')`,
      `md5(${value} collate "C")`,
      `md5(${value}::text)`,
      `md5(500)`,
      `${digest} collate "C"`,
      `${digest} collate "und-x-icu"`,
      `${digest} desc`,
      `${digest} text_pattern_ops`,
      `(${digest})`,
      `${digest}::text`,
      `${digest} = ${digest}`,
      // Only a field's own column.
      'md5("tenant_id")',
      'md5("extra")',
      `md5("${col(2)}_currency")`,
      `md5("${TABLE}")`,
      // The column count: a second part, before or after, of any sort.
      `${digest}, ${digest}`,
      `${digest}, ${value}`,
      `${value}, ${digest}`,
      `"owner_id", ${digest}`,
      `${digest}, "owner_id"`,
      `${digest}, "id"`,
      // The whole value in another order, or without its limit under this name.
      `${value} collate "und-x-icu"`,
      `${value} collate "c"`,
      `${value} collate "POSIX"`,
      `${value} collate C`,
      `${value} collate 'C'`,
      `${value} collate "pg_catalog"."C"`,
      `${value} collate "C" collate "C"`,
      `${value} collate "C" desc`,
      `(${value} collate "C")`,
      `${whole}, ${value}`,
      `${whole}, "owner_id"`,
      `"owner_id", ${whole}`,
      `${whole}, "id"`,
      `"owner_id" collate "C"`,
      `"extra" collate "C"`,
    ];
    /** The column index holds the md5 and no limit; the other the whole value and its limit. */
    for (const sql of [index, create]) {
      for (const one of [...strange, whole]) refusedAt(sql, digest, one);
      // Under the name of the other index, of a base index or of a constraint.
      for (const suffix of ['i1u', 'i9u', 'type', 'owner', 'created', 'pkey', 'c1']) {
        refusedAt(sql, `"${TABLE}_i1"`, `"${TABLE}_${suffix}"`);
      }
    }
    for (const sql of [wholeIndex, create]) {
      const third = `${whole}, "id") `;
      for (const one of [...strange, value, digest, `"${col(2)}_currency" collate "C"`]) {
        refusedAt(sql, third, `${one}, "id") `);
      }
      for (const suffix of ['i1', 'i9', 'i01u', 'i1uu', 'type', 'owner', 'created', 'cv', 'c1']) {
        refusedAt(sql, `"${TABLE}_i1u"`, `"${TABLE}_${suffix}"`);
      }
      // The limit: this number, this comparison, this column, once, and never left out.
      for (const limit of [
        '',
        ...['499', '501', '0', '5000', '0500', '-500', '500.0', "'500'", '"500"', '500::int'].map(
          (n) => ` and ${n} >= length(${value})`,
        ),
        ...['<', '>', '<=', '=', '<>', '> =', '!='].map(
          (comparison) => ` and 500 ${comparison} length(${value})`,
        ),
        ` and length(${value}) <= 500`,
        ` and length(${value}) >= 500`,
        ` or 500 >= length(${value})`,
        ` and not 500 >= length(${value})`,
        ` and (500 >= length(${value}))`,
        ` and 500 >= length("${col(2)}")`,
        ` and 500 >= length("${col(2)}_currency")`,
        ' and 500 >= length("type_id")',
        ' and 500 >= length("extra")',
        ` and 500 >= length(${digest})`,
        ` and 500 >= length(${value}, 1)`,
        ` and 500 >= length(${whole})`,
        ' and 500 >= length()',
        ` and 500 >= "length"(${value})`,
        ` and 500 >= LENGTH(${value})`,
        ` and 500 >= pg_catalog.length(${value})`,
        ...['octet_length', 'char_length', 'pg_sleep', 'md5'].map(
          (fn) => ` and 500 >= ${fn}(${value})`,
        ),
        ` and 500 >= ${value}`,
        ` and 500 >= length(${value}) and 500 >= length(${value})`,
        ` and 500 >= length(${value}) or true`,
        ` and 500 >= length(${value}) is true`,
        ' and "deleted_at" is null',
      ]) {
        refusedAt(sql, short, `${live}${limit}`);
      }
      refusedAt(sql, short, `where 500 >= length(${value})`);
      refusedAt(sql, short, `where 500 >= length(${value}) and "deleted_at" is null`);
      refusedAt(sql, short, short.replace('is null', 'is not null'));
    }
    // Without the tenant, the type or the id round it, for both forms.
    for (const [sql, part] of [
      [index, digest],
      [create, digest],
      [wholeIndex, whole],
      [create, whole],
    ] as const) {
      const all = `("tenant_id", "type_id", ${part}, "id")`;
      for (const list of [
        `(${part}, "id")`,
        `("type_id", ${part}, "id")`,
        `("tenant_id", ${part}, "id")`,
        `("tenant_id", ${part}, "type_id", "id")`,
        `("type_id", "tenant_id", ${part}, "id")`,
        `("tenant_id", "type_id", ${part})`,
        `("tenant_id", "type_id", "id", ${part})`,
        '("tenant_id", "type_id", "id")',
      ]) {
        // An index of the key alone is of the form of the base indexes: refused under `_i1u` only.
        if (part === digest && list === '("tenant_id", "type_id", "id")') continue;
        refusedAt(sql, all, list);
      }
    }
    // A limit on no other index: the column index of the same text, the base ones, one of money.
    const limited = ` and 500 >= length(${value})`;
    refusedAt(index, live, `${live}${limited}`);
    refusedAt(create, `${digest}, "id") ${live}`, `${digest}, "id") ${live}${limited}`);
    refusedAt(create, `"owner_id", "id") ${live}`, `"owner_id", "id") ${live}${limited}`);
    const money = renderIndex({
      tenantId: TENANT,
      plan: plan([column(2, 'money', { indexed: true })]),
      fieldId: field(2),
      n: 3,
    }).sql;
    refusedAt(money, live, `${live} and 500 >= length("${col(2)}_currency")`);
    refusedAt(money, 'collate "C"', 'collate "und-x-icu"');
    refusedAt(money, `"${col(2)}", "id"`, `"${col(2)}" collate "C", "id"`);
    // In no other place: another index, a default, a check, a statement of its own.
    const alter = `alter table ${t} add column "probe" text`;
    for (const call of [digest, `length(${value})`]) {
      refusedAt(create, '"type_id", "owner_id"', `"type_id", ${call}`);
      refusedAt(create, '"type_id", "id")', `"type_id", ${call}, "id")`);
      refusedAt(create, '("version" >= 1)', `(${call} >= 1)`);
      refusedAt(create, '("version" >= 1)', `(500 >= ${call})`);
      for (const sql of [`${alter} default ${call};\n`, `select ${call};\n`]) {
        expect(() => checkRenderedSql(sql), sql).toThrow(GeneratedPlanError);
      }
    }
  });

  it('an index of a hostile plan is still refused', () => {
    const good = column(1, 'text', { indexed: true });
    const hostile: Record<string, unknown>[] = [
      { ...good, fieldId: `${field(1)}"), md5("x` },
      { ...good, fieldId: `${field(1)}" collate "C` },
      { ...good, fieldId: `${field(1)}") or 500 >= length("x` },
      { ...good, fieldId: `${field(1)}"), "id"); drop table x; --` },
      { ...good, fieldId: field(1).toUpperCase() },
      { ...good, fieldId: `${field(1)}\n` },
      { ...good, kind: 'text", 200), pg_sleep(9' },
      { ...good, kind: 'md5' },
      { ...good, kind: 'numeric', text: true },
      { ...good, length: 2000 },
      { ...good, indexed: 200 },
      { ...good, text: 'whole' },
    ];
    for (const one of hostile) {
      const of = plan([one]);
      const fieldId = one.fieldId as string;
      refused(() => renderCreate({ tenantId: TENANT, plan: of, base: BASE, n: 1 }));
      refused(() => renderIndex({ tenantId: TENANT, plan: of, fieldId, n: 1 }));
      refused(() => renderIndex({ tenantId: TENANT, plan: of, fieldId, n: 1, variant: 'whole' }));
      refused(() => renderIndex({ tenantId: TENANT, plan: plan([good]), fieldId, n: 0 }));
    }
    refused(() =>
      renderIndex({
        tenantId: TENANT,
        plan: plan([good]),
        fieldId: field(1),
        n: 1,
        length: 2000,
      } as Parameters<typeof renderIndex>[0]),
    );
  });
});

/** A small deterministic generator (mulberry32), so a failure can be replayed. */
function random(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4_294_967_296;
  };
}

const HOSTILE: unknown[] = [
  "'",
  '"',
  ';',
  `${TYPE}"; drop table x; --`,
  `${TYPE}'`,
  TYPE.toUpperCase(),
  `${TYPE} `,
  ` ${TYPE}`,
  `${TYPE}\n`,
  'a'.repeat(64),
  'A',
  '$$; drop table x; $$',
  '/* */',
  '-- x',
  'tenant_id"); drop table x; --',
  'text); drop table x; --',
  'now(); drop table x',
  "'{}'::jsonb; drop table x",
  '1 or 1=1',
  '\u0000',
  'é',
  '',
  null,
  undefined,
  0,
  -1,
  1.5,
  Number.NaN,
  2 ** 60,
  true,
  [],
  {},
  { toString: () => 'x' },
  'rt_m_0000000000000000000000000000000000000000',
  'f_00000000000000000000000000000000',
  'extra',
  'data',
  'timestamp with time zone',
  'text',
  'money',
];

describe('property: hostile mutations of valid inputs', () => {
  it('300 mutated inputs each throw GeneratedPlanError or render SQL whose identifiers all match', () => {
    const r = random(0x5eed_3305);
    const pick = <T>(xs: readonly T[]): T => xs[Math.floor(r() * xs.length)] as T;
    let rendered = 0;
    let refusedCount = 0;
    for (let k = 0; k < 300; k++) {
      const columns = Array.from({ length: 1 + Math.floor(r() * 6) }, (_, i) => {
        const kind = pick(COLUMN_KINDS);
        return column(i + 1 + k * 10, kind, {
          indexed: r() < 0.6,
          text: kind === 'text' && r() < 0.5,
        });
      });
      const input: Record<string, unknown> = {
        tenantId: TENANT,
        plan: { v: 1, typeId: TYPE, columns },
        n: 1 + Math.floor(r() * 5),
      };
      const kind = pick(['create', 'columns', 'index', 'parity'] as const);
      if (kind === 'create') input.base = BASE.map((c) => ({ ...c }));
      if (kind === 'columns') input.fieldIds = columns.map((c) => c.fieldId);
      if (kind === 'index') input.fieldId = (columns[0] as { fieldId: string }).fieldId;
      if (kind === 'parity') {
        delete input.plan;
        input.typeId = TYPE;
        input.missing = [
          { name: 'archived_at', type: 'timestamp with time zone', notNull: false, default: null },
          { name: 'rank', type: 'integer', notNull: true, default: '0' },
        ];
      }
      // Paths of every member, mutated one to three times with a hostile value.
      const paths: (string | number)[][] = [];
      const walk = (value: unknown, path: (string | number)[]) => {
        paths.push(path);
        if (value && typeof value === 'object') {
          for (const [key, inner] of Object.entries(value)) {
            walk(inner, [...path, Array.isArray(value) ? Number(key) : key]);
          }
        }
      };
      walk(input, []);
      const times = 1 + Math.floor(r() * 3);
      for (let m = 0; m < times; m++) {
        const path = pick(paths.filter((x) => x.length > 0));
        let target = input as Record<string | number, unknown>;
        for (const part of path.slice(0, -1)) {
          const next = target[part];
          if (!next || typeof next !== 'object') break;
          target = next as Record<string | number, unknown>;
        }
        const last = path[path.length - 1] as string | number;
        if (r() < 0.1) target[`${last}x`] = pick(HOSTILE);
        else target[last] = pick(HOSTILE);
      }
      const fn = {
        create: renderCreate,
        columns: renderColumns,
        index: renderIndex,
        parity: renderParity,
      }[kind] as (i: unknown) => { sql: string; name: string; tableName: string };
      let out: { sql: string; name: string; tableName: string } | undefined;
      try {
        out = fn(input);
      } catch (error) {
        expect(error, `seed case ${k}`).toBeInstanceOf(GeneratedPlanError);
        refusedCount++;
        continue;
      }
      rendered++;
      expect(out.tableName).toMatch(/^rt_m_[0-9a-f]{40}$/);
      expect(out.name).toMatch(/^g_rt_m_[0-9a-f]{40}_(create|columns|index|parity)_[1-9][0-9]*$/);
      // Which statements each kind holds, read back from the text.
      const shape = {
        create: /^create_table protect comment( index){3,}$/,
        columns: /^add_field_column( add_field_column)*( add_check)*$/,
        index: /^index_concurrently$/,
        parity: /^add_base_column( add_base_column)*$/,
      }[kind];
      expect(
        checkRenderedSql(out.sql)
          .map((x) => x.kind)
          .join(' '),
      ).toMatch(shape);
      identifiersOk(out.sql, new Set([...BASE_NAMES, 'archived_at', 'rank']));
    }
    // Both outcomes occur, so the test exercises the gate and the renderer.
    expect(rendered).toBeGreaterThan(0);
    expect(refusedCount).toBeGreaterThan(100);
  });
});
