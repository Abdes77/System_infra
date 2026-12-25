// The tables of the assistant's turns (TAS1S01, TAS1S01b): `tenant.assistant_turns` (migration 4610)
// and what 4611 to 4613 add to `tenant.ai_proposals`, written as erp_client inside a tenant context.
// Each check refuses a bad value, by its name, and accepts the value at its limit. That no export of a
// tenant holds a turn is proven in packages/server-admin/test/export-delete/export-delete.test.ts, that a
// restore leaves it in packages/server-admin/test/restore/swap.test.ts.
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import type { JsonObject, SqlRunner } from '../src/contract.ts';
import { newId } from '../src/id.ts';
import { newTenantId, purgeTenant, tenantDatabases, withConn } from '../src/testing.ts';
import { countOrCode, insertSql, inTenant } from './contract/support.ts';
import { tenantRows } from './tenant-rows.ts';

const TURNS = 'assistant_turns';
const PROPOSALS = 'ai_proposals';
const UNIQUE = '23505';
const NOT_NULL = '23502';
const DENIED = '42501';

const made = (table: string, tenant: string) => {
  const make = tenantRows[table];
  if (make === undefined) throw new Error(`no row factory for ${table}`);
  return make(tenant);
};
/** The factory's valid turn for `tenant`, with `over` set on it. */
const turn = (tenant: string, over: JsonObject = {}): JsonObject => ({
  ...made(TURNS, tenant).row,
  ...over,
});

/** Inserts the row in a savepoint: 'stored', the name of the check it breaks, or the SQLSTATE. */
async function put(c: SqlRunner, table: string, row: JsonObject): Promise<string> {
  await c.query('savepoint put');
  const { text, params } = insertSql(table, row);
  try {
    await c.query(text, params);
    await c.query('release savepoint put');
    return 'stored';
  } catch (e) {
    await c.query('rollback to savepoint put');
    const { code, constraint_name } = e as { code?: string; constraint_name?: string };
    return code === '23514' ? String(constraint_name) : String(code);
  }
}

/** What `fn` answers as erp_client with the tenant set, in every tenant database; rolled back. */
async function everywhere<T>(tenant: string, fn: (c: SqlRunner) => Promise<T>, want: T) {
  for (const { id, target } of tenantDatabases()) {
    expect(await inTenant('client', target, tenant, fn), id).toEqual(want);
  }
}

const ids = (n: number) => Array.from({ length: n }, () => newId());
// As PostgreSQL prints them: `["xxx"]` is 4 bytes besides the text, `{"t": "xxx"}` is 9 and
// `{"t": ["xxx"]}` is 11.
const listOf = (bytes: number) => ['x'.repeat(bytes - 4)];
const objectOf = (bytes: number) => ({ t: 'x'.repeat(bytes - 9) });
const groundsOf = (bytes: number) => ({ t: ['x'.repeat(bytes - 11)] });
const HASH = '0123456789abcdef'.repeat(4);
/** `n` ranges of the largest whole numbers a browser can send. */
const ranges = (n: number) =>
  Array.from({ length: n }, () => ({
    from: Number.MAX_SAFE_INTEGER - 1,
    to: Number.MAX_SAFE_INTEGER,
  }));
const COUNTS = [
  'steps',
  'tool_calls',
  'saves',
  'tokens',
  'cost_micro_usd',
  'attempts',
  'cut_steps',
];

