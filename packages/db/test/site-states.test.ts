// What staff see of every website in their list, in SQL (migration 4566; autobuild/SPEC.md Q45.1208;
// step TWS12S01): each result and error of `site_state_put`, `site_states_of` and `site_look_note`;
// of two readings of one site the later one stays, whoever writes last; tenant A's id reaches nothing
// of tenant B, also when both have a site of the same id; and the permission `sites.read` of the role
// `support`.
// Every function is called as erp_client; the table is read as erp_migrator, for this file's own
// tenants only.
import { readFileSync } from 'node:fs';
import { beforeAll, describe, expect, it } from 'vitest';
import type { SiteStateReading, TestTenant } from '../src/contract.ts';
import { newId } from '../src/id.ts';
import { platformApi } from '../src/index.ts';
import { createTestTenant, withConn } from '../src/testing.ts';

type Row = Record<string, unknown>;

const asMigrator = (text: string, params: unknown[] = []): Promise<Row[]> =>
  withConn('migrator', 'platform', (c) => c.query(text, params));
const api = platformApi('client');

/** The SQLSTATE and message a call is refused with, or `ok`. */
const refusal = (p: Promise<unknown>): Promise<string> =>
  p.then(
    () => 'ok',
    (e: { code?: string; message?: string }) => `${e.code}:${e.message}`,
  );

/** A time of the tenant's clock, `micros` after a fixed one. */
const clock = (micros: number): string => `2026-12-31T10:00:00.${String(micros).padStart(6, '0')}Z`;
const reading = (micros: number, over: Partial<SiteStateReading> = {}): SiteStateReading => ({
  status: 'new',
  stoppedCode: null,
  flagged: false,
  liveAt: null,
  readAt: clock(micros),
  ...over,
});
const YES_AT = new Date('2026-12-30T08:00:00.123Z');
const live = (micros: number, over: Partial<SiteStateReading> = {}) =>
  reading(micros, { status: 'live', liveAt: YES_AT, ...over });

/** Every row of the tenant as text, with every column. */
const rowsOf = async (tenantId: string): Promise<string[]> =>
  (
    await asMigrator(
      'select x::text as r from platform.site_states x where x.tenant_id = $1::uuid order by 1',
      [tenantId],
    )
  ).map((r) => String(r.r));
const only = async (tenantId: string, siteId: string) =>
  (await api.site_states_of(tenantId)).find((s) => s.siteId === siteId);
/** The stored reading with its microseconds. */
const readAtOf = async (tenantId: string, siteId: string): Promise<unknown> =>
  (
    await asMigrator(
      `select to_char(read_at at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"') as at
         from platform.site_states where tenant_id = $1::uuid and site_id = $2::uuid`,
      [tenantId, siteId],
    )
  )[0]?.at;

let a: TestTenant;
let b: TestTenant;
beforeAll(async () => {
  [a, b] = await Promise.all([createTestTenant(), createTestTenant()]);
});

describe('platform.site_states', () => {
  it('erp_client holds no privilege on the table (42501)', async () => {
    for (const text of [
      'select 1 from platform.site_states',
      `insert into platform.site_states (tenant_id, site_id, status, flagged, read_at)
       values (gen_random_uuid(), gen_random_uuid(), 'new', false, now())`,
      'update platform.site_states set flagged = false where false',
      'delete from platform.site_states where false',
      'truncate platform.site_states',
    ]) {
      const refused = await refusal(withConn('client', 'platform', (c) => c.query(text)));
      expect(refused, text).toMatch(/^42501:/);
    }
  });

  it('takes four states, and a code of the reason exactly for a stopped site', async () => {
    const siteId = newId();
    const wrong: Partial<SiteStateReading>[] = [
      { status: 'gone' as SiteStateReading['status'] },
      { status: null as unknown as SiteStateReading['status'] },
      { status: 'stopped' },
      { status: 'live', stoppedCode: 'fake_bank' },
      { status: 'stopped', stoppedCode: 'Free text of 1 person' },
      { flagged: null as unknown as boolean },
      { readAt: null as unknown as string },
    ];
    for (const over of wrong) {
      const refused = await refusal(api.site_state_put(a.tenantId, siteId, reading(1, over)));
      expect(refused, JSON.stringify(over)).toMatch(/^(23514|23502):/);
    }
    expect(await only(a.tenantId, siteId)).toBeUndefined();
    for (const status of ['new', 'live', 'paused'] as const) {
      expect(await api.site_state_put(a.tenantId, newId(), reading(1, { status }))).toBe(true);
    }
  });
});

