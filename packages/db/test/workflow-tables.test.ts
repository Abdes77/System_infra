// The tables of the workflow engine (docs/design/part-08.md §3.2, migrations 0820 to 0825, and
// 4190 and 4191, which let an event start a run): each
// check refuses a bad value, each unique index refuses its duplicate in one tenant and allows the
// same values in two, and row-level security keeps one tenant's rows of every table from another.
// Every transaction runs as erp_client and is rolled back.
import { describe, expect, it } from 'vitest';
import type { JsonObject, SqlRunner } from '../src/contract.ts';
import { newId } from '../src/id.ts';
import { newTenantId, tenantDatabases } from '../src/testing.ts';
import { insertSql, inTenant } from './contract/support.ts';
import { tenantRows } from './tenant-rows.ts';

const CHECK = '23514'; // check_violation
const UNIQUE = '23505'; // unique_violation
const SET = `select set_config('app.tenant_id', $1, true)`;

const TABLES = [
  'workflow_definitions',
  'workflow_runs',
  'workflow_step_runs',
  'workflow_approvals',
  'workflow_approval_assignees',
  'workflow_schedules',
  'workflow_hooks',
  'workflow_hook_receipts',
  'workflow_usage',
] as const;
type Table = (typeof TABLES)[number];

/** Inserts one row in a savepoint; answers 'accepted' or the SQLSTATE it failed with. */
async function tryInsert(c: SqlRunner, table: string, row: JsonObject): Promise<string> {
  const { text, params } = insertSql(table, row);
  await c.query('savepoint attempt');
  try {
    await c.query(text, params);
    await c.query('release savepoint attempt');
    return 'accepted';
  } catch (e) {
    await c.query('rollback to savepoint attempt');
    return String((e as { code?: unknown }).code ?? e);
  }
}

/** Like `tryInsert`, but a refusal answers its SQLSTATE and the name of the refusing constraint. */
async function refusedBy(c: SqlRunner, table: string, row: JsonObject): Promise<string> {
  const { text, params } = insertSql(table, row);
  await c.query('savepoint attempt');
  try {
    await c.query(text, params);
    await c.query('release savepoint attempt');
    return 'accepted';
  } catch (e) {
    await c.query('rollback to savepoint attempt');
    // postgres.js names the constraint `constraint_name`.
    const { code, constraint_name } = e as {
      code?: unknown;
      constraint_name?: unknown;
    };
    return `${String(code ?? e)} ${String(constraint_name)}`;
  }
}

const rowOf = (table: Table, tenantId: string, change: JsonObject = {}): JsonObject => {
  const factory = tenantRows[table];
  if (!factory) throw new Error(`no row factory for ${table}`);
  return { ...factory(tenantId).row, ...change };
};

// jsonb prints `{"v": "…"}`: nine bytes around the value.
const json = (bytes: number): JsonObject => ({ v: 'x'.repeat(bytes - 9) });

