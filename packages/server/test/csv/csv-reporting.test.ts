// TS9AS03 (design part 32, 2.14; autobuild SPEC Q32.6): `records.exportCsv` reads through the
// reporting copy when one is configured and usable, with exactly the request's schema, policy and
// actor, and answers `asOf`. The stand-in for the copy is the test database itself under this run's
// `application_name` (`reportingStandInEnv`); the URL is built at run time, never named here.
import type { ConfigObject } from '@erp/config';
import { newId } from '@erp/db/id';
import {
  closeConnections,
  endReportingPools,
  reportingStandInEnv,
  setReportingProbeForTests,
  withConn,
} from '@erp/db/testing';
import { setUserRoles } from '@erp/permissions/server';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { parseCsv } from '../../src/procedures/csv.ts';
import { testApp } from '../../src/testing.ts';
import { grantFeatures, inTenant } from '../print/support.ts';
import {
  AMOUNT,
  answer,
  crmWorkspace,
  DEAL,
  type Member,
  PROBABILITY,
  type Workspace,
} from '../procedures/support.ts';

// This file shares its worker: it starts and ends with fresh modules (vitest.config.ts).
vi.hoisted(() => vi.resetModules());
afterAll(async () => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
  await closeConnections();
  vi.resetModules();
});

/** This run's `application_name` of the stand-in: a connection with it was opened by the copy. */
const NAME = `erp_rep_csv_${newId().replaceAll('-', '').slice(-12)}`;
/** The deals of the workspace: more than two pages of the export (`PAGE` is 200). */
const DEALS = 450;
/** The deals are imported in parts, each in its own hook: a slow machine needs seconds for one. */
const PART = 90;
/** A role that reads deals only with a probability of at least 0.5 and never sees the amount. */
const CONDITIONAL_ROLE = newId();
const conditionalRole: ConfigObject = {
  id: CONDITIONAL_ROLE,
  kind: 'role',
  key: 'x_csv_conditional',
  rev: 1,
  body: {
    name: { en: 'Conditional reader' },
    grants: {},
    rules: {
      [DEAL]: {
        read: {
          allow: true,
          when: { v: 1, root: { op: 'gte', left: { field: PROBABILITY }, right: { value: 0.5 } } },
        },
        fields: { [AMOUNT]: 'hidden' },
      },
    },
  },
} as ConfigObject;
/** Reads every deal; exports none. */
const NO_EXPORT_ROLE = newId();
/** Reads every deal; exports those with a probability of at least 0.3 (more than one page). */
const NARROW_EXPORT_ROLE = newId();
const exportRole = (id: string, key: string, rule: Record<string, unknown>): ConfigObject =>
  ({
    id,
    kind: 'role',
    key,
    rev: 1,
    body: {
      name: { en: key },
      grants: {},
      rules: { [DEAL]: { read: { allow: true }, actions: { export: rule } } },
    },
  }) as ConfigObject;
const exportRoles = [
  exportRole(NO_EXPORT_ROLE, 'x_csv_no_export', { allow: false }),
  exportRole(NARROW_EXPORT_ROLE, 'x_csv_narrow_export', {
    allow: true,
    when: { v: 1, root: { op: 'gte', left: { field: PROBABILITY }, right: { value: 0.3 } } },
  }),
];

interface Exported {
  csv: string;
  rows: number;
  truncated: boolean;
  asOf?: string;
}
interface Report {
  rows: number;
  created: number;
  updated: number;
  failed: number;
  errors: unknown[];
}

let ws: Workspace;
const app = testApp();
const as = (m: Member) => app.as(m.session, ws.host);
const ISO = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/;

const exportCsv = async (m: Member): Promise<Exported> => {
  const res = await answer<Exported>(as(m).call('records.exportCsv', { typeId: DEAL }));
  expect(res.status, JSON.stringify(res.data)).toBe(200);
  return res.data;
};
const importCsv = async (m: Member, csv: string): Promise<Report> => {
  const res = await answer<Report>(
    as(m).call('records.importCsv', { typeId: DEAL, mode: 'create', dryRun: false, csv }),
  );
  expect(res.status, JSON.stringify(res.data)).toBe(200);
  return res.data;
};
/** The CSV of `n` new deals named `<prefix> <i>` from `first` on, with probabilities 0 to 0.9 and an amount. */
const dealsCsv = (prefix: string, n: number, first = 0): string =>
  [
    'name,stage,probability,amount,amount_currency',
    ...Array.from({ length: n }, (_, k) => first + k).map(
      (i) => `${prefix} ${i},lead,${(i % 10) / 10},${i * 100},EUR`,
    ),
  ].join('\r\n');

