// The nine tables of the intake core (TIMPS1S02, docs/design/part-40-core.md section 3 with
// autobuild/CORRECTIONS.md, migrations 4000 to 4006) and the two of its documents (TIMPUS01a,
// docs/design/part-40-documents.md section 3, migration 4050). From the catalog: every column with type,
// null and default, the key, each index and each check, exactly as the design names them. As
// erp_client: every allowed value of each check and one refused, the bounds, the unique indexes,
// and one tenant's rows unreachable from another. Every transaction is rolled back.
import { beforeAll, describe, expect, it } from 'vitest';
import type { JsonObject, SqlRunner } from '../src/contract.ts';
import { newId } from '../src/id.ts';
import { TENANT_TABLES } from '../src/tenant-tables.ts';
import { newTenantId, tenantDatabases, withConn } from '../src/testing.ts';
import { DENIED, insertSql, inTenant } from './contract/support.ts';
import { tenantRows } from './tenant-rows.ts';

const CHECK = '23514';
const UNIQUE = '23505';

interface Expected {
  /** `name type`, then ` null` when it may be null, then ` = <default>`. */
  columns: string[];
  key: string;
  /** The other indexes: `unique ` when so, the columns, the condition. */
  indexes: Record<string, string>;
  checks: string[];
  restore: 'restore' | 'transient';
  /** The columns with a comment, because they hold or may hold personal data. */
  personal: string[];
}

const NOW = 'timestamp with time zone = now()';
const TIME = 'timestamp with time zone null';
const OBJECT = "jsonb = '{}'::jsonb";
const LIST = "jsonb = '[]'::jsonb";