describe('the checks of tenant.assistant_turns', () => {
  const until = '2030-01-01T00:00:00Z';
  // Each bad value with the one check it breaks.
  const bad: [string, string, JsonObject][] = [
    ['an unknown state', 'state_check', { state: 'waiting' }],
    ['a code of 65 characters', 'code_len', { state: 'failed', code: 'c'.repeat(65) }],
    ['another code than declined while working', 'code_check', { code: 'slow' }],
    ['a text of 8,001 characters', 'text_len', { text: 'x'.repeat(8001) }],
    ['six files', 'files_max', { files: ids(6) }],
    ['typed parts that are no array', 'typed_check', { typed: { from: 0, to: 3 } }],
    ['201 typed parts', 'typed_max', { typed: ranges(201) }],
    ['typed parts of 16,385 bytes', 'typed_size', { typed: listOf(16_385) }],
    ['a place that is no object', 'place_check', { place: [newId()] }],
    ['a place of 1,025 bytes', 'place_size', { place: objectOf(1_025) }],
    ['calls that are no array', 'calls_check', { calls: { n: 1 } }],
    ['calls of 262,145 bytes', 'calls_size', { calls: listOf(262_145) }],
    ['parts that are no array', 'parts_check', { parts: { kind: 'text' } }],
    ['parts of 262,145 bytes', 'parts_size', { parts: listOf(262_145) }],
    [
      'the text of an answer in the parts',
      'parts_text',
      {
        parts: [
          { kind: 'proposal', proposalId: newId() },
          { kind: 'text', text: 'Saved.' },
        ],
      },
    ],
    ['a permit that is no object', 'permit_check', { permit: ['asked'] }],
    ['a permit of 32,769 bytes', 'permit_size', { permit: objectOf(32_769) }],
    ...['a'.repeat(63), 'a'.repeat(65), 'A'.repeat(64), 'Save it?', `${HASH}\n`].flatMap(
      (hash): [string, string, JsonObject][] => [
        [
          `${JSON.stringify(hash)} as the hash of a sentence`,
          'yes_statement_hash_check',
          { yes_proposal_id: newId(), yes_statement_hash: hash },
        ],
        [
          `${JSON.stringify(hash)} as the digest of the access`,
          'access_digest_check',
          { access_digest: hash },
        ],
      ],
    ),
    ['a sentence without its proposal', 'yes_pair', { yes_statement_hash: HASH }],
    ['a proposal without its sentence', 'yes_pair', { yes_proposal_id: newId() }],
    ['grounds that are no object', 'grounds_check', { grounds: [newId()] }],
    ['grounds of 65,537 bytes', 'grounds_size', { grounds: groundsOf(65_537) }],
    ['201 ids of one type', 'grounds_max', { grounds: { [newId()]: ids(201) } }],
    [
      '201 ids of two types',
      'grounds_max',
      { grounds: { [newId()]: ids(200), [newId()]: ids(1) } },
    ],
    ['grounds that hide ids a level down', 'grounds_values', { grounds: { t: { a: ids(201) } } }],
    ['a word for the ids of a type', 'grounds_values', { grounds: { t: 'x' } }],
    ['one bad type among good ones', 'grounds_values', { grounds: { a: ids(1), b: null } }],
    ...COUNTS.map((c): [string, string, JsonObject] => [
      `${c} below 0`,
      'counts_check',
      { [c]: -1 },
    ]),
    ['a lease without an end', 'lease_check', { lease_id: newId() }],
    ['the end of a lease without a lease', 'lease_check', { lease_until: until }],
    [
      'an end two days and a second away',
      'expires_max',
      { created_at: '2026-03-01T00:00:00Z', expires_at: '2026-03-03T00:00:01Z' },
    ],
  ];
  it.each(bad)('refuse %s (%s)', async (_what, name, over) => {
    const tenant = newTenantId();
    await everywhere(tenant, (c) => put(c, TURNS, turn(tenant, over)), `assistant_turns_${name}`);
  });

  it('are all broken by a row above', async () => {
    const broken = [...new Set(bad.map(([, name]) => `assistant_turns_${name}`))].sort();
    for (const { id, target } of tenantDatabases()) {
      const rows = await withConn('migrator', target, (c) =>
        c.query<{ name: string }>(
          `select conname::text as name from pg_constraint
            where conrelid = 'tenant.assistant_turns'::regclass and contype = 'c'`,
        ),
      );
      expect(rows.map((r) => r.name).sort(), id).toEqual(broken);
    }
  });

  it('accept the factory row and every valid value at its limit', async () => {
    const tenant = newTenantId();
    const good: JsonObject[] = [
      {},
      ...['working', 'done', 'stopped', 'cancelled', 'failed'].map((state) => ({ state })),
      { code: 'declined' },
      { state: 'stopped', code: 'c'.repeat(64) },
      // The end of a cancelled turn empties its text later than the cancel.
      { state: 'cancelled', text: 'x'.repeat(8000) },
      { state: 'done', text: '' },
      { files: ids(5), typed: ranges(200), place: { a: newId(), b: newId(), c: newId() } },
      { typed: [], place: {}, permit: { state: 'asked' } },
      { typed: listOf(16_384), place: objectOf(1_024), permit: objectOf(32_768) },
      { calls: listOf(262_144), parts: listOf(262_144) },
      { parts: [{ kind: 'proposal', proposalId: newId() }] },
      { grounds: groundsOf(65_536), grounds_overflow: true },
      { grounds: { [newId()]: ids(150), [newId()]: ids(50) } },
      { grounds: { [newId()]: [] } },
      { yes_proposal_id: newId(), yes_statement_hash: HASH, access_digest: HASH },
      { created_at: '2026-03-01T00:00:00Z', expires_at: '2026-03-03T00:00:00Z' },
      { conversation_id: newId(), lease_id: newId(), lease_until: until },
      Object.fromEntries(COUNTS.map((c) => [c, 1])),
    ];
    const all = async (c: SqlRunner) => {
      const out: string[] = [];
      for (const over of good) out.push(await put(c, TURNS, turn(tenant, over)));
      return out;
    };
    await everywhere(
      tenant,
      all,
      good.map(() => 'stored'),
    );
  });

  it('give the defaults of the design', async () => {
    const tenant = newTenantId();
    const { created_at: _created, expires_at: _expires, ...given } = made(TURNS, tenant).row;
    const expires_at = new Date(Date.now() + 86_400_000).toISOString();
    const read = async (c: SqlRunner) => {
      await put(c, TURNS, { ...given, expires_at });
      const [found] = await c.query<{ row: string }>(
        `select (to_jsonb(t) - 'created_at' - 'updated_at' - 'expires_at'
                 || jsonb_build_object('now', created_at = now() and updated_at = now()))::text as row
           from tenant.assistant_turns t`,
      );
      return JSON.parse(String(found?.row)) as unknown;
    };
    await everywhere(tenant, read, {
      ...given,
      conversation_id: null,
      code: null,
      files: [],
      typed: null,
      place: null,
      calls: [],
      parts: [],
      permit: null,
      yes_proposal_id: null,
      yes_statement_hash: null,
      grounds: {},
      grounds_overflow: false,
      steps: 0,
      tool_calls: 0,
      saves: 0,
      tokens: 0,
      cost_micro_usd: 0,
      attempts: 0,
      cut_steps: 0,
      lease_id: null,
      lease_until: null,
      now: true,
    });
  });

  it('refuse a null in every required column', async () => {
    const tenant = newTenantId();
    const columns = [
      'id',
      'user_id',
      'state',
      'text',
      'files',
      'calls',
      'parts',
      'grounds',
      'grounds_overflow',
      ...COUNTS,
      'access_digest',
      'created_at',
      'updated_at',
      'expires_at',
    ];
    const all = async (c: SqlRunner) => {
      const out: Record<string, string> = {};
      for (const column of columns) {
        out[column] = await put(c, TURNS, turn(tenant, { [column]: null }));
      }
      return out;
    };
    await everywhere(tenant, all, Object.fromEntries(columns.map((c) => [c, NOT_NULL])));
  });
});

