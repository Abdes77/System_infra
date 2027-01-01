// The comparison of `pnpm kpi:move` (tools/kpi/move-run.ts) on target `multi`: rows that are the same
// are equal, and one that is missing, more, or not the same is found, on a tenant that moved and on one
// that stays; what was written since the switch is left out, and only that. Without this a reading of
// "0 differing rows" would show nothing. Each case has tenants of its own.
import { describe, expect, it } from 'vitest';
import { newId } from '../../../packages/db/src/id.ts';
import { createMultiTenant, multiEnv } from '../../../packages/db/test/multi.ts';
import { psql } from '../../db/lib.mjs';
import { DATABASES, totalOf } from '../move.mjs';
import { compareSides, compareStaying, snapshotOf } from '../move-run.ts';

const SWITCH = new Date(Date.now() - 60_000);
const silent = () => {};
type Side = 'main' | 'b';

const command = (tenantId: string, number: number) =>
  `tenant.command_log where tenant_id = '${tenantId}' and object_id = '${number}'`;
const LONG_AGO = `timestamptz '2026-01-01T00:00:00Z'`;
/** Old commands with the numbers `from` to `to`, the same on every side. */
const addCommands = (side: Side, tenantId: string, from: number, to: number) =>
  psql(
    `insert into tenant.command_log (tenant_id, command_id, action, object_kind, object_id, created_at)
     select '${tenantId}', md5('${tenantId}' || i)::uuid, 'test', 'test', i::text, ${LONG_AGO}
       from generate_series(${from}, ${to}) i`,
    { db: DATABASES[side] },
  );
const addVersion = (
  side: Side,
  tenantId: string,
  recordId: string,
  version: number,
  at = 'now()',
) =>
  psql(
    `insert into tenant.record_versions (tenant_id, type_id, record_id, version, action, at)
     values ('${tenantId}', '${tenantId}', '${recordId}', ${version}, 'update',
             ${at})`,
    { db: DATABASES[side] },
  );

async function movedTenant() {
  const env = await multiEnv();
  const { tenantId } = await createMultiTenant(env, 'main');
  for (const side of ['main', 'b'] as const) addCommands(side, tenantId, 1, 50);
  const compare = async (ids: string[] = []) => {
    const cut = { since: SWITCH, ids };
    const where = { tenantId, sourceId: 'main', targetId: 'b', cut };
    return compareSides(where, silent, env);
  };
  return { tenantId, compare };
}

describe('source and target', () => {
  it('are equal, and one row that is not the same, missing or more is found', async () => {
    const { tenantId, compare } = await movedTenant();
    expect(totalOf(await compare())).toEqual({ tables: 1, rows: 50, leftOut: 0, differing: 0 });

    const on = (text: string) => psql(text, { db: DATABASES.b });
    on(`update tenant.command_log set action = 'other'
         where tenant_id = '${tenantId}' and object_id = '7'`);
    expect(totalOf(await compare())).toMatchObject({ rows: 50, differing: 1 });
    on(`delete from ${command(tenantId, 7)}`);
    expect(totalOf(await compare())).toMatchObject({ differing: 1 });
    addCommands('b', tenantId, 7, 7);
    expect(totalOf(await compare())).toMatchObject({ differing: 0 });
    addCommands('b', tenantId, 51, 51);
    expect(totalOf(await compare())).toMatchObject({ rows: 50, differing: 1 });
  });

  it('leaves out what the target got since the switch, by time and by the ledger', async () => {
    const { tenantId, compare } = await movedTenant();
    psql(
      `insert into tenant.command_log (tenant_id, command_id, action, object_kind, object_id)
       values ('${tenantId}', '${newId()}', 'test', 'test', 'new')`,
      { db: DATABASES.b },
    );
    expect(totalOf(await compare())).toEqual({ tables: 1, rows: 50, leftOut: 1, differing: 0 });

    // A row of a record is new only when the ledger wrote that record, whatever its time says.
    const recordId = newId();
    addVersion('b', tenantId, recordId, 2);
    expect(totalOf(await compare())).toMatchObject({ differing: 1 });
    expect(totalOf(await compare([recordId]))).toMatchObject({ leftOut: 2, differing: 0 });
    // An earlier version of such a record is compared all the same.
    addVersion('b', tenantId, recordId, 1, LONG_AGO);
    expect(totalOf(await compare([recordId]))).toMatchObject({ leftOut: 2, differing: 1 });
    addVersion('main', tenantId, recordId, 1, LONG_AGO);
    expect(totalOf(await compare([recordId]))).toMatchObject({ rows: 51, differing: 0 });
  });

  it('wants the epoch of the change feed raised by one', async () => {
    const { tenantId, compare } = await movedTenant();
    const epoch = (side: Side, value: number) =>
      psql(
        `insert into tenant.change_feed_epoch (tenant_id, epoch) values ('${tenantId}', ${value})
         on conflict (tenant_id) do update set epoch = excluded.epoch`,
        { db: DATABASES[side] },
      );
    epoch('main', 3);
    epoch('b', 3);
    expect(totalOf(await compare())).toMatchObject({ differing: 1 });
    epoch('b', 4);
    expect(totalOf(await compare())).toMatchObject({ differing: 0 });
  });
});

describe('a tenant that stays', () => {
  it('is unchanged but for what was written since the snapshot', async () => {
    const env = await multiEnv();
    const { tenantId } = await createMultiTenant(env, 'b');
    const stays = { tenantId, databaseId: 'b' };
    addCommands('b', tenantId, 1, 5);
    const before = await snapshotOf(stays, env);
    const compare = async (ids: string[] = []) =>
      totalOf(await compareStaying(stays, before, ids, silent, env));
    expect(await compare()).toEqual({ tables: 1, rows: 5, leftOut: 0, differing: 0 });

    psql(
      `insert into tenant.command_log (tenant_id, command_id, action, object_kind, object_id)
       values ('${tenantId}', '${newId()}', 'test', 'test', 'own')`,
      { db: DATABASES.b },
    );
    expect(await compare()).toEqual({ tables: 1, rows: 5, leftOut: 1, differing: 0 });
    const recordId = newId();
    addVersion('b', tenantId, recordId, 1);
    expect(await compare()).toMatchObject({ differing: 1 });
    expect(await compare([recordId])).toMatchObject({ differing: 0 });
    psql(`delete from ${command(tenantId, 3)}`, { db: DATABASES.b });
    expect(await compare([recordId])).toMatchObject({ rows: 5, differing: 1 });
  });
});