const TABLES: Record<string, Expected> = {
  intake_projects: {
    columns: [
      'tenant_id uuid',
      'id uuid',
      'name text',
      'owner_user_id uuid',
      'source_kind text',
      'connection_id uuid null',
      `source_config ${OBJECT}`,
      "state text = 'open'::text",
      `options ${OBJECT}`,
      'plan jsonb null',
      `plan_open ${LIST}`,
      `plan_to_ask ${LIST}`,
      'version integer = 0',
      'preview_run_id uuid null',
      `created_at ${NOW}`,
      `touched_at ${NOW}`,
      `plan_checks ${LIST}`,
      `plan_settled ${LIST}`,
    ],
    key: 'tenant_id, id',
    indexes: { intake_projects_owner_idx: '(tenant_id, owner_user_id, touched_at)' },
    checks: ['name', 'source_kind', 'state'],
    restore: 'restore',
    personal: [
      'name',
      'owner_user_id',
      'plan',
      'plan_checks',
      'plan_open',
      'plan_settled',
      'plan_to_ask',
      'source_config',
    ],
  },
  intake_runs: {
    columns: [
      'tenant_id uuid',
      'id uuid',
      'project_id uuid',
      'kind text',
      "state text = 'queued'::text",
      "phase text = ''::text",
      `cursor ${OBJECT}`,
      `progress ${OBJECT}`,
      'cancel_requested boolean = false',
      'plan jsonb null',
      'plan_version integer null',
      "sets_off text[] = '{}'::text[]",
      'leave_out boolean = false',
      `counts ${OBJECT}`,
      'error_code text null',
      'batch_import_id uuid null',
      'undoes_run_id uuid null',
      'undone_by_run_id uuid null',
      `created_at ${NOW}`,
      `started_at ${TIME}`,
      `progress_at ${TIME}`,
      `finished_at ${TIME}`,
      `asked_at ${TIME}`,
    ],
    key: 'tenant_id, id',
    indexes: {
      intake_runs_project_idx: '(tenant_id, project_id, created_at)',
      intake_runs_active_idx:
        "unique (tenant_id, project_id) WHERE (state = ANY (ARRAY['queued'::text, 'running'::text, 'paused'::text]))",
      intake_runs_batch_idx:
        'unique (tenant_id, batch_import_id) WHERE (batch_import_id IS NOT NULL)',
    },
    checks: ['counts', 'cursor', 'error_code', 'kind', 'progress', 'sets_off', 'state'],
    restore: 'restore',
    personal: ['plan'],
  },
  intake_sources: {
    columns: [
      'tenant_id uuid',
      'id uuid',
      'project_id uuid',
      'file_id uuid',
      'name text',
      'size bigint',
      "state text = 'uploading'::text",
      'error_code text null',
      `notices ${LIST}`,
      `asked_scan_at ${TIME}`,
      `created_at ${NOW}`,
      'read_as text null',
    ],
    key: 'tenant_id, id',
    indexes: { intake_sources_project_idx: '(tenant_id, project_id)' },
    checks: ['notices', 'read_as', 'state'],
    restore: 'restore',
    personal: ['name'],
  },
  intake_objects: {
    columns: [
      'tenant_id uuid',
      'project_id uuid',
      'object_no integer',
      'object_key text',
      'source_id uuid null',
      'name text',
      'columns jsonb',
      'signature text',
      'rows integer = 0',
      'profiles jsonb',
      'bytes bigint = 0',
      'state text',
      'level integer null',
    ],
    key: 'tenant_id, project_id, object_no',
    indexes: { intake_objects_key_idx: 'unique (tenant_id, project_id, object_key)' },
    checks: ['object_key', 'object_no', 'state'],
    restore: 'transient',
    personal: ['columns', 'name', 'object_key', 'profiles'],
  },
  intake_source_info: {
    columns: [
      'tenant_id uuid',
      'project_id uuid',
      'kind text',
      "object text = ''::text",
      'seq integer',
      'items jsonb',
      'run_id uuid',
      `created_at ${NOW}`,
    ],
    key: 'tenant_id, project_id, kind, object, seq',
    indexes: {},
    checks: ['kind'],
    restore: 'transient',
    personal: ['items'],
  },
  intake_documents: {
    columns: [
      'tenant_id uuid',
      'source_id uuid',
      'project_id uuid',
      'sha256 text',
      'format text',
      'resume jsonb null',
      'position jsonb null',
      `objects ${OBJECT}`,
      'estimate jsonb null',
      'confirmed_by uuid null',
      `confirmed_at ${TIME}`,
      'confirmed jsonb null',
      'state jsonb null',
      'state_no integer = 0',
      'outcome jsonb null',
      `created_at ${NOW}`,
    ],
    key: 'tenant_id, source_id',
    indexes: { intake_documents_project_idx: '(tenant_id, project_id)' },
    checks: [
      'confirmed',
      'estimate',
      'format',
      'objects',
      'outcome',
      'position',
      'resume',
      'sha256',
      'state',
      'state_no',
    ],
    restore: 'transient',
    personal: ['confirmed_by', 'objects', 'resume', 'state'],
  },
  intake_document_parts: {
    columns: [
      'tenant_id uuid',
      'source_id uuid',
      'part_no integer',
      'project_id uuid',
      `pages ${LIST}`,
      `lines ${LIST}`,
      `tables ${LIST}`,
      `notices ${LIST}`,
    ],
    key: 'tenant_id, source_id, part_no',
    indexes: { intake_document_parts_project_idx: '(tenant_id, project_id)' },
    checks: ['lines', 'notices', 'pages', 'part_no', 'tables'],
    restore: 'transient',
    personal: ['lines', 'tables'],
  },
  intake_rows: {
    columns: [
      'tenant_id uuid',
      'project_id uuid',
      'object_no integer',
      'row_no integer',
      'cells jsonb',
      'places jsonb null',
      'read_id text null',
      `source_changed_at ${TIME}`,
      'source_key text null',
      'outcome text null',
      'reason text null',
      `issues ${LIST}`,
      'record_id uuid null',
      'result text null',
    ],
    key: 'tenant_id, project_id, object_no, row_no',
    indexes: {
      intake_rows_read_idx:
        'unique (tenant_id, project_id, object_no, read_id) WHERE (read_id IS NOT NULL)',
      intake_rows_source_key_idx: '(tenant_id, project_id, object_no, source_key)',
      intake_rows_open_idx:
        "(tenant_id, project_id, object_no, row_no) WHERE ((result IS NULL) AND (outcome = ANY (ARRAY['create'::text, 'update'::text])))",
    },
    checks: ['cells', 'issues', 'outcome', 'places', 'result', 'row_no'],
    restore: 'transient',
    personal: ['cells', 'read_id', 'source_key'],
  },
  intake_keys: {
    columns: [
      'tenant_id uuid',
      'project_id uuid',
      'object_no integer',
      'column_no integer',
      'key_hash text',
      'row_no integer',
    ],
    key: 'tenant_id, project_id, object_no, column_no, key_hash, row_no',
    indexes: {},
    checks: [],
    restore: 'transient',
    personal: ['key_hash'],
  },
  intake_links: {
    columns: [
      'tenant_id uuid',
      'project_id uuid',
      'source_object text',
      'source_key text',
      'type_id uuid',
      'record_id uuid',
      'record_version integer',
      'content_hash text null',
      'source_owner text null',
      `source_changed_at ${TIME}`,
      'run_id uuid',
    ],
    key: 'tenant_id, project_id, source_object, source_key',
    indexes: { intake_links_record_idx: '(tenant_id, type_id, record_id)' },
    checks: ['source_owner'],
    restore: 'restore',
    personal: ['content_hash', 'source_key', 'source_object', 'source_owner'],
  },
  intake_writes: {
    columns: [
      'tenant_id uuid',
      'command_id uuid',
      'run_id uuid',
      'seq bigint',
      'import_id uuid null',
      'line integer null',
      'object_no integer',
      'row_no integer',
      'pass smallint = 1',
      'type_id uuid',
      'record_id uuid',
      'source_object text',
      'source_key text',
      "state text = 'handed'::text",
      'action text null',
      'written_version integer null',
      'undo_command_id uuid null',
      'kept_reason text null',
    ],
    key: 'tenant_id, command_id',
    indexes: {
      intake_writes_run_idx: '(tenant_id, run_id, seq)',
      intake_writes_undo_idx:
        'unique (tenant_id, undo_command_id) WHERE (undo_command_id IS NOT NULL)',
      intake_writes_import_idx: '(tenant_id, import_id) WHERE (import_id IS NOT NULL)',
    },
    checks: ['action', 'pass', 'state'],
    restore: 'restore',
    personal: ['source_key', 'source_object'],
  },
};
const NAMES = Object.keys(TABLES);

