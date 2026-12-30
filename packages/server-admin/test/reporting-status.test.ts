// `reporting.status` of the staff API (TS9CS06, docs/design/part-32.md 4 "Staff"): for each tenant
// database of the platform whether a reporting copy is set and usable, how far it is behind and why
// it is not used. The answer holds database ids, numbers and times: no tenant, no URL, no host, no
// user or password. A role without `jobs.read` is refused and a read leaves no audit row.
// The stand-in for the copy is the test database itself under this run's `application_name`
// (`reportingStandInEnv`); the URLs are built at run time, never named here. Other test files
// register databases of their own while this one runs, so a comparison with the whole list takes
// the ids that were there before and after the call.
import { newId } from '@erp/db/id';
import {
  closeConnections,
  endReportingPools,
  reportingStandInEnv,
  setReportingProbeForTests,
  withConn,
} from '@erp/db/testing';
import { testApp } from '@erp/server/testing';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { adminTestApp, type StaffTestSession, signInStaff, staffApp } from '../src/testing.ts';
import { COMPANY, COMPANY_FIELDS, crmWorkspace, type Workspace } from './overrides/support.ts';

// This file shares its worker: it starts and ends with fresh modules (vitest.config.ts).
vi.hoisted(() => vi.resetModules());
afterAll(async () => {
  vi.unstubAllEnvs();
  await closeConnections();
  vi.resetModules();
});

interface Entry {
  id: string;
  configured: boolean;
  usable: boolean;
  lagSeconds: number | null;
  asOf: string | null;
  reason: string | null;
}

const RUN = newId().replaceAll('-', '').slice(-12);
/** This run's `application_name` of the stand-in. */
const NAME = `erp_rep_status_${RUN}`;
/** A further tenant database of this run, by id before `main`; no URL of it is configured. */
const FURTHER = `aa${RUN}`;
const MEMBERS = ['asOf', 'configured', 'id', 'lagSeconds', 'reason', 'usable'];
const ISO = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/;

const staff = staffApp();
let owner: StaffTestSession;
let support: StaffTestSession;

const platform = (text: string, params: unknown[] = []) =>
  withConn('migrator', 'platform', (c) => c.query<Record<string, unknown>>(text, params));
const databaseIds = async (): Promise<string[]> =>
  (await platform('select id from platform.databases order by id')).map((r) => String(r.id));

const status = async (cookie = owner.cookie): Promise<Entry[]> => {
  const res = await staff.call('reporting.status', undefined, cookie);
  expect(res.status, JSON.stringify(res.data)).toBe(200);
  expect(Object.keys(res.data as object)).toEqual(['databases']);
  return (res.data as { databases: Entry[] }).databases;
};
const of = (entries: Entry[], id: string): Entry => {
  const found = entries.filter((e) => e.id === id);
  expect(found, id).toHaveLength(1);
  return found[0] as Entry;
};

/** Sets variables for the test and gives back the URLs they hold. */
const setEnv = (vars: Record<string, string>): string[] => {
  for (const [name, value] of Object.entries(vars)) vi.stubEnv(name, value);
  return Object.values(vars);
};
/** The stand-in: `main` itself as `erp_client`. */
const usableCopy = () => setEnv(reportingStandInEnv('main', NAME));
/** A URL that reaches `main`, but as the admin role: not a copy for `erp_client`. */
const wrongRoleCopy = () => setEnv(reportingStandInEnv('main', NAME, 'main', 'admin'));
/** The stand-in's variable with a URL of a host, user, password and database that do not exist. */
const unreachableCopy = (marker: string) =>
  setEnv(
    Object.fromEntries(
      Object.entries(reportingStandInEnv('main', NAME)).map(([name, value]) => {
        const url = new URL(value);
        url.hostname = `host${marker}.invalid`;
        url.username = `user${marker}`;
        url.password = `pass${marker}`;
        url.pathname = `/db${marker}`;
        return [name, url.toString()];
      }),
    ),
  );
const LAG_AS_OF = new Date('2026-12-20T08:15:30.123Z');
/** The stand-in with a probe that says it is 400 s behind. */
const laggingCopy = () => {
  setReportingProbeForTests(() => ({
    usable: false,
    lagSeconds: 400,
    reason: 'lag',
    asOf: new Date(LAG_AS_OF),
  }));
  return usableCopy();
};

beforeAll(async () => {
  owner = await signInStaff('owner');
  support = await signInStaff('support');
  await platform(
    `insert into platform.databases (id, region, note)
     select $1, region, 'reporting status test' from platform.databases where id = 'main'`,
    [FURTHER],
  );
});
beforeEach(() => {
  // No copy from the shell this run was started in.
  for (const name of Object.keys(process.env)) {
    if (name.startsWith('REPORTING_')) vi.stubEnv(name, '');
  }
  setReportingProbeForTests(null);
});
afterEach(async () => {
  setReportingProbeForTests(null);
  vi.unstubAllEnvs();
  await endReportingPools();
});
afterAll(async () => {
  await platform('delete from platform.databases where id = $1', [FURTHER]);
});

