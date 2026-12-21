// KL2: the time of a record save with the log flag `v2` against `legacy` (docs/design/part-11.md
// section 9; track T11A), run by `pnpm kpi:logs` on the database `pnpm rehearse:logs` left
// (`erp_rehearsal`, whose audit log has just been switched under load). On that one database it
// makes a tenant with an in-memory `json` record type and RECORDS records, then times record
// saves (`update` through the record store as the client role, one audit row and one outbox row
// each) under each flag: WARMUP saves per flag first, untimed, then RUNS timed saves per flag in
// blocks of BLOCK (1: save by save) that alternate (`blockOrder` of tools/kpi/logs.mjs: legacy,
// v2, then v2, legacy, ...), so a drift or a stall of the machine weighs on both alike. Before each
// block the flag of the database is set as the migrator and this process's flag cache is emptied,
// so the block's first save reads the flag in its transaction, as a server does every 30 seconds. Afterwards the audit rows of the timed and
// warm-up saves are counted in each table: a save that did not land in its flag's table refuses
// the reading. The flag is set back to what it was and the tenant is purged, also after a failure.
// Prints one line `KL2_RESULT {json}`; exit 0 when measured, 1 with the reason when not.
// It reaches the rehearsal database only: every database URL of the process environment is
// dropped and those of the rehearsal set (`rehearsalEnv` of tools/rehearse/upgrade.mjs).
import { performance } from 'node:perf_hooks';
import { newId } from '../../packages/db/src/id.ts';
import { getTenantDb } from '../../packages/db/src/index.ts';
import { type LogFlag, resetLogFlagCache } from '../../packages/db/src/logs.ts';
import { tenantPool } from '../../packages/db/src/tenant-db.ts';
import { createTestTenant, purgeTenant } from '../../packages/db/src/testing.ts';
import type { RecordTypeDef, SchemaView } from '../../packages/records/src/contract.ts';
import { createRecordStore } from '../../packages/records/src/index.ts';
import { systemPolicy } from '../../packages/records/src/system.ts';
import { literal, psql } from '../db/lib.mjs';
import { isMain } from '../kpi/lib.mjs';
import { BLOCK, blockOrder, RECORDS, RUNS, WARMUP } from '../kpi/logs.mjs';
import { DATABASE, rehearsalEnv } from '../rehearse/upgrade.mjs';
import { readingOf } from './writes.ts';

const FLAGS: readonly LogFlag[] = ['legacy', 'v2'];

const typeId = newId();
const nameField = newId();
const amountField = newId();
const type: RecordTypeDef = {
  id: typeId,
  key: 'kl2_saves',
  storage: 'json',
  labelFieldId: nameField,
  fields: [
    { id: nameField, key: 'name', type: 'text' },
    { id: amountField, key: 'amount', type: 'number' },
  ],
};
const view: SchemaView = { types: [type] };

/**
 * Sets the flag of the rehearsal database as the migrator (the flag is written by the owner, as
 * `1150_logs_switch` does) and empties this process's flag cache, so the next save reads it.
 */
async function setFlag(flag: LogFlag): Promise<void> {
  await tenantPool('main', 'migrator').unsafe(
    `update lifecycle.settings set value = $1, updated_at = now() where key = 'logs'`,
    [flag],
  );
  resetLogFlagCache();
}

/** Replaces the process environment with the rehearsal database's, before any connection. */
function useRehearsalDatabase(): void {
  const exists = psql(
    `select count(*) from pg_database where datname = ${literal(DATABASE)}`,
  ).trim();
  if (exists !== '1') throw new Error(`database ${DATABASE} is missing: run pnpm rehearse:logs`);
  const next = rehearsalEnv(process.env);
  for (const name of Object.keys(process.env)) if (!(name in next)) delete process.env[name];
  Object.assign(process.env, next);
}

export async function main(): Promise<void> {
  useRehearsalDatabase();
  const before = psql(`select value from lifecycle.settings where key = 'logs'`, {
    db: DATABASE,
  }).trim();
  if (before !== 'legacy' && before !== 'v2') throw new Error(`the logs flag is "${before}"`);
  const tenant = await createTestTenant();
  try {
    const db = getTenantDb(tenant.tenantId, 'client');
    const actor = { userId: newId(), staffId: null, requestId: 'kpi-logs' };
    const store = createRecordStore({ db, schema: view, policy: systemPolicy(), actor });
    const records: { id: string; version: number }[] = [];
    for (let i = 0; i < RECORDS; i++) {
      const row = await store.create(typeId, { values: { [nameField]: `record ${i}` } });
      records.push({ id: row.id, version: row.version });
    }
    let n = 0;
    const save = async (): Promise<number> => {
      const r = records[n % records.length] as { id: string; version: number };
      n++;
      const start = performance.now();
      const row = await store.update(typeId, r.id, {
        expectedVersion: r.version,
        values: { [nameField]: `saved ${n}`, [amountField]: n },
      });
      const ms = performance.now() - start;
      r.version = row.version;
      return ms;
    };
    for (const flag of FLAGS) {
      await setFlag(flag);
      for (let i = 0; i < WARMUP; i++) await save();
    }
    const times: Record<LogFlag, number[]> = { legacy: [], v2: [] };
    for (const flag of blockOrder() as LogFlag[]) {
      await setFlag(flag);
      for (let i = 0; i < BLOCK && times[flag].length < RUNS; i++) times[flag].push(await save());
    }
    const rows = JSON.parse(
      psql(
        `select json_build_object(
          'legacy', (select count(*) from tenant.audit_log
                      where tenant_id = ${literal(tenant.tenantId)}::uuid and action = 'record.update'),
          'v2', (select count(*) from tenant.audit_log_v2
                  where tenant_id = ${literal(tenant.tenantId)}::uuid and action = 'record.update'))`,
        { db: DATABASE },
      ),
    ) as Record<LogFlag, number>;
    for (const flag of FLAGS) {
      if (rows[flag] !== WARMUP + RUNS) {
        throw new Error(
          `${rows[flag]} save(s) landed in the ${flag} audit table, not ${WARMUP + RUNS}`,
        );
      }
    }
    const tail = (ms: number[]) =>
      [...ms]
        .sort((a, b) => b - a)
        .slice(0, 12)
        .map((v) => Math.round(v * 10) / 10);
    const result = {
      legacy: { ...readingOf(times.legacy), runs: times.legacy.length, tail: tail(times.legacy) },
      v2: { ...readingOf(times.v2), runs: times.v2.length, tail: tail(times.v2) },
      warmup: WARMUP,
      block: BLOCK,
      records: RECORDS,
      rows,
    };
    console.log(`KL2_RESULT ${JSON.stringify(result)}`);
  } finally {
    await setFlag(before as LogFlag);
    await purgeTenant(tenant.tenantId);
  }
}

if (isMain(import.meta.url)) {
  try {
    await main();
    process.exit(0);
  } catch (e) {
    console.error(`kl2: not measured: ${(e as Error).message}`);
    process.exit(1);
  }
}
