// TAB2 attack 9 (TAB2S09): who of the staff reads the figures of a test, and what is left behind. The
// two procedures are `experiments.report` and `experiments.forecast`; every test here holds a total and a
// stored forecast with a number that stands nowhere else, so an answer that tells a figure is found by it.
// Which role may call which procedure is attacked in permissions.test.ts; the other attacks on the figures
// stand in packages/server/test/isolation/experiment-figures.test.ts.
import { STAFF_PERMISSIONS } from '@erp/api-contract-admin';
import { authDb, getTenantDb, setDbRole } from '@erp/db';
import { newId } from '@erp/db/id';
import {
  closeConnections,
  grantTenantFeature,
  purgeTenant,
  restoreProcessEnv,
  withConn,
} from '@erp/db/testing';
import { putTenantTotals } from '@erp/server/experiments';
import { seedTenant, testApp } from '@erp/server/testing';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { GOOD, HANDED_TEST, paid } from '../../../server/test/experiments/handed-totals.ts';
import { deleteIndexRows, plantTest } from '../../../server/test/experiments/planted-tests.ts';
import {
  deletePlatformTests,
  storedPlatformTest,
} from '../../../server/test/experiments/platform-tests.ts';
import { standIns, useStandInKinds } from '../../../server/test/experiments/stand-in-kinds.ts';
import { putPlatformTotals } from '../../src/experiments/index.ts';
import { clearStaffRoleCache } from '../../src/staff-roles.ts';
import { setStaffTenantAccessForTests } from '../../src/tenant-access.ts';
import { staffApp } from '../../src/testing.ts';
import { tasksOf, useOwnDatabase } from '../staff-tasks/beside.ts';
import { recordFaults } from './faulty-record.ts';
import { deleteFigures } from './figures-platform-home.ts';
import { auditOf, LOOK, NOTHING, OPENED, staffMember, tenantCookies } from './staff-tools.ts';

// This file shares its worker: it starts and ends with fresh modules (vitest.config.ts).
const envBefore = vi.hoisted(() => {
  vi.resetModules();
  return { ...process.env };
});
useOwnDatabase();
afterAll(async () => {
  restoreProcessEnv(envBefore);
  await closeConnections();
  vi.resetModules();
});

vi.mock('@erp/db', async (importOriginal) =>
  (await import('./faulty-record.ts')).faultyRecord(
    await importOriginal<typeof import('@erp/db')>(),
  ),
);

type Json = Record<string, unknown>;
const RUN = newId().replaceAll('-', '').slice(-12);
const READS = ['report', 'forecast'] as const;
const SYSTEM = { userId: null, staffId: null, requestId: 'k1-figures-permissions' };
const AWAY = { code: 'NOT_FOUND' };
/** Roles that hold everything but `experiments.read`, and one that holds nothing. */
const ROLES = {
  others: STAFF_PERMISSIONS.filter((permission) => permission !== 'experiments.read'),
  none: [],
} as const;
const keyOf = (role: keyof typeof ROLES) => `k1fig-${role}-${RUN}`;
const sql = (text: string, params: unknown[]) =>
  withConn('migrator', 'platform', (c) => c.query(text, params));

/** A number no other test of this run has: the money of version `b`, and the days of the forecast. */
let numbers = 7_000_000_000 + Math.floor(Math.random() * 900_000_000);
interface Planted {
  testId: string;
  figure: string;
}
/** What a test holds beside its figures: it has been started, so its forecast is the stored one. */
const testWith = (kind: string, figure: number) => ({
  ...HANDED_TEST,
  id: newId(),
  kind,
  forecast: { daysFor20: figure, daysFor50: null, codes: [], at: new Date().toISOString() },
});

interface Tenant {
  tenantId: string;
  host: string;
  email: string;
  ownerId: string;
}
let undoKinds: () => void;
const tenants: Tenant[] = [];
let a: Tenant;
let b: Tenant;
const platformTests: string[] = [];