describe('reporting.status', () => {
  it('status-none: without a variable every database is not configured, `main` first, then by id', async () => {
    const before = await databaseIds();
    const entries = await status();
    const after = new Set(await databaseIds());

    for (const e of entries) {
      expect(e).toEqual({
        id: e.id,
        configured: false,
        usable: false,
        lagSeconds: null,
        asOf: null,
        reason: 'not_configured',
      });
    }
    const ids = entries.map((e) => e.id);
    expect(ids[0]).toBe('main');
    expect(new Set(ids).size).toBe(ids.length);
    // `FURTHER` is before `main` by id, so `main` was really moved to the front.
    const steady = before.filter((id) => after.has(id));
    expect(steady.indexOf(FURTHER)).toBeLessThan(steady.indexOf('main'));
    expect(ids.filter((id) => steady.includes(id))).toEqual([
      'main',
      ...steady.filter((id) => id !== 'main'),
    ]);
  });

  it('status-usable: the stand-in of `main` is usable with lag 0, and no other database has a copy', async () => {
    usableCopy();
    const from = Date.now();
    const entries = await status();
    const main = of(entries, 'main');
    expect(main).toEqual({
      id: 'main',
      configured: true,
      usable: true,
      lagSeconds: 0,
      asOf: expect.stringMatching(ISO),
      reason: null,
    });
    const asOf = Date.parse(main.asOf as string);
    expect(asOf).toBeGreaterThanOrEqual(from);
    expect(asOf).toBeLessThanOrEqual(Date.now());
    expect(of(entries, FURTHER)).toMatchObject({ configured: false, reason: 'not_configured' });
  });

  it('status-lag: a copy that is behind is not used, with its lag and the time its data reaches', async () => {
    laggingCopy();
    expect(of(await status(), 'main')).toEqual({
      id: 'main',
      configured: true,
      usable: false,
      lagSeconds: 400,
      asOf: LAG_AS_OF.toISOString(),
      reason: 'lag',
    });
  });

  it('status-error: a URL that is not `erp_client` on that database is `error`, without a time', async () => {
    wrongRoleCopy();
    const error = {
      configured: true,
      usable: false,
      lagSeconds: null,
      asOf: null,
      reason: 'error',
    };
    const entries = await status();
    expect(of(entries, 'main')).toEqual({ id: 'main', ...error });
    expect(of(entries, FURTHER)).toMatchObject({ configured: false });
  });

  it('status-error: each database is told on its own; one this process cannot reach is `error`', async () => {
    usableCopy();
    setEnv(reportingStandInEnv(FURTHER, NAME, 'main'));
    const entries = await status();
    expect(of(entries, 'main')).toMatchObject({ usable: true, reason: null });
    expect(of(entries, FURTHER)).toEqual({
      id: FURTHER,
      configured: true,
      usable: false,
      lagSeconds: null,
      asOf: null,
      reason: 'error',
    });
  });

  it('status-roles: owner and support read it without an audit row; no `jobs.read` 403, no session 401', async () => {
    for (const session of [owner, support]) {
      expect(of(await status(session.cookie), 'main').id).toBe('main');
      const rows = await platform(
        'select 1 from platform.staff_audit where staff_id = $1 and action = $2',
        [session.staffId, 'reporting.status'],
      );
      expect(rows).toHaveLength(0);
    }
    const without = adminTestApp({
      session: { staffId: 'staff-1', roleKey: 'nobody', secondFactor: true },
      rolePermissions: () => ['tenants.read', 'usage.read', 'jobs.manage'],
    });
    expect((await without.call('reporting.status')).status).toBe(403);
    expect((await staff.call('reporting.status', undefined, '')).status).toBe(401);
  });
});

describe('reporting.status and what it never holds', () => {
  const MARKER = `marker${RUN}`;
  let ws: Workspace;
  beforeAll(async () => {
    ws = await crmWorkspace();
    const created = await testApp()
      .as(ws.session, ws.host)
      .call('records.create', {
        typeId: COMPANY,
        values: { [COMPANY_FIELDS.name]: `Company ${MARKER}` },
      });
    expect(created.status, JSON.stringify(created.data)).toBe(200);
  }, 60_000);

  const states: [string, string, () => string[]][] = [
    ['usable', 'null', usableCopy],
    ['lag', 'lag', laggingCopy],
    ['error of another role', 'error', wrongRoleCopy],
    ['error of a host that is not there', 'error', () => unreachableCopy(MARKER)],
  ];
  it.each(states)('status-holds-nothing: %s', async (_name, reason, configure) => {
    const [text = ''] = configure();
    const entries = await status();
    // The state is the one this case is about.
    expect(String(of(entries, 'main').reason)).toBe(reason);
    for (const e of entries) expect(Object.keys(e).sort()).toEqual(MEMBERS);

    const url = new URL(text);
    const secret = [url.hostname, url.username, url.password, url.pathname.slice(1)];
    const never = [text, ...secret, NAME, MARKER, ws.tenantId, ws.host, 'postgres'];
    const said = JSON.stringify(entries).toLowerCase();
    for (const word of never) {
      expect(word.length, 'the word is really there to look for').toBeGreaterThan(3);
      expect(said).not.toContain(word.toLowerCase());
    }
  });
});