/** Inserts one row in a savepoint; 'accepted', or the SQLSTATE and the constraint that refused. */
async function tryInsert(c: SqlRunner, table: string, row: JsonObject): Promise<string> {
  const { text, params } = insertSql(table, row);
  await c.query('savepoint attempt');
  try {
    await c.query(text, params);
    await c.query('release savepoint attempt');
    return 'accepted';
  } catch (e) {
    await c.query('rollback to savepoint attempt');
    // postgres.js names the constraint `constraint_name`.
    const { code, constraint_name } = e as { code?: unknown; constraint_name?: unknown };
    return constraint_name ? `${String(code)} ${String(constraint_name)}` : String(code ?? e);
  }
}

/** The factory's valid row of `table` for `tenant`, with `over` set on it. */
const rowOf = (table: string, tenant: string, over: JsonObject = {}): JsonObject => {
  const make = tenantRows[table];
  if (make === undefined) throw new Error(`no row factory for ${table}`);
  return { ...make(tenant).row, ...over };
};

/** What each of `rows` answers, inserted in turn in one transaction of `tenant`, per database. */
async function answers(table: string, tenant: string, rows: JsonObject[]): Promise<string[][]> {
  const out: string[][] = [];
  for (const { target } of tenantDatabases()) {
    out.push(
      await inTenant('client', target, tenant, async (c) => {
        const got: string[] = [];
        for (const row of rows) got.push(await tryInsert(c, table, row));
        return got;
      }),
    );
  }
  return out;
}
/** The same answers in every tenant database. */
const everywhere = (answer: string[]) => tenantDatabases().map(() => answer);