describe('site_state_put', () => {
  it('writes a row, answers it, and moves changed_at only when something changed', async () => {
    const siteId = newId();
    expect(await api.site_state_put(a.tenantId, siteId, live(1))).toBe(true);
    const first = await only(a.tenantId, siteId);
    expect(first).toEqual({
      siteId,
      status: 'live',
      stoppedCode: null,
      flagged: false,
      liveAt: YES_AT,
      changedAt: expect.any(Date),
      readAt: new Date('2026-12-31T10:00:00.000Z'),
      lookedOn: null,
      lookAfter: null,
      lookFailed: 0,
    });
    await asMigrator(
      `update platform.site_states set changed_at = now() - interval '1 hour'
        where tenant_id = $1::uuid and site_id = $2::uuid`,
      [a.tenantId, siteId],
    );
    const before = (await only(a.tenantId, siteId))?.changedAt as Date;

    // The same once more, read later: only the time of the reading moves.
    expect(await api.site_state_put(a.tenantId, siteId, live(2))).toBe(true);
    expect((await only(a.tenantId, siteId))?.changedAt).toEqual(before);
    expect(await readAtOf(a.tenantId, siteId)).toBe(clock(2));

    // Each of the four alone is a change.
    const steps: SiteStateReading[] = [
      live(3, { flagged: true }),
      live(4, { flagged: true, status: 'paused' }),
      live(5, { flagged: true, status: 'paused', liveAt: null }),
      live(6, { flagged: true, status: 'stopped', stoppedCode: 'fake_bank', liveAt: null }),
      live(7, { flagged: true, status: 'stopped', stoppedCode: 'fake_shop', liveAt: null }),
    ];
    for (const step of steps) {
      await asMigrator(
        `update platform.site_states set changed_at = $3::timestamptz
          where tenant_id = $1::uuid and site_id = $2::uuid`,
        [a.tenantId, siteId, before],
      );
      expect(await api.site_state_put(a.tenantId, siteId, step)).toBe(true);
      const now = await only(a.tenantId, siteId);
      const { readAt: _, ...copy } = step;
      expect(now).toMatchObject(copy);
      expect(now?.changedAt.getTime(), JSON.stringify(step)).toBeGreaterThan(before.getTime());
    }
  });

  it('an older reading never replaces a newer one, not by a microsecond; the same one may come twice', async () => {
    const siteId = newId();
    await api.site_state_put(a.tenantId, siteId, live(500_002));
    const stands = await rowsOf(a.tenantId);
    expect(await api.site_state_put(a.tenantId, siteId, reading(500_001))).toBe(false);
    expect(await api.site_state_put(a.tenantId, siteId, reading(0, { flagged: true }))).toBe(false);
    expect(await rowsOf(a.tenantId)).toEqual(stands);
    expect(await api.site_state_put(a.tenantId, siteId, live(500_002))).toBe(true);
    expect(await rowsOf(a.tenantId)).toEqual(stands);
  });

  it('an unknown tenant is TENANT_NOT_FOUND and nothing is written; a closed one is known', async () => {
    const siteId = newId();
    for (const unknown of [newId(), null as unknown as string]) {
      expect(await refusal(api.site_state_put(unknown, siteId, reading(1)))).toBe(
        'TENANT_NOT_FOUND:TENANT_NOT_FOUND',
      );
    }
    expect(
      await asMigrator('select 1 from platform.site_states where site_id = $1::uuid', [siteId]),
    ).toEqual([]);
    const closed = await createTestTenant();
    await asMigrator(
      `update platform.tenants set status = 'closed', closed_at = now() where id = $1::uuid`,
      [closed.tenantId],
    );
    expect(await api.site_state_put(closed.tenantId, siteId, reading(1))).toBe(true);
  });

  it('waits for a tenant that is being deleted and then finds none', async () => {
    const gone = await createTestTenant();
    const siteId = newId();
    await api.site_state_put(gone.tenantId, siteId, reading(1));
    let late: Promise<string> | undefined;
    await withConn('migrator', 'platform', async (c) => {
      await c.query('begin');
      try {
        await c.query('select 1 from platform.tenants where id = $1::uuid for update', [
          gone.tenantId,
        ]);
        late = refusal(api.site_state_put(gone.tenantId, siteId, reading(2)));
        // Until the writer stands before the tenant's row.
        for (let i = 0; i < 200; i++) {
          // Asked of the locks: what another role waits for is hidden in `pg_stat_activity`.
          const waiting = await c.query(
            `select 1 from pg_locks w
              where not w.granted and pg_backend_pid() = any(pg_blocking_pids(w.pid))`,
          );
          if (waiting.length > 0) break;
          await new Promise((r) => setTimeout(r, 10));
        }
        await c.query('delete from platform.site_states where tenant_id = $1::uuid', [
          gone.tenantId,
        ]);
        for (const table of ['tenant_domains', 'tenant_billing', 'tenant_overrides']) {
          await c.query(`delete from platform.${table} where tenant_id = $1::uuid`, [
            gone.tenantId,
          ]);
        }
        await c.query('delete from platform.tenants where id = $1::uuid', [gone.tenantId]);
        await c.query('commit');
      } catch (error) {
        await c.query('rollback');
        throw error;
      }
    });
    expect(await late).toBe('TENANT_NOT_FOUND:TENANT_NOT_FOUND');
    expect(await rowsOf(gone.tenantId)).toEqual([]);
  });

  it('20 rounds of puts at once end with the latest reading', async () => {
    const siteId = newId();
    for (let round = 0; round < 20; round++) {
      // Eight readings of one round, each with a state of its own, in a mixed order.
      const base = round * 10;
      const puts = [3, 7, 0, 5, 1, 6, 2, 4].map((n) =>
        n % 2 === 0
          ? reading(base + n, { flagged: n % 4 === 0 })
          : live(base + n, { flagged: n === 7, liveAt: new Date(YES_AT.getTime() + n * 1000) }),
      );
      await Promise.all(puts.map((put) => api.site_state_put(a.tenantId, siteId, put)));
      expect(await only(a.tenantId, siteId), `round ${round}`).toMatchObject({
        status: 'live',
        flagged: true,
        liveAt: new Date(YES_AT.getTime() + 7000),
      });
      expect(await readAtOf(a.tenantId, siteId)).toBe(clock(base + 7));
    }
  });
});

