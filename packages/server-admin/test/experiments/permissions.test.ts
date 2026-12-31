// TAB1 attack 9 (TAB1S11): what a member of the staff may do with the tests of real visitors, by the
// permissions of the role alone, written apart from the procedures. Roles are rows of `staff.roles`
// as staff edit them, read by the gate's own reader; the audit rows are those of the real log. The
// other attacks stand in packages/server/test/isolation/experiments.test.ts.
//
// TAB3 attack 29 (TAB3S13), at the end: the same for the brake, with something in use that an apply or an
// undo really changes; its other attacks stand in packages/server/test/isolation/experiments-guard.test.ts.

import {
  type AdminMeta,
  adminContract,
  contractToJson,
  STAFF_PERMISSIONS,
} from '@erp/api-contract-admin';
import { type SqlRunner, setDbRole } from '@erp/db';
import { newId } from '@erp/db/id';
import {
  closeConnections,
  createTestTenant,
  grantTenantFeature,
  purgeTenant,
  restoreProcessEnv,
  withConn,
} from '@erp/db/testing';
import { type ApplyFns, registerTenantApply } from '@erp/server/experiments';
import { seedTenant, testApp } from '@erp/server/testing';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { tenantApplies } from '../../../server/src/experiments/tenant-applies.ts';
import {
  asTenantOwner,
  deleteIndexRows,
  plantTest,
} from '../../../server/test/experiments/planted-tests.ts';
import {
  deletePlatformTests,
  storedPlatformTest,
} from '../../../server/test/experiments/platform-tests.ts';
import {
  forgetPricedKinds,
  pricedKind,
  saveList,
} from '../../../server/test/experiments/priced-kinds.ts';
import { standIns, useStandInKinds } from '../../../server/test/experiments/stand-in-kinds.ts';
import { platformApplies, registerPlatformApply } from '../../src/experiments/applies.ts';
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

// This file shares its worker: it starts and ends with fresh modules (vitest.config.ts).
const envBefore = vi.hoisted(() => {
  vi.resetModules();
  return { ...process.env };
});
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
type Home = 'platform' | 'tenant';
const HOMES: readonly Home[] = ['platform', 'tenant'];
const RUN = newId().replaceAll('-', '').slice(-12);
const MARK = `mark${RUN}`;
const KINDS = { platform: standIns().platform.key, tenant: standIns().tenant.key };
const SHARES = { a: 6000, b: 4000 };

/** The reads that show the tests of a tenant when one is named. */
const LOOKS = ['list', 'get', 'events', 'report', 'forecast', 'results', 'applies.list'];
const READS = [...LOOKS, 'kinds.list', 'limits.get', 'limits.history'];
const MOVES = [
  ...['create', 'start', 'setShares', 'stop', 'decide', 'undo', 'switch'],
  'kinds.setMode',
];
const LIMITS = ['limits.save'];
/**
 * Those of what the AI proposes (track TAB4). Here they are refused with the others; what they answer
 * and leave behind is in propose/procedures.test.ts, which holds the lock of the rows all files share.
 */
const AI_READS = ['proposals.list', 'ai.get'];
const AI_MOVES = ['proposals.decide', 'ai.set'];
const ALL = [...READS, ...MOVES, ...LIMITS, ...AI_READS, ...AI_MOVES];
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

/** What an apply of the stand-in kinds does: nothing is in use anywhere, so an undo is always done. */
const FNS: ApplyFns<SqlRunner> = {
  apply: async () => ({ before: null, after: null }),
  undo: async () => 'done',
};
/** What staff put into use without a test, stored in the home; its content has the mark. */
async function plantApply(home: Home): Promise<string> {
  const id = newId();
  const row = [id, KINDS[home], `${MARK} ${newId()}`, JSON.stringify({ was: MARK }), newId()];
  const columns = 'id, kind, subject, before, staff_id, version, after, by, reason';
  const values = `$1::uuid, $2, $3, $4::text::jsonb, $5::uuid, 'ref', 'null', 'staff', '${MARK} why'`;
  if (home === 'platform') {
    await sql(`insert into platform.experiment_applies (${columns}) values (${values})`, row);
  } else {
    await asTenantOwner(
      { tenantId, target: 'tenant' },
      `insert into tenant.experiment_applies (${columns}, tenant_id) values (${values}, $6::uuid)`,
      [...row, tenantId],
    );
  }
  return id;
}

