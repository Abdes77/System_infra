// K1, what the worker's functions tell (track TS6C; docs/THREAT_MODEL.md, rows CF-TS6C-<n>): the
// functions of `platform_api` a worker follows the tenant databases with, called as the app roles.
// A case is named `s6c-<n>:`; later steps of the track add theirs here.
import './faults.ts';
import { platformApi, type SqlRunner } from '@erp/db';
import { newId } from '@erp/db/id';
import { createTestTenant, purgeTenant, type TestTenant } from '@erp/db/testing';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { superuserOnPlatform } from '../../../db/test/superuser.ts';

const run = newId().replaceAll('-', '').slice(-12);

describe('s6c-1: database_tenants names the active tenants of one database', () => {
  const tenants: TestTenant[] = [];
  let a: TestTenant;
  let closed: TestTenant;
  let b: TestTenant;

  beforeAll(async () => {
    a = await createTestTenant();
    closed = await createTestTenant({ status: 'closed' });
    b = await createTestTenant();
    tenants.push(a, closed, b);
  });
  afterAll(async () => {
    for (const t of tenants) await purgeTenant(t.tenantId);
  });

  it.each(['client', 'admin'] as const)(
    's6c-1: erp_%s gets the active tenants of `main`, no closed one, and none for an unknown id',
    async (role) => {
      const api = platformApi(role);
      // From this file's first tenant on: the pages up to its last one.
      const found: string[] = [];
      const first = [a, closed, b].map((t) => t.tenantId).sort()[0] as string;
      let after: string | null = `${first.slice(0, 24)}000000000000`;
      while (!found.includes(b.tenantId)) {
        const page: string[] = await api.database_tenants('main', after, 100);
        if (page.length === 0) break;
        found.push(...page);
        after = page.at(-1) ?? null;
      }
      expect(found).toContain(a.tenantId);
      expect(found).toContain(b.tenantId);
      expect(found).not.toContain(closed.tenantId);
      for (const unknown of [`none${run}`, '', '%', 'MAIN', "main' or '1'='1"]) {
        expect(await api.database_tenants(unknown, null, 1000), unknown).toEqual([]);
      }
      expect(await api.database_tenants(null as unknown as string, null, 1000)).toEqual([]);
    },
  );

  it('s6c-1: with two databases, each app role gets the active tenants of the one it names; erp_dispatch cannot call it', async () => {
    // Rolled back: an active tenant of a database this run does not have would fail the files that
    // walk every tenant.
    await superuserOnPlatform(async (c: SqlRunner) => {
      const [one, two] = [`one${run}`, `two${run}`];
      await c.query('insert into platform.plans (key, name) values ($1, $1)', [one]);
      const ids: Record<string, string[]> = {};
      for (const database of [one, two]) {
        await c.query(
          `insert into platform.databases (id, region, note) values ($1, 'eu', 'test')`,
          [database],
        );
        ids[database] = [];
        for (const status of ['active', 'closed', 'active']) {
          const id = newId();
          await c.query(
            `insert into platform.tenants
               (id, name, subdomain, status, region, database_id, plan_key, closed_at)
             values ($1::uuid, 's6c', $2, $3, 'eu', $4, $5,
                     case when $3 = 'closed' then now() end)`,
            [id, `t${id.replaceAll('-', '').slice(-14)}`, status, database, one],
          );
          if (status === 'active') ids[database].push(id);
        }
        ids[database].sort();
      }
      const text = 'select id::text from platform_api.database_tenants($1, null, 1000) as id';
      for (const role of ['erp_client', 'erp_admin']) {
        await c.query(`set local role ${role}`);
        for (const database of [one, two]) {
          const rows = await c.query(text, [database]);
          expect(
            rows.map((r) => String(r.id)),
            `${role} ${database}`,
          ).toEqual(ids[database]);
        }
        expect(await c.query(text, [`none${run}`])).toEqual([]);
        await c.query('reset role');
      }

      // erp_dispatch lacks the schema and the function: with the schema given, still refused.
      const refused = async (): Promise<string> => {
        await c.query('savepoint dispatch');
        await c.query('set local role erp_dispatch');
        const code = await c.query(text, [one]).then(
          () => 'ok',
          (e: { code?: string }) => String(e.code),
        );
        await c.query('rollback to savepoint dispatch');
        return code;
      };
      expect(await refused()).toBe('42501');
      await c.query('grant usage on schema platform_api to erp_dispatch');
      expect(await refused()).toBe('42501');
    });
    // The product's own path refuses the role before any connection.
    await expect(
      (async () => platformApi('dispatch').database_tenants('main', null, 1))(),
    ).rejects.toThrow();
  });
});
