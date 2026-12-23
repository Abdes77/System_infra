// The three advertising tables of TADSS03b (migration 4112, docs/design/part-41.md section 7,
// Q41.1111 and Q41.1114): `ads_plans`, `ads_plan_versions` and the journal `ads_changes`, written
// as the app roles inside a tenant context. Every check of the catalog refuses its wrong value;
// what belongs to a state is accepted in exactly the states named for it; one change key is one row,
// also when fifty write it at once; a version cannot be updated; only `erp_client` may delete;
// tenant B sees and changes nothing of tenant A.
import { describe, expect, it } from 'vitest';
import type { DbRole, JsonObject, SqlRunner } from '../src/contract.ts';
import { newId } from '../src/id.ts';
import { newTenantId, purgeTenant, tenantDatabases, withConn } from '../src/testing.ts';
import { countOrCode, DENIED, insertSql, inTenant, tbl } from './contract/support.ts';
import { tenantRows } from './tenant-rows.ts';

const TABLES = ['ads_changes', 'ads_plan_versions', 'ads_plans'] as const;
type Table = (typeof TABLES)[number];
const ROLES: DbRole[] = ['client', 'admin'];
const AT = '2030-01-01T00:00:00Z';
const STATES = [
  'proposed',
  'waiting',
  'ready',
  'sending',
  'unknown',
  'applied',
  'failed',
  'refused',
  'cancelled',
];

/** The factory's valid row of `table` for `tenant`, with `over` set on it. */
const rowOf = (table: Table, tenant: string, over: JsonObject = {}): JsonObject => {
  const make = tenantRows[table];
  if (make === undefined) throw new Error(`no row factory for ${table}`);
  return { ...make(tenant).row, ...over };
};

/** What a change in `state` must have, with `over` set on it. */
const inState = (state: string, over: JsonObject = {}): JsonObject => ({
  state,
  ...(state === 'waiting' ? { wait_reason: 'parent' } : {}),
  ...(['sending', 'unknown', 'applied'].includes(state) ? { sent_at: AT, first_sent_at: AT } : {}),
  ...over,
});

/** 'accepted', or the name of the constraint or index that refused the row (else the SQLSTATE). */
const answerOf = (e: unknown): string => {
  // postgres.js names the constraint of a refused row in `constraint_name`.
  const { constraint_name, code } = e as { constraint_name?: string; code?: string };
  return constraint_name ?? String(code);
};
async function put(c: SqlRunner, table: Table, row: JsonObject): Promise<string> {
  const { text, params } = insertSql(table, row);
  await c.query('savepoint attempt');
  try {
    await c.query(text, params);
    await c.query('release savepoint attempt');
    return 'accepted';
  } catch (e) {
    await c.query('rollback to savepoint attempt');
    return answerOf(e);
  }
}

const KIB_64 = 65_536;
const KIB_256 = 262_144;
// `{"text": "..."}` is 12 bytes and `["..."]` 4 bytes besides the text.
const big = (bytes: number): JsonObject => ({ text: 'x'.repeat(bytes - 12) });
const bigList = (bytes: number): string[] => ['x'.repeat(bytes - 4)];
const need = (over: JsonObject = {}): JsonObject => ({
  need: 'sign_in',
  need_who: 'tenant',
  need_since: AT,
  ...over,
});
const step = { key: 'cap', at: AT };

