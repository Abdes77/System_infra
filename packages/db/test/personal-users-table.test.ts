// Which users have a layer of their own (TUP5S02, migration 4700): `tenant.personal_users` and its
// one writer `markPersonal`, as erp_client inside a tenant context, in every tenant database.
import { afterAll, describe, expect, it } from 'vitest';
import type { DbTarget, JsonObject, SqlRunner, TenantWriteTx } from '../src/contract.ts';
import { newId } from '../src/id.ts';
import {
  markNameLater,
  markPersonal,
  ownRows,
  type PersonalPart,
  personalUser,
} from '../src/personal.ts';
import { TENANT_TABLES } from '../src/tenant-tables.ts';
import { newTenantId, pollUntil, purgeTenant, tenantDatabases, withConn } from '../src/testing.ts';
import { countOrCode, DENIED, insertSql, inTenant } from './contract/support.ts';
import { tenantRows } from './tenant-rows.ts';

const TABLE = 'personal_users';
const UNIQUE = '23505';
const NOT_NULL = '23502';
const NO_MARKS = { has_layout: false, has_fields: false, has_pages: false, name_later: false };

const made: string[] = [];
/** A tenant of one case, purged at the end. */
const tenantOf = (): string => {
  const id = newTenantId();
  made.push(id);
  return id;
};
afterAll(async () => {
  for (const id of made) await purgeTenant(id);
});

/** The transaction `commitChange` would give, on the connection of the test. */
const txOf = (tenantId: string, c: SqlRunner) =>
  ({
    tenantId,
    query: (text: string, params?: readonly unknown[]) => c.query(text, params),
  }) as unknown as TenantWriteTx;

/** One committed change of `tenant` that sets the mark of `part` for `user`. */
const mark = (target: DbTarget, tenant: string, user: string, part: PersonalPart, on: boolean) =>
  inTenant(
    'client',
    target,
    tenant,
    (c) => markPersonal(txOf(tenant, c), personalUser(tenant, user), part, on),
    true,
  );
/** Inserts `row` and answers 1, or the SQLSTATE of the refusal. */
const put = (c: SqlRunner, row: JsonObject) => {
  const { text, params } = insertSql(TABLE, row);
  return countOrCode(c, `with i as (${text} returning 1) select count(*)::int as n from i`, params);
};
/** Every row `tenant` sees, by user; the times as whether they are set. */
const rowsOf = async (target: DbTarget, tenant: string) => {
  const rows = await inTenant('client', target, tenant, (c) =>
    c.query<{ user_id: string }>(
      `select user_id::text, has_layout, has_fields, has_pages, name_later,
              gone_since is not null as gone, swept_at is not null as swept
         from tenant.personal_users`,
    ),
  );
  return Object.fromEntries(rows.map(({ user_id, ...rest }) => [user_id, rest]));
};
/** What the sweep notes: every user of `tenant` was seen, and seen to be gone. */
const sweptAndGone = (target: DbTarget, tenant: string) =>
  inTenant(
    'client',
    target,
    tenant,
    (c) => c.query('update tenant.personal_users set gone_since = now(), swept_at = now()'),
    true,
  );
const seen = (over: object = {}) => ({ ...NO_MARKS, gone: false, swept: false, ...over });

/** Runs `fn` for every tenant database, with two tenants and two users of its own. */
const each = async (
  fn: (at: { id: string; target: DbTarget; a: string; b: string; u: string; v: string }) => unknown,
) => {
  for (const { id, target } of tenantDatabases()) {
    await fn({ id, target, a: tenantOf(), b: tenantOf(), u: newId(), v: newId() });
  }
};