// The rows of a site in its tenant's database, read as the job reads them: the time first, by a
// statement of its own. The first reader is held between its reading and its writing.
describe('two readers of one site', () => {
  const change = (t: TestTenant, text: string, params: unknown[]) =>
    withConn('client', t.target, async (c) => {
      await c.query('begin');
      await c.query(`select set_config('app.tenant_id', $1, true)`, [t.tenantId]);
      await c.query(text, params);
      await c.query('commit');
    });
  const read = (t: TestTenant, siteId: string): Promise<SiteStateReading> =>
    withConn('client', t.target, async (c) => {
      await c.query('begin isolation level read committed read only');
      await c.query(`select set_config('app.tenant_id', $1, true)`, [t.tenantId]);
      const [at] = await c.query(
        `select to_char(statement_timestamp() at time zone 'UTC',
                        'YYYY-MM-DD"T"HH24:MI:SS.US"Z"') as at`,
      );
      const [site] = await c.query(
        'select status from tenant.sites where tenant_id = $1::uuid and id = $2::uuid',
        [t.tenantId, siteId],
      );
      await c.query('commit');
      return {
        status: site?.status as SiteStateReading['status'],
        stoppedCode: null,
        flagged: false,
        liveAt: null,
        readAt: String(at?.at),
      };
    });

  it('the first is held while a change and a second reader go through: the second reading stays', async () => {
    const siteId = newId();
    await change(
      a,
      `insert into tenant.sites (tenant_id, id, name) values ($1::uuid, $2::uuid, 'Example Plumbing')`,
      [a.tenantId, siteId],
    );
    const held = await read(a, siteId);
    await change(
      a,
      `update tenant.sites set status = 'paused' where tenant_id = $1::uuid and id = $2::uuid`,
      [a.tenantId, siteId],
    );
    const second = await read(a, siteId);
    expect([held.status, second.status]).toEqual(['new', 'paused']);
    expect(await api.site_state_put(a.tenantId, siteId, second)).toBe(true);
    expect(await api.site_state_put(a.tenantId, siteId, held)).toBe(false);
    expect(await only(a.tenantId, siteId)).toMatchObject({ status: 'paused' });
  });
});

describe('site_look_note', () => {
  it('keeps how far a day has come; an earlier day changes nothing; without a row it is false', async () => {
    const siteId = newId();
    const [one, two] = [newId(), newId()];
    expect(await api.site_look_note(a.tenantId, siteId, '2026-12-30', one, 0)).toBe(false);
    expect(await only(a.tenantId, siteId)).toBeUndefined();

    await api.site_state_put(a.tenantId, siteId, live(1));
    const { changedAt } = (await only(a.tenantId, siteId)) as { changedAt: Date };
    const looked = async () => {
      const row = await only(a.tenantId, siteId);
      return [row?.lookedOn, row?.lookAfter, row?.lookFailed];
    };
    expect(await api.site_look_note(a.tenantId, siteId, '2026-12-30', one, 0)).toBe(true);
    expect(await looked()).toEqual(['2026-12-30', one, 0]);
    expect(await api.site_look_note(a.tenantId, siteId, '2026-12-30', two, 1)).toBe(true);
    expect(await looked()).toEqual(['2026-12-30', two, 1]);
    expect(await api.site_look_note(a.tenantId, siteId, '2026-12-30', null, 1)).toBe(true);
    expect(await looked()).toEqual(['2026-12-30', null, 1]);
    expect(await api.site_look_note(a.tenantId, siteId, '2026-12-31', one, 0)).toBe(true);
    for (const day of ['2026-12-30', null as unknown as string]) {
      expect(await api.site_look_note(a.tenantId, siteId, day, two, 5)).toBe(false);
    }
    expect(await looked()).toEqual(['2026-12-31', one, 0]);
    expect(await refusal(api.site_look_note(a.tenantId, siteId, '2026-12-31', one, -1))).toMatch(
      /^23514:/,
    );

    // The look and the copy leave each other's columns alone.
    expect((await only(a.tenantId, siteId))?.changedAt).toEqual(changedAt);
    await api.site_state_put(a.tenantId, siteId, live(2, { flagged: true }));
    expect(await looked()).toEqual(['2026-12-31', one, 0]);
  });
});