interface Found {
  table: string;
  columns: string[];
  key: string;
  indexes: Record<string, string>;
  checks: string[];
  personal: string[];
  fks: number;
  secured: boolean;
  policies: string[];
}
const CATALOG = `
  select c.relname::text as table,
         (select json_agg(a.attname || ' ' || format_type(a.atttypid, a.atttypmod)
                   || case when a.attnotnull then '' else ' null' end
                   || coalesce(' = ' || pg_get_expr(d.adbin, d.adrelid), '') order by a.attnum)
            from pg_attribute a
            left join pg_attrdef d on d.adrelid = a.attrelid and d.adnum = a.attnum
           where a.attrelid = c.oid and a.attnum > 0 and not a.attisdropped) as columns,
         (select regexp_replace(pg_get_indexdef(i.indexrelid), '^.* USING btree \\((.*)\\)$', '\\1')
            from pg_index i where i.indrelid = c.oid and i.indisprimary) as key,
         (select coalesce(json_object_agg(x.relname,
                   case when i.indisunique then 'unique ' else '' end
                   || regexp_replace(pg_get_indexdef(i.indexrelid), '^.* USING btree ', '')), '{}')
            from pg_index i join pg_class x on x.oid = i.indexrelid
           where i.indrelid = c.oid and not i.indisprimary) as indexes,
         (select coalesce(json_agg(o.conname order by o.conname), '[]') from pg_constraint o
           where o.conrelid = c.oid and o.contype = 'c' and o.convalidated) as checks,
         (select coalesce(json_agg(a.attname order by a.attname), '[]') from pg_attribute a
           where a.attrelid = c.oid and a.attnum > 0
             and col_description(c.oid, a.attnum) ~ '^Personal data') as personal,
         (select count(*)::int from pg_constraint o
           where o.conrelid = c.oid and o.contype = 'f') as fks,
         c.relrowsecurity and c.relforcerowsecurity as secured,
         (select json_agg(p.polname) from pg_policy p where p.polrelid = c.oid) as policies
    from pg_class c join pg_namespace n on n.oid = c.relnamespace
   where n.nspname = 'tenant' and c.relkind in ('r', 'p') and c.relname like 'intake\\_%'`;

describe('the catalog holds the tables of the design', () => {
  const found = new Map<string, Map<string, Found>>();
  beforeAll(async () => {
    for (const { id, target } of tenantDatabases()) {
      const rows = await withConn('migrator', target, (c) => c.query(CATALOG));
      found.set(id, new Map((rows as unknown as Found[]).map((r) => [r.table, r])));
    }
  });

  it.each(NAMES)('%s: columns, key, indexes, checks, comments, isolation', (name) => {
    const want = TABLES[name] as Expected;
    for (const { id } of tenantDatabases()) {
      expect(found.get(id)?.get(name), id).toEqual({
        table: name,
        columns: want.columns,
        key: want.key,
        indexes: want.indexes,
        checks: want.checks.map((c) => `${name}_${c}_check`),
        personal: want.personal,
        fks: 0,
        secured: true,
        policies: ['tenant_isolation'],
      });
    }
  });

  it('every table has the restore kind of the design', () => {
    expect(Object.fromEntries(NAMES.map((t) => [t, TENANT_TABLES[t]?.restore]))).toEqual(
      Object.fromEntries(NAMES.map((t) => [t, TABLES[t]?.restore])),
    );
  });
});

describe('the lists of allowed values', () => {
  // The refused one of each list last; `document` is no kind of run and no source kind.
  const lists: [string, string, unknown[], unknown][] = [
    ['intake_projects', 'source_kind', ['files', 'connector'], 'documents'],
    ['intake_projects', 'state', ['open', 'closed', 'removing'], 'done'],
    [
      'intake_runs',
      'kind',
      ['collect', 'preview', 'load', 'changes', 'undo', 'extract', 'people', 'files', 'propose'],
      'document',
    ],
    [
      'intake_runs',
      'state',
      ['queued', 'running', 'paused', 'done', 'failed', 'cancelled'],
      'waiting',
    ],
    [
      'intake_runs',
      'sets_off',
      [
        [],
        ['workflows'],
        ['notifications'],
        ['webhooks'],
        ['integrations'],
        ['ai'],
        ['workflows', 'notifications', 'webhooks', 'integrations', 'ai'],
      ],
      ['workflows', 'formulas'],
    ],
    ['intake_sources', 'state', ['uploading', 'uploaded', 'staged', 'failed'], 'ready'],
    ['intake_sources', 'read_as', [null, 'text', 'html'], 'pdf'],
    ['intake_documents', 'format', ['pdf', 'docx', 'eml', 'html', 'text', 'image'], 'xlsx'],
    ['intake_objects', 'state', ['staging', 'ready', 'stale'], 'staged'],
    [
      'intake_source_info',
      'kind',
      ['fields', 'pipelines', 'users', 'files', 'deleted'],
      'accounts',
    ],
    ['intake_rows', 'outcome', [null, 'create', 'update', 'unchanged', 'skip'], 'created'],
    ['intake_rows', 'result', [null, 'created', 'updated', 'skipped'], 'create'],
    [
      'intake_writes',
      'state',
      ['open', 'handed', 'written', 'refused', 'undone', 'kept'],
      'skipped',
    ],
    ['intake_writes', 'action', [null, 'create', 'update'], 'delete'],
    ['intake_writes', 'pass', [1, 2, 3, 4], 5],
  ];
  it.each(lists)(
    '%s.%s takes each allowed value and refuses another',
    async (...[table, column, allowed, refused]) => {
      const tenant = newTenantId();
      const rows = [...allowed, refused].map((v) =>
        rowOf(table, tenant, { [column]: v } as JsonObject),
      );
      expect(await answers(table, tenant, rows)).toEqual(
        everywhere([...allowed.map(() => 'accepted'), `${CHECK} ${table}_${column}_check`]),
      );
    },
  );
});