/** Sets this run's stand-in as the reporting copy of `main`. */
const withCopy = (): void => {
  for (const [name, value] of Object.entries(reportingStandInEnv('main', NAME))) {
    vi.stubEnv(name, value);
  }
};
/** Whether a connection with this run's `application_name` is open on the test database. */
const copyConnections = () =>
  withConn('client', 'tenant', async (c) => {
    const [row] = await c.query<{ n: number }>(
      `select count(*)::int as n from pg_stat_activity
        where application_name = $1 and datname = current_database()`,
      [NAME],
    );
    return row?.n ?? 0;
  });
/** `asOf` is an ISO instant not after `at`. */
const expectAsOf = (out: Exported, at: number): number => {
  expect(out.asOf).toMatch(ISO);
  const asOf = Date.parse(out.asOf as string);
  expect(asOf).toBeLessThanOrEqual(at);
  return asOf;
};

beforeAll(async () => {
  ws = await crmWorkspace('standard', [conditionalRole, ...exportRoles]);
  await grantFeatures(ws.tenantId, ['records.csv']);
  const seedActor = { userId: null, staffId: null, requestId: 'csv-reporting-seed' };
  await setUserRoles(ws.db, seedActor, ws.mover.userId, [CONDITIONAL_ROLE]);
  await setUserRoles(ws.db, seedActor, ws.members.sales.userId, [NO_EXPORT_ROLE]);
  await setUserRoles(ws.db, seedActor, ws.members.viewer.userId, [NARROW_EXPORT_ROLE]);
});
for (let first = 0; first < DEALS; first += PART) {
  beforeAll(async () => {
    const seeded = await importCsv(ws.members.admin, dealsCsv('Seeded', PART, first));
    expect(seeded).toMatchObject({ rows: PART, created: PART, failed: 0 });
  });
}
afterEach(() => {
  setReportingProbeForTests(null);
  vi.unstubAllEnvs();
});
afterAll(async () => {
  setReportingProbeForTests(null);
  vi.unstubAllEnvs();
  await endReportingPools();
});