async function newTenant(name: string): Promise<Tenant> {
  const email = `owner.${name}${RUN}@example.test`;
  const seeded = await seedTenant({ subdomain: `${name}${RUN}`, plan: 'standard', users: [email] });
  await grantTenantFeature(seeded.tenantId, 'experiments.core');
  const { tenantId, host } = seeded;
  const tenant = { tenantId, host, email, ownerId: seeded.users[email] as string };
  tenants.push(tenant);
  return tenant;
}
async function plantedIn({ tenantId }: Tenant): Promise<Planted> {
  const figure = ++numbers;
  const testId = await plantTest(
    { tenantId, target: 'tenant' },
    testWith(standIns().tenant.key, figure),
  );
  const rows = [...GOOD, ...paid('b', 1, figure)];
  await putTenantTotals(getTenantDb(tenantId), SYSTEM, { testId, source: 'k1', seq: 1, rows });
  return { testId, figure: String(figure) };
}
/** The ids of five tests of A, the one of the case first. */
const fiveOfA = async (): Promise<string[]> => [
  ofA.testId,
  ...(await Promise.all([1, 2, 3, 4].map(() => plantedIn(a)))).map(({ testId }) => testId),
];
async function plantedOnPlatform(): Promise<Planted> {
  const figure = ++numbers;
  const { id } = await storedPlatformTest(testWith(standIns().platform.key, figure));
  platformTests.push(id);
  const rows = [...GOOD, ...paid('b', 1, figure)];
  await authDb('admin').transaction((tx) =>
    putPlatformTotals(tx, { testId: id, source: a.tenantId, seq: 1, rows }),
  );
  return { testId: id, figure: String(figure) };
}

beforeAll(async () => {
  undoKinds = useStandInKinds();
  [a, b] = [await newTenant('k1figa'), await newTenant('k1figb')];
  for (const [role, permissions] of Object.entries(ROLES)) {
    await sql('insert into staff.roles (key, permissions) values ($1, $2::text[])', [
      keyOf(role as keyof typeof ROLES),
      [...permissions],
    ]);
  }
  clearStaffRoleCache();
  setDbRole('admin');
}, 60_000);
let ofA: Planted;
let ofB: Planted;
let ofPlatform: Planted;
beforeEach(async () => {
  [ofA, ofB, ofPlatform] = [await plantedIn(a), await plantedIn(b), await plantedOnPlatform()];
});
afterEach(() => {
  setStaffTenantAccessForTests(null);
  recordFaults.access = false;
  recordFaults.tenant = false;
  recordFaults.staffAudit = false;
});
afterAll(async () => {
  setDbRole('client');
  undoKinds();
  await deleteFigures(platformTests);
  await deletePlatformTests();
  await deleteIndexRows(tenants.map(({ tenantId }) => tenantId));
  const roles = [(Object.keys(ROLES) as (keyof typeof ROLES)[]).map(keyOf)];
  await sql('delete from staff."user" where role_key = any($1::text[])', roles);
  await sql('delete from staff.roles where key = any($1::text[])', roles);
  clearStaffRoleCache();
  for (const { tenantId } of tenants) await purgeTenant(tenantId);
});

/** The answer tells no figure of any test here. */
function tellsNothing(data: unknown, what: string): void {
  for (const { figure } of [ofA, ofB, ofPlatform]) {
    expect(JSON.stringify(data), what).not.toContain(figure);
  }
}

