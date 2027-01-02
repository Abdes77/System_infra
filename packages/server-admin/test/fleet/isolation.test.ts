// T11DS03b: the hourly isolation check (design 2.22, Q11.46, contract section 6). With an injected
// probe (a report with a defect, a clean one, a thrown error) over database ids of this file
// (`t11d_<suffix>_...`): the row is written, `isolation_defect` opens at once (its email reaches
// the fake inbox only through `deps.env`) and the next clean check resolves it; an error is
// stored as a code, never its message; a check while the lease is held throws and writes nothing;
// the part runs once an hour and with less than 6 seconds left neither runs nor claims the hour.
// Once with the real `probeIsolation` on the test databases with `schemas: []`: afterwards no
// pooled connection of the admin role keeps a tenant and the role settings are unchanged. Nothing
// is planted in a `tenant*` schema.
import { type IsolationProbeOptions, type IsolationReport, probeIsolation } from '@erp/db';
import { newId } from '@erp/db/id';
import { closeTenantPool, poolProbe, tenantDatabases, withConn } from '@erp/db/testing';
import { readFakeInboxSince } from '@erp/server/adapters';
import { afterAll, describe, expect, it } from 'vitest';
import { readCursor, releaseLease, takeLease } from '../../src/fleet/cursors.ts';
import {
  ISOLATION_MIN_LEFT_MS,
  IsolationRunningError,
  isolationPart,
  runIsolationCheck,
} from '../../src/fleet/isolation.ts';
import { runFleetTick } from '../../src/fleet/tick.ts';

const SUFFIX = newId().replaceAll('-', '').slice(-10);
const PREFIX = `t11d_iso${SUFFIX}`;
const DB = { defect: `t11d_${SUFFIX}_d`, clean: `t11d_${SUFFIX}_c`, error: `t11d_${SUFFIX}_e` };
const IDS = [DB.defect, DB.clean, DB.error];
const NOW = new Date('2026-12-17T10:00:00.000Z');
const at = (seconds: number): Date => new Date(NOW.getTime() + seconds * 1000);
const MAIL = `t11d-iso-${SUFFIX}@example.test`;
const ENV = { ALERT_EMAILS: MAIL };
const SECRET = `secret-${SUFFIX}`;

afterAll(async () => {
  await withConn('admin', 'platform', async (c) => {
    await c.query('delete from platform.alerts where key like $1', [
      `isolation_defect:t11d\\_${SUFFIX}\\_%`,
    ]);
    await c.query(
      `delete from platform.isolation_checks c
        where exists (select from jsonb_array_elements(c.databases) d
                       where d.value->>'id' like $1)`,
      [`t11d\\_${SUFFIX}\\_%`],
    );
    await c.query('delete from platform.job_cursors where name like $1', [`${PREFIX}%`]);
  });
}, 30_000);

/** A fake probe: a defect, a clean report, or a thrown error carrying a value in its message. */
function fakeProbe(opts: { defects?: boolean } = {}) {
  const calls: IsolationProbeOptions[] = [];
  const probe = async (o: IsolationProbeOptions = {}): Promise<IsolationReport> => {
    calls.push(o);
    const id = o.databaseIds?.[0] ?? '';
    if (id === DB.error) {
      throw Object.assign(new Error(`cannot connect to ${SECRET}`), { code: 'ECONNREFUSED' });
    }
    const defects =
      id === DB.defect && opts.defects !== false
        ? [{ code: 'rls_off' as const, relation: 'tenant.things', detail: 'row security is off' }]
        : [];
    return {
      ok: defects.length === 0,
      checkedAt: NOW.toISOString(),
      durationMs: 1,
      databases: [{ id, relations: 4, defects }],
    };
  };
  return { probe, calls };
}

const rowsOf = (ids: readonly string[]) =>
  withConn('admin', 'platform', (c) =>
    c.query<{ id: string; ok: boolean; databases: unknown }>(
      `select id::text as id, ok, databases from platform.isolation_checks
        where exists (select from jsonb_array_elements(databases) d
                       where d.value->>'id' = any($1::text[]))
        order by checked_at, id`,
      [[...ids]],
    ),
  );

const openAlerts = () =>
  withConn('admin', 'platform', (c) =>
    c.query<{ key: string; params: Record<string, unknown> }>(
      `select key, params from platform.alerts
        where key like $1 and resolved_at is null order by key`,
      [`isolation_defect:t11d\\_${SUFFIX}\\_%`],
    ),
  );

