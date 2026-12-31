// KTM7 (TS10BS26): what the hourly look of `recordTypeMoves.watch` costs a workspace that has nothing to
// move, on a platform with 5,000 workspaces in the mirror `platform.record_type_moves`. The platform call
// counts the rows of the tenant's database in the mirror, so its cost grows with them. Run with
// `ERP_SLOW_TESTS=1`; the reading goes into docs/KPI_LOG.md.
import type { TenantDb } from '@erp/db';
import { newId } from '@erp/db/id';
import { closeConnections, withConn } from '@erp/db/testing';
import { afterAll, beforeAll, expect, it } from 'vitest';
import { movedEnv, type ScratchTenantDatabase } from '../../../db/test/generated/support.ts';
import { watchRecordTypeMoves } from '../../src/jobs/record-type-moves-watch.ts';
import {
  countedDb,
  jsonType,
  movesDatabase,
  movesTenant,
  setCount,
  watchContext,
  writtenOf,
} from './record-type-moves-support.ts';

const WORKSPACES = 5_000;
const RUNS = 400;
const TARGET_MS = 50;

let scratch: ScratchTenantDatabase;
let db: TenantDb;
beforeAll(async () => {
  scratch = await movesDatabase('erp_t10a_idle_');
  const types = Array.from({ length: 20 }, (_, i) => jsonType(`x_type${i}`, [['x_name', 'text']]));
  db = await movesTenant(scratch, types);
  for (const type of types) await setCount(db, type, 20_000);
  // On the same database as the workspace that is measured, so that the call counts them all; two types
  // each. `drop()` deletes them with the database.
  const ids = Array.from({ length: WORKSPACES }, () => newId());
  await withConn(
    'migrator',
    'platform',
    async (c) => {
      await c.query(
        `insert into platform.tenants (id, name, subdomain, status, region, database_id, plan_key)
         select t.id, 'Idle ' || t.n, 'i' || right(replace(t.id::text, '-', ''), 20), 'active',
                d.region, d.id, 'testing'
           from unnest($1::uuid[]) with ordinality as t(id, n)
           join platform.databases d on d.id = $2`,
        [ids, scratch.id],
      );
      await c.query(
        `insert into platform.record_type_moves (tenant_id, type_id, state)
         select t.id, gen_random_uuid(), s.state
           from unnest($1::uuid[]) as t(id) cross join (values ('moved'), ('flagged')) s(state)`,
        [ids],
      );
      await c.query('analyze platform.record_type_moves');
    },
    movedEnv(),
  );
}, 180_000);
afterAll(async () => {
  await scratch?.drop();
  await closeConnections();
}, 60_000);

it('an idle run stays under 50 ms at the 95th percentile with 5,000 workspaces in the mirror', async () => {
  const before = await writtenOf(db);
  const counted = countedDb(db);
  for (let i = 0; i < 20; i++) await watchRecordTypeMoves(watchContext(db));
  const times: number[] = [];
  for (let i = 0; i < RUNS; i++) {
    const started = performance.now();
    await watchRecordTypeMoves(watchContext(counted.db));
    times.push(performance.now() - started);
  }
  times.sort((a, b) => a - b);
  const at = (share: number) => times[Math.ceil(share * RUNS) - 1] as number;
  console.log(
    `KTM7: idle run p50 ${at(0.5).toFixed(1)} ms, p95 ${at(0.95).toFixed(1)} ms, ` +
      `longest ${at(1).toFixed(1)} ms; ${RUNS} runs, ${WORKSPACES} workspaces`,
  );
  expect(counted.seen).toEqual({ reads: RUNS, statements: RUNS });
  expect(await writtenOf(db)).toEqual(before);
  expect(at(0.95)).toBeLessThan(TARGET_MS);
}, 120_000);