describe('the bounds and shapes', () => {
  const list = (n: number) => Array.from({ length: n }, () => ({ code: 'x' }));
  const tables = (n: number) =>
    Object.fromEntries(
      Array.from({ length: n }, (_, i) => [`f${i + 1}`, { objectNo: i + 1, columns: [] }]),
    );
  // Each column: the values taken, then the values refused.
  const bounds: [string, string, unknown[], unknown[]][] = [
    ['intake_projects', 'name', ['n', 'n'.repeat(100)], ['', 'n'.repeat(101)]],
    ['intake_runs', 'counts', [{}, { objects: {} }], [[], 'x']],
    ['intake_runs', 'error_code', [null, 'e'.repeat(64)], ['e'.repeat(65)]],
    ['intake_sources', 'notices', [[], list(100)], [list(101), {}]],
    ['intake_documents', 'sha256', ['a'.repeat(64)], ['a'.repeat(63), 'A'.repeat(64)]],
    ['intake_documents', 'position', [null, { part: 1, table: 0, row: 0 }], [[], 1]],
    ['intake_documents', 'objects', [{}, tables(100)], [tables(101), []]],
    ['intake_documents', 'estimate', [null, {}], [[]]],
    ['intake_documents', 'state_no', [0, 1], [-1]],
    ['intake_documents', 'outcome', [null, {}], [[]]],
    ['intake_document_parts', 'part_no', [1], [0]],
    ['intake_document_parts', 'pages', [[]], [{}]],
    ['intake_document_parts', 'lines', [[]], [{}, 'text']],
    ['intake_document_parts', 'tables', [[]], [{}]],
    ['intake_document_parts', 'notices', [[]], [{}]],
    ['intake_objects', 'object_no', [1], [0]],
    ['intake_objects', 'object_key', ['k', 'k'.repeat(200)], ['', 'k'.repeat(201)]],
    ['intake_rows', 'row_no', [1], [0]],
    ['intake_rows', 'cells', [[], ['a', null]], [{ name: 'a' }, 'a']],
    [
      'intake_rows',
      'places',
      [null, [], [null, { place: 'page 1', from: 'text', unsure: true }]],
      [{ place: 'page 1' }, 'page 1'],
    ],
    ['intake_rows', 'issues', [[], list(20)], [list(21), {}]],
    ['intake_links', 'source_owner', [null, 'o'.repeat(254)], ['o'.repeat(255)]],
    ['intake_writes', 'pass', [1], [0]],
  ];
  it.each(bounds)('%s.%s', async (table, column, taken, refused) => {
    const tenant = newTenantId();
    const rows = [...taken, ...refused].map((v) =>
      rowOf(table, tenant, { [column]: v } as JsonObject),
    );
    expect(await answers(table, tenant, rows)).toEqual(
      everywhere([
        ...taken.map(() => 'accepted'),
        ...refused.map(() => `${CHECK} ${table}_${column}_check`),
      ]),
    );
  });

  it.each(['cursor', 'progress'])(
    'intake_runs.%s: a JSON object of at most 1,048,576 bytes',
    async (column) => {
      const tenant = newTenantId();
      // jsonb prints `{"v": "…"}`: nine bytes around the value.
      const sized = (bytes: number) => ({ v: 'x'.repeat(bytes - 9) });
      // Two bytes a character: the bound counts bytes, not characters.
      const wide = { v: 'é'.repeat((1_048_576 - 8) / 2) };
      for (const { id, target } of tenantDatabases()) {
        const got = await inTenant('client', target, tenant, async (c) => {
          const out: string[] = [];
          for (const v of [sized(1_048_576), sized(1_048_577), wide, [], 'x']) {
            const row = rowOf('intake_runs', tenant, { [column]: v });
            out.push(await tryInsert(c, 'intake_runs', row));
          }
          const [kept] = await c.query(
            `select octet_length(${column}::text) as bytes from tenant.intake_runs`,
          );
          return [...out, Number(kept?.bytes)];
        });
        const refused = `${CHECK} intake_runs_${column}_check`;
        expect(got, id).toEqual(['accepted', refused, refused, refused, refused, 1_048_576]);
      }
    },
  );

  // The limits count JSON, the checks the text of a `jsonb`, which has a space after each comma and
  // colon: what just fits the limit fits the check in its widest form too, a list of digits.
  it.each([
    ['resume', 16_384, 24_576],
    ['state', 256_000, 384_000],
  ])(
    'intake_documents.%s: an object of %i bytes of JSON, of at most %i as stored',
    async (column, json, stored) => {
      const tenant = newTenantId();
      const digits = { v: Array.from({ length: Math.floor((json - 7) / 2) }, () => 1) };
      expect(json - JSON.stringify(digits).length).toBeLessThan(2);
      // `{"v": "…"}`: nine bytes around the value.
      const sized = (bytes: number) => ({ v: 'x'.repeat(bytes - 9) });
      const rows = [null, digits, sized(stored), sized(stored + 1), []].map((value) =>
        rowOf('intake_documents', tenant, { [column]: value }),
      );
      const refused = `${CHECK} intake_documents_${column}_check`;
      expect(await answers('intake_documents', tenant, rows)).toEqual(
        everywhere(['accepted', 'accepted', 'accepted', refused, refused]),
      );
    },
  );

  it('a confirmation of a document has its person, its time and what was agreed to, or nothing', async () => {
    const tenant = newTenantId();
    const whole = {
      confirmed_by: newId(),
      confirmed_at: '2026-12-29T10:00:00Z',
      confirmed: { token: 't' },
    };
    const rows = [
      {},
      whole,
      ...Object.keys(whole).map((column) => ({ ...whole, [column]: null })),
      { ...whole, confirmed: [] },
    ].map((over) => rowOf('intake_documents', tenant, over));
    const refused = `${CHECK} intake_documents_confirmed_check`;
    expect(await answers('intake_documents', tenant, rows)).toEqual(
      everywhere(['accepted', 'accepted', refused, refused, refused, refused]),
    );
  });

  it('a write of owners or of files needs no import, line or staged row', async () => {
    const tenant = newTenantId();
    const rows = [3, 4].map((pass) =>
      rowOf('intake_writes', tenant, {
        pass,
        import_id: null,
        line: null,
        object_no: 0,
        row_no: 0,
      }),
    );
    expect(await answers('intake_writes', tenant, rows)).toEqual(
      everywhere(['accepted', 'accepted']),
    );
  });
});