// [table, constraint, what is wrong, the wrong values]
const BAD: [Table, string, string, JsonObject][] = [
  ['ads_plans', 'ads_plans_status_check', 'an unknown status', { status: 'paused' }],
  ['ads_plans', 'ads_plans_current_version_min', 'version 0', { current_version: 0 }],
  [
    'ads_plans',
    'ads_plans_running_version_range',
    'a version not saved yet',
    { status: 'running', current_version: 2, running_version: 3 },
  ],
  [
    'ads_plans',
    'ads_plans_running_version_range',
    'version 0',
    { status: 'running', running_version: 0 },
  ],
  [
    'ads_plans',
    'ads_plans_running_version_status',
    'a draft that runs',
    { status: 'draft', running_version: 1 },
  ],
  [
    'ads_plans',
    'ads_plans_running_version_status',
    'a running plan without a version',
    { status: 'running' },
  ],

  ['ads_plan_versions', 'ads_plan_versions_version_min', 'version 0', { version: 0 }],
  ['ads_plan_versions', 'ads_plan_versions_plan_size', 'over 256 KiB', { plan: big(KIB_256 + 1) }],
  ['ads_plan_versions', 'ads_plan_versions_hash_check', '63 characters', { hash: 'a'.repeat(63) }],
  ['ads_plan_versions', 'ads_plan_versions_source_check', 'a tenant', { source: 'tenant' }],
  ['ads_plan_versions', 'ads_plan_versions_problems_check', 'an object', { problems: {} }],
  [
    'ads_plan_versions',
    'ads_plan_versions_problems_check',
    'over 64 KiB',
    { problems: bigList(KIB_64 + 1) },
  ],
  [
    'ads_plan_versions',
    'ads_plan_versions_facts_size',
    'over 256 KiB',
    { facts: big(KIB_256 + 1) },
  ],

  ...['a'.repeat(63), 'a'.repeat(65), 'A'.repeat(64), 'g'.repeat(64), `${'a'.repeat(64)}\n`].map(
    (change_key): [Table, string, string, JsonObject] => [
      'ads_changes',
      'ads_changes_change_key_check',
      `the key ${JSON.stringify(change_key)}`,
      { change_key },
    ],
  ),
  ...['action', 'basis', 'reason', 'guard', 'before', 'error', 'noted'].map(
    (column): [Table, string, string, JsonObject] => [
      'ads_changes',
      `ads_changes_${column}_size`,
      `${column} over 64 KiB`,
      { [column]: big(KIB_64 + 1) },
    ],
  ),
  ['ads_changes', 'ads_changes_state_check', 'an unknown state', { state: 'done' }],
  ...['wait_reason', 'cancel_reason', 'need'].flatMap((column) =>
    ['', 'Parent', '1parent', 'a sentence', 'parent\n', 'r'.repeat(41)].map(
      (word): [Table, string, string, JsonObject] => [
        'ads_changes',
        `ads_changes_${column}_pattern`,
        `${column} ${JSON.stringify(word)}`,
        column === 'cancel_reason'
          ? inState('cancelled', { cancel_reason: word })
          : inState('waiting', column === 'need' ? need({ need: word }) : { wait_reason: word }),
      ],
    ),
  ),
  ['ads_changes', 'ads_changes_wait_reason_state', 'waiting without one', { state: 'waiting' }],
  ['ads_changes', 'ads_changes_attempt_min', 'attempt -1', { attempt: -1 }],
  ['ads_changes', 'ads_changes_unapplied_min', 'unapplied -1', { unapplied: -1 }],
  ['ads_changes', 'ads_changes_missing_reads_min', 'missing_reads -1', { missing_reads: -1 }],
  ...['sending', 'unknown', 'applied'].map((state): [Table, string, string, JsonObject] => [
    'ads_changes',
    'ads_changes_sent_at_state',
    `${state} without a time`,
    { state, first_sent_at: AT },
  ]),
  [
    'ads_changes',
    'ads_changes_first_sent_at_check',
    'sent, but never a first time',
    { state: 'sending', sent_at: AT },
  ],
  ['ads_changes', 'ads_changes_steps_check', 'an object', { steps: {} }],
  ['ads_changes', 'ads_changes_steps_check', 'over 64 KiB', { steps: bigList(KIB_64 + 1) }],
  ...(
    [
      ['another member', { ...step, id: '1' }],
      ['no key', { at: AT }],
      ['no time', { key: 'cap' }],
      ['another member instead of the time', { key: 'cap', since: AT }],
      ['nothing in it', {}],
      ['a key that is no text', { ...step, key: 1 }],
      ['a time that is null', { ...step, at: null }],
      ['301 characters', { key: 'k'.repeat(301 - AT.length), at: AT }],
      ['a list', ['key', 'at']],
      ['a text', '"key"'],
    ] as const
  ).map(([what, open_step]): [Table, string, string, JsonObject] => [
    'ads_changes',
    'ads_changes_open_step_check',
    `open_step with ${what}`,
    inState('sending', { open_step } as JsonObject),
  ]),
  [
    'ads_changes',
    'ads_changes_external_id_length',
    'an empty id',
    inState('applied', { external_id: '' }),
  ],
  [
    'ads_changes',
    'ads_changes_external_id_length',
    '201 characters',
    inState('applied', { external_id: 'e'.repeat(201) }),
  ],
  [
    'ads_changes',
    'ads_changes_error_message_length',
    '1,001 characters',
    { error_message: 'm'.repeat(1_001) },
  ],
  ...(['need', 'need_who', 'need_since'] as const).map(
    (column): [Table, string, string, JsonObject] => [
      'ads_changes',
      'ads_changes_need_together',
      `a need without ${column}`,
      inState('waiting', need({ [column]: null })),
    ],
  ),
  [
    'ads_changes',
    'ads_changes_need_who_check',
    'an unknown person',
    inState('waiting', need({ need_who: 'owner' })),
  ],
  [
    'ads_changes',
    'ads_changes_holds_account_state',
    'a hold without a need',
    inState('waiting', { holds_account: true }),
  ],
  ['ads_changes', 'ads_changes_approved_together', 'who alone', { approved_by: newId() }],
  ['ads_changes', 'ads_changes_approved_together', 'when alone', { approved_at: AT }],
];

