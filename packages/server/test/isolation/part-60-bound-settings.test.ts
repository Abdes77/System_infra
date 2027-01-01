// K1, part 60: the modules that keep their settings themselves (design part 60, 4.6; autobuild/SPEC.md
// Q60.63). The catalogue puts their six procedures on the list a browser may call by name; here they
// are called by those names, with what the form sends, from where nobody may: each answers as it does
// called by hand, and writes nothing. Without the grant and without the feature:
// packages/permissions/test/matrix/part-60-bound-settings.test.ts.
//
//   1  another tenant: each reads and writes its own row only, whatever version the other has, and
//      a session of A is refused on B's host;
//   2  a portal user, on the portal and on the host of the workspace;
//   3  a support session that may only read: in a workspace that is read-only it reads and writes
//      nothing, and as a member without the grant it does neither;
//   4  an old version.
import './faults.ts';
import { closeConnections } from '@erp/db/testing';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { portalHostFor } from '../../src/portal/domain.ts';
import {
  portalApp,
  portalSignIn,
  seedPortalUser,
  type TestApp,
  testApp,
} from '../../src/testing.ts';
import { supportSession } from '../device/support.ts';
import { grantFeatures } from '../inbox/support.ts';
import { crmWorkspace, type Workspace } from '../procedures/support.ts';
import { unique } from '../request-path/support.ts';
import {
  BOUND_NAMES,
  type BoundName,
  BY_HAND,
  type Doc,
  entryOf,
  FEATURES,
  inputWith,
  overdueFor,
  rowOf,
  stateOf,
} from '../settings-module/bound-support.ts';
import { removeSupportStaff } from '../support/staff-member.ts';

vi.mock('../../src/middleware/session.ts', async (importOriginal) =>
  (await import('./faults.ts')).sessionModule(await importOriginal()),
);
vi.mock('../../src/routes/handoff.ts', async (importOriginal) =>
  (await import('./faults.ts')).handoffModule(await importOriginal()),
);

const app = testApp();
/** The attacker's workspace and the target's, both with the three features. */
let a: Workspace;
let b: Workspace;
let portal: { cookie: string; host: string };

beforeAll(async () => {
  [a, b] = await Promise.all([crmWorkspace(), crmWorkspace()]);
  await Promise.all([a, b].map(({ tenantId }) => grantFeatures(tenantId, FEATURES)));
  const email = `${unique('bound')}@example.test`;
  await seedPortalUser({ tenantId: a.tenantId, email, status: 'active' });
  const host = portalHostFor(a.host.split('.')[0] as string);
  portal = { ...(await portalSignIn(email, host)), host };
}, 180_000);
afterAll(async () => {
  await removeSupportStaff();
  await closeConnections();
});

interface Answer {
  status: number;
  data: Doc;
}
interface Session {
  cookie: string;
}
type Call = (path: string, input?: unknown) => Promise<unknown>;
const on = (session: Session, host: string, via: TestApp = app): Call => via.as(session, host).call;
const asAdmin = (w: Workspace): Call => on(w.members.admin.session, w.host);
const ask = async (call: Call, path: string, input?: unknown) =>
  (await call(path, input)) as Answer;
/** Reads as the administrator of `w`, by the name of the catalogue. */
const readOf = async (w: Workspace, name: BoundName): Promise<Doc> => {
  const res = await ask(asAdmin(w), entryOf(name).read.procedure);
  expect(res.status, JSON.stringify(res.data)).toBe(200);
  return res.data;
};

/** The answer to a call by name, which is the one to the same call by hand; A and B stay as they are. */
async function refused(
  call: Call,
  name: BoundName,
  side: 'read' | 'write',
  input?: unknown,
): Promise<[number, unknown]> {
  const before = await Promise.all([stateOf(a.tenantId), stateOf(b.tenantId)]);
  const named = await ask(call, entryOf(name)[side].procedure, input);
  const byHand = await ask(call, BY_HAND[name][side], input);
  expect(named).toEqual(byHand);
  expect(await Promise.all([stateOf(a.tenantId), stateOf(b.tenantId)])).toEqual(before);
  return [named.status, named.data?.code];
}

