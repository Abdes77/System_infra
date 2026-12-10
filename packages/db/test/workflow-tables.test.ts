// The tables of the workflow engine (docs/design/part-08.md §3.2, migrations 0820 to 0824): each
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

const rowOf = (table: Table, tenantId: string, change: JsonObject = {}): JsonObject => {
  const factory = tenantRows[table];
  if (!factory) throw new Error(`no row factory for ${table}`);
  return { ...factory(tenantId).row, ...change };
};

// jsonb prints `{"v": "…"}`: nine bytes around the value.
const json = (bytes: number): JsonObject => ({ v: 'x'.repeat(bytes - 9) });

const refusals: [Table, string, JsonObject][] = [
  ['workflow_definitions', 'a body of 262145 bytes', { body: json(262145) }],
  ['workflow_runs', 'an unknown trigger_kind', { trigger_kind: 'email' }],
  ['workflow_runs', 'a trigger_key of 201 characters', { trigger_key: 'k'.repeat(201) }],
  ['workflow_runs', 'an unknown event', { event: 'moved' }],
  ['workflow_runs', 'an unknown principal_kind', { principal_kind: 'group' }],
  [
    'workflow_runs',
    "a 'user' principal without principal_user_id",
    { principal_user_id: null, principal_role_id: newId() },
  ],
  [
    'workflow_runs',
    "a 'role' principal without principal_role_id",
    { principal_kind: 'role', principal_user_id: newId() },
  ],
  ['workflow_runs', 'both principal ids set', { principal_role_id: newId() }],
  ['workflow_runs', 'depth 0', { depth: 0 }],
  ['workflow_runs', 'depth 6', { depth: 6 }],
  ['workflow_runs', 'an unknown status', { status: 'queued' }],
  ['workflow_runs', 'vars of 32769 bytes', { vars: json(32769) }],
  ['workflow_runs', 'an input of 65537 bytes', { input: json(65537) }],
  ['workflow_runs', 'steps_done 201', { steps_done: 201 }],
  ['workflow_step_runs', 'an unknown status', { status: 'paused' }],
  ['workflow_step_runs', 'an unknown email_state', { email_state: 'bounced' }],
  ['workflow_step_runs', 'an output of 16385 bytes', { output: json(16385) }],
  ['workflow_step_runs', 'an error_detail of 501 characters', { error_detail: 'e'.repeat(501) }],
  ['workflow_approvals', 'a title that is an array', { title: ['Approve'] }],
  ['workflow_approvals', 'a title that is a string', { title: 'Approve' }],
  ['workflow_approvals', 'an unknown mode', { mode: 'majority' }],
  ['workflow_approvals', 'an unknown state', { state: 'expired' }],
  ['workflow_approval_assignees', 'an unknown added_by', { added_by: 'user' }],
  ['workflow_approval_assignees', 'an unknown decision', { decision: 'abstain' }],
  ['workflow_approval_assignees', 'a comment of 1001 characters', { comment: 'c'.repeat(1001) }],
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
        usage: { runs: 0, steps: 0, calls: 0, emails: 0, skipped_limit: 0, skipped_chain: 0 },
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
          { added_by: 'escalation', decision: 'reject', comment: 'é'.repeat(1000) },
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

  it.each(refusals)('%s refuses %s', async (table, _what, change) => {
    const tenant = newTenantId();
    for (const { id, target } of tenantDatabases()) {
      const code = await inTenant('client', target, tenant, (c) =>
        tryInsert(c, table, rowOf(table, tenant, change)),
      );
      expect(code, id).toBe(CHECK);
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