// What a row may hold only in some states: [constraint, the values, the states].
const ONLY_IN: [string, JsonObject, string[]][] = [
  ['ads_changes_wait_reason_state', { wait_reason: 'funds' }, ['waiting']],
  ['ads_changes_cancel_reason_state', { cancel_reason: 'overtaken' }, ['cancelled']],
  ['ads_changes_external_id_state', { external_id: 'e-1' }, ['applied']],
  ['ads_changes_partial_state', { partial: true }, ['ready', 'waiting', 'sending', 'unknown']],
  ['ads_changes_open_step_state', { open_step: step }, ['sending', 'unknown']],
  ['ads_changes_need_state', need(), ['waiting', 'failed']],
];

describe('the checks of the plans and the journal', () => {
  it.each(BAD)('%s: %s refuses %s', async (table, constraint, _what, over) => {
    const tenant = newTenantId();
    for (const { id, target } of tenantDatabases()) {
      const got = await inTenant('client', target, tenant, (c) =>
        put(c, table, rowOf(table, tenant, over)),
      );
      expect(got, id).toBe(constraint);
    }
  });

  it.each(ONLY_IN)('%s: %j stands in its states and in no other', async (name, over, states) => {
    const tenant = newTenantId();
    for (const { id, target } of tenantDatabases()) {
      const got = await inTenant('client', target, tenant, async (c) => {
        const out: Record<string, string> = {};
        for (const state of STATES) {
          out[state] = await put(
            c,
            'ads_changes',
            rowOf('ads_changes', tenant, inState(state, over)),
          );
        }
        return out;
      });
      expect(got, id).toEqual(
        Object.fromEntries(STATES.map((s) => [s, states.includes(s) ? 'accepted' : name])),
      );
    }
  });

  it('a need may hold the account in waiting and in no other state', async () => {
    const tenant = newTenantId();
    for (const { id, target } of tenantDatabases()) {
      const got = await inTenant('client', target, tenant, async (c) => {
        const out: string[] = [];
        for (const state of ['waiting', 'failed']) {
          const over = inState(state, need({ holds_account: true }));
          out.push(await put(c, 'ads_changes', rowOf('ads_changes', tenant, over)));
        }
        return out;
      });
      expect(got, id).toEqual(['accepted', 'ads_changes_holds_account_state']);
    }
  });

  it('a move that leaves the columns of the old state behind is refused, too', async () => {
    const tenant = newTenantId();
    const from = inState('sending', { open_step: step, partial: true });
    for (const { id, target } of tenantDatabases()) {
      const got = await inTenant('client', target, tenant, async (c) => {
        expect(await put(c, 'ads_changes', rowOf('ads_changes', tenant, from))).toBe('accepted');
        const out: string[] = [];
        for (const set of [
          `state = 'ready'`,
          `state = 'refused', open_step = null`,
          `sent_at = null`,
          `state = 'waiting', open_step = null`,
        ]) {
          await c.query('savepoint move');
          out.push(
            await c.query(`update ${tbl('ads_changes')} set ${set}`).then(() => 'moved', answerOf),
          );
          await c.query('rollback to savepoint move');
        }
        const back = `update ${tbl('ads_changes')} set state = 'ready', open_step = null`;
        out.push(await c.query(back).then(() => 'moved', answerOf));
        return out;
      });
      expect(got, id).toEqual([
        'ads_changes_open_step_state',
        'ads_changes_partial_state',
        'ads_changes_sent_at_state',
        'ads_changes_wait_reason_state',
        'moved',
      ]);
    }
  });

  it('no check of the catalog is without a case above', async () => {
    const tested = [
      ...new Set([...BAD.map(([, name]) => name), ...ONLY_IN.map(([name]) => name)]),
    ].sort();
    for (const { id, target } of tenantDatabases()) {
      const rows = await withConn('migrator', target, (c) =>
        c.query<{ name: string }>(
          `select o.conname::text as name from pg_constraint o
            where o.contype = 'c' and o.conrelid = any($1::text[]::regclass[])`,
          [TABLES.map((t) => `tenant.${t}`)],
        ),
      );
      expect(rows.map((r) => r.name).sort(), id).toEqual(tested);
    }
  });

  it('accept every listed value and every value at its limit', async () => {
    const tenant = newTenantId();
    const plans: JsonObject[] = [
      { status: 'draft', current_version: 7 },
      { status: 'running', current_version: 7, running_version: 7 },
      { status: 'running', current_version: 7, running_version: 1 },
      { status: 'ended' },
      { status: 'ended', running_version: 1 },
    ];
    const versions: JsonObject[] = [
      ...['ai', 'staff'].map((source) => ({ source })),
      { version: 2, by: newId() },
      { plan: big(KIB_256), facts: big(KIB_256), problems: bigList(KIB_64) },
    ];
    const WORD = 'r'.repeat(40);
    const changes: JsonObject[] = [
      ...STATES.map((state) => inState(state)),
      // A pause is tried without an end: far more often than a smallint can count.
      { attempt: 2_147_483_647, unapplied: 2_147_483_647 },
      ...['ready', 'waiting', 'failed'].map((s) => inState(s, { sent_at: AT, first_sent_at: AT })),
      inState('ready', { first_sent_at: AT }),
      inState('waiting', { wait_reason: WORD, ...need({ need: WORD, need_who: 'staff' }) }),
      inState('cancelled', { cancel_reason: WORD }),
      inState('applied', { external_id: 'e'.repeat(200) }),
      inState('sending', { open_step: { key: 'k'.repeat(300 - AT.length), at: AT } }),
      { approved_by: newId(), approved_at: AT, decided_by_staff: newId(), error_message: '' },
      {
        action: big(KIB_64),
        basis: big(KIB_64),
        reason: big(KIB_64),
        guard: big(KIB_64),
        before: big(KIB_64),
        error: big(KIB_64),
        noted: big(KIB_64),
        steps: bigList(KIB_64),
        error_message: 'm'.repeat(1_000),
      },
    ];
    const all = [
      ...plans.map((over) => ['ads_plans', over] as const),
      ...versions.map((over) => ['ads_plan_versions', over] as const),
      ...changes.map((over) => ['ads_changes', over] as const),
    ];
    for (const { id, target } of tenantDatabases()) {
      const got = await inTenant('client', target, tenant, async (c) => {
        const out: string[] = [];
        for (const [table, over] of all) out.push(await put(c, table, rowOf(table, tenant, over)));
        return out;
      });
      expect(got, id).toEqual(all.map(() => 'accepted'));
    }
  });

  it('give the defaults, and none for what the writer must say', async () => {
    const tenant = newTenantId();
    // Forgotten, a raise would look harmless and a plan with errors clean.
    const REQUIRED: [Table, string][] = [
      ['ads_changes', 'raising'],
      ['ads_changes', 'state'],
      ['ads_changes', 'change_key'],
      ['ads_changes', 'account_id'],
      ['ads_plan_versions', 'problems'],
      ['ads_plan_versions', 'facts'],
      ['ads_plans', 'current_version'],
    ];
    for (const { id, target } of tenantDatabases()) {
      const rows = await inTenant('client', target, tenant, async (c) => {
        for (const [table, column] of REQUIRED) {
          const { [column]: _left, ...row } = rowOf(table, tenant);
          expect(await put(c, table, row), `${id}: ${table}.${column}`).toBe('23502');
        }
        const out: Record<string, JsonObject> = {};
        for (const t of TABLES) {
          const given = rowOf(t, tenant);
          expect(await put(c, t, given), `${id}: ${t}`).toBe('accepted');
          const [row] = await c.query<{ row: JsonObject }>(
            `select to_jsonb(t) - $1::text[] as row from ${tbl(t)} t
              where created_at is not null and updated_at is not null`,
            [[...Object.keys(given), 'created_at', 'updated_at']],
          );
          // Only what the database filled in; every other column is null.
          out[t] = Object.fromEntries(
            Object.entries(row?.row ?? {}).filter(([, value]) => value !== null),
          );
        }
        return out;
      });
      expect(rows, id).toEqual({
        ads_changes: {
          attempt: 0,
          unapplied: 0,
          missing_reads: 0,
          steps: [],
          partial: false,
          holds_account: false,
        },
        ads_plan_versions: {},
        ads_plans: { status: 'draft' },
      });
    }
  });
});

