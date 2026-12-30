// `pnpm perf:seed --tenant` (T11FS15a): `seedTenant` adds one tenant in the split layout beside the
// K3 data set: its records, one entry per record and indexed field, the ready state rows and its
// `storage_state` row, in another part than the K3 tenant's. The K3 tenant's rows stay as they are,
// a second call writes nothing, and a seed that was stopped is written again. Runs on a scratch
// database that this file creates (platform and tenant tables in one, as `erp_perf` is) and drops.
import { randomBytes } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { localDbEnv } from '../../../packages/db/src/env.ts';
import { newId } from '../../../packages/db/src/id.ts';
import { connect, defaultMigrationsDir, migrate } from '../../../packages/db/src/migrate.ts';
import {
  closeConnections,
  createFromScratchTemplate,
  restoreProcessEnv,
} from '../../../packages/db/src/testing.ts';
import { psql } from '../../db/lib.mjs';
import type { PerfState } from '../model.ts';
import { OLD_SLICE_DAYS, seedHistory, seedTenant } from '../seed.ts';

// This file shares its worker: it starts and ends with fresh modules (vitest.config.ts).
const envBefore = vi.hoisted(() => {
  vi.resetModules();
  return { ...process.env };
});
afterAll(async () => {
  restoreProcessEnv(envBefore);
  await closeConnections();
  vi.resetModules();
});

const SCRATCH_TIMEOUT_MS = 180_000;
const NAME = `erp_t11f_seed_${randomBytes(4).toString('hex')}`;

const state: PerfState = {
  bigTenantId: newId(),
  smallTenantIds: [],
  typeId: newId(),
  fields: {
    status: newId(),
    category: newId(),
    amount: newId(),
    price: newId(),
    day: newId(),
    moment: newId(),
    title: newId(),
    assignee: newId(),
  },
  statusOptions: ['status_1', 'status_2'],
  categoryOptions: ['category_1'],
  unusedCategory: 'category_archived',
  userIds: [newId()],
  bigRecords: 1,
  smallTenants: 0,
  perSmallTenant: 0,
  seededAt: new Date().toISOString(),
};
const tenant = { subdomain: 'perf-kl-delete', records: 250 };

let sql: ReturnType<typeof connect>;
const q = (text: string): string => psql(text, { db: NAME });
/** Every row of the K3 tenant, as text. */
const k3Rows = (): string =>
  q(`select r::text from tenant.records_v2 r where tenant_id = '${state.bigTenantId}'
     union all select s::text from tenant.storage_state s where tenant_id = '${state.bigTenantId}'
     union all select t::text from platform.tenants t where id = '${state.bigTenantId}'`);
const held = (id: string): string =>
  q(`select (select count(*) from tenant.records_v2 where tenant_id = '${id}') || ' ' ||
            (select count(*) from tenant.record_index_v2 where tenant_id = '${id}') || ' ' ||
            (select count(*) from tenant.record_index_fields where tenant_id = '${id}' and ready)
            || ' ' || (select value from tenant.storage_state where tenant_id = '${id}')`);

beforeAll(async () => {
  const copied = createFromScratchTemplate(NAME, (text) => psql(text));
  if (!copied) psql(`create database "${NAME}" owner erp_migrator`);
  const env: Record<string, string> = {};
  for (const [key, value] of Object.entries(localDbEnv('test'))) {
    if (!key.endsWith('URL') || typeof value !== 'string') continue;
    const url = new URL(value);
    url.pathname = `/${NAME}`;
    env[key] = url.toString();
  }
  if (!copied) {
    await migrate({ env, migrationsDir: defaultMigrationsDir, log: () => {}, retryPauseMs: 50 });
  }
  const big = state.bigTenantId;
  psql(
    `insert into platform.plans (key, name) values ('perf', 'Performance data set');
     insert into platform.tenants (id, name, subdomain, region, database_id, plan_key)
       select '${big}', 'Perf perf-big', 'perf-big', d.region, d.id, 'perf'
         from platform.databases d where d.id = 'main';
     insert into tenant.storage_state (tenant_id, key, value) values ('${big}', 'records', 'legacy');
     insert into tenant.records_v2 (tenant_id, id, type_id)
       values ('${big}', '${newId()}', '${state.typeId}');`,
    { db: NAME },
  );
  sql = connect(env.MIGRATOR_PLATFORM_DATABASE_URL as string);
}, SCRATCH_TIMEOUT_MS);

afterAll(async () => {
  await sql?.end({ timeout: 5 });
  psql(`drop database if exists "${NAME}" with (force)`);
});