describe('two tenants', () => {
  it('with a site of the same id keep a row each, and A’s id touches nothing of B', async () => {
    const siteId = newId();
    await api.site_state_put(b.tenantId, siteId, live(100));
    await api.site_look_note(b.tenantId, siteId, '2026-12-30', siteId, 2);
    const before = await rowsOf(b.tenantId);

    expect(await api.site_look_note(a.tenantId, siteId, '2026-12-31', null, 0)).toBe(false);
    expect(await only(a.tenantId, siteId)).toBeUndefined();
    // Older and newer than B's reading: neither stands in the other's way.
    expect(await api.site_state_put(a.tenantId, siteId, reading(50, { flagged: true }))).toBe(true);
    expect(await api.site_state_put(a.tenantId, siteId, reading(200, { flagged: true }))).toBe(
      true,
    );
    expect(await api.site_look_note(a.tenantId, siteId, '2026-12-31', null, 0)).toBe(true);

    expect(await rowsOf(b.tenantId)).toEqual(before);
    expect(await only(a.tenantId, siteId)).toMatchObject({ status: 'new', flagged: true });
    expect(await only(b.tenantId, siteId)).toMatchObject({ status: 'live', lookFailed: 2 });
    expect(await api.site_states_of(newId())).toEqual([]);
  });
});

describe('the functions and their grants', () => {
  it('are SECURITY DEFINER, owned by erp_migrator, pg_temp last, never overloaded, executable by both app roles only', async () => {
    const fns = ['site_look_note', 'site_state_put', 'site_states_of'];
    const rows = await asMigrator(
      `select p.proname::text as name, p.prosecdef as definer,
              pg_get_userbyid(p.proowner)::text as owner,
              replace(array_to_string(p.proconfig, ';'), ' ', '') as config,
              (select string_agg(x.grantee::regrole::text, ',' order by x.grantee::regrole::text)
                 from aclexplode(coalesce(p.proacl, acldefault('f', p.proowner))) x
                where x.privilege_type = 'EXECUTE' and x.grantee <> p.proowner) as grantees
         from pg_proc p join pg_namespace n on n.oid = p.pronamespace
        where n.nspname = 'platform_api' and p.proname = any($1::text[])
        order by 1`,
      [fns],
    );
    expect(rows).toEqual(
      fns.map((fn) => ({
        name: fn,
        definer: true,
        owner: 'erp_migrator',
        config: 'search_path=pg_catalog,platform,pg_temp',
        grantees: 'erp_admin,erp_client',
      })),
    );
  });
});

describe('the role support', () => {
  it('gets sites.read and none of the other three, once, keeping an edit', async () => {
    const file = readFileSync(
      new URL('../migrations/platform/4566_site_states.sql', import.meta.url),
      'utf8',
    );
    const grants = file.match(/^update staff\.roles\b[^;]*;/gm) ?? [];
    expect(grants).toHaveLength(1);
    const seen = await withConn('migrator', 'platform', async (c) => {
      await c.query('begin');
      try {
        await c.query(`set local lock_timeout = '5s'`);
        await c.query(
          `update staff.roles set permissions = '{tenants.read,usage.read}', version = 5
            where key = 'support'`,
        );
        const read = () =>
          c.query(`select permissions, version from staff.roles where key = 'support'`);
        await c.query(String(grants[0]));
        const once = await read();
        await c.query(String(grants[0]));
        return [...once, ...(await read())];
      } finally {
        await c.query('rollback');
      }
    });
    expect(seen).toHaveLength(2);
    for (const role of seen) {
      expect([...(role.permissions as string[])].sort()).toEqual([
        'sites.read',
        'tenants.read',
        'usage.read',
      ]);
      expect(role.version).toBe(6);
    }
  });
});
