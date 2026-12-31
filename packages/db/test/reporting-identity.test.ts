// TS9A-MERGE review (design part-32 2.13; tenancy.md §4.1): the parts of the check of a reporting
// URL that need a second server. The build machine has one cluster, so the second one is simulated
// where the check looks, in the two fixed statements that ask a side which cluster and which
// server it is; every other statement runs as it is.
// - The cluster's `system_identifier`, the last part of the proof that the URL is a copy of the
//   tenant's own database: one side answers another identifier, or is refused as PostgreSQL
//   refuses a role that may not run `pg_control_system()` (42501) or a server without the function
//   (42883). A copy has the catalog of its database, so one side alone refusing is another cluster
//   and the URL is not used; both sides refusing (a host that hides the function) leaves the other
//   parts of the proof, as before.
// - A server that is not in recovery follows nothing, so it is used only when it is the database
//   itself (the local stand-in): the copy's side answers as a server started at another moment (a
//   promoted standby, a branch, a restored clone). `reporting.replica.test.ts` proves the same on
//   a standby that is really promoted.
// The stand-in is the test database itself; each case has its own `application_name`, because a
// proof is kept for the process per URL.
// First, before anything loads tenant-db.ts: reporting.ts and tenant-db.ts import each other, and
// reporting.ts gets the wrapped `reportingStatement` below only when it is the one that asks for
// tenant-db.ts first. Each case checks that both sides were asked, so it cannot pass unwrapped.
import '../src/reporting.ts';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import type { TenantReadTx, TestTenant } from '../src/contract.ts';
import { getTenantDb, reportingState } from '../src/index.ts';
import type * as TenantDbModule from '../src/tenant-db.ts';
import {
  closeConnections,
  createTestTenant,
  endReportingPools,
  newTenantId,
  purgeTenant,
  reportingStandInEnv,
  setReportingProbeForTests,
} from '../src/testing.ts';

// This file shares its worker: it starts and ends with fresh modules (vitest.config.ts).
vi.hoisted(() => vi.resetModules());
afterAll(async () => {
  vi.unstubAllEnvs();
  await closeConnections();
  vi.resetModules();
});

type Side = 'main' | 'copy';
/** Which side refuses the identifier and with which SQLSTATE; the sides that were asked for it. */
const fault = vi.hoisted(() => ({
  refuse: [] as string[],
  code: '42501',
  /** The sides that answer the identifier of another cluster. */
  other: [] as string[],
  /** Whether the copy's side answers as a server started at another moment. */
  otherServer: false,
  asked: [] as string[],
}));
vi.mock('../src/tenant-db.ts', async (importOriginal) => {
  const real = await importOriginal<typeof TenantDbModule>();
  const reportingStatement: typeof real.reportingStatement = async (
    databaseId,
    env,
    copyUrl,
    text,
    params,
  ) => {
    if (text.includes('pg_control_system')) {
      const side = copyUrl === null ? 'main' : 'copy';
      fault.asked.push(side);
      if (fault.refuse.includes(side)) {
        throw Object.assign(new Error('permission denied for function pg_control_system'), {
          code: fault.code,
        });
      }
      if (fault.other.includes(side)) return [{ id: '1' }];
    }
    if (fault.otherServer && copyUrl !== null && text.includes('pg_postmaster_start_time')) {
      fault.asked.push('server');
      return [{ server: '1' }];
    }
    return real.reportingStatement(databaseId, env, copyUrl, text, params);
  };
  return { ...real, reportingStatement };
});

const REPORTING = { copy: 'reporting' } as const;
const RUN = newTenantId().replaceAll('-', '').slice(-10);
const appOf = async (tx: TenantReadTx) => {
  const [row] = await tx.query<{ app: string }>(
    `select current_setting('application_name') as app`,
  );
  return { app: row?.app, source: tx.source };
};