/**
 * A draft, a running and a waiting test of `home` and an apply, each with the mark in its words, what
 * names them, and a kind of its own whose mode and limits nobody has set.
 */
async function targets(home: Home) {
  const words = () => ({ kind: KINDS[home], name: `${MARK} name`, subject: `${MARK} ${newId()}` });
  const asDraft = { state: 'draft', startedAt: null, intakeUntil: null, rev: 1 } as const;
  const plant = async (over: Parameters<typeof plantTest>[1]): Promise<string> => {
    const test = { ...words(), ...over, id: newId() };
    if (home === 'tenant') return plantTest({ tenantId, target: 'tenant' }, test);
    await storedPlatformTest(test);
    return test.id;
  };
  return {
    at: home === 'tenant' ? { tenantId } : {},
    draft: await plant(asDraft),
    running: await plant({}),
    waiting: await plant({ state: 'waits', winner: 'b' }),
    applyId: await plantApply(home),
    kind: pricedKind(home, { key: `k1.${RUN}.${newId().slice(-12)}` }),
  };
}
type Targets = Awaited<ReturnType<typeof targets>>;

/** A valid input of every procedure: what it is refused for is the permission alone. */
function inputs(
  home: Home,
  { at, draft, running, waiting, applyId, kind }: Targets,
): Record<string, Json> {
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
    decide: { ...at, testId: waiting, rev: 2, use: 'keep', reason: 'an attack' },
    undo: { ...at, applyId, reason: 'an attack' },
    'applies.list': at,
    'kinds.list': {},
    'kinds.setMode': { target: kind, mode: 'ai_applies', expectedRev: 0 },
    'limits.get': { kind },
    'limits.history': { kind },
    'limits.save': { kind, values: { price_floor: 5 }, expectedRev: 0, reason: 'an attack' },
  };
}

/** The tests and applies of both homes, the switches, the modes and the limits, as they are stored. */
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
  const applied = await asTenantOwner(
    { tenantId, target: 'tenant' },
    'select to_jsonb(x) as x from tenant.experiment_applies x where tenant_id = $1::uuid order by id',
    [tenantId],
  );
  const like = (table: string, column: string) =>
    sql(
      `select to_jsonb(x) as x from platform.${table} x where ${column} like $1 order by x::text`,
      [`%${RUN}%`],
    );
  const others = [
    await like('experiment_switches', 'scope'),
    await like('experiment_applies', 'subject'),
    await like('experiment_kinds', 'kind'),
    await like('experiment_limit_history', 'kind'),
  ];
  return JSON.stringify([tests, platform, applied, others]);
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
  registerPlatformApply(KINDS.platform, FNS);
  registerTenantApply(KINDS.tenant, FNS);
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
  platformApplies.removeForTests(KINDS.platform);
  tenantApplies.removeForTests(KINDS.tenant);
  await forgetPricedKinds();
  await sql('delete from platform.experiment_limit_history where kind like $1', [`k1.${RUN}.%`]);
  await sql('delete from platform.experiment_applies where subject like $1', [`${MARK}%`]);
  await deleteTests(made);
  await deletePlatformTests();
  await deleteIndexRows([tenantId]);
  await sql('delete from platform.experiment_switches where scope like $1', [`%${RUN}%`]);
  await sql('delete from staff.roles where key = any($1::text[])', [Object.keys(ROLES).map(keyOf)]);
  clearStaffRoleCache();
  await purgeTenant(tenantId);
});