describe('the unique indexes', () => {
  it('a project has one run that is queued, running or paused', async () => {
    const tenant = newTenantId();
    const project_id = newId();
    const run = (state: string, project = project_id) =>
      rowOf('intake_runs', tenant, { state, project_id: project });
    const refused = `${UNIQUE} intake_runs_active_idx`;
    for (const active of ['queued', 'running', 'paused']) {
      const rows = [
        ...['done', 'failed', 'cancelled', 'done', active, 'queued', 'running', 'paused'].map((s) =>
          run(s),
        ),
        // Another project of the same tenant.
        run('queued', newId()),
      ];
      expect(await answers('intake_runs', tenant, rows), active).toEqual(
        everywhere([
          ...Array.from({ length: 5 }, () => 'accepted'),
          refused,
          refused,
          refused,
          'accepted',
        ]),
      );
    }
  });

  // The columns of the unique index, the row that repeats them, and one that differs or is null.
  const repeats: [string, string, JsonObject, JsonObject][] = [
    [
      'intake_runs',
      'intake_runs_batch_idx',
      { batch_import_id: newId() },
      { batch_import_id: null },
    ],
    [
      'intake_objects',
      'intake_objects_key_idx',
      { project_id: newId(), object_key: 'contacts' },
      { object_key: 'deals' },
    ],
    [
      'intake_rows',
      'intake_rows_read_idx',
      { project_id: newId(), read_id: 'i:7' },
      { read_id: null },
    ],
    [
      'intake_writes',
      'intake_writes_undo_idx',
      { undo_command_id: newId() },
      { undo_command_id: null },
    ],
  ];
  it.each(repeats)(
    '%s: %s holds in a tenant, not across tenants',
    async (...[table, index, same, other]) => {
      const [a, b] = [newTenantId(), newTenantId()];
      // A number of its own for each row, so that the primary key never answers first.
      let no = 0;
      const row = (tenant: string, over: JsonObject) => {
        no += 1;
        const own: JsonObject =
          table === 'intake_objects'
            ? { object_no: no }
            : table === 'intake_rows'
              ? { row_no: no }
              : {};
        return rowOf(table, tenant, { ...own, ...same, ...over });
      };
      const rows = [row(a, {}), row(a, {}), row(a, other), row(b, {})];
      // The repeat is refused; the last row carries B's id while A's is set.
      expect(await answers(table, a, rows)).toEqual(
        everywhere(['accepted', `${UNIQUE} ${index}`, 'accepted', DENIED]),
      );
      for (const { id, target } of tenantDatabases()) {
        const got = await withConn('client', target, async (c) => {
          await c.query('begin');
          const out: string[] = [];
          for (const [tenant, mine] of [
            [a, row(a, {})],
            [b, row(b, {})],
          ] as const) {
            await c.query(`select set_config('app.tenant_id', $1, true)`, [tenant]);
            out.push(await tryInsert(c, table, mine));
          }
          await c.query('rollback');
          return out;
        });
        expect(got, id).toEqual(['accepted', 'accepted']);
      }
    },
  );

  it('two rows without a read id stand beside each other', async () => {
    const tenant = newTenantId();
    const project_id = newId();
    const rows = [1, 2].map((row_no) =>
      rowOf('intake_rows', tenant, { project_id, row_no, read_id: null }),
    );
    expect(await answers('intake_rows', tenant, rows)).toEqual(
      everywhere(['accepted', 'accepted']),
    );
  });
});