describe('TS9A: the cluster identifier in the proof of a reporting copy', () => {
  let tenant: TestTenant;
  beforeAll(async () => {
    tenant = await createTestTenant();
  });
  afterEach(async () => {
    fault.refuse = [];
    fault.code = '42501';
    fault.other = [];
    fault.otherServer = false;
    fault.asked = [];
    setReportingProbeForTests(null);
    vi.unstubAllEnvs();
    await endReportingPools();
  });
  afterAll(async () => {
    await purgeTenant(tenant.tenantId);
  });

  /** The state and one read of the tenant with the stand-in `name`, the given sides refusing. */
  async function withStandIn(name: string, refuse: Side[], code = '42501', measured = false) {
    for (const [variable, value] of Object.entries(reportingStandInEnv(tenant.databaseId, name))) {
      vi.stubEnv(variable, value);
    }
    fault.refuse = refuse;
    fault.code = code;
    // The lag is given, so the proof alone decides; `measured`: the real measurement runs.
    setReportingProbeForTests(
      measured ? null : () => ({ usable: true, lagSeconds: 0, asOf: new Date() }),
    );
    const state = await reportingState(tenant.databaseId);
    const seen = await getTenantDb(tenant.tenantId, 'client', REPORTING).read(appOf);
    return { state, seen, asked: [...fault.asked].sort() };
  }

  it('both sides read the same identifier: the copy is used (the baseline)', async () => {
    const name = `erp_rep_id_${RUN}_same`;
    const { state, seen, asked } = await withStandIn(name, []);
    expect(asked).toEqual(['copy', 'main']);
    expect(state).toMatchObject({ usable: true });
    expect(seen).toEqual({ app: name, source: 'reporting' });
  });

  it.each([
    ['the copy may not read it (42501) and the database itself may', ['copy'], '42501'],
    ['the copy has no such function (42883) and the database itself has', ['copy'], '42883'],
    ['the database itself may not read it (42501) and the copy may', ['main'], '42501'],
  ] as const)(
    '%s: another cluster, the URL is refused (error) and the read runs on the database itself',
    async (_what, refuse, code) => {
      const name = `erp_rep_id_${RUN}_${refuse[0]}_${code}`;
      const { state, seen, asked } = await withStandIn(name, [...refuse], code);
      expect(asked).toEqual(['copy', 'main']);
      expect(state).toMatchObject({ usable: false, reason: 'error' });
      expect(seen.app).not.toBe(name);
      expect(seen.source).toBe('main');
    },
  );

  it('both sides read it and the copy answers another identifier: another cluster, the URL is refused (error) and the read runs on the database itself', async () => {
    const name = `erp_rep_id_${RUN}_other`;
    fault.other = ['copy'];
    const { state, seen, asked } = await withStandIn(name, []);
    expect(asked).toEqual(['copy', 'main']);
    expect(state).toMatchObject({ usable: false, reason: 'error' });
    expect(seen.app).not.toBe(name);
    expect(seen.source).toBe('main');
  });

  it('a server that is not in recovery is used only when it is the database itself: the stand-in is, and one started at another moment (a promoted standby, a branch, a restored clone) is refused (error)', async () => {
    const same = `erp_rep_id_${RUN}_server`;
    const itself = await withStandIn(same, [], '42501', true);
    expect(itself.state).toMatchObject({ usable: true, lagSeconds: 0 });
    expect(itself.seen).toEqual({ app: same, source: 'reporting' });

    fault.otherServer = true;
    fault.asked = [];
    const name = `erp_rep_id_${RUN}_fork`;
    const { state, seen, asked } = await withStandIn(name, [], '42501', true);
    expect(asked).toEqual(['copy', 'main', 'server']);
    expect(state).toMatchObject({ usable: false, reason: 'error' });
    expect(seen.app).not.toBe(name);
    expect(seen.source).toBe('main');
  });

  it('neither side may read it (a host that hides the function): the other parts of the proof decide, and the copy is used', async () => {
    const name = `erp_rep_id_${RUN}_none`;
    const { state, seen, asked } = await withStandIn(name, ['main', 'copy']);
    expect(asked).toEqual(['copy', 'main']);
    expect(state).toMatchObject({ usable: true });
    expect(seen).toEqual({ app: name, source: 'reporting' });
  });
});