describe('one more tenant beside the K3 data set', () => {
  it('refuses while the K3 tenant is not split', async () => {
    await expect(seedTenant(sql, state, tenant)).rejects.toThrow('the K3 tenant is legacy');
    expect(q('select count(*) from platform.tenants')).toBe('1');
    q(`update tenant.storage_state set value = 'split' where tenant_id = '${state.bigTenantId}'`);
  });

  it('writes the tenant once, in the split tables of another part, and leaves the K3 rows', async () => {
    const before = k3Rows();
    const first = await seedTenant(sql, state, tenant);
    expect(first).toMatchObject({ records: 250, created: true });
    expect(held(first.tenantId)).toBe('250 750 3 split');
    expect(q(`select count(*) from tenant.records where tenant_id = '${first.tenantId}'`)).toBe(
      '0',
    );
    expect(q('select count(distinct tableoid) from tenant.records_v2')).toBe('2');
    // The K3 type: every field of it has a value.
    const keys = q(`select distinct k from tenant.records_v2, jsonb_object_keys(data) k
                     where tenant_id = '${first.tenantId}' order by 1`);
    expect(keys.split('\n')).toEqual(Object.values(state.fields).sort());

    // A second call reports it, whatever number is asked for.
    const again = await seedTenant(sql, state, { ...tenant, records: 10 });
    expect(again).toEqual({ tenantId: first.tenantId, records: 250, created: false });
    expect(held(first.tenantId)).toBe('250 750 3 split');
    expect(k3Rows()).toBe(before);
  });

  it('writes a tenant again that a stopped seed left without its state row', async () => {
    const id = q(`select id from platform.tenants where subdomain = '${tenant.subdomain}'`);
    q(`delete from tenant.storage_state where tenant_id = '${id}'`);
    const lines: string[] = [];
    const t = await seedTenant(sql, state, { ...tenant, records: 40 }, (l) => lines.push(l));
    expect(t).toEqual({ tenantId: id, records: 40, created: true });
    expect(held(id)).toBe('40 120 3 split');
    expect(lines[0]).toContain('half written');
  });
});

describe('a tenant that follows no K3 tenant (`pnpm kpi:move`)', () => {
  // The ids of a data set that is not in this database.
  const own: PerfState = { ...state, bigTenantId: newId(), typeId: newId() };
  const place = { region: 'eu', databaseId: 'main', planKey: 'perf' };

  it('goes to the place it is given, and nowhere else', async () => {
    const given = { subdomain: 'move-big', records: 40 };
    const t = await seedTenant(sql, own, given, () => {}, { ...place, platform: sql });
    expect(t).toMatchObject({ records: 40, created: true });
    expect(held(t.tenantId)).toBe('40 120 3 split');
    expect(
      q(`select region || ' ' || database_id || ' ' || plan_key from platform.tenants
          where id = '${t.tenantId}'`),
    ).toBe('eu main perf');

    const wrong = { ...place, databaseId: 'elsewhere', platform: sql };
    const other = { subdomain: 'move-other', records: 1 };
    await expect(seedTenant(sql, own, other, () => {}, wrong)).rejects.toThrow(
      'not in "elsewhere"',
    );
  });

  it('gets the rows its records leave, and an old slice whose events are gone', async () => {
    const id = q(`select id from platform.tenants where subdomain = 'move-big'`);
    expect(await seedHistory(sql, own, id)).toEqual({
      'tenant.record_versions': 40,
      'tenant.audit_log_v2': 40,
      'tenant.outbox_v2': 40,
      'tenant.jobs_done': 44,
      'tenant.command_log': 44,
    });
    const count = (from: string) => q(`select count(*) from ${from}`);
    const old = `now() - interval '${OLD_SLICE_DAYS - 1} days'`;
    expect(count(`tenant.command_log where tenant_id = '${id}' and created_at < ${old}`)).toBe('4');
    expect(count(`tenant.jobs_done where tenant_id = '${id}' and done_at < ${old}`)).toBe('4');
    expect(
      count(`tenant.jobs_done j join tenant.outbox_v2 o
               on o.tenant_id = j.tenant_id and o.id = j.outbox_id where j.tenant_id = '${id}'`),
    ).toBe('40');
    // Done, each with an id of its own time, and none of the last hour.
    expect(
      count(`tenant.outbox_v2 where tenant_id = '${id}' and processed_at is not null
               and substr(id::text, 15, 1) = '7' and created_at < now() - interval '59 minutes'
               and abs(extract(epoch from created_at - tenant_fn.uuid7_time(id))) < 0.01`),
    ).toBe('40');
    expect(
      q(`select distinct action || ' ' || jsonb_typeof(changes) || ' ' || jsonb_typeof(changes->'${own.fields.title}')
           from tenant.record_versions where tenant_id = '${id}'`),
    ).toBe('create object array');
  });
});