// Each case names the check that must refuse it, so a check missing from the SQL fails its case
// even when another check happens to refuse the same value.
const refusals: [Table, string, JsonObject, string][] = [
  [
    'workflow_definitions',
    'a body of 262145 bytes',
    { body: json(262145) },
    'workflow_definitions_body_size',
  ],
  [
    'workflow_runs',
    'an unknown trigger_kind',
    { trigger_kind: 'email' },
    'workflow_runs_trigger_kind_check',
  ],
  [
    'workflow_runs',
    'a trigger_key of 201 characters',
    { trigger_key: 'k'.repeat(201) },
    'workflow_runs_trigger_key_length',
  ],
  ['workflow_runs', 'an unknown event', { event: 'moved' }, 'workflow_runs_event_check'],
  [
    'workflow_runs',
    'an unknown principal_kind',
    { principal_kind: 'group' },
    // An unknown kind fails the principal check too; the catalog test below proves both exist.
    'workflow_runs_principal_kind_check|workflow_runs_principal_check',
  ],
  [
    'workflow_runs',
    "a 'user' principal without principal_user_id",
    { principal_user_id: null, principal_role_id: newId() },
    'workflow_runs_principal_check',
  ],
  [
    'workflow_runs',
    "a 'role' principal without principal_role_id",
    { principal_kind: 'role', principal_user_id: newId() },
    'workflow_runs_principal_check',
  ],
  [
    'workflow_runs',
    'both principal ids set',
    { principal_role_id: newId() },
    'workflow_runs_principal_check',
  ],
  ['workflow_runs', 'depth 0', { depth: 0 }, 'workflow_runs_depth_check'],
  ['workflow_runs', 'depth 6', { depth: 6 }, 'workflow_runs_depth_check'],
  ['workflow_runs', 'an unknown status', { status: 'queued' }, 'workflow_runs_status_check'],
  ['workflow_runs', 'vars of 32769 bytes', { vars: json(32769) }, 'workflow_runs_vars_size'],
  ['workflow_runs', 'an input of 65537 bytes', { input: json(65537) }, 'workflow_runs_input_size'],
  ['workflow_runs', 'steps_done 201', { steps_done: 201 }, 'workflow_runs_steps_done_check'],
  [
    'workflow_step_runs',
    'an unknown status',
    { status: 'paused' },
    'workflow_step_runs_status_check',
  ],
  [
    'workflow_step_runs',
    'an unknown email_state',
    { email_state: 'bounced' },
    'workflow_step_runs_email_state_check',
  ],
  [
    'workflow_step_runs',
    'an output of 16385 bytes',
    { output: json(16385) },
    'workflow_step_runs_output_size',
  ],
  [
    'workflow_step_runs',
    'an error_detail of 501 characters',
    { error_detail: 'e'.repeat(501) },
    'workflow_step_runs_error_detail_length',
  ],
  // T08E merge-check L1 (0825): a step run's reservation of usage is never negative.
  [
    'workflow_step_runs',
    'a usage_reserved of -1',
    { usage_reserved: -1 },
    'workflow_step_runs_usage_reserved_check',
  ],
  [
    'workflow_approvals',
    'a title that is an array',
    { title: ['Approve'] },
    'workflow_approvals_title_object',
  ],
  [
    'workflow_approvals',
    'a title that is a string',
    { title: 'Approve' },
    'workflow_approvals_title_object',
  ],
  ['workflow_approvals', 'an unknown mode', { mode: 'majority' }, 'workflow_approvals_mode_check'],
  [
    'workflow_approvals',
    'an unknown state',
    { state: 'expired' },
    'workflow_approvals_state_check',
  ],
  [
    'workflow_approval_assignees',
    'an unknown added_by',
    { added_by: 'user' },
    'workflow_approval_assignees_added_by_check',
  ],
  [
    'workflow_approval_assignees',
    'an unknown decision',
    { decision: 'abstain' },
    'workflow_approval_assignees_decision_check',
  ],
  [
    'workflow_approval_assignees',
    'a comment of 1001 characters',
    { comment: 'c'.repeat(1001) },
    'workflow_approval_assignees_comment_length',
  ],
];