describe('tenant.personal_users', () => {
  it('personal_users defaults: no mark, not gone, never swept; a mark is never null', async () => {
    await each(async ({ id, target, a, u }) => {
      const answers = await inTenant(
        'client',
        target,
        a,
        async (c) => {
          const out = [await put(c, { tenant_id: a, user_id: u })];
          for (const column of ['user_id', 'has_layout', 'has_fields', 'has_pages', 'name_later']) {
            out.push(await put(c, { tenant_id: a, user_id: newId(), [column]: null }));
          }
          return out;
        },
        true,
      );
      expect(answers, id).toEqual([1, NOT_NULL, NOT_NULL, NOT_NULL, NOT_NULL, NOT_NULL]);
      expect(await rowsOf(target, a), id).toEqual({ [u]: seen() });
    });
  });

  it('personal_users primary key: one row a user of a tenant, and the walk of the sweep by an index', async () => {
    await each(async ({ id, target, a, b, u }) => {
      for (const tenant of [a, b]) {
        const row = { tenant_id: tenant, user_id: u };
        const twice = await inTenant(
          'client',
          target,
          tenant,
          async (c) => [await put(c, row), await put(c, row)],
          true,
        );
        expect(twice, id).toEqual([1, UNIQUE]);
      }
      const { indexes, fks } = await withConn('migrator', target, async (c) => ({
        indexes: await c.query<{ name: string; def: string }>(
          `select indexname::text as name, indexdef::text as def from pg_indexes
            where schemaname = 'tenant' and tablename = 'personal_users'`,
        ),
        fks: await c.query(
          `select conname::text from pg_constraint
            where contype = 'f' and 'tenant.personal_users'::regclass in (conrelid, confrelid)`,
        ),
      }));
      expect(
        Object.fromEntries(indexes.map((r) => [r.name, r.def.replace(/^.* USING /, '')])),
        id,
      ).toEqual({
        personal_users_pkey: 'btree (tenant_id, user_id)',
        personal_users_sweep_idx: 'btree (tenant_id, swept_at NULLS FIRST, user_id)',
      });
      expect(fks, id).toEqual([]);
    });
  });

  it('personal_users protection: the one policy of protect, row security on and forced', async () => {
    await each(async ({ id, target }) => {
      const { policies, table } = await withConn('migrator', target, async (c) => ({
        policies: await c.query(
          `select cmd::text, permissive::text, qual = with_check as same,
                  qual like '%tenant_id%app.tenant_id%' as by_tenant
             from pg_policies where schemaname = 'tenant' and tablename = 'personal_users'`,
        ),
        table: await c.query(
          `select relrowsecurity as on, relforcerowsecurity as forced from pg_class
            where oid = 'tenant.personal_users'::regclass`,
        ),
      }));
      expect(policies, id).toEqual([
        { cmd: 'ALL', permissive: 'PERMISSIVE', same: true, by_tenant: true },
      ]);
      expect(table, id).toEqual([{ on: true, forced: true }]);
    });
  });

  it('personal_users of another tenant: not read, changed, deleted or added to, nor through markPersonal', async () => {
    await each(async ({ id, target, a, b, u }) => {
      await mark(target, a, u, 'layout', true);
      expect(await rowsOf(target, b), id).toEqual({});
      const n = (dml: string) => `with x as (${dml} returning 1) select count(*)::int as n from x`;
      const reached = await inTenant('client', target, b, async (c) => [
        await countOrCode(c, n('update tenant.personal_users set has_pages = true')),
        await countOrCode(c, n('delete from tenant.personal_users')),
        await put(c, { tenant_id: a, user_id: newId() }),
      ]);
      expect(reached, id).toEqual([0, 0, DENIED]);
      // A user of A in a change of B: refused, for a new row and for the one that is there.
      for (const user of [u, newId()]) {
        const foreign = inTenant('client', target, b, (c) =>
          markPersonal(txOf(b, c), personalUser(a, user), 'pages', true),
        );
        await expect(foreign, id).rejects.toMatchObject({ code: DENIED });
      }
      expect(await rowsOf(target, a), id).toEqual({ [u]: seen({ has_layout: true }) });
    });
  });

  it('personal_users restore: it goes back with the personal rows it speaks of', () => {
    expect(TENANT_TABLES[TABLE]).toEqual({ restore: 'restore' });
    const tenant = newTenantId();
    expect(Object.keys(tenantRows[TABLE]?.(tenant).row ?? {})).toEqual(['tenant_id', 'user_id']);
  });
});