describe('the keys and indexes of the plans and the journal', () => {
  it('fifty inserts of one change key at once leave one row', async () => {
    const tenant = newTenantId();
    const { change_key } = rowOf('ads_changes', tenant);
    try {
      for (const { id, target } of tenantDatabases()) {
        // Ten connections, each open before the first insert, with five inserts of their own.
        let open = 0;
        let start = () => {};
        const ready = new Promise<void>((resolve) => {
          start = resolve;
        });
        const got = await Promise.all(
          Array.from({ length: 10 }, () =>
            withConn('client', target, async (c) => {
              await c.query(`select set_config('app.tenant_id', $1, false)`, [tenant]);
              open += 1;
              if (open === 10) start();
              await ready;
              const out: string[] = [];
              for (let i = 0; i < 5; i += 1) {
                const row = rowOf('ads_changes', tenant, { change_key: change_key ?? null });
                const { text, params } = insertSql('ads_changes', row);
                out.push(await c.query(text, params).then(() => 'accepted', answerOf));
              }
              return out;
            }),
          ),
        );
        expect(got.flat().sort(), id).toEqual([
          'accepted',
          ...Array.from({ length: 49 }, () => 'ads_changes_change_key_key'),
        ]);
        const left = await inTenant('client', target, tenant, (c) =>
          countOrCode(c, `select count(*)::int as n from ${tbl('ads_changes')}`),
        );
        expect(left, id).toBe(1);
      }
    } finally {
      await purgeTenant(tenant);
    }
  });

  it('a key is taken in every state, also by an update, and only in its own tenant', async () => {
    const [a, b] = [newTenantId(), newTenantId()];
    for (const { id, target } of tenantDatabases()) {
      const got = await inTenant('client', target, a, async (c) => {
        const out: string[] = [];
        for (const state of STATES) {
          const row = rowOf('ads_changes', a, inState(state));
          await put(c, 'ads_changes', row);
          const again = rowOf('ads_changes', a, { change_key: row.change_key ?? null });
          out.push(await put(c, 'ads_changes', again));
        }
        await c.query('savepoint one');
        out.push(
          await c
            .query(`update ${tbl('ads_changes')} set change_key = $1`, ['a'.repeat(64)])
            .then(() => 'moved', answerOf),
        );
        await c.query('rollback to savepoint one');
        await put(c, 'ads_changes', rowOf('ads_changes', a, { change_key: 'b'.repeat(64) }));
        await c.query(`select set_config('app.tenant_id', $1, true)`, [b]);
        out.push(
          await put(c, 'ads_changes', rowOf('ads_changes', b, { change_key: 'b'.repeat(64) })),
        );
        return out;
      });
      expect(got, id).toEqual([
        ...[...STATES, 'the update'].map(() => 'ads_changes_change_key_key'),
        'accepted',
      ]);
    }
  });

  it('each table has its key, which starts with the tenant, and no foreign key', async () => {
    for (const { id, target } of tenantDatabases()) {
      const rows = await withConn('migrator', target, (c) =>
        c.query(
          `select c.relname::text as name,
                  (select pg_get_constraintdef(o.oid) from pg_constraint o
                    where o.conrelid = c.oid and o.contype = 'p') as key,
                  (select count(*)::int from pg_constraint o
                    where o.contype = 'f' and (o.conrelid = c.oid or o.confrelid = c.oid)) as fks
             from pg_class c where c.oid = any($1::text[]::regclass[]) order by c.relname`,
          [TABLES.map((t) => `tenant.${t}`)],
        ),
      );
      expect(rows, id).toEqual([
        { name: 'ads_changes', key: 'PRIMARY KEY (tenant_id, id)', fks: 0 },
        { name: 'ads_plan_versions', key: 'PRIMARY KEY (tenant_id, plan_id, version)', fks: 0 },
        { name: 'ads_plans', key: 'PRIMARY KEY (tenant_id, id)', fks: 0 },
      ]);
    }
  });

  it('the journal has the indexes the runner reads by', async () => {
    for (const { id, target } of tenantDatabases()) {
      const rows = await withConn('migrator', target, (c) =>
        c.query<{ name: string; def: string }>(
          `select indexname::text as name, substring(indexdef from 'USING btree (.*)$') as def
             from pg_indexes where schemaname = 'tenant' and tablename = 'ads_changes'`,
        ),
      );
      expect(Object.fromEntries(rows.map((r) => [r.name, r.def])), id).toEqual({
        ads_changes_pkey: '(tenant_id, id)',
        ads_changes_change_key_key: '(tenant_id, change_key)',
        ads_changes_due_idx: '(tenant_id, state, next_at)',
        ads_changes_account_idx: '(tenant_id, account_id, created_at DESC)',
        ads_changes_in_flight_idx: `(tenant_id, account_id) WHERE (state = ANY (ARRAY['sending'::text, 'unknown'::text]))`,
        ads_changes_holds_idx: '(tenant_id, account_id) WHERE holds_account',
      });
    }
  });
});

