// The staff rows of the fleet procedures (T11DS04, Q11.48, Q11.50 "K2 rows", and `alerts.resolve`,
// TUI08S12d): no session is 401 on each; the owner and the seeded support role, through a fake
// session and signed in for real, pass the gate on each; a custom role without `fleet.read` is
// refused the four reads, one with `fleet.read` only the three writes, each 403 without an audit
// row; each write that succeeds leaves one `platform.staff_audit` row with its action
// (`alerts.acknowledge` and `alerts.resolve` target `alert:<id>`). `isolation.run` always runs
// through the seam with a fake probe over this file's own database ids and cursor prefix; the
// alerts are this file's own (rule codes `t11d_<suffix>`, and `billing_unattached` about new ids).
import { adminContract, contractToJson } from '@erp/api-contract-admin';
import { newId } from '@erp/db/id';
import { closeConnections, withConn } from '@erp/db/testing';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { changesSomething, type StaffAuditEntry } from '../../src/audit.ts';
import { defineAlertRule, getAlert, raiseAlert } from '../../src/fleet/alerts.ts';
import { setIsolationCheckForTests } from '../../src/fleet/isolation.ts';
import { type StaffTestSession, signInStaff, staffApp } from '../../src/testing.ts';
import { adminTestApp, useOwnDatabase } from '../staff-tasks/beside.ts';
import { fakeIsolationSeam } from './isolation-seam.ts';

// This file shares its worker: it starts and ends with fresh modules (vitest.config.ts).
vi.hoisted(() => vi.resetModules());
useOwnDatabase();
afterAll(async () => {
  await closeConnections();
  vi.resetModules();
});

const SUFFIX = newId().replaceAll('-', '').slice(-10);
const CODE = `t11d_perm${SUFFIX}`;
const seam = fakeIsolationSeam('perm');

const READS = ['fleet.overview', 'fleet.health', 'alerts.list', 'isolation.checks'];
const WRITES = ['alerts.acknowledge', 'alerts.resolve', 'isolation.run'];
const ALL = [...READS, ...WRITES];

/** Inputs each procedure accepts at the gate; `paidId`: the alert to close by hand. */
const inputs = (alertId: string, paidId = newId()): Record<string, unknown> => ({
  'fleet.overview': undefined,
  'fleet.health': { tenantId: newId() },
  'alerts.list': { tenantId: newId() },
  'isolation.checks': { limit: 1 },
  'alerts.acknowledge': { id: alertId },
  'alerts.resolve': { id: paidId, note: 'Refunded in Stripe' },
  'isolation.run': undefined,
});

const RULE = defineAlertRule({
  code: CODE,
  severity: 'info',
  subjectKind: 'tenant',
  everySeconds: 60,
  params: { tenantId: 'uuid' },
  evaluate: async () => [],
});

/** A new open alert of this file. */
async function openAlert(): Promise<string> {
  const tenantId = newId();
  const { alert } = await raiseAlert(
    RULE,
    { key: `${CODE}:${tenantId}`, subjectId: tenantId, params: { tenantId } },
    { now: new Date() },
  );
  return alert.id;
}

/** A new open alert that a person closes, as the billing webhook writes it. */
const PAID_RULE = defineAlertRule({ ...RULE, code: 'billing_unattached', severity: 'critical' });
const paidAbout: string[] = [];
async function openPaidAlert(): Promise<string> {
  const tenantId = newId();
  paidAbout.push(tenantId);
  const { alert } = await raiseAlert(
    PAID_RULE,
    { key: `billing_unattached:${tenantId}`, subjectId: tenantId, params: { tenantId } },
    { now: new Date() },
  );
  return alert.id;
}

const fakeSession = (roleKey: string) => ({
  staffId: newId(),
  roleKey,
  secondFactor: true as const,
});

/** What the procedures wrote; the rows of the staff task behind one are not theirs. */
const auditRowsOf = (staffId: string) =>
  withConn('migrator', 'platform', (c) =>
    c.query<{ action: string; target: string | null }>(
      `select action, target from platform.staff_audit
        where staff_id = $1 and action not like 'staff\\_task.%' order by at`,
      [staffId],
    ),
  );

beforeAll(() => setIsolationCheckForTests(seam.options));

afterAll(async () => {
  setIsolationCheckForTests(null);
  await seam.cleanup();
  await withConn('admin', 'platform', (c) =>
    c.query('delete from platform.alerts where rule = $1 or subject_id = any($2::text[])', [
      CODE,
      paidAbout,
    ]),
  );
}, 30_000);

