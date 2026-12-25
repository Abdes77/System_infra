// The upgrade of `tenant.ai_proposals` over rows that exist (TAS1S01b): a scratch database at 4610
// holds proposals of the three old kinds in the five old states; 4611 to 4613 keep every row and
// end with every check validated. 4613 reads the rows without stopping anybody: while its
// transaction is open another connection reads, inserts and updates a proposal.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import type postgres from 'postgres';
import { beforeAll, describe, expect, it } from 'vitest';
import type { JsonObject } from '../src/contract.ts';
import { newId } from '../src/id.ts';
import { defaultMigrationsDir } from '../src/migrate.ts';
import { insertSql } from './contract/support.ts';
import { SCRATCH_TIMEOUT_MS, type ScratchDb, scratchDatabases } from './dated/scratch.ts';
import { tenantRows } from './tenant-rows.ts';

const VALIDATE = '4613_ai_proposals_validate.sql';
const KINDS = ['create', 'update', 'workflow'];
const STATES = ['proposed', 'confirmed', 'dismissed', 'failed', 'expired'];
/** What 4611 adds, with what a row of before gets. */
const ADDED = {
  procedure: null,
  input: null,
  turn_id: null,
  depends_on: [],
  decided_by: null,
  turn_key: null,
};

const dbs = scratchDatabases('erp_tas1_upgrade_');
const tenant = newId();
let db: ScratchDb;
let conversation: JsonObject;

/** The factory's proposal in the one conversation of this file, with `over` set on it. */
function proposal(over: JsonObject = {}): JsonObject {
  const made = tenantRows.ai_proposals?.(tenant);
  if (!made) throw new Error('no row factory for ai_proposals');
  return { ...made.row, conversation_id: conversation.id ?? null, ...over };
}

/** A proposal of `kind` as main writes it (`insertProposals`, packages/server/src/ai). */
function ofKind(kind: string, state: string): JsonObject {
  if (kind === 'create') return proposal({ state });
  if (kind === 'update') return proposal({ kind, state, expected_version: 3 });
  const none = { type_id: null, record_id: null, values: null };
  return proposal({ ...none, kind, state, workflow_id: newId(), workflow_record_id: newId() });
}

async function insert(tx: postgres.TransactionSql, table: string, row: JsonObject) {
  // The driver writes the one parameter, a jsonb, as JSON itself.
  await tx.unsafe(insertSql(table, row).text, [row as postgres.SerializableParameter]);
}

/** One transaction as erp_client with the tenant set, which waits at most a second for a lock. */
const asClient = <T>(sql: postgres.Sql, fn: (tx: postgres.TransactionSql) => Promise<T>) =>
  sql.begin(async (tx) => {
    await tx.unsafe(`set local lock_timeout = '1s'`);
    await tx.unsafe(`select set_config('app.tenant_id', $1, true)`, [tenant]);
    return fn(tx);
  });

/** Every proposal as text by its id, the columns of 4611 left out. */
const rows = (): string =>
  db.psql(`select id || ' ' || (to_jsonb(p) - '{${Object.keys(ADDED).join(',')}}'::text[])::text
             from tenant.ai_proposals p order by id`);
/** The checks of the table that no validation has covered yet. */
const open = (): string[] =>
  db
    .psql(`select conname from pg_constraint
            where conrelid = 'tenant.ai_proposals'::regclass and not convalidated order by 1`)
    .split('\n')
    .filter(Boolean);

let before = '';

beforeAll(async () => {
  db = dbs.create();
  await db.migrate({ before: '4611' });
  const parent = tenantRows.ai_proposals?.(tenant).parents?.[0];
  if (!parent) throw new Error('the row factory has no conversation');
  conversation = parent.row;
  await asClient(db.connect('client'), async (tx) => {
    await insert(tx, parent.table, parent.row);
    for (const kind of KINDS) {
      for (const state of STATES) await insert(tx, 'ai_proposals', ofKind(kind, state));
    }
  });
  before = rows();
  await db.migrate({ before: VALIDATE });
}, SCRATCH_TIMEOUT_MS);

describe('the upgrade of tenant.ai_proposals over rows that exist', () => {
  it('4611 and 4612 keep every row and leave the reading of the rows to 4613', () => {
    expect(before.split('\n')).toHaveLength(KINDS.length * STATES.length);
    expect(rows()).toBe(before);
    const added = db.psql(`select distinct jsonb_build_object(
        'procedure', procedure, 'input', input, 'turn_id', turn_id, 'depends_on', depends_on,
        'decided_by', decided_by, 'turn_key', turn_key)::text from tenant.ai_proposals`);
    expect(JSON.parse(added)).toEqual(ADDED);
    // All checks of the table are those of 4611, and 4613 names each of them.
    const named = [
      ...readFileSync(join(defaultMigrationsDir, 'tenant', VALIDATE), 'utf8').matchAll(
        /^ {2}validate constraint (\w+)/gm,
      ),
    ].map((m) => String(m[1]));
    expect(open()).toHaveLength(12);
    expect(open()).toEqual(named.sort());
  });

  it('while 4613 is open others read, insert and update a proposal without waiting', async () => {
    const migrator = db.connect('migrator');
    const client = db.connect('client');
    const row = ofKind('create', 'proposed');
    const stop = new Error('rolled back');
    const run = migrator.begin(async (tx) => {
      await tx.unsafe(readFileSync(join(defaultMigrationsDir, 'tenant', VALIDATE), 'utf8'));
      const locks = await tx.unsafe(
        `select distinct mode from pg_locks
          where pid = pg_backend_pid() and granted and relation = 'tenant.ai_proposals'::regclass`,
      );
      expect(locks.map((l) => l.mode)).toContain('ShareUpdateExclusiveLock');
      const heavy = await tx.unsafe(
        `select relation::regclass::text as relation from pg_locks
          where pid = pg_backend_pid() and mode = 'AccessExclusiveLock'`,
      );
      expect([...heavy]).toEqual([]);
      const seen = await asClient(client, async (other) => {
        const [found] = await other.unsafe('select count(*)::int as n from tenant.ai_proposals');
        await insert(other, 'ai_proposals', row);
        const changed = await other.unsafe(
          `update tenant.ai_proposals set state = 'dismissed', decided_at = now()
            where tenant_id = $1::uuid and state = 'proposed' returning id`,
          [tenant],
        );
        await other.unsafe('select 1 from tenant.ai_proposals for update');
        return { read: found?.n, changed: changed.length };
      });
      expect(seen).toEqual({ read: 15, changed: KINDS.length + 1 });
      throw stop;
    });
    await expect(run).rejects.toBe(stop);
    // 4613 was undone, the work of the other connection was not.
    expect(open()).toHaveLength(12);
    expect(rows().split('\n')).toHaveLength(16);
  });

  it(
    '4613 validates every check and keeps every row; a second run has nothing to do',
    async () => {
      const kept = rows();
      const { applied } = await db.migrate();
      expect(applied.map((f) => f.name)).toContain(VALIDATE);
      expect(open()).toEqual([]);
      expect(rows()).toBe(kept);
      expect((await db.migrate()).applied).toEqual([]);
    },
    SCRATCH_TIMEOUT_MS,
  );
});