describe('isolation and privileges of the plans and the journal', () => {
  // The rights of both roles, as the brief of TADSS03b names them.
  const HELD: Record<string, Record<Table, string>> = {
    client: {
      ads_changes: 'DELETE,INSERT,SELECT,UPDATE',
      ads_plan_versions: 'DELETE,INSERT,SELECT',
      ads_plans: 'DELETE,INSERT,SELECT,UPDATE',
    },
    admin: {
      ads_changes: 'INSERT,SELECT,UPDATE',
      ads_plan_versions: 'INSERT,SELECT',
      ads_plans: 'INSERT,SELECT,UPDATE',
    },
  };
  /** `n` when the role holds the verb on the table, else the refusal. */
  const ifHeld = (role: DbRole, t: Table, verb: string, n: number): number | string =>
    HELD[role]?.[t].split(',').includes(verb) ? n : DENIED;
  const counted = (dml: string) =>
    `with x as (${dml} returning 1) select count(*)::int as n from x`;

  it.each(ROLES)('erp_%s holds exactly the rights named for it, and no other', async (role) => {
    for (const { id, target } of tenantDatabases()) {
      const held = await withConn('migrator', target, (c) =>
        c.query<{ name: string; held: string }>(
          `select t as name, string_agg(v, ',' order by v) as held
             from unnest($1::text[]) t,
                  unnest(array['SELECT', 'INSERT', 'UPDATE', 'DELETE', 'TRUNCATE', 'REFERENCES',
                               'TRIGGER']) v
            where has_table_privilege($2, 'tenant.' || t, v) group by t order by t`,
          [[...TABLES], `erp_${role}`],
        ),
      );
      expect(Object.fromEntries(held.map((r) => [r.name, r.held])), id).toEqual(HELD[role]);
      // No right on a single column either, which would let one part of a version change.
      const columns = await withConn('migrator', target, (c) =>
        c.query(
          `select a.attname from pg_attribute a
            where a.attrelid = any($1::text[]::regclass[]) and a.attacl is not null`,
          [TABLES.map((t) => `tenant.${t}`)],
        ),
      );
      expect(columns, id).toEqual([]);
    }
  });

  it.each(ROLES)('erp_%s: a row of its own, updated and deleted', async (role) => {
    const tenant = newTenantId();
    for (const { id, target } of tenantDatabases()) {
      const got = await inTenant(role, target, tenant, async (c) => {
        const out: Record<string, (number | string)[]> = {};
        for (const t of TABLES) {
          const row = rowOf(t, tenant);
          expect(await put(c, t, row), `${id}: ${t}`).toBe('accepted');
          const { text, params } = insertSql(t, row);
          out[t] = [
            await countOrCode(c, counted(`update ${tbl(t)} set updated_at = now()`)),
            await countOrCode(
              c,
              counted(
                `${text} on conflict on constraint ${t}_pkey do update set updated_at = now()`,
              ),
              params,
            ),
            await countOrCode(c, counted(`delete from ${tbl(t)}`)),
            await countOrCode(c, `truncate ${tbl(t)}`),
          ];
        }
        return out;
      });
      expect(got, id).toEqual(
        Object.fromEntries(
          TABLES.map((t) => [
            t,
            [
              ifHeld(role, t, 'UPDATE', 1),
              ifHeld(role, t, 'UPDATE', 1),
              ifHeld(role, t, 'DELETE', 1),
              DENIED,
            ],
          ]),
        ),
      );
    }
  });

  it.each(ROLES)('erp_%s: tenant B sees and changes nothing of tenant A', async (role) => {
    const [a, b] = [newTenantId(), newTenantId()];
    for (const { id, target } of tenantDatabases()) {
      const got = await inTenant(role, target, a, async (c) => {
        for (const t of TABLES) {
          expect(await put(c, t, rowOf(t, a)), `${id}: ${t}`).toBe('accepted');
        }
        const as = (tenant: string) =>
          c.query(`select set_config('app.tenant_id', $1, true)`, [tenant]);
        const each = async (text: (t: Table) => string, params: readonly unknown[] = []) => {
          const out: (number | string)[] = [];
          for (const t of TABLES) out.push(await countOrCode(c, text(t), params));
          return out;
        };
        const reach = async () => ({
          read: await each((t) => `select count(*)::int as n from ${tbl(t)}`),
          update: await each((t) => counted(`update ${tbl(t)} set updated_at = updated_at`)),
        });
        const del = () => each((t) => counted(`delete from ${tbl(t)}`));
        await as(b);
        const foreign = { ...(await reach()), delete: await del() };
        const planted: string[] = [];
        for (const t of TABLES) planted.push(await put(c, t, rowOf(t, a)));
        await as('');
        const none = { ...(await reach()), delete: await del() };
        await as(a);
        const own = await reach();
        const moved = await each((t) => counted(`update ${tbl(t)} set tenant_id = $1::uuid`), [b]);
        return { foreign, planted, none, own, moved };
      });
      const reached = (n: number) => ({
        read: TABLES.map(() => n),
        update: TABLES.map((t) => ifHeld(role, t, 'UPDATE', n)),
      });
      const nothing = { ...reached(0), delete: TABLES.map((t) => ifHeld(role, t, 'DELETE', 0)) };
      expect(got, id).toEqual({
        foreign: nothing,
        planted: TABLES.map(() => DENIED),
        none: nothing,
        own: reached(1),
        moved: TABLES.map(() => DENIED),
      });
    }
  });

  it('row security is on and forced, with the one policy of protect', async () => {
    for (const { id, target } of tenantDatabases()) {
      const rows = await withConn('migrator', target, (c) =>
        c.query(
          `select c.relrowsecurity as "on", c.relforcerowsecurity as forced,
                  (select string_agg(p.polname::text, ',') from pg_policy p
                    where p.polrelid = c.oid) as policies
             from pg_class c where c.oid = any($1::text[]::regclass[])`,
          [TABLES.map((t) => `tenant.${t}`)],
        ),
      );
      expect(rows, id).toEqual(
        TABLES.map(() => ({ on: true, forced: true, policies: 'tenant_isolation' })),
      );
    }
  });
});
