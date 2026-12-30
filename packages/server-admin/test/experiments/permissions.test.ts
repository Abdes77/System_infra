// TAB1 attack 9 (TAB1S11): what a member of the staff may do with the tests of real visitors, by the
// permissions of the role alone, written apart from the procedures. Roles are rows of `staff.roles`
// as staff edit them, read by the gate's own reader; the audit rows are those of the real log. The
// other attacks stand in packages/server/test/isolation/experiments.test.ts.

import {
  type AdminMeta,
  adminContract,
  contractToJson,
  STAFF_PERMISSIONS,
} from '@erp/api-contract-admin';
import { setDbRole } from '@erp/db';
import { newId } from '@erp/db/id';
import { grantTenantFeature, purgeTenant, withConn } from '@erp/db/testing';
import { seedTenant, testApp } from '@erp/server/testing';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import {
  asTenantOwner,
  deleteIndexRows,
  plantTest,
} from '../../../server/test/experiments/planted-tests.ts';
import {
  deletePlatformTests,
  storedPlatformTest,
} from '../../../server/test/experiments/platform-tests.ts';
import { standIns, useStandInKinds } from '../../../server/test/experiments/stand-in-kinds.ts';
import { clearStaffRoleCache, tableRolePermissions } from '../../src/staff-roles.ts';
import { adminTestApp, staffApp } from '../../src/testing.ts';
import { recordFaults } from './faulty-record.ts';
import { deleteTests } from './platform-home.ts';
import {
  auditOf as auditIn,
  LOOK,
  MOVED,
  NOTHING,
  OPENED,
  staffMember,
  tenantCookies,
} from './staff-tools.ts';
import { testInput } from './stories/input.ts';

vi.mock('@erp/db', async (importOriginal) =>
  (await import('./faulty-record.ts')).faultyRecord(
    await importOriginal<typeof import('@erp/db')>(),
  ),
);

type Json = Record<string, unknown>;
type Home = 'platform' | 'tenant';
const HOMES: readonly Home[] = ['platform', 'tenant'];
const RUN = newId().replaceAll('-', '').slice(-12);
const MARK = `mark${RUN}`;
const KINDS = { platform: standIns().platform.key, tenant: standIns().tenant.key };
const SHARES = { a: 6000, b: 4000 };

const READS = ['list', 'get', 'events', 'report', 'forecast', 'results'];
const MOVES = ['create', 'start', 'setShares', 'stop', 'switch'];
/**
 * Those of what the AI proposes (track TAB4). Here they are refused with the others; what they answer
 * and leave behind is in propose/procedures.test.ts, which holds the lock of the rows all files share.
 */
const AI_READS = ['proposals.list', 'ai.get'];
const AI_MOVES = ['proposals.decide', 'ai.set'];
const ALL = [...READS, ...MOVES, ...AI_READS, ...AI_MOVES];
/** The roles as rows of `staff.roles`; `support` is the row the migrations seeded. */
const ROLES = {
  manage: ['experiments.read', 'experiments.manage'],
  manageOnly: ['experiments.manage'],
  limitsOnly: ['experiments.limits'],
  neither: STAFF_PERMISSIONS.filter((p) => !p.startsWith('experiments.')),
} as const;
const keyOf = (role: string) =>
  role === 'support' || role === 'owner' ? role : `k1exp-${role.toLowerCase()}-${RUN}`;

const procedures = contractToJson(adminContract).procedures.map((p) => ({
  path: p.path,
  permission: (p.meta as unknown as AdminMeta).permission as string,
}));

const sql = <R extends Json = Json>(text: string, params: unknown[] = []) =>
  withConn('migrator', 'platform', (c) => c.query<R>(text, params));

/** Someone of the staff with this role, whom no log knows yet. */
const member = (role: string) => staffMember(keyOf(role));

let undoKinds: () => void;
let tenantId = '';
let host = '';
let email = '';
let ownerId = '';
const made: string[] = [];

/** A draft and a running test of `home`, each with the mark in its words, and what names them. */
async function targets(home: Home) {
  const words = { kind: KINDS[home], name: `${MARK} name`, subject: `${MARK} ${newId()}` };
  const asDraft = { state: 'draft', startedAt: null, intakeUntil: null, rev: 1 } as const;
  if (home === 'tenant') {
    const t = { tenantId, target: 'tenant' as const };
    const draft = await plantTest(t, { ...words, ...asDraft });
    const running = await plantTest(t, { ...words, subject: `${MARK} ${newId()}` });
    return { at: { tenantId }, draft, running };
  }
  const draft = newId();
  await storedPlatformTest({ ...words, ...asDraft, id: draft });
  const { id: running } = await storedPlatformTest({ ...words, subject: `${MARK} ${newId()}` });
  return { at: {}, draft, running };
}
type Targets = Awaited<ReturnType<typeof targets>>;