describe('the keys, the rights and the isolation of tenant.assistant_turns', () => {
  it('has its two indexes, no foreign key and room for rewrites in its pages', async () => {
    for (const { id, target } of tenantDatabases()) {
      const { indexes, fks, options } = await withConn('migrator', target, async (c) => ({
        indexes: await c.query<{ name: string; def: string }>(
          `select indexname::text as name, indexdef::text as def from pg_indexes
            where schemaname = 'tenant' and tablename = 'assistant_turns'`,
        ),
        fks: await c.query(
          `select conname::text from pg_constraint
            where contype = 'f' and 'tenant.assistant_turns'::regclass in (conrelid, confrelid)`,
        ),
        options: await c.query(
          `select array_to_string(reloptions, ',') as set from pg_class
            where oid = 'tenant.assistant_turns'::regclass`,
        ),
      }));
      const defs = Object.fromEntries(
        indexes.map((r) => [r.name, r.def.replace(/^.* USING /, '')]),
      );
      expect(defs, id).toEqual({
        assistant_turns_pkey: 'btree (tenant_id, id)',
        assistant_turns_user_idx: 'btree (tenant_id, user_id, created_at DESC)',
        assistant_turns_expires_idx: 'btree (tenant_id, expires_at)',
      });
      expect(fks, id).toEqual([]);
      expect(options, id).toEqual([{ set: 'fillfactor=80' }]);
    }
  });

  it('erp_client has the four verbs, erp_admin none, not even to read', async () => {
    const tenant = newTenantId();
    const { row } = made(TURNS, tenant);
    const n = (dml: string) => `with x as (${dml} returning 1) select count(*)::int as n from x`;
    const verbs = async (c: SqlRunner) => [
      await put(c, TURNS, row),
      await countOrCode(c, 'select count(*)::int as n from tenant.assistant_turns'),
      await countOrCode(c, n('update tenant.assistant_turns set steps = steps + 1')),
      await countOrCode(c, n('delete from tenant.assistant_turns')),
    ];
    await everywhere(tenant, verbs, ['stored', 1, 1, 1]);
    for (const { id, target } of tenantDatabases()) {
      expect(await inTenant('admin', target, tenant, verbs), id).toEqual([
        DENIED,
        DENIED,
        DENIED,
        DENIED,
      ]);
    }
  });

  it('another tenant sees and changes nothing; one id is one row per tenant', async () => {
    const [a, b, other] = [newTenantId(), newTenantId(), newTenantId()];
    const same = { id: newId() };
    try {
      for (const { id, target } of tenantDatabases()) {
        for (const tenant of [a, b]) {
          const stored = await inTenant(
            'client',
            target,
            tenant,
            (c) => put(c, TURNS, turn(tenant, same)),
            true,
          );
          expect(stored, id).toBe('stored');
        }
        const reach = async (c: SqlRunner) => ({
          seen: (await c.query('select tenant_id::text as tenant from tenant.assistant_turns')).map(
            (r) => r.tenant,
          ),
          changed: (
            await c.query(
              `update tenant.assistant_turns set text = '' returning tenant_id::text as tenant`,
            )
          ).map((r) => r.tenant),
          removed: (
            await c.query('delete from tenant.assistant_turns returning tenant_id::text as tenant')
          ).map((r) => r.tenant),
          forA: await put(c, TURNS, turn(a)),
        });
        expect(await inTenant('client', target, other, reach), id).toEqual({
          seen: [],
          changed: [],
          removed: [],
          forA: DENIED,
        });
        expect(await inTenant('client', target, b, reach), id).toEqual({
          seen: [b],
          changed: [b],
          removed: [b],
          forA: DENIED,
        });
        const again = await inTenant('client', target, a, (c) => put(c, TURNS, turn(a, same)));
        expect(again, id).toBe(UNIQUE);
      }
    } finally {
      for (const tenant of [a, b]) await purgeTenant(tenant);
    }
  });
});