describe('attack 9, the staff and the figures', () => {
  it('TAB2 attack 9: support reads the figures of the test it names, and the tenant holds one record of the look', async () => {
    const who = staffMember('support');
    for (const [home, { testId, figure }] of [
      [{}, ofPlatform],
      [{ tenantId: a.tenantId }, ofA],
    ] as const) {
      for (const name of READS) {
        const { status, data } = await who.call(name, { ...home, testId });
        expect(status, `${name}: ${JSON.stringify(data)}`).toBe(200);
        expect(JSON.stringify(data), name).toContain(figure);
        for (const other of [ofA, ofB, ofPlatform]) {
          if (other.figure !== figure) expect(JSON.stringify(data)).not.toContain(other.figure);
        }
        // Not which sources there are: one of the platform's is the id of a tenant.
        expect(JSON.stringify(data)).not.toContain(a.tenantId);
      }
      // The platform's own tests leave none.
      const left = 'tenantId' in home ? { staff: [LOOK], tenant: [OPENED, LOOK, OPENED] } : NOTHING;
      expect(await auditOf(a.tenantId, who.staffId)).toEqual(left);
    }
    expect((await auditOf(b.tenantId, who.staffId)).tenant).toEqual([]);
  });

  it('TAB2 attack 9: twenty reads at once leave one record for each member of the staff, in each half', async () => {
    const staff = [staffMember('support'), staffMember('support')];
    // Equal requests of one member at once are one staff task, so each names another test.
    const five = await fiveOfA();
    const answers = await Promise.all(
      Array.from({ length: 20 }, (_, i) =>
        staff[i % 2]?.call(READS[i % 4 < 2 ? 0 : 1], {
          tenantId: a.tenantId,
          testId: five[Math.floor(i / 4)],
        }),
      ),
    );
    for (const answer of answers) expect(answer?.status).toBe(200);
    for (const { staffId } of staff) {
      const { staff: inStaff, tenant: inTenant } = await auditOf(a.tenantId, staffId);
      expect(inStaff).toEqual([LOOK]);
      // The row of each of the ten requests, one of them before the record of the look.
      expect(inTenant[0]).toBe(OPENED);
      expect([...inTenant].sort()).toEqual([LOOK, ...Array.from({ length: 10 }, () => OPENED)]);
    }
  });

  it.each(['others', 'none'] as const)(
    'TAB2 attack 9: a role without experiments.read ("%s") gets no figure and leaves no record',
    async (role) => {
      const who = staffMember(keyOf(role));
      for (const input of [
        { testId: ofPlatform.testId },
        { tenantId: a.tenantId, testId: ofA.testId },
        // Neither does it learn that there is no such test.
        { tenantId: a.tenantId, testId: newId() },
      ]) {
        for (const name of READS) {
          const { status, data } = await who.call(name, input);
          expect(status, name).toBe(403);
          expect(data).toMatchObject({ code: 'FORBIDDEN' });
          tellsNothing(data, name);
        }
      }
      expect(await auditOf(a.tenantId, who.staffId)).toEqual(NOTHING);
      expect(await tasksOf(who.staffId)).toEqual([]);
    },
  );

  // What ten reads at once leave in the tenant: nothing without the row of the request.
  const TEN = Array.from({ length: 10 }, () => OPENED);
  const HALVES: readonly (readonly [keyof typeof recordFaults, readonly string[]])[] = [
    ['access', []],
    ['tenant', TEN],
    ['staffAudit', [LOOK, ...TEN]],
  ];
  it.each(HALVES)(
    'TAB2 attack 9: a read whose record fails in the half "%s" answers no figure, not one of ten at once either',
    async (half, left) => {
      const who = staffMember('support');
      const input = { tenantId: a.tenantId, testId: ofA.testId };
      const five = await fiveOfA();
      recordFaults[half] = true;
      const answers = await Promise.all(
        Array.from({ length: 10 }, (_, i) =>
          who.call(READS[i % 2 ? 1 : 0], { ...input, testId: five[Math.floor(i / 2)] }),
        ),
      );
      for (const { status, data } of answers) {
        expect(status).toBe(500);
        tellsNothing(data, half);
        expect(JSON.stringify(data)).not.toContain('away');
      }
      const refused = await auditOf(a.tenantId, who.staffId);
      expect(refused.staff).toEqual([]);
      expect([...refused.tenant].sort()).toEqual(left);
      recordFaults[half] = false;
      // The next look writes what is missing, once.
      expect((await who.call('report', input)).status).toBe(200);
      const after = await auditOf(a.tenantId, who.staffId);
      expect(after.staff).toEqual([LOOK]);
      const last = left.includes(LOOK) ? [OPENED] : [OPENED, LOOK];
      expect(after.tenant).toEqual([...refused.tenant, ...last]);
    },
  );

  it.each(READS)(
    'TAB2 merge of main: "%s" opens the tenant only after the log row of the request stands in it',
    async (name) => {
      const who = staffMember('support');
      const input = { tenantId: a.tenantId, testId: ofA.testId };
      const steps: string[] = [];
      const found: Promise<{ staff: string[]; tenant: string[] }>[] = [];
      setStaffTenantAccessForTests({
        // Inside the transaction of the row: nothing was handed out and nothing else recorded yet.
        write: async ({ procedure }) => {
          steps.push(`row of ${procedure}`);
          expect(await auditOf(a.tenantId, who.staffId)).toEqual(NOTHING);
        },
        // What another connection sees at the moment the database is handed out.
        opened: ({ tenantId, access }) => {
          steps.push(`opened for ${access}`);
          found.push(auditOf(tenantId, who.staffId));
        },
      });
      const { status, data } = await who.call(name, input);
      expect(status, JSON.stringify(data)).toBe(200);
      expect(JSON.stringify(data)).toContain(ofA.figure);
      expect(steps).toEqual([`row of experiments.${name}`, 'opened for tests_read']);
      expect((await Promise.all(found)).map(({ tenant }) => tenant[0])).toEqual([OPENED]);
      expect(await auditOf(a.tenantId, who.staffId)).toEqual({
        staff: [LOOK],
        tenant: [OPENED, LOOK],
      });
    },
  );

  it.each(READS)(
    'TAB2 merge of main: "%s" is refused when its log row cannot be written, and tells nothing of the tenant',
    async (name) => {
      const who = staffMember('support');
      const opened: string[] = [];
      let tried = 0;
      setStaffTenantAccessForTests({
        write: () => {
          tried += 1;
          throw new Error(`the log row of ${a.tenantId} cannot be written`);
        },
        opened: ({ tenantId }) => void opened.push(tenantId),
      });
      const own = await who.call(name, { tenantId: a.tenantId, testId: ofA.testId });
      // The answer is the same for a test the tenant does not have: it was not looked for.
      const none = await who.call(name, { tenantId: a.tenantId, testId: newId() });
      for (const { status, data } of [own, none]) {
        expect(status).toBe(500);
        tellsNothing(data, name);
        for (const secret of [a.tenantId, a.host, ofA.testId, standIns().tenant.key, 'log row']) {
          expect(JSON.stringify(data)).not.toContain(secret);
        }
      }
      expect(tried).toBe(2);
      expect(opened).toEqual([]);
      expect(await auditOf(a.tenantId, who.staffId)).toEqual(NOTHING);
    },
  );

  it('TAB2 attack 9: a test asked for in a home that is not its own is not found, and its tenant is not looked into', async () => {
    const who = staffMember('support');
    for (const input of [
      { tenantId: a.tenantId, testId: ofB.testId },
      { tenantId: a.tenantId, testId: ofPlatform.testId },
      { testId: ofB.testId },
      { tenantId: newId(), testId: ofB.testId },
    ]) {
      for (const name of READS) {
        const { status, data } = await who.call(name, input);
        expect(status, `${name}: ${JSON.stringify(input)}`).toBe(404);
        expect(data).toMatchObject(AWAY);
        tellsNothing(data, name);
      }
    }
    // A was looked into, B was not, though its test was named.
    expect((await auditOf(a.tenantId, who.staffId)).tenant).toEqual([
      OPENED,
      LOOK,
      OPENED,
      OPENED,
      OPENED,
    ]);
    expect((await auditOf(b.tenantId, who.staffId)).tenant).toEqual([]);
  });

  it('TAB2 attack 9: a session of the client app and a support session inside the tenant reach neither procedure', async () => {
    const { cookies, staffId } = await tenantCookies(a);
    const staff = staffApp({ reportError: () => {} });
    const app = testApp();
    for (const [who, cookie] of Object.entries(cookies)) {
      const session = cookie ? { cookie } : null;
      if (session) {
        // It is a working session, of the tenant's app.
        expect((await app.as(session, a.host).call('me.get')).status, who).toBe(200);
      }
      for (const name of READS) {
        const path = `experiments.${name}`;
        const input: Json = { tenantId: a.tenantId, testId: ofA.testId };
        const atStaff = await staff.call(path, input, cookie);
        expect(atStaff.status, `${who}: ${path}`).toBe(401);
        const atHome = await app.as(session, a.host).call(path, input);
        expect(atHome.status, `${who}, own app: ${path}`).toBe(404);
        for (const { data } of [atStaff, atHome]) tellsNothing(data, `${who}: ${path}`);
      }
    }
    expect(await auditOf(a.tenantId, staffId)).toEqual(NOTHING);
  });
});