describe('attack 9, the staff', () => {
  it('TAB1 attack 9: the twenty-three procedures are known here, and each names one of the three permissions', () => {
    const own = procedures.filter((p) => p.path.startsWith('experiments.'));
    expect(Object.fromEntries(own.map((p) => [p.path, p.permission]))).toEqual(
      Object.fromEntries([
        ...[...READS, ...AI_READS].map((name) => [`experiments.${name}`, 'experiments.read']),
        ...[...MOVES, ...AI_MOVES].map((name) => [`experiments.${name}`, 'experiments.manage']),
        ...LIMITS.map((name) => [`experiments.${name}`, 'experiments.limits']),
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
        home === 'tenant'
          ? { staff: [LOOK], tenant: [OPENED, LOOK, ...LOOKS.slice(1).map(() => OPENED)] }
          : NOTHING,
      );
      expect(await stored()).toBe(before);
    }
  });

  it('TAB1 attack 9: support is refused every move, every mode and every list of limits, with no audit row', async () => {
    await allRefused('support', [...MOVES, ...LIMITS, ...AI_MOVES]);
  });

  it('TAB1 attack 9: manage without limits moves a test, and no procedure that needs limits lets it in', async () => {
    await allAnswered('manage', [...MOVES, ...READS]);
    await allRefused('manage', LIMITS);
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
    await allAnswered(
      'manageOnly',
      MOVES.filter((name) => name !== 'create'),
    );
  });

  it('TAB1 attack 9: limits alone saves a list and opens nothing else, and every permission but the three opens none of the twenty-three', async () => {
    await allAnswered('limitsOnly', LIMITS);
    await allRefused('limitsOnly', [...READS, ...MOVES, ...AI_READS, ...AI_MOVES]);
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

  // What the refused reads, two of each, leave in the tenant: nothing without the row of the request;
  // with it, the row of each request, and the record of the day once its tenant's half can be written.
  const THE_OTHERS = [...LOOKS, ...LOOKS].slice(1).map(() => OPENED);
  const HALVES: readonly (readonly [keyof typeof recordFaults, readonly string[]])[] = [
    ['access', []],
    ['tenant', [OPENED, ...THE_OTHERS]],
    ['staffAudit', [OPENED, LOOK, ...THE_OTHERS]],
  ];
  it.each(HALVES)(
    'TAB1 attack 9: a read whose record fails in the half "%s" answers nothing of the test',
    async (half, left) => {
      const target = await targets('tenant');
      const who = member('support');
      recordFaults[half] = true;
      for (const name of LOOKS) {
        for (let again = 0; again < 2; again += 1) {
          const { status, data } = await who.call(name, inputs('tenant', target)[name]);
          expect(status, name).toBe(500);
          for (const secret of [MARK, target.running, target.applyId, KINDS.tenant, 'away']) {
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
        const name = LOOKS[i % LOOKS.length] as string;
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

describe('attack 29, the staff and the brake', () => {
  const PRICE = { price: 900, discount: 0 };
  const LIST = {
    ...{ price_floor: 500, discount_most: 50 },
    ...{ test_share_most: 2_000, tests_at_once_most: 100 },
  };
  /** What is in use, by home (a tenant's id or `platform`) and subject. */
  const used = new Map<string, string>();
  const thing = (ref: string) => ({ ref, content: { ...PRICE, words: `${MARK} ${ref}` } });
  const kinds: Record<Home, string> = { platform: '', tenant: '' };
  let other = '';

  const fnsAt = <Tx>(whose: (tx: Tx) => string): ApplyFns<Tx> => ({
    apply: async (tx, { subject, version }) => {
      const at = `${whose(tx)}/${subject}`;
      const before = { ref: used.get(at) ?? 'old' };
      used.set(at, version.ref);
      return { before, after: { ref: version.ref } };
    },
    undo: async (tx, { subject, before, after }) => {
      const at = `${whose(tx)}/${subject}`;
      if (used.get(at) !== (after as { ref: string }).ref) return 'changed_since';
      used.set(at, (before as { ref: string }).ref);
      return 'done';
    },
  });
  /** A kind of `home` whose things are in `used`, with functions of an apply and no saved list. */
  function brakeKind(home: Home, name: string): string {
    const key = pricedKind(home, {
      key: `k1.${RUN}.${name}`,
      current: async (read, subject) => {
        const whose = read.scope === 'tenant' ? read.tenantId : 'platform';
        return thing(used.get(`${whose}/${subject}`) ?? 'old');
      },
    });
    if (home === 'platform')
      registerPlatformApply(
        key,
        fnsAt(() => 'platform'),
      );
    else
      registerTenantApply(
        key,
        fnsAt((tx) => tx.tenantId),
      );
    return key;
  }
  const forgetFns = (home: Home, key: string) =>
    (home === 'platform' ? platformApplies : tenantApplies).removeForTests(key);

  /** A draft, one that runs, one that waits and one whose winner `new` is in use, by its apply. */
  async function brakeOf(home: Home, kind = kinds[home], whose = tenantId) {
    const at = home === 'tenant' ? { tenantId: whose } : {};
    const versions = (['a', 'b'] as const).map((key, i) => ({
      ...{ key, ...thing(['old', 'new'][i] as string) },
      ...{ droppedAt: null, dropCode: null },
    }));
    const [list] = await sql<{ rev: number }>(
      'select limits_rev as rev from platform.experiment_kinds where kind = $1',
      [kind],
    );
    const plant = async (over: Parameters<typeof plantTest>[1]) => {
      const id = newId();
      const subject = `${MARK} ${newId()}`;
      const test = { kind, name: `${MARK} name`, versions, limitsRev: list?.rev ?? 0, ...over };
      if (home === 'tenant') {
        await plantTest({ tenantId: whose, target: 'tenant' }, { ...test, id, subject });
      } else await storedPlatformTest({ ...test, id, subject });
      return { id, subject };
    };
    const seen = await plant({
      ...{ state: 'watching', winner: 'b', watchFrom: new Date().toISOString() },
    });
    used.set(`${home === 'tenant' ? whose : 'platform'}/${seen.subject}`, 'new');
    const applyId = newId();
    const row = [applyId, seen.id, kind, seen.subject, `${MARK} why`];
    const columns = 'id, test_id, kind, subject, version, before, after, by, reason';
    const values = `$1::uuid, $2::uuid, $3, $4, 'b', '{"ref": "old"}', '{"ref": "new"}', 'ai', $5`;
    if (home === 'platform') {
      await sql(`insert into platform.experiment_applies (${columns}) values (${values})`, row);
    } else {
      await asTenantOwner(
        { tenantId: whose, target: 'tenant' },
        `insert into tenant.experiment_applies (${columns}, tenant_id) values (${values}, $6::uuid)`,
        [...row, whose],
      );
    }
    const draft = await plant({ state: 'draft', startedAt: null, intakeUntil: null, rev: 1 });
    const [running, waiting] = [await plant({}), await plant({ state: 'waits', winner: 'b' })];
    return { at, kind, draft, running, waiting, seen: { ...seen, applyId } };
  }
  type Brake = Awaited<ReturnType<typeof brakeOf>>;
  /** Everything that puts something into use, takes it back, or says what may be. */
  const writes = ({ at, kind, draft, running, waiting, seen }: Brake): [string, Json][] => {
    const reason = 'an attack';
    return [
      ['start', { ...at, testId: draft.id, rev: 1 }],
      ['setShares', { ...at, testId: running.id, shares: { a: 9000, b: 1000 } }],
      ['decide', { ...at, testId: running.id, rev: 2, use: 'b', reason }],
      ['decide', { ...at, testId: running.id, rev: 2, use: 'keep', reason }],
      ['decide', { ...at, testId: waiting.id, rev: 2, use: 'b', reason }],
      ['decide', { ...at, testId: waiting.id, rev: 2, use: 'keep', reason }],
      ['undo', { ...at, applyId: seen.applyId, reason }],
      ['stop', { ...at, testId: seen.id, reason }],
      ['kinds.setMode', { target: kind, mode: 'staff_first', expectedRev: 1 }],
      ['kinds.setMode', { target: 'family:price', mode: 'staff_first', expectedRev: 0 }],
      ['switch', { scope: `kind:${kind}`, off: true, reason }],
      ['limits.save', { kind, values: { price_floor: 1 }, expectedRev: 1, reason }],
    ];
  };
  const everything = async () => [await stored(), JSON.stringify([...used])];
  const listOf = (kind: string) =>
    sql(
      `select k.mode, k.limits, k.limits_rev, k.confirmed_by is not null as confirmed,
              (select count(*)::int from platform.experiment_limit_history h where h.kind = k.kind) as lists
         from platform.experiment_kinds k where k.kind = $1`,
      [kind],
    );

  beforeAll(async () => {
    for (const home of HOMES) {
      kinds[home] = brakeKind(home, `brake_${home}`);
      await saveList(kinds[home], LIST);
    }
    other = (await createTestTenant()).tenantId;
    await grantTenantFeature(other, 'experiments.core');
  });
  afterAll(async () => {
    for (const home of HOMES) forgetFns(home, kinds[home]);
    await deleteIndexRows([other]);
    await purgeTenant(other);
  });

  it('TAB3 attack 29: support puts nothing into use, takes nothing back and says nothing of what may be', async () => {
    for (const home of HOMES) {
      const brake = await brakeOf(home);
      const who = member('support');
      const before = await everything();
      for (const [name, input] of writes(brake)) {
        const { status, data } = await who.call(name, input);
        expect(status, `${home}: ${name}`).toBe(403);
        expect(JSON.stringify(data)).not.toContain(MARK);
      }
      expect(await everything()).toEqual(before);
      expect(await auditOf(who.staffId)).toEqual(NOTHING);
    }
  });

  it('TAB3 attack 29: manage without limits moves what is in use and saves no limit, not through a start, a decision or a mode', async () => {
    for (const home of HOMES) {
      const bare = brakeKind(home, `bare_${home}`);
      try {
        const [full, none] = [await brakeOf(home), await brakeOf(home, bare)];
        const who = member('manage');
        const before = await listOf(full.kind);
        const smuggled = {
          ...{ values: LIST, limits: LIST, limitsRev: 9, confirmed: true },
          ...{ waived: ['price_floor'], expectedRev: 0 },
        };
        const at = home === 'tenant' ? tenantId : 'platform';
        for (const { kind, at: of, draft, running, waiting } of [none, full]) {
          const reason = 'an attack';
          const answered = new Set<string>();
          for (const more of [smuggled, {}]) {
            for (const [name, input] of [
              ['limits.save', { kind, values: LIST, expectedRev: 0, reason }],
              [
                'kinds.setMode',
                { target: kind, mode: 'ai_applies', expectedRev: kind === bare ? 0 : 1 },
              ],
              ['start', { ...of, testId: draft.id, rev: 1 }],
              ['decide', { ...of, testId: running.id, rev: 2, use: 'b', reason }],
              ['decide', { ...of, testId: waiting.id, rev: 2, use: 'b', reason }],
            ] as const) {
              const { status } = await who.call(name, { ...input, ...more });
              if (status === 200) answered.add(name);
              if (name === 'limits.save') expect(status).toBe(403);
              // Without a value for its limits no version of the kind comes into use.
              if (name === 'decide' && kind === bare) expect(status).toBeGreaterThanOrEqual(400);
            }
          }
          // Each of them was really made for the kind that has its list.
          if (kind !== bare)
            expect([...answered].sort()).toEqual(['decide', 'kinds.setMode', 'start']);
          const isIn = (subject: string) => used.get(`${at}/${subject}`) === 'new';
          expect([isIn(running.subject), isIn(waiting.subject)]).toEqual(
            kind === bare ? [false, false] : [true, true],
          );
        }
        // Of the kind with a list its mode alone is another one; the other has no value and no history.
        expect(await listOf(full.kind)).toEqual([{ ...before[0], mode: 'ai_applies' }]);
        for (const row of await listOf(bare)) {
          expect(row).toMatchObject({ limits: {}, limits_rev: 0, confirmed: false, lists: 0 });
        }
      } finally {
        forgetFns(home, bare);
      }
    }
  });

  it('TAB3 attack 29: limits without manage saves a list, and moves no mode, no test and nothing in use', async () => {
    for (const home of HOMES) {
      const kind = brakeKind(home, `list_${home}`);
      try {
        await saveList(kind, LIST);
        const brake = await brakeOf(home, kind);
        const who = member('limitsOnly');
        const before = await everything();
        for (const [name, input] of writes(brake)) {
          if (name === 'limits.save') continue;
          expect((await who.call(name, input)).status, `${home}: ${name}`).toBe(403);
        }
        expect((await who.call('applies.list', brake.at)).status).toBe(403);
        expect(await everything()).toEqual(before);
        // A list that what is in use breaks: refused on the platform, where it says what. Of a tenant's
        // things it says nothing, and leaves them to the watch.
        const save = (price_floor: number, more: Json = {}) =>
          who.call('limits.save', {
            ...{ kind, values: { ...LIST, price_floor }, expectedRev: 1, reason: 'an attack' },
            ...more,
          });
        const { status, data } = await save(5000);
        expect(status).toBe(home === 'platform' ? 409 : 200);
        if (home === 'tenant') expect(JSON.stringify(data)).not.toContain(MARK);
        else {
          expect(await everything()).toEqual(before);
          expect((await save(600)).status).toBe(200);
        }
        // Whatever else such a request says, it saves limits alone.
        await save(600, { expectedRev: 2, mode: 'ai_applies', off: true, kinds: [kinds[home]] });
        const [row] = await listOf(kind);
        expect(row).toMatchObject({ mode: null });
        expect(row?.limits_rev).toBeGreaterThanOrEqual(2);
        expect(JSON.stringify([...used])).toBe(before[1]);
      } finally {
        forgetFns(home, kind);
      }
    }
  });

  it.each(['access', 'tenant', 'staffAudit'] as const)(
    'TAB3 attack 29: a list of applies, a decision and an undo whose record fails in the half "%s" show nothing and move nothing',
    async (half) => {
      const brake = await brakeOf('tenant');
      const { at, running, waiting, seen } = brake;
      const who = member('manage');
      const before = await everything();
      const calls: [string, Json][] = [
        ['applies.list', at],
        ['applies.list', { ...at, testId: seen.id }],
        ...writes(brake).filter(([name]) => name === 'decide' || name === 'undo'),
      ];
      recordFaults[half] = true;
      for (const [name, input] of [...calls, ...calls]) {
        const { status, data } = await who.call(name, input);
        expect(status, name).toBe(500);
        for (const secret of [MARK, seen.id, seen.applyId, running.id, kinds.tenant, 'away']) {
          expect(JSON.stringify(data), name).not.toContain(secret);
        }
      }
      expect(await everything()).toEqual(before);
      recordFaults[half] = false;
      // The same calls, once the record can be written.
      const list = await who.call('applies.list', at);
      expect(JSON.stringify(list.data)).toContain(seen.applyId);
      const reason = 'a control';
      const use = { ...at, testId: waiting.id, rev: 2, use: 'b', reason };
      expect((await who.call('decide', use)).status).toBe(200);
      expect(used.get(`${tenantId}/${waiting.subject}`)).toBe('new');
      expect((await who.call('undo', { ...at, applyId: seen.applyId, reason })).status).toBe(200);
      expect(used.get(`${tenantId}/${seen.subject}`)).toBe('old');
    },
  );

  it('TAB3 attack 29: with no tenant or another one a test and an apply are not found, and a cursor of another list shows no row of it', async () => {
    const [ofTenant, ofOther, ofPlatform] = [
      await brakeOf('tenant'),
      await brakeOf('tenant', kinds.tenant, other),
      await brakeOf('platform'),
    ];
    const who = member('manage');
    const homes = [{}, { tenantId: other }, { tenantId }];
    const before = await everything();
    const ofB = () =>
      asTenantOwner(
        { tenantId: other, target: 'tenant' },
        `select to_jsonb(e) as test, to_jsonb(a) as apply from tenant.experiments e
           left join tenant.experiment_applies a on a.tenant_id = e.tenant_id and a.test_id = e.id
          where e.tenant_id = $1::uuid order by e.id`,
        [other],
      );
    const others = await ofB();
    for (const [i, brake] of [ofPlatform, ofOther, ofTenant].entries()) {
      for (const [j, at] of homes.entries()) {
        if (i === j) continue;
        for (const [name, input] of writes(brake)) {
          if (name.includes('.') || name === 'switch') continue;
          const { tenantId: _, ...rest } = input as { tenantId?: string };
          const { status, data } = await who.call(name, { ...rest, ...at });
          expect(status, `${i} ${j} ${name}`).toBe(404);
          expect(JSON.stringify(data)).not.toContain(MARK);
        }
        const list = await who.call('applies.list', { ...at, testId: brake.seen.id });
        expect(list).toMatchObject({ status: 200, data: { rows: [], nextCursor: null } });
      }
    }
    expect(await everything()).toEqual(before);
    expect(await ofB()).toEqual(others);

    // More than one page in the tenant, all older than the others' applies.
    await asTenantOwner(
      { tenantId, target: 'tenant' },
      `insert into tenant.experiment_applies
         (tenant_id, id, kind, subject, version, before, after, by, staff_id, reason, at)
       select $1::uuid, gen_random_uuid(), $2, $3 || i, 'ref', 'null', 'null', 'staff',
              gen_random_uuid(), 'why', now() + interval '1 hour'
         from generate_series(1, 55) i`,
      [tenantId, kinds.tenant, `${MARK} page `],
    );
    const first = await who.call('applies.list', { tenantId });
    const { rows, nextCursor } = first.data as { rows: Json[]; nextCursor: string };
    expect(rows).toHaveLength(50);
    expect(nextCursor).toEqual(expect.any(String));
    const own = await who.call('applies.list', { tenantId, cursor: nextCursor });
    expect((own.data as { rows: Json[] }).rows.length).toBeGreaterThan(0);
    const foreign = await who.call('applies.list', { tenantId: other, cursor: nextCursor });
    expect(foreign.status).toBe(200);
    expect((foreign.data as { rows: Json[] }).rows.map(({ id }) => id)).toEqual([
      ofOther.seen.applyId,
    ]);
    const platform = await who.call('applies.list', { cursor: nextCursor });
    expect(platform.status).toBe(200);
    const shown = (platform.data as { rows: { id: string }[] }).rows.map(({ id }) => id);
    const known = await sql<{ id: string }>(
      'select id::text as id from platform.experiment_applies where id = any($1::uuid[])',
      [shown],
    );
    expect(known).toHaveLength(shown.length);
    // Nor do the lists of tests take it.
    for (const at of homes) {
      expect((await who.call('list', { ...at, cursor: nextCursor })).status).toBe(422);
    }
  });

  it('TAB3 attack 29: a session of the client app and a support session inside the tenant put nothing into use and take nothing back', async () => {
    const brakes = [await brakeOf('tenant'), await brakeOf('platform')];
    const before = await everything();
    const { cookies, staffId } = await tenantCookies({ tenantId, host, ownerId, email });
    const staff = staffApp({ reportError: () => {} });
    const app = testApp();
    for (const [who, cookie] of Object.entries(cookies)) {
      for (const brake of brakes) {
        for (const [name, input] of [...writes(brake), ['applies.list', brake.at] as const]) {
          const path = `experiments.${name}`;
          const res = await staff.call(path, input, cookie);
          expect(res.status, `${who}: ${path}`).toBe(401);
          expect(JSON.stringify(res.data)).not.toContain(MARK);
          const own = await app.as(cookie ? { cookie } : null, host).call(path, input);
          expect(own.status, `${who}, own app: ${path}`).toBe(404);
        }
      }
    }
    expect(await everything()).toEqual(before);
    expect(await auditOf(staffId)).toEqual(NOTHING);
  });
});