describe('tenant.ai_proposals after 4611 to 4613', () => {
  /** Stores a conversation, then each row built on the factory's; what each insert answered. */
  const putAll = (tenant: string, overs: JsonObject[]) => async (c: SqlRunner) => {
    const { parents = [], row } = made(PROPOSALS, tenant);
    for (const p of parents) await put(c, p.table, p.row);
    const out: string[] = [];
    for (const over of overs) {
      out.push(await put(c, PROPOSALS, { ...row, id: newId(), command_id: newId(), ...over }));
    }
    return out;
  };
  const free = { conversation_id: null, message_seq: null };
  // The factory's row is a create: without its record it can be of another kind.
  const bare = { type_id: null, record_id: null, values: null };
  const action = { ...bare, kind: 'action', procedure: 'comments.add', input: {} };

  it('take the rows of before, with the new columns empty', async () => {
    const tenant = newTenantId();
    const states = ['proposed', 'confirmed', 'dismissed', 'failed', 'expired'];
    const workflow = { ...bare, kind: 'workflow' };
    const overs = [
      ...states.map((state) => ({ state })),
      { kind: 'update', expected_version: 1 },
      { ...workflow, workflow_id: newId() },
    ];
    const read = async (c: SqlRunner) => ({
      stored: await putAll(tenant, overs)(c),
      rows: await c.query(
        `select distinct procedure, input, turn_id, cardinality(depends_on) as depends,
                decided_by, turn_key
           from tenant.ai_proposals`,
      ),
    });
    await everywhere(tenant, read, {
      stored: overs.map(() => 'stored'),
      rows: [
        {
          procedure: null,
          input: null,
          turn_id: null,
          depends: 0,
          decided_by: null,
          turn_key: null,
        },
      ],
    });
  });

  it('take an action, the new states, and a turn in place of a conversation', async () => {
    const tenant = newTenantId();
    const overs: JsonObject[] = [
      action,
      { ...action, ...free, turn_id: newId() },
      { ...action, procedure: 'p'.repeat(200), input: objectOf(262_144) },
      { ...free, turn_id: newId(), depends_on: ids(20), turn_key: HASH },
      { turn_id: newId(), state: 'running' },
      { state: 'unknown' },
      ...['user', 'words', 'switch'].map((decided_by) => ({ decided_by })),
    ];
    await everywhere(
      tenant,
      putAll(tenant, overs),
      overs.map(() => 'stored'),
    );
  });

  const bad: [string, string, JsonObject][] = [
    ['an unknown kind', 'kind_check', { kind: 'delete' }],
    ['an unknown state', 'state_check', { state: 'waiting' }],
    ['an unknown decider', 'decided_by_check', { decided_by: 'model' }],
    ['a conversation without a message', 'message_check', { message_seq: null }],
    [
      'a message without a conversation',
      'message_check',
      { conversation_id: null, turn_id: newId() },
    ],
    ['neither a conversation nor a turn', 'origin_check', free],
    ['an action without a procedure', 'action_check', { ...action, procedure: null }],
    ['an action without an input', 'action_check', { ...action, input: null }],
    ['a create with a procedure', 'action_check', { procedure: 'comments.add' }],
    ['a create with an input', 'action_check', { input: {} }],
    ...Object.entries({
      type_id: newId(),
      record_id: newId(),
      expected_version: 1,
      values: {},
      workflow_id: newId(),
      workflow_record_id: newId(),
    }).map(([column, value]): [string, string, JsonObject] => [
      `an action with ${column}`,
      'action_only',
      { ...action, [column]: value },
    ]),
    ['a procedure of 201 characters', 'procedure_len', { ...action, procedure: 'p'.repeat(201) }],
    ['an input of 262,145 bytes', 'input_size', { ...action, input: objectOf(262_145) }],
    ['21 proposals to confirm before', 'depends_on_max', { depends_on: ids(21) }],
    ...['a'.repeat(63), 'A'.repeat(64), 'k'].map((turn_key): [string, string, JsonObject] => [
      `the key ${turn_key.slice(0, 2)} of ${turn_key.length} characters`,
      'turn_key_check',
      { turn_id: newId(), turn_key },
    ]),
    ['a key without a turn', 'turn_key_turn', { turn_key: HASH }],
  ];
  it.each(bad)('refuse %s (%s)', async (_what, name, over) => {
    const tenant = newTenantId();
    await everywhere(tenant, putAll(tenant, [over]), [`ai_proposals_${name}`]);
  });

  it('have every new check broken by a row above', async () => {
    const broken = [...new Set(bad.map(([, name]) => `ai_proposals_${name}`))].sort();
    for (const { id, target } of tenantDatabases()) {
      const rows = await withConn('migrator', target, (c) =>
        c.query<{ name: string }>(
          `select conname::text as name from pg_constraint
            where conrelid = 'tenant.ai_proposals'::regclass and contype = 'c'`,
        ),
      );
      expect(rows.map((r) => r.name).sort(), id).toEqual(broken);
    }
  });

  it('hold a key once in a turn, and any number of rows without one', async () => {
    const tenant = newTenantId();
    const [one, two] = [newId(), newId()];
    const overs = [
      { turn_id: one, turn_key: HASH },
      { turn_id: one, turn_key: HASH },
      { turn_id: one, turn_key: 'b'.repeat(64) },
      { turn_id: two, turn_key: HASH },
      { turn_id: one, turn_key: null, state: 'failed' },
      { turn_id: one, turn_key: null, state: 'failed' },
      // Null turns are distinct in the unique index: the check refuses such a key, once and twice.
      { turn_key: HASH },
      { turn_key: HASH },
    ];
    const alone = 'ai_proposals_turn_key_turn';
    const want = ['stored', UNIQUE, 'stored', 'stored', 'stored', 'stored', alone, alone];
    await everywhere(tenant, putAll(tenant, overs), want);
  });

  it('read no row under the exclusive lock of 4611: 4613 alone validates its checks', () => {
    // Only the slow upgrade test would notice such a scan on a table with rows.
    const statements = (file: string) =>
      readFileSync(new URL(`../migrations/tenant/${file}`, import.meta.url), 'utf8')
        .replace(/--.*$/gm, '')
        .replace(/\s+/g, ' ');
    const named = (sql: string, what: RegExp) => [...sql.matchAll(what)].map((m) => m[1]).sort();
    const adding = statements('4611_ai_proposals_actions.sql');
    const validating = statements('4613_ai_proposals_validate.sql');
    const added = named(adding, /\badd constraint (\w+)/gi);
    expect(added).toHaveLength(12);
    expect(adding).not.toMatch(/\bvalidate\b/i);
    // Each statement part from one `add constraint` to the next ends `not valid`.
    for (const part of adding.split(/\badd constraint /i).slice(1)) {
      expect(part.trim()).toMatch(/\) not valid[,;]/i);
    }
    expect(named(validating, /\bvalidate constraint (\w+)/gi)).toEqual(added);
    expect(validating).not.toMatch(/\b(add|drop|alter column)\b/i);
  });

  it('have every check validated and the unique index valid', async () => {
    for (const { id, target } of tenantDatabases()) {
      const seen = await withConn('migrator', target, async (c) => ({
        open: await c.query(
          `select conname::text from pg_constraint
            where conrelid in ('tenant.ai_proposals'::regclass, 'tenant.assistant_turns'::regclass)
              and not convalidated`,
        ),
        index: await c.query(
          `select i.indisvalid as valid, i.indisunique as "unique",
                  pg_get_expr(i.indpred, i.indrelid) as "where"
             from pg_index i where i.indexrelid = 'tenant.ai_proposals_turn_key'::regclass`,
        ),
      }));
      expect(seen, id).toEqual({
        open: [],
        index: [{ valid: true, unique: true, where: '(turn_id IS NOT NULL)' }],
      });
    }
  });
});