/** A valid input of every procedure: what it is refused for is the permission alone. */
function inputs(home: Home, { at, draft, running }: Targets): Record<string, Json> {
  const { goals: _, ...test } = testInput(KINDS[home], { name: `${MARK} new` });
  return {
    list: at,
    get: { ...at, testId: running },
    events: { ...at, testId: running },
    report: { ...at, testId: running },
    forecast: { ...at, testId: running },
    results: at,
    create: { ...test, ...at },
    start: { ...at, testId: draft, rev: 1 },
    setShares: { ...at, testId: running, shares: SHARES },
    stop: { ...at, testId: running, reason: 'an attack' },
    switch: { scope: `kind:k1.${RUN}`, off: true, reason: 'an attack' },
    'proposals.list': at,
    'proposals.decide': { ...at, proposalId: newId(), rev: 1, decision: 'decline' },
    'ai.get': {},
    // Not in whole cents: were the gate open, the row all files share would still not change.
    'ai.set': { rev: 1, on: true, monthMostMicroUsd: 1 },
  };
}

/** The tests of both homes and the switches, as they are stored. */
async function stored(): Promise<string> {
  const tests = await asTenantOwner(
    { tenantId, target: 'tenant' },
    'select to_jsonb(x) as x from tenant.experiments x where tenant_id = $1::uuid order by id',
    [tenantId],
  );
  const platform = await sql(
    `select to_jsonb(x) as x from platform.experiments x
      where name like $1 or subject like $1 order by id`,
    [`%${MARK}%`],
  );
  const switches = await sql(
    'select to_jsonb(x) as x from platform.experiment_switches x where scope like $1',
    [`%${RUN}%`],
  );
  return JSON.stringify([tests, platform, switches]);
}

const auditOf = (staffId: string) => auditIn(tenantId, staffId);

/** Every procedure of `names` is refused as FORBIDDEN, says nothing, and leaves nothing anywhere. */
async function allRefused(role: string, names: readonly string[]): Promise<void> {
  for (const home of HOMES) {
    const target = await targets(home);
    const before = await stored();
    const who = member(role);
    for (const name of names) {
      const { status, data } = await who.call(name, inputs(home, target)[name]);
      expect(status, `${role}, ${home}: ${name}`).toBe(403);
      expect(data).toMatchObject({ code: 'FORBIDDEN' });
      expect(JSON.stringify(data)).not.toContain(MARK);
    }
    expect(await auditOf(who.staffId), `${role}, ${home}`).toEqual(NOTHING);
    expect(await stored(), `${role}, ${home}`).toBe(before);
  }
}
/** `names` in turn are answered. */
async function allAnswered(role: string, names: readonly string[]) {
  for (const home of HOMES) {
    const target = await targets(home);
    const who = member(role);
    for (const name of names) {
      const { status, data } = await who.call(name, inputs(home, target)[name]);
      expect(status, `${role}, ${home}: ${name} ${JSON.stringify(data)}`).toBe(200);
      if (name === 'create') made.push((data as { testId: string }).testId);
    }
  }
}

beforeAll(async () => {
  undoKinds = useStandInKinds();
  email = `owner.k1exp${RUN}@example.test`;
  const seeded = await seedTenant({ subdomain: `k1exp${RUN}`, plan: 'standard', users: [email] });
  ({ tenantId, host } = seeded);
  ownerId = seeded.users[email] as string;
  await grantTenantFeature(tenantId, 'experiments.core');
  for (const [role, permissions] of Object.entries(ROLES)) {
    await sql('insert into staff.roles (key, permissions) values ($1, $2::text[])', [
      keyOf(role),
      [...permissions],
    ]);
  }
  clearStaffRoleCache();
  setDbRole('admin');
}, 60_000);
afterEach(() => {
  recordFaults.access = false;
  recordFaults.tenant = false;
  recordFaults.staffAudit = false;
});
afterAll(async () => {
  setDbRole('client');
  undoKinds();
  await deleteTests(made);
  await deletePlatformTests();
  await deleteIndexRows([tenantId]);
  await sql('delete from platform.experiment_switches where scope like $1', [`%${RUN}%`]);
  await sql('delete from staff.roles where key = any($1::text[])', [Object.keys(ROLES).map(keyOf)]);
  clearStaffRoleCache();
  await purgeTenant(tenantId);
});

