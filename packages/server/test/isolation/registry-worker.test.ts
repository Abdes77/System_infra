// K1, what the worker's functions tell (track TS6C; docs/THREAT_MODEL.md, rows CF-TS6C-<n>): the
// functions of `platform_api` a worker follows the tenant databases with, called as the app roles.
// A case is named `s6c-<n>:`; later steps of the track add theirs here.
import './faults.ts';
import { platformApi, type SqlRunner } from '@erp/db';
import { newId } from '@erp/db/id';
import { createTestTenant, purgeTenant, type TestTenant, withConn } from '@erp/db/testing';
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

describe('s6c-2: database_touch notes the use of a dedicated database, and nothing else', () => {
  it('s6c-2: as erp_client and erp_admin no row changes on a shared, a restore and an unknown id; on a dedicated one `touched_at` and nothing else; erp_dispatch cannot call it', async () => {
    // Rolled back: no other file sees these rows.
    await superuserOnPlatform(async (c: SqlRunner) => {
      const ids = { shared: `s${run}`, restore: `r${run}`, dedicated: `d${run}`, other: `o${run}` };
      for (const [name, id] of Object.entries(ids)) {
        await c.query(
          `insert into platform.databases (id, region, note, kind, touched_at, updated_at)
           values ($1, 'eu', 'test', $2, $3::timestamptz, '2026-01-01T00:00:00Z')`,
          // The dedicated ones start apart: one never touched, one with an old time.
          [
            id,
            name === 'other' ? 'dedicated' : name,
            name === 'dedicated' ? null : '2026-01-02T00:00:00Z',
          ],
        );
      }
      const table = async (): Promise<Map<string, Record<string, unknown>>> => {
        const rows = await c.query<{ id: string; row: Record<string, unknown> }>(
          'select id, to_jsonb(d) as row from platform.databases d',
        );
        return new Map(rows.map((r) => [r.id, r.row]));
      };
      const text = 'select platform_api.database_touch($1)';
      const touchAs = async (role: string, id: string | null): Promise<void> => {
        await c.query(`set local role ${role}`);
        const rows = await c.query(text, [id]);
        await c.query('reset role');
        // `void`: the answer tells nothing of the row.
        expect(rows.map((r) => String(r.database_touch ?? ''))).toEqual(['']);
      };
      const [stamp] = await c.query<{ now: string }>('select to_jsonb(now()) as now');
      for (const role of ['erp_client', 'erp_admin']) {
        await c.query('savepoint role');
        const before = await table();
        for (const id of [ids.shared, ids.restore, `none${run}`, '', '%', 'main', null]) {
          await touchAs(role, id);
        }
        expect(await table(), role).toEqual(before);

        await touchAs(role, ids.dedicated);
        const after = await table();
        const row = before.get(ids.dedicated);
        expect(after.get(ids.dedicated), role).toEqual({ ...row, touched_at: stamp?.now });
        after.delete(ids.dedicated);
        before.delete(ids.dedicated);
        expect(after, role).toEqual(before);
        await c.query('rollback to savepoint role');
      }

      // erp_dispatch lacks the schema and the function: with the schema given, still refused.
      const refused = async (): Promise<string> => {
        await c.query('savepoint dispatch');
        await c.query('set local role erp_dispatch');
        const code = await c.query(text, [ids.dedicated]).then(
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
    await expect((async () => platformApi('dispatch').database_touch('main'))()).rejects.toThrow();
  });

  it('s6c-2: through platformApi both app roles may call it; `main` keeps its row', async () => {
    const read = async () =>
      (await platformApi('client').databases_list()).find((d) => d.id === 'main');
    const before = await read();
    for (const role of ['client', 'admin'] as const) {
      expect(await platformApi(role).database_touch('main')).toBeUndefined();
      expect(await platformApi(role).database_touch(`none${run}`)).toBeUndefined();
    }
    expect(await read()).toEqual(before);
  });
});

describe('s6c-3: dispatch_endpoint answers the sealed `dispatch` credential, and no other', () => {
  const ROLES = ['client', 'admin', 'migrator', 'backup', 'dispatch'];

  it('s6c-3: through platformApi both app roles get the dispatch row only, nothing for a restore database or an unknown id; the role dispatch is refused', async () => {
    // Retired rows, as in client-functions.test.ts: they take no tenant and no list names them.
    const [db, copy, bare] = [`e${run}`, `f${run}`, `g${run}`];
    const sealed = (id: string, role: string): string => `v1.k1.${id}.${role}`;
    await withConn('migrator', 'platform', async (c) => {
      for (const [id, kind, roles] of [
        [db, 'shared', ROLES],
        [copy, 'restore', ROLES],
        [bare, 'dedicated', ROLES.filter((r) => r !== 'dispatch')],
      ] as const) {
        await c.query(
          `insert into platform.databases (id, region, note, kind, state, accepts_new)
           values ($1, 'eu', 'test', $2, 'retired', false)`,
          [id, kind],
        );
        for (const role of roles) {
          await c.query(
            `insert into platform.database_credentials (database_id, role, sealed, key_id)
             values ($1, $2, $3, 'k1')`,
            [id, role, sealed(id, role)],
          );
        }
      }
    });
    try {
      for (const role of ['client', 'admin'] as const) {
        const api = platformApi(role);
        expect(await api.dispatch_endpoint(db), role).toBe(sealed(db, 'dispatch'));
        const others = [copy, bare, `none${run}`, '', '%', db.toUpperCase(), `${db}:admin`];
        for (const id of [...others, `${db}' or '1'='1`, null as unknown as string]) {
          expect(await api.dispatch_endpoint(id), `${role} ${id}`).toBeNull();
        }
        // The other door still answers the role's own row, and never this one.
        expect(await api.database_endpoint(db), role).toBe(sealed(db, role));
      }
      await expect((async () => platformApi('dispatch').dispatch_endpoint(db))()).rejects.toThrow();
    } finally {
      await withConn('migrator', 'platform', async (c) => {
        const ids = [db, copy, bare];
        await c.query('delete from platform.database_credentials where database_id = any($1)', [
          ids,
        ]);
        await c.query('delete from platform.databases where id = any($1)', [ids]);
      });
    }
  });

  it("s6c-3: erp_dispatch and PUBLIC can run none of the registry's functions, also with the schema given", async () => {
    // Rolled back: the grants and the role of this case are seen by nobody else.
    await superuserOnPlatform(async (c: SqlRunner) => {
      const nobody = `s6c_${run}`;
      await c.query(`create role ${nobody}`);
      const code = async (role: string, text: string): Promise<string> => {
        await c.query('savepoint call');
        await c.query(`set local role ${role}`);
        const said = await c.query(text).then(
          () => 'ok',
          (e: { code?: string }) => String(e.code),
        );
        await c.query('rollback to savepoint call');
        return said;
      };
      const calls = [
        'select * from platform_api.databases_list()',
        "select platform_api.database_endpoint('main')",
        "select platform_api.database_touch('main')",
        "select platform_api.dispatch_endpoint('main')",
      ];
      for (const text of calls) expect(await code('erp_dispatch', text), text).toBe('42501');
      await c.query(`grant usage on schema platform_api to erp_dispatch, ${nobody}`);
      for (const text of calls) {
        for (const role of ['erp_dispatch', nobody]) {
          expect(await code(role, text), `${role}: ${text}`).toBe('42501');
        }
        expect(await code('erp_client', text), text).toBe('ok');
      }
    });
  });
});