describe('runIsolationCheck', () => {
  it('stores the row, opens isolation_defect at once and resolves it on the next clean check', async () => {
    const since = Date.now();
    const { probe, calls } = fakeProbe();
    const check = await runIsolationCheck({
      now: NOW,
      databaseIds: IDS,
      cursorPrefix: PREFIX,
      probe,
      deps: { env: ENV },
    });
    // No role: the probe opens each database by its reach.
    expect(calls).toEqual(IDS.map((id) => ({ databaseIds: [id] })));
    expect(check.ok).toBe(false);
    expect(check.databases).toEqual([
      {
        id: DB.defect,
        relations: 4,
        defects: [{ code: 'rls_off', relation: 'tenant.things', detail: 'row security is off' }],
      },
      { id: DB.clean, relations: 4, defects: [] },
      { id: DB.error, relations: 0, defects: [], error: 'ECONNREFUSED' },
    ]);
    const rows = await rowsOf(IDS);
    expect(rows.map((r) => [r.id, r.ok])).toEqual([[check.id, false]]);
    expect(rows[0]?.databases).toEqual(check.databases);
    // The error is stored by its code; its message (with a value) is nowhere.
    expect(JSON.stringify(rows)).not.toContain(SECRET);

    const open = await openAlerts();
    expect(open).toEqual([
      {
        key: `isolation_defect:${DB.defect}`,
        params: { databaseId: DB.defect, defects: 1, checkId: check.id },
      },
      {
        key: `isolation_defect:${DB.error}`,
        params: { databaseId: DB.error, defects: 1, checkId: check.id },
      },
    ]);
    expect(JSON.stringify(open)).not.toContain(SECRET);
    // Critical: emailed through deps.env only.
    const inbox = await readFakeInboxSince(MAIL, since);
    expect(inbox).toHaveLength(2);
    expect(process.env.ALERT_EMAILS ?? '').not.toContain(MAIL);

    // The lease is released.
    expect(await readCursor(`${PREFIX}.isolation.running`)).toMatchObject({ holder: null });

    const clean = fakeProbe({ defects: false });
    const next = await runIsolationCheck({
      now: at(3600),
      databaseIds: [DB.defect, DB.clean],
      cursorPrefix: PREFIX,
      probe: clean.probe,
      deps: { env: ENV },
    });
    expect(next.ok).toBe(true);
    // The defect is resolved; the database that could not be probed was not checked again.
    expect((await openAlerts()).map((a) => a.key)).toEqual([`isolation_defect:${DB.error}`]);
    expect(await readFakeInboxSince(MAIL, since)).toHaveLength(2);
  });

  it('keeps the reason of a database the probe names as not reached', async () => {
    const id = `t11d_${SUFFIX}_off`;
    const answer = async (reason: string) => {
      const check = await runIsolationCheck({
        now: at(7200),
        databaseIds: [id],
        cursorPrefix: PREFIX,
        probe: async () => ({
          ok: false,
          checkedAt: NOW.toISOString(),
          durationMs: 1,
          databases: [],
          unreached: [{ id, reason }],
        }),
        deps: { env: {} },
      });
      expect(check.ok).toBe(false);
      return check.databases;
    };
    const row = { id, relations: 0, defects: [] };
    expect(await answer('ECONNREFUSED')).toEqual([{ ...row, error: 'ECONNREFUSED' }]);
    expect(await answer('no credential')).toEqual([{ ...row, error: 'no_credential' }]);
  });

  it('throws IsolationRunningError and writes nothing while another check holds the lease', async () => {
    const other = newId();
    const lease = `${PREFIX}.isolation.running`;
    expect(await takeLease(lease, other, { now: NOW, seconds: 600 })).toBe(true);
    const before = await rowsOf(IDS);
    try {
      const { probe, calls } = fakeProbe();
      await expect(
        runIsolationCheck({ now: at(60), databaseIds: IDS, cursorPrefix: PREFIX, probe }),
      ).rejects.toBeInstanceOf(IsolationRunningError);
      expect(calls).toEqual([]);
      expect(await rowsOf(IDS)).toEqual(before);

      // The part does not claim the hour while the lease is held.
      const p = `${PREFIX}h`;
      expect(await takeLease(`${p}.isolation.running`, other, { now: NOW, seconds: 600 })).toBe(
        true,
      );
      const summary = await runFleetTick({
        budgetMs: 20_000,
        now: NOW,
        cursorPrefix: p,
        parts: [isolationPart({ probe, databaseIds: IDS })],
      });
      expect(summary.parts.isolation).toMatchObject({ ran: false, units: 0 });
      for (const id of IDS) expect(await readCursor(`${p}.isolation:${id}`)).toBeNull();
      expect(calls).toEqual([]);
      await releaseLease(`${p}.isolation.running`, other);
    } finally {
      await releaseLease(lease, other);
    }
  });
});