describe('TS9AS03: the CSV export reads the reporting copy', () => {
  it('the owner: the export through the copy equals the export without one, byte for byte', async () => {
    const plain = await exportCsv(ws.members.admin);
    withCopy();
    const copied = await exportCsv(ws.members.admin);
    expect(copied.csv).toBe(plain.csv);
    expect(copied.rows).toBe(plain.rows);
    expect(copied.truncated).toBe(plain.truncated);
    expect(copied.rows).toBeGreaterThanOrEqual(DEALS);
    expect(parseCsv(copied.csv)[0]).toContain('amount');
    // The copy was really used.
    expect(await copyConnections()).toBeGreaterThan(0);
  });

  it('a member with a hidden field and a read condition: the same file, without the column and the unreadable rows', async () => {
    const plain = await exportCsv(ws.mover);
    withCopy();
    const copied = await exportCsv(ws.mover);
    expect(copied.csv).toBe(plain.csv);
    expect(copied.rows).toBe(plain.rows);
    expect(copied.truncated).toBe(plain.truncated);
    const [header = [], ...rows] = parseCsv(copied.csv);
    expect(header).not.toContain('amount');
    expect(header).not.toContain('amount_currency');
    const at = header.indexOf('probability');
    expect(at).toBeGreaterThan(0);
    expect(rows).toHaveLength(copied.rows);
    expect(copied.rows).toBe(DEALS / 2);
    for (const row of rows) expect(Number(row[at])).toBeGreaterThanOrEqual(0.5);
    expect(await copyConnections()).toBeGreaterThan(0);
  });

  it('a role whose export is refused: FORBIDDEN on the copy too, and nothing is recorded', async () => {
    withCopy();
    const m = ws.members.sales;
    const res = await answer<{ code: string }>(as(m).call('records.exportCsv', { typeId: DEAL }));
    expect([res.status, res.data.code]).toEqual([403, 'FORBIDDEN']);
    const recorded = await inTenant<{ id: string }>(
      ws.tenantId,
      `select id::text as id from tenant.audit_log
        where tenant_id = $1::uuid and action = 'records.exported' and actor_user_id = $2::uuid`,
      [ws.tenantId, m.userId],
    );
    expect(recorded).toEqual([]);
    // It is the export that is refused: the same member reads the deals.
    const read = await answer<{ rows: unknown[] }>(
      as(m).call('records.list', { typeId: DEAL, limit: 5 }),
    );
    expect([read.status, read.data.rows.length]).toEqual([200, 5]);
  });

  it('a role with a narrower export condition: the same file as without a copy, only its rows', async () => {
    const plain = await exportCsv(ws.members.viewer);
    withCopy();
    const copied = await exportCsv(ws.members.viewer);
    expect(copied.csv).toBe(plain.csv);
    expect(copied.rows).toBe(plain.rows);
    expect(copied.truncated).toBe(plain.truncated);
    const [header = [], ...rows] = parseCsv(copied.csv);
    const at = header.indexOf('probability');
    expect(at).toBeGreaterThan(0);
    expect(rows).toHaveLength(copied.rows);
    expect(copied.rows).toBe((DEALS * 7) / 10);
    for (const row of rows) expect(Number(row[at])).toBeGreaterThanOrEqual(0.3);
    expect(await copyConnections()).toBeGreaterThan(0);
  });

  it('asOf is an ISO instant not after the call, on the copy and without one', async () => {
    const plain = await exportCsv(ws.members.admin);
    expectAsOf(plain, Date.now());
    withCopy();
    const copied = await exportCsv(ws.members.admin);
    expectAsOf(copied, Date.now());
  });

  it('with an answer of the copy that changes between pages, asOf is the earliest of them', async () => {
    withCopy();
    const given: Date[] = [];
    const base = Date.now() - 60_000;
    const probe = () => {
      // Each read asks again (the state is otherwise kept 10 s): a later page is older.
      setReportingProbeForTests(probe);
      const asOf = new Date(base - given.length * 7_000);
      given.push(asOf);
      return { usable: true, lagSeconds: 1, asOf };
    };
    setReportingProbeForTests(probe);
    const out = await exportCsv(ws.members.admin);
    expect(given.length).toBeGreaterThanOrEqual(3);
    const earliest = Math.min(...given.map((d) => d.getTime()));
    expect(earliest).toBeLessThan(given[0]?.getTime() ?? 0);
    expect(expectAsOf(out, Date.now())).toBe(earliest);
    expect(out.asOf).toBe(new Date(earliest).toISOString());
  });

  for (const reason of ['lag', 'error'] as const) {
    it(`the copy saying ${reason}: the same file from the database itself, with asOf`, async () => {
      const plain = await exportCsv(ws.mover);
      withCopy();
      vi.spyOn(console, 'warn').mockImplementation(() => {});
      setReportingProbeForTests(() => ({
        usable: false,
        lagSeconds: reason === 'lag' ? 900 : null,
        asOf: new Date(),
        reason,
      }));
      const before = Date.now();
      const out = await exportCsv(ws.mover);
      vi.restoreAllMocks();
      expect(out.csv).toBe(plain.csv);
      expect(out.rows).toBe(plain.rows);
      expect(out.truncated).toBe(plain.truncated);
      // The database itself answered: `asOf` is when its transactions began.
      expect(expectAsOf(out, Date.now())).toBeGreaterThanOrEqual(before - 1_000);
    });
  }

  it('records.importCsv writes as before with the copy configured: created and audited', async () => {
    withCopy();
    const prefix = `Imported ${newId()}`;
    const auditCount = async () => {
      const [row] = await inTenant<{ n: number }>(
        ws.tenantId,
        `select count(*)::int as n from tenant.audit_log where action = 'record.create'`,
      );
      return Number(row?.n ?? 0);
    };
    const before = await auditCount();
    const report = await importCsv(ws.members.admin, dealsCsv(prefix, 3));
    expect(report).toMatchObject({ rows: 3, created: 3, updated: 0, failed: 0, errors: [] });
    expect(await auditCount()).toBe(before + 3);
    const out = await exportCsv(ws.members.admin);
    const names = parseCsv(out.csv).flatMap((row) => row.filter((c) => c.startsWith(prefix)));
    expect(names.sort()).toEqual([`${prefix} 0`, `${prefix} 1`, `${prefix} 2`]);
  });
});