describe('checks of the workflow tables', () => {
  it('takes a good row of every table with its defaults', async () => {
    const tenant = newTenantId();
    for (const { id, target } of tenantDatabases()) {
      const out = await inTenant('client', target, tenant, async (c) => {
        const codes: string[] = [];
        for (const table of TABLES) codes.push(await tryInsert(c, table, rowOf(table, tenant)));
        const [run] = await c.query(
          `select depth, vars, steps_done, input from tenant.workflow_runs where tenant_id = $1::uuid`,
          [tenant],
        );
        const [step] = await c.query(
          `select email_state, output from tenant.workflow_step_runs where tenant_id = $1::uuid`,
          [tenant],
        );
        const [approval] = await c.query(
          `select state, created_at is not null as has_created from tenant.workflow_approvals
            where tenant_id = $1::uuid`,
          [tenant],
        );
        const [usage] = await c.query(
          `select runs, steps, calls, emails, skipped_limit, skipped_chain
             from tenant.workflow_usage where tenant_id = $1::uuid`,
          [tenant],
        );
        return { codes, run, step, approval, usage };
      });
      expect(out, id).toEqual({
        codes: TABLES.map(() => 'accepted'),
        run: { depth: 1, vars: {}, steps_done: 0, input: null },
        step: { email_state: 'none', output: {} },
        approval: { state: 'open', has_created: true },
        usage: {
          runs: 0,
          steps: 0,
          calls: 0,
          emails: 0,
          skipped_limit: 0,
          skipped_chain: 0,
        },
      });
    }
  });

  it('takes the largest values design 3.2 allows', async () => {
    const tenant = newTenantId();
    for (const { id, target } of tenantDatabases()) {
      const rows: [Table, JsonObject][] = [
        ['workflow_definitions', { body: json(262144) }],
        [
          'workflow_runs',
          {
            trigger_kind: 'record',
            trigger_key: 'k'.repeat(200),
            event: 'deleted',
            principal_kind: 'role',
            principal_user_id: null,
            principal_role_id: newId(),
            depth: 5,
            status: 'cancelled',
            vars: json(32768),
            input: json(65536),
            steps_done: 200,
          },
        ],
        [
          'workflow_step_runs',
          {
            status: 'cancelled',
            email_state: 'sent',
            output: json(16384),
            error_detail: 'é'.repeat(500),
          },
        ],
        ['workflow_approvals', { mode: 'all', state: 'cancelled' }],
        [
          'workflow_approval_assignees',
          {
            added_by: 'escalation',
            decision: 'reject',
            comment: 'é'.repeat(1000),
          },
        ],
      ];
      const codes = await inTenant('client', target, tenant, async (c) => {
        const out: string[] = [];
        for (const [table, change] of rows)
          out.push(await tryInsert(c, table, rowOf(table, tenant, change)));
        return out;
      });
      expect(codes, id).toEqual(rows.map(() => 'accepted'));
    }
  });

  it.each(refusals)('%s refuses %s', async (table, _what, change, constraint) => {
    const tenant = newTenantId();
    for (const { id, target } of tenantDatabases()) {
      const refusal = await inTenant('client', target, tenant, (c) =>
        refusedBy(c, table, rowOf(table, tenant, change)),
      );
      expect(
        constraint.split('|').map((name) => `${CHECK} ${name}`),
        id,
      ).toContain(refusal);
    }
  });
});

// Q41.2007: the event's topic is in the workflow's body and its id in the trigger key, so `event`,
// the column of the record events, stays null.
describe('the kinds of trigger of a run', () => {
  const KINDS = ['record', 'schedule', 'button', 'webhook', 'event'];

  it('takes a run started by an event, with the largest input and no record event', async () => {
    const tenant = newTenantId();
    for (const { id, target } of tenantDatabases()) {
      const out = await inTenant('client', target, tenant, async (c) => {
        const code = await tryInsert(
          c,
          'workflow_runs',
          rowOf('workflow_runs', tenant, { trigger_kind: 'event', input: json(65536) }),
        );
        const rows = await c.query(
          `select trigger_kind, event, octet_length(input::text) as input_bytes
             from tenant.workflow_runs where tenant_id = $1::uuid`,
          [tenant],
        );
        return { code, rows };
      });
      expect(out, id).toEqual({
        code: 'accepted',
        rows: [{ trigger_kind: 'event', event: null, input_bytes: 65536 }],
      });
    }
  });

  it('takes the five kinds and refuses every other word by the check of the kind', async () => {
    const tenant = newTenantId();
    const refused = ['Event', 'events', 'created', ''];
    for (const { id, target } of tenantDatabases()) {
      const got = await inTenant('client', target, tenant, async (c) => {
        const out: Record<string, string> = {};
        for (const kind of [...KINDS, ...refused])
          out[kind] = await refusedBy(
            c,
            'workflow_runs',
            rowOf('workflow_runs', tenant, { trigger_kind: kind }),
          );
        return out;
      });
      expect(got, id).toEqual({
        ...Object.fromEntries(KINDS.map((k) => [k, 'accepted'])),
        ...Object.fromEntries(refused.map((k) => [k, `${CHECK} workflow_runs_trigger_kind_check`])),
      });
    }
  });

  it('is one validated check in the catalog, with exactly the five kinds', async () => {
    for (const { id, target } of tenantDatabases()) {
      const rows = await inTenant('client', target, null, (c) =>
        c.query<{ valid: boolean; def: string }>(
          `select convalidated as valid, pg_get_constraintdef(oid) as def
             from pg_constraint
            where conrelid = 'tenant.workflow_runs'::regclass
              and conname = 'workflow_runs_trigger_kind_check'`,
        ),
      );
      expect(
        rows.map((r) => r.valid),
        id,
      ).toEqual([true]);
      const values = [...String(rows[0]?.def).matchAll(/'([^']*)'::text/g)].map((m) => m[1]);
      expect(values.sort(), id).toEqual([...KINDS].sort());
    }
  });
});