describe('attack 9, the staff', () => {
  /** The rows of the reads after the first one. */
  const MORE = READS.slice(1).map(() => OPENED);

  it('TAB1 attack 9: the fifteen procedures are known here, and each names one of the two permissions', () => {
    const own = procedures.filter((p) => p.path.startsWith('experiments.'));
    expect(Object.fromEntries(own.map((p) => [p.path, p.permission]))).toEqual(
      Object.fromEntries([
        ...[...READS, ...AI_READS].map((name) => [`experiments.${name}`, 'experiments.read']),
        ...[...MOVES, ...AI_MOVES].map((name) => [`experiments.${name}`, 'experiments.manage']),
      ]),
    );
  });

  it('TAB1 attack 9: support reads both homes, and each tenant it reads holds the record of the look', async () => {
    for (const home of HOMES) {
      const target = await targets(home);
      const who = member('support');
      const before = await stored();
      for (const name of READS) {
        const { status, data } = await who.call(name, inputs(home, target)[name]);
        expect(status, `${home}: ${name}`).toBe(200);
        if (name === 'get') expect(data).toMatchObject({ id: target.running, state: 'running' });
      }
      expect(await auditOf(who.staffId), home).toEqual(
        // The row of each request, and after the first one the record of the day.
        home === 'tenant' ? { staff: [LOOK], tenant: [OPENED, LOOK, ...MORE] } : NOTHING,
      );
      expect(await stored()).toBe(before);
    }
  });

  it('TAB1 attack 9: support is refused every move, with no audit row', async () => {
    await allRefused('support', [...MOVES, ...AI_MOVES]);
  });

  it('TAB1 attack 9: manage without limits moves a test, and no procedure that needs limits lets it in', async () => {
    await allAnswered('manage', ['create', 'start', 'setShares', 'stop', 'switch', ...READS]);
    // Generated from the contract, so a procedure of track TAB3 is attacked as soon as it is there.
    const who = adminTestApp({
      session: { staffId: newId(), roleKey: keyOf('manage'), secondFactor: true },
      rolePermissions: tableRolePermissions(),
    });
    for (const { path, permission } of procedures) {
      if (ROLES.manage.some((held) => held === permission)) continue;
      const { status } = await who.call(path, {});
      expect(status, `${path} (${permission})`).toBe(403);
    }
  });

  it('TAB1 attack 9: manage without read moves a test and reads none', async () => {
    await allRefused('manageOnly', [...READS, ...AI_READS]);
    await allAnswered('manageOnly', ['start', 'setShares', 'stop']);
  });

  it('TAB1 attack 9: limits alone, and every permission but the three, open none of the fifteen', async () => {
    await allRefused('limitsOnly', ALL);
    await allRefused('neither', ALL);
  });

  it('TAB1 attack 9: a role whose row lost the permission is refused as soon as the row is read again', async () => {
    const target = await targets('tenant');
    const role = keyOf('manage');
    await sql(`update staff.roles set permissions = '{usage.read}' where key = $1`, [role]);
    clearStaffRoleCache();
    try {
      const who = member('manage');
      for (const name of ALL) {
        const { status } = await who.call(name, inputs('tenant', target)[name]);
        expect(status, name).toBe(403);
      }
      expect(await auditOf(who.staffId)).toEqual(NOTHING);
    } finally {
      await sql('update staff.roles set permissions = $2::text[] where key = $1', [
        role,
        [...ROLES.manage],
      ]);
      clearStaffRoleCache();
    }
  });

  // What the twelve refused reads leave in the tenant: nothing without the row of the request; with
  // it, the row of each request, and the record of the day once its tenant's half can be written.
  const OTHERS = Array.from({ length: 2 * READS.length - 1 }, () => OPENED);
  const HALVES: readonly (readonly [keyof typeof recordFaults, readonly string[]])[] = [
    ['access', []],
    ['tenant', [OPENED, ...OTHERS]],
    ['staffAudit', [OPENED, LOOK, ...OTHERS]],
  ];
  it.each(HALVES)(
    'TAB1 attack 9: a read whose record fails in the half "%s" answers nothing of the test',
    async (half, left) => {
      const target = await targets('tenant');
      const who = member('support');
      recordFaults[half] = true;
      for (const name of READS) {
        for (let again = 0; again < 2; again += 1) {
          const { status, data } = await who.call(name, inputs('tenant', target)[name]);
          expect(status, name).toBe(500);
          for (const secret of [MARK, target.running, target.draft, KINDS.tenant, 'away']) {
            expect(JSON.stringify(data), name).not.toContain(secret);
          }
        }
      }
      expect(await auditOf(who.staffId)).toEqual({ staff: [], tenant: left });
      recordFaults[half] = false;
      const { status } = await who.call('get', inputs('tenant', target).get);
      expect(status).toBe(200);
      expect(await auditOf(who.staffId)).toEqual({
        staff: [LOOK],
        tenant: left.includes(LOOK) ? [...left, OPENED] : [...left, OPENED, LOOK],
      });
    },
  );

  it('TAB1 merge of main: a move that is refused after the tenant was opened leaves its row there, one before it nothing', async () => {
    const target = await targets('tenant');
    const who = member('manage');
    const before = await stored();
    // No such test: the tenant was opened to look for it.
    const gone = await who.call('stop', { tenantId, testId: newId(), reason: 'an attack' });
    expect(gone.status).toBe(404);
    expect(await auditOf(who.staffId)).toEqual({ staff: [], tenant: [MOVED] });
    // A malformed id is refused before anything is opened.
    const malformed = await who.call('stop', { tenantId, testId: 'no-id', reason: 'an attack' });
    expect(malformed.status).toBe(422);
    expect(await auditOf(who.staffId)).toEqual({ staff: [], tenant: [MOVED] });
    // The row of the request cannot be written: the move is not made.
    recordFaults.access = true;
    const closed = await who.call('stop', inputs('tenant', target).stop);
    expect(closed.status).toBe(500);
    expect(JSON.stringify(closed.data)).not.toContain(MARK);
    expect(await auditOf(who.staffId)).toEqual({ staff: [], tenant: [MOVED] });
    expect(await stored()).toBe(before);
  });

  it('TAB1 merge of main: sixteen looks and moves of one tenant at once are all answered', async () => {
    // More callers than a pool has connections: a call that held one and asked for a second would
    // wait for ever. Every member is new, so each look writes the record of its day.
    const target = await targets('tenant');
    const input = inputs('tenant', target);
    const readers = Array.from({ length: 8 }, () => member('support'));
    const movers = Array.from({ length: 8 }, () => member('manage'));
    const answers = await Promise.all([
      ...readers.map((who, i) => {
        const name = READS[i % READS.length] as string;
        return who.call(name, input[name]);
      }),
      ...movers.map((who) =>
        who.call('stop', { tenantId, testId: newId(), reason: 'all at once' }),
      ),
    ]);
    expect(answers.map((a) => a.status)).toEqual([
      ...readers.map(() => 200),
      ...movers.map(() => 404),
    ]);
    for (const who of readers) {
      expect(await auditOf(who.staffId)).toEqual({ staff: [LOOK], tenant: [OPENED, LOOK] });
    }
    for (const who of movers) {
      expect(await auditOf(who.staffId)).toEqual({ staff: [], tenant: [MOVED] });
    }
  }, 60_000);

  it('TAB1 attack 9: a session of the client app and a support session inside the tenant reach no procedure', async () => {
    const target = await targets('tenant');
    const input = inputs('tenant', target);
    const before = await stored();
    const { cookies, staffId } = await tenantCookies({ tenantId, host, ownerId, email });
    const staff = staffApp({ reportError: () => {} });
    const app = testApp();
    for (const [who, cookie] of Object.entries(cookies)) {
      if (who !== 'nobody') {
        // It is a working session, of the tenant's app.
        const me = await app.as({ cookie }, host).call('me.get');
        expect(me.status, who).toBe(200);
      }
      for (const name of ALL) {
        const path = `experiments.${name}`;
        const res = await staff.call(path, input[name], cookie);
        expect(res.status, `${who}: ${path}`).toBe(401);
        expect(JSON.stringify(res.data)).not.toContain(MARK);
        // The tenant's own app does not know the procedure at all.
        const own = await app.as(cookie ? { cookie } : null, host).call(path, input[name]);
        expect(own.status, `${who}, own app: ${path}`).toBe(404);
      }
    }
    expect(await auditOf(staffId)).toEqual(NOTHING);
    expect(await stored()).toBe(before);
  });

  it('TAB1 attack 9: a staff session without the second factor reaches no procedure', async () => {
    const target = await targets('platform');
    const app = adminTestApp({
      session: { staffId: newId(), roleKey: 'owner', secondFactor: false as never },
      rolePermissions: tableRolePermissions(),
    });
    for (const name of ALL) {
      const res = await app.call(`experiments.${name}`, inputs('platform', target)[name]);
      expect(res.status, name).toBe(401);
    }
  });
});