describe('markNameLater', () => {
  const later = (target: DbTarget, tenant: string, user: string) =>
    inTenant(
      'client',
      target,
      tenant,
      (c) => markNameLater(txOf(tenant, c), personalUser(tenant, user)),
      true,
    );

  it('personal_users name later: its own mark of that user alone, kept by the marks of the parts', async () => {
    await each(async ({ id, target, a, u, v }) => {
      await mark(target, a, u, 'pages', true);
      await mark(target, a, v, 'pages', true);
      await later(target, a, u);
      await later(target, a, u);
      await mark(target, a, u, 'pages', false);
      expect(await rowsOf(target, a), id).toEqual({
        [u]: seen({ name_later: true }),
        [v]: seen({ has_pages: true }),
      });
    });
  });
});

describe('markPersonal', () => {
  const parts = { layout: 'has_layout', fields: 'has_fields', pages: 'has_pages' } as const;

  it.each(Object.entries(parts))(
    'personal_users mark on: %s sets %s and nothing else',
    async (part, column) => {
      await each(async ({ id, target, a, u }) => {
        await mark(target, a, u, part as PersonalPart, true);
        expect(await rowsOf(target, a), id).toEqual({ [u]: seen({ [column]: true }) });
      });
    },
  );

  it('personal_users mark off: the row stays, with its marks false', async () => {
    await each(async ({ id, target, a, u, v }) => {
      await mark(target, a, u, 'layout', true);
      await mark(target, a, u, 'layout', false);
      // Off without a row before it writes the row too: the lock is the row's.
      await mark(target, a, v, 'layout', false);
      expect(await rowsOf(target, a), id).toEqual({ [u]: seen(), [v]: seen() });
    });
  });

  it('personal_users mark twice: one row, the same', async () => {
    await each(async ({ id, target, a, u }) => {
      await mark(target, a, u, 'fields', true);
      await mark(target, a, u, 'fields', true);
      expect(await rowsOf(target, a), id).toEqual({ [u]: seen({ has_fields: true }) });
    });
  });

  // It asserted that `gone_since` is kept too: who left, came back, arranged something and left
  // again was then forgotten by the first date (TUP5-F6). A change says that they are back.
  it('personal_users two parts: each keeps the other, and swept_at', async () => {
    await each(async ({ id, target, a, u }) => {
      await mark(target, a, u, 'layout', true);
      await sweptAndGone(target, a);
      await mark(target, a, u, 'pages', true);
      expect(await rowsOf(target, a), id).toEqual({
        [u]: seen({ swept: true, has_layout: true, has_pages: true }),
      });
      await mark(target, a, u, 'layout', false);
      expect(await rowsOf(target, a), id).toEqual({ [u]: seen({ swept: true, has_pages: true }) });
    });
  });

  it('back 1: the first write of somebody who was noted as gone takes the note off, for each part, on or off', async () => {
    await each(async ({ id, target, a, u }) => {
      for (const [part, column] of Object.entries(parts)) {
        for (const on of [true, false]) {
          await mark(target, a, u, part as PersonalPart, true);
          await sweptAndGone(target, a);
          expect((await rowsOf(target, a))[u], id).toMatchObject({ gone: true });
          await mark(target, a, u, part as PersonalPart, on);
          const now = (await rowsOf(target, a))[u];
          expect(now, `${id} ${part} ${on}`).toMatchObject({
            ...{ gone: false, swept: true, [column]: on },
          });
        }
      }
    });
  });

  it('back 2: a colleague who was noted as gone stays so, and the same user in another tenant', async () => {
    await each(async ({ id, target, a, b, u, v }) => {
      for (const [tenant, user] of [
        [a, u],
        [a, v],
        [b, u],
      ] as const) {
        await mark(target, tenant, user, 'layout', true);
      }
      await sweptAndGone(target, a);
      await sweptAndGone(target, b);
      const gone = seen({ gone: true, swept: true, has_layout: true });
      await mark(target, a, u, 'layout', true);
      expect(await rowsOf(target, a), id).toEqual({ [u]: { ...gone, gone: false }, [v]: gone });
      expect(await rowsOf(target, b), id).toEqual({ [u]: gone });
    });
  });

  it('personal_users second user: a colleague, and the same user in another tenant, unchanged', async () => {
    await each(async ({ id, target, a, b, u, v }) => {
      await mark(target, a, v, 'fields', true);
      await mark(target, b, u, 'fields', true);
      await mark(target, a, u, 'layout', true);
      await mark(target, a, u, 'fields', false);
      expect(await rowsOf(target, a), id).toEqual({
        [u]: seen({ has_layout: true }),
        [v]: seen({ has_fields: true }),
      });
      expect(await rowsOf(target, b), id).toEqual({ [u]: seen({ has_fields: true }) });
    });
  });

  it('personal_users lock: a call waits while another transaction holds the row, also when the mark stands', async () => {
    await each(async ({ id, target, a, u, v }) => {
      await mark(target, a, u, 'layout', true);
      let ended = false;
      let second: Promise<void> | undefined;
      const atRelease = await withConn('client', target, async (c) => {
        await c.query('begin');
        await c.query(`select set_config('app.tenant_id', $1, true)`, [a]);
        const own = ownRows('personal_users', personalUser(a, u));
        await c.query(`select 1 from tenant.personal_users where ${own.text} for update`, [
          ...own.params,
        ]);
        const [me] = await c.query<{ pid: number }>('select pg_backend_pid() as pid');
        second = mark(target, a, u, 'layout', true).finally(() => {
          ended = true;
        });
        try {
          // From a connection without a transaction: inside one, `pg_stat_activity` stays as the
          // first look found it.
          await withConn('client', target, (look) =>
            pollUntil(async () => {
              if (ended) return 'did not wait';
              const waiting = await look.query(
                'select 1 from pg_stat_activity where $1::int = any(pg_blocking_pids(pid))',
                [me?.pid],
              );
              return waiting.length > 0;
            }),
          );
          // The row alone is held: a colleague's call goes through meanwhile.
          await mark(target, a, v, 'layout', true);
          return ended ? 'ended before the row was free' : 'waits';
        } finally {
          await c.query('rollback');
        }
      }).finally(() => second);
      expect(atRelease, id).toBe('waits');
      expect(ended, id).toBe(true);
      const layout = seen({ has_layout: true });
      expect(await rowsOf(target, a), id).toEqual({ [u]: layout, [v]: layout });
    });
  });

  it('personal_users statement: one upsert that names its user twice, and none for a wrong part or user', async () => {
    const [tenant, user] = [newTenantId(), newId()];
    const sent: { text: string; params: readonly unknown[] }[] = [];
    const tx = {
      tenantId: tenant,
      query: async (text: string, params: readonly unknown[] = []) => {
        sent.push({ text, params });
        return [];
      },
    } as unknown as TenantWriteTx;
    const who = personalUser(tenant, user);
    for (const part of ['has_layout', 'share', 'toString', 'layout = true, has_pages']) {
      await expect(markPersonal(tx, who, part as PersonalPart, true)).rejects.toThrow(
        new TypeError('markPersonal: the part is not a part of the personal layer'),
      );
    }
    await expect(markPersonal(tx, { ...who }, 'layout', true)).rejects.toThrow(TypeError);
    expect(sent).toEqual([]);

    await markPersonal(tx, who, 'layout', true);
    expect(sent).toHaveLength(1);
    expect(sent[0]?.params).toEqual([tenant, user, true]);
    const text = sent[0]?.text.replace(/\s+/g, ' ');
    expect(text).toContain('(tenant_id, user_id, has_layout) values ($1::uuid, $2::uuid, $3');
    // The condition is the row's own key and nothing after it: no call goes without the lock.
    expect(text?.endsWith(` where ${ownRows('personal_users', who, 'mine').text}`)).toBe(true);
  });
});