describe('catalog of the workflow tables', () => {
  it('has every check constraint of design 3.2, and no other', async () => {
    const expected = [
      ...new Set(refusals.flatMap(([, , , constraint]) => constraint.split('|'))),
    ].sort();
    for (const { id, target } of tenantDatabases()) {
      const names = await inTenant('client', target, null, async (c) => {
        const rows = await c.query<{ name: string }>(
          `select con.conname as name
             from pg_constraint con
             join pg_class rel on rel.oid = con.conrelid
             join pg_namespace ns on ns.oid = rel.relnamespace
            where ns.nspname = 'tenant' and con.contype = 'c' and rel.relname = any($1::text[])
            order by 1`,
          [[...TABLES]],
        );
        return rows.map((r) => r.name);
      });
      expect(names, id).toEqual(expected);
    }
  });
});

describe('unique indexes of the workflow tables', () => {
  const same = {
    workflow_id: newId(),
    trigger_key: 'record:1',
    run_id: newId(),
    seq: 3,
    command_id: newId(),
    hook_id: newId(),
    digest: 'a'.repeat(64),
  };
  const cases: [string, Table, (n: number) => JsonObject][] = [
    [
      'workflow_runs_trigger_idx (tenant_id, workflow_id, trigger_key)',
      'workflow_runs',
      () => ({ workflow_id: same.workflow_id, trigger_key: same.trigger_key }),
    ],
    [
      'workflow_step_runs (tenant_id, run_id, seq)',
      'workflow_step_runs',
      () => ({ run_id: same.run_id, seq: same.seq }),
    ],
    [
      'workflow_step_runs_command_idx (tenant_id, command_id)',
      'workflow_step_runs',
      (n) => ({ command_id: same.command_id, seq: n }),
    ],
    [
      'the receipt key (tenant_id, hook_id, digest)',
      'workflow_hook_receipts',
      () => ({ hook_id: same.hook_id, digest: same.digest }),
    ],
  ];

  it.each(cases)(
    '%s refuses its duplicate and allows it in two tenants',
    async (_what, table, values) => {
      const a = newTenantId();
      const b = newTenantId();
      for (const { id, target } of tenantDatabases()) {
        const codes = await inTenant('client', target, a, async (c) => {
          const first = await tryInsert(c, table, rowOf(table, a, values(1)));
          const again = await tryInsert(c, table, rowOf(table, a, values(2)));
          await c.query(SET, [b]);
          const other = await tryInsert(c, table, rowOf(table, b, values(1)));
          return [first, again, other];
        });
        expect(codes, id).toEqual(['accepted', UNIQUE, 'accepted']);
      }
    },
  );
});

describe('row-level security of the workflow tables', () => {
  it("does not read B's rows of any table with A's tenant set", async () => {
    const a = newTenantId();
    const b = newTenantId();
    for (const { id, target } of tenantDatabases()) {
      const seen = await inTenant('client', target, b, async (c) => {
        const inserted: string[] = [];
        for (const table of TABLES) inserted.push(await tryInsert(c, table, rowOf(table, b)));
        const count = async (): Promise<number[]> => {
          const out: number[] = [];
          for (const table of TABLES) {
            const [r] = await c.query<{ n: number }>(
              `select count(*)::int as n from tenant.${table} where tenant_id = $1::uuid`,
              [b],
            );
            out.push(Number(r?.n));
          }
          return out;
        };
        const asB = await count();
        await c.query(SET, [a]);
        const asA = await count();
        return { inserted, asB, asA };
      });
      expect(seen, id).toEqual({
        inserted: TABLES.map(() => 'accepted'),
        asB: TABLES.map(() => 1),
        asA: TABLES.map(() => 0),
      });
    }
  });
});