describe('isolationPart', () => {
  it('runs once an hour; with less than 6 seconds left it neither runs nor claims the hour', async () => {
    const p = `${PREFIX}p`;
    const ids = [DB.clean];
    const { probe, calls } = fakeProbe();
    const part = isolationPart({ probe, databaseIds: ids, alert: { env: ENV } });
    const t = 0;
    const tick = (now: Date, budgetMs: number) =>
      runFleetTick({ budgetMs, now, clock: () => t, cursorPrefix: p, parts: [part] });

    const short = await tick(NOW, ISOLATION_MIN_LEFT_MS - 1);
    expect(short.parts.isolation).toEqual({ ran: false, units: 0, detail: { stopped: 'budget' } });
    expect(short.stoppedEarly).toBe(true);
    expect(await readCursor(`${p}.isolation:${DB.clean}`)).toBeNull();
    expect(calls).toHaveLength(0);

    // The next tick with time runs it; two at once run it once.
    const both = await Promise.all([tick(at(10), 20_000), tick(at(10), 20_000)]);
    expect(calls).toHaveLength(1);
    expect(both.map((s) => s.parts.isolation?.units).sort()).toEqual([0, 1]);
    expect(await readCursor(`${p}.isolation:${DB.clean}`)).toEqual({ slot: '2026-12-17T10' });

    // Later in the same hour: nothing; the next hour: once more.
    await tick(at(3000), 20_000);
    expect(calls).toHaveLength(1);
    const next = await tick(at(3600), 20_000);
    expect(next.parts.isolation).toMatchObject({ ran: true, units: 1, detail: { ok: 1 } });
    expect(calls).toHaveLength(2);
  });
});

describe('the real probe', () => {
  // The settings of the databases under test and of the whole server; the scratch databases of other files come and go.
  const SETTINGS = `select r.rolname, s.setdatabase::text as db, s.setconfig::text as config
      from pg_db_role_setting s join pg_roles r on r.oid = s.setrole
     where r.rolname in ('erp_admin', 'erp_client', 'erp_dispatch', 'erp_migrator')
       and (s.setdatabase = 0 or s.setdatabase in (select d.oid from pg_database d
             where d.datname = current_database() or d.datname = any($1::text[])))
     order by 1, 2, 3`;

  it('leaves no tenant on a pooled connection of the admin role and no role setting changed', async () => {
    const databases = tenantDatabases();
    const roleSettings = () =>
      withConn('migrator', 'platform', (c) => c.query(SETTINGS, [databases.map((db) => db.name)]));
    const before = await roleSettings();
    const real = databases[0]?.id ?? 'main';
    const own = `t11d_${SUFFIX}_real`;
    // The real probe on a test database, without schemas (the role and privilege checks still
    // run), reported under this file's own id so its row and alert are this file's.
    const probe = async (o: IsolationProbeOptions = {}): Promise<IsolationReport> => {
      const report = await probeIsolation({ ...o, databaseIds: [real], schemas: [] });
      return { ...report, databases: report.databases.map((d) => ({ ...d, id: own })) };
    };
    const check = await runIsolationCheck({
      now: at(7200),
      databaseIds: [own],
      cursorPrefix: `${PREFIX}r`,
      probe,
      deps: { env: {} },
    });
    // Whatever the report says (other files make roles of their own), it was stored.
    expect(check.databases.map((d) => [d.id, d.error])).toEqual([[own, undefined]]);
    expect((await rowsOf([own])).map((r) => r.id)).toEqual([check.id]);

    for (const db of databases) {
      const settings = await Promise.all(
        Array.from({ length: 10 }, () =>
          poolProbe<{ t: string | null }>(
            db.id,
            "select current_setting('app.tenant_id', true) as t, pg_sleep(0.05)",
            'admin',
          ),
        ),
      );
      // Not left idle beside the pools of the other test processes.
      await closeTenantPool(db.id, 'admin');
      expect(settings.flat().map((r) => r.t ?? '')).toEqual(settings.map(() => ''));
    }
    expect(await roleSettings()).toEqual(before);
  });
});