describe('fleet: the gate', () => {
  it('names fleet.read on the four reads and alerts.manage on the three writes', () => {
    const named = Object.fromEntries(
      contractToJson(adminContract)
        .procedures.filter((p) => /^(fleet|alerts|isolation)\./.test(p.path))
        .map((p) => [p.path, p.meta]),
    );
    expect(named).toEqual({
      ...Object.fromEntries(
        READS.map((p) => [p, { feature: 'admin.core', permission: 'fleet.read' }]),
      ),
      ...Object.fromEntries(
        WRITES.map((p) => [p, { feature: 'admin.core', permission: 'alerts.manage' }]),
      ),
    });
    for (const path of READS) expect(changesSomething(path), path).toBe(false);
    for (const path of WRITES) expect(changesSomething(path), path).toBe(true);
  });

  it('refuses each procedure without a session with 401', async () => {
    const app = adminTestApp({ session: null });
    const given = inputs(newId());
    for (const path of ALL) {
      const res = await app.call(path, given[path]);
      expect(res.status, path).toBe(401);
      expect(res.data, path).toMatchObject({ code: 'UNAUTHENTICATED' });
    }
  });

  for (const role of ['owner', 'support']) {
    it(`a fake ${role} session passes the gate on each procedure`, async () => {
      const written: StaffAuditEntry[] = [];
      const app = adminTestApp({
        session: fakeSession(role),
        audit: async (entry) => void written.push(entry),
      });
      const given = inputs(await openAlert(), await openPaidAlert());
      for (const path of ALL) {
        const res = await app.call(path, given[path]);
        expect(res.status, `${path}: ${JSON.stringify(res.data)}`).not.toBe(401);
        expect(res.status, path).not.toBe(403);
        expect(res.status, path).not.toBe(501);
        expect(res.status, path).toBeLessThan(500);
      }
      // Each write succeeded and left one row each (a row id is written once); the reads none.
      const rows = new Map(written.map((e) => [e.id, e.procedure]));
      expect([...rows.values()].sort()).toEqual([...WRITES].sort());
    });
  }

  it('a role without fleet.read is refused the four reads with 403 and no audit row', async () => {
    const written: StaffAuditEntry[] = [];
    const app = adminTestApp({
      session: fakeSession('custom'),
      rolePermissions: () => ['tenants.read', 'alerts.manage'],
      audit: async (entry) => void written.push(entry),
    });
    const given = inputs(newId());
    for (const path of READS) {
      const res = await app.call(path, given[path]);
      expect(res.status, path).toBe(403);
      expect(res.data, path).toMatchObject({ code: 'FORBIDDEN', status: 403 });
    }
    expect(written).toEqual([]);
  });

  it('a role with fleet.read only reads and is refused the three writes with 403 and no audit row', async () => {
    const written: StaffAuditEntry[] = [];
    const app = adminTestApp({
      session: fakeSession('reader'),
      rolePermissions: () => ['fleet.read'],
      audit: async (entry) => void written.push(entry),
    });
    const alertId = await openAlert();
    const paidId = await openPaidAlert();
    const given = inputs(alertId, paidId);
    for (const path of READS) {
      const res = await app.call(path, given[path]);
      expect(res.status, `${path}: ${JSON.stringify(res.data)}`).not.toBe(403);
      expect(res.status, path).toBeLessThan(500);
    }
    const before = seam.probed.length;
    for (const path of WRITES) {
      const res = await app.call(path, given[path]);
      expect(res.status, path).toBe(403);
      expect(res.data, path).toMatchObject({ code: 'FORBIDDEN', status: 403 });
    }
    expect(written).toEqual([]);
    // Nothing reached the handlers: the alerts are as they were and no check ran.
    expect((await getAlert(alertId))?.acknowledgedAt).toBeNull();
    expect((await getAlert(paidId))?.resolvedAt).toBeNull();
    expect(seam.probed.length).toBe(before);
  });
});

describe('fleet: signed in for real', () => {
  const staff = staffApp();

  for (const role of ['support', 'owner']) {
    describe(role, () => {
      let session: StaffTestSession;
      beforeAll(async () => {
        session = await signInStaff(role);
      });

      it('passes the gate on the four reads and leaves no audit row', async () => {
        const given = inputs(newId());
        for (const path of READS) {
          const res = await staff.call(path, given[path], session.cookie);
          expect(res.status, `${path}: ${JSON.stringify(res.data)}`).not.toBe(401);
          expect(res.status, path).not.toBe(403);
          expect(res.status, path).toBeLessThan(500);
        }
        expect(await auditRowsOf(session.staffId)).toEqual([]);
      });

      it('each write that succeeds leaves one audit row with its action', async () => {
        const alertId = await openAlert();
        const ack = await staff.call('alerts.acknowledge', { id: alertId }, session.cookie);
        expect(ack.status, JSON.stringify(ack.data)).toBe(200);
        expect(ack.data).toMatchObject({ id: alertId, acknowledgedBy: session.staffId });
        const paidId = await openPaidAlert();
        const closed = await staff.call(
          'alerts.resolve',
          { id: paidId, note: 'Refunded in Stripe' },
          session.cookie,
        );
        expect(closed.status, JSON.stringify(closed.data)).toBe(200);
        const run = await staff.call('isolation.run', undefined, session.cookie);
        expect(run.status, JSON.stringify(run.data)).toBe(200);
        const checkId = (run.data as { id: string }).id;
        expect(await auditRowsOf(session.staffId)).toEqual([
          { action: 'alerts.acknowledge', target: `alert:${alertId}` },
          { action: 'alerts.resolve', target: `alert:${paidId}` },
          { action: 'isolation.run', target: `isolation_check:${checkId}` },
        ]);
      });
    });
  }
});