describe.each(BOUND_NAMES)('part 60 bound settings: %s', (name) => {
  const { read, write } = entryOf(name);

  it('1: the answer is the own tenant’s, and a write changes the own row alone', async () => {
    const first = await ask(asAdmin(a), write.procedure, inputWith(name, await readOf(a, name), 1));
    expect(first.status, JSON.stringify(first.data)).toBe(200);
    // B never saved: it reads its own defaults, not what A has stored.
    expect(await rowOf(b.tenantId, name)).toBeUndefined();
    const ofB = await readOf(b, name);
    expect(ofB).not.toEqual(await readOf(a, name));
    const own = await ask(asAdmin(b), write.procedure, inputWith(name, ofB, 2));
    expect(own.status, JSON.stringify(own.data)).toBe(200);

    const rowB = await rowOf(b.tenantId, name);
    const answerB = await readOf(b, name);
    for (const mark of [3, 5]) {
      const again = inputWith(name, await readOf(a, name), mark);
      expect((await ask(asAdmin(a), write.procedure, again)).status).toBe(200);
    }
    expect(await rowOf(b.tenantId, name)).toEqual(rowB);
    expect(await readOf(b, name)).toEqual(answerB);
    const rowA = await rowOf(a.tenantId, name);
    expect(rowA).toMatchObject({ tenant_id: a.tenantId });
    expect(rowA).not.toEqual(rowB);

    // The version only the other tenant has is an old one here.
    if (name === 'device') return;
    const foreign = { ...inputWith(name, answerB, 7), expectedVersion: rowA?.version };
    expect(await refused(asAdmin(b), name, 'write', foreign)).toEqual([409, 'CONFLICT']);
  });

  it('1: a session of A opens nothing on the host of B', async () => {
    const stranger = on(a.members.admin.session, b.host);
    const input = inputWith(name, await readOf(b, name), 9);
    for (const [side, sent] of [['read'], ['write', input]] as const) {
      const [status] = await refused(stranger, name, side, sent);
      expect([401, 403, 404], side).toContain(status);
    }
  });

  it('2: a portal user reaches neither, on the portal or on the host of the workspace', async () => {
    const input = inputWith(name, await readOf(a, name), 9);
    const visitor: Call = portalApp().as(portal, portal.host).call;
    // The session is a good one.
    expect((await ask(visitor, 'portal.me')).status).toBe(200);
    for (const [side, sent] of [['read'], ['write', input]] as const) {
      expect((await refused(visitor, name, side, sent))[0], `portal ${side}`).toBe(404);
      expect((await refused(on(portal, a.host), name, side, sent))[0], side).toBe(401);
    }
  });

  it('3: a support session in a read-only workspace reads, and its write is refused', async () => {
    const session = await supportSession(app, a.members.admin.userId, a);
    const answer = await readOf(a, name);
    await overdueFor(a.tenantId, 15);
    try {
      // A new app: an app keeps the stage of a workspace for a while.
      const support = on(session, a.host, testApp());
      expect(await ask(support, read.procedure)).toMatchObject({ status: 200, data: answer });
      expect(await refused(support, name, 'write', inputWith(name, answer, 9))).toEqual([
        402,
        'TENANT_READ_ONLY',
      ]);
    } finally {
      await overdueFor(a.tenantId, null);
    }
  });

  it('3: a support session as a member without the grant does neither', async () => {
    const support = on(await supportSession(app, a.members.viewer.userId, a), a.host);
    const input = inputWith(name, await readOf(a, name), 9);
    expect(await refused(support, name, 'read')).toEqual([403, 'FORBIDDEN']);
    expect(await refused(support, name, 'write', input)).toEqual([403, 'FORBIDDEN']);
  });

  it('4: an old version is refused; the table of `device` has none, and the last save wins', async () => {
    const old = await readOf(a, name);
    expect((await ask(asAdmin(a), write.procedure, inputWith(name, old, 11))).status).toBe(200);
    if (name === 'device') {
      expect(inputWith(name, old, 12)).toEqual({ mode: 'device' });
      const last = await ask(asAdmin(a), write.procedure, inputWith(name, old, 12));
      expect(last).toMatchObject({ status: 200, data: { mode: 'device' } });
      return;
    }
    expect(await refused(asAdmin(a), name, 'write', inputWith(name, old, 12))).toEqual([
      409,
      'CONFLICT',
    ]);
  });
});