describe('isolation', () => {
  it.each(NAMES)("%s: B's row is neither seen nor written with A's id set", async (table) => {
    const [a, b] = [newTenantId(), newTenantId()];
    const set = `select set_config('app.tenant_id', $1, true)`;
    for (const { id, target } of tenantDatabases()) {
      const got = await withConn('client', target, async (c) => {
        const count = async (text: string) => Number((await c.query(text))[0]?.n);
        await c.query('begin');
        await c.query(set, [b]);
        const own = await tryInsert(c, table, rowOf(table, b));
        const seenByB = await count(`select count(*)::int as n from tenant.${table}`);
        await c.query(set, [a]);
        const out = {
          own,
          seenByB,
          seenByA: await count(`select count(*)::int as n from tenant.${table}`),
          updated: await count(
            `with x as (update tenant.${table} set tenant_id = tenant_id returning 1)
             select count(*)::int as n from x`,
          ),
          deleted: await count(
            `with x as (delete from tenant.${table} returning 1) select count(*)::int as n from x`,
          ),
          inserted: await tryInsert(c, table, rowOf(table, b)),
        };
        await c.query('rollback');
        return out;
      });
      expect(got, `${id}: ${table}`).toEqual({
        own: 'accepted',
        seenByB: 1,
        seenByA: 0,
        updated: 0,
        deleted: 0,
        inserted: DENIED,
      });
    }
  });
});
