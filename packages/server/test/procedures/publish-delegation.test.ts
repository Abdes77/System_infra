// T12DS06: the delegation rule on publish and rollback (design part 12, 2.13; Q12.40;
// configuration.md §7.14, §7.15). A lesser builder (`config.edit.roles`, `config.edit.data`,
// `config.publish`) cannot make live a role wider than their own rights: a new wider role, their
// own role widened, a field untagged that their own tag rule hid, or a rollback to a version with
// a wider role, each refused at `objects.<id>` with nothing written; a covered role is published.
// A support session is checked as its member; the staff API is not checked. A publish that leaves
// no current member with `manageMembers` is refused `last_admin`. The same cases run on a tenant
// in storage 1 and one in storage 2, both made once; within one tenant the tests run in order.
import { type ConfigObject, effectiveConfig } from '@erp/config';
import { listVersions, loadConfigInput, publish } from '@erp/config/server';
import { newId } from '@erp/db/id';
import { createRoleCache, setUserRoles } from '@erp/permissions/server';
import { beforeAll, describe, expect, it } from 'vitest';
import { storageOf, toRows } from '../../../config/src/server/convert.ts';
import { publishCheck } from '../../src/procedures/builder.ts';
import { testApp } from '../../src/testing.ts';
import { supportSession } from '../device/support.ts';
import {
  answer,
  COMPANY,
  crmWorkspace,
  DEAL,
  type Member,
  ROLE_IDS,
  type Workspace,
} from './support.ts';

const BUILDER = '0190f300-0000-7000-8000-00000000d601';
const SECRET = '0190f300-0000-7000-8000-00000000d602';
const MANAGER = '0190f300-0000-7000-8000-00000000d603';
const en = (text: string) => ({ en: text });
/** The lesser builder: edits roles and data, publishes, reads and updates deals but no `secret` field. */
const BUILDER_BODY = {
  name: en('Builder'),
  grants: { 'config.edit.roles': true, 'config.edit.data': true, 'config.publish': true },
  rules: { [DEAL]: { read: { allow: true }, update: { allow: true } } },
  tagRules: { secret: 'hidden' },
};
const SECRET_BODY = { typeId: DEAL, name: en('Secret'), order: 90, type: 'text' };
const extra = [
  { id: BUILDER, kind: 'role', key: 'x_builder', rev: 1, body: BUILDER_BODY },
  {
    id: SECRET,
    kind: 'field',
    key: 'x_secret',
    rev: 1,
    body: { ...SECRET_BODY, tags: ['secret'] },
  },
  // Grants `manageMembers`; held by nobody until the last case.
  {
    id: MANAGER,
    kind: 'role',
    key: 'x_manager',
    rev: 1,
    body: { name: en('Manager'), grants: { manageMembers: true }, rules: {} },
  },
] as ConfigObject[];

const seedActor = { userId: null, staffId: null, requestId: 'publish-delegation' };
const app = testApp({ roles: createRoleCache({ ttlMs: 0 }) });

interface Tenant {
  ws: Workspace;
  owner: Member;
  builder: Member;
}
const tenants: Record<'storage 1' | 'storage 2', Tenant> = {} as never;

beforeAll(async () => {
  const make = async (rows: boolean): Promise<Tenant> => {
    const ws = await crmWorkspace('standard', extra);
    if (rows) {
      await toRows(ws.db);
      expect(await storageOf(ws.db)).toBe(2);
    }
    const builder = ws.members.limited;
    await setUserRoles(ws.db, seedActor, builder.userId, [BUILDER]);
    return { ws, owner: ws.members.admin, builder };
  };
  const [one, two] = await Promise.all([make(false), make(true)]);
  tenants['storage 1'] = one as Tenant;
  tenants['storage 2'] = two as Tenant;
}, 120_000);

type Who = Member | { cookie: string };
type View = { open: boolean; rev: number; baseVersion: number; doc: { objects: ConfigObject[] } };
type Res = { status: number; data: { data?: { issues?: unknown } } };

describe.each(['storage 1', 'storage 2'] as const)('%s', (storage) => {
  const t = () => tenants[storage];
  const client = (who: Who) => app.as('session' in who ? who.session : who, t().ws.host);
  const call = (who: Who, path: string, input?: unknown) =>
    answer<{ data?: { issues?: unknown } }>(client(who).call(path, input)) as Promise<Res>;
  const draft = async (who: Who = t().owner) =>
    (await answer<{ draft: View }>(client(who).call('builder.draftGet'))).data.draft;
  const apply = async (who: Who, ops: unknown[]) => {
    const d = await draft(who);
    const res = await call(who, 'builder.draftApply', { expectedRev: d.rev, ops });
    expect(res.status, JSON.stringify(res.data)).toBe(200);
  };
  const publishAs = async (who: Who) => {
    const d = await draft(who);
    return call(who, 'builder.publish', { baseVersion: d.baseVersion, expectedRev: d.rev });
  };
  const discard = async () => {
    const d = await draft();
    if (d.open) await call(t().owner, 'builder.draftDiscard', { expectedRev: d.rev });
  };
  const versions = async () => (await listVersions(t().ws.db)).length;
  const issue = (id: string, code = 'exceeds_own_rights') => ({ path: `objects.${id}`, code });
  const addRole = (id: string, key: string, body: Record<string, unknown>) => ({
    op: 'add',
    object: { id, kind: 'role', key, body: { name: en(key), grants: {}, ...body } },
  });
  /** The call is refused with exactly these issues, and no version was written. */
  async function refused(run: () => Promise<Res>, issues: unknown[]): Promise<void> {
    const before = await versions();
    const res = await run();
    expect([res.status, res.data.data?.issues], JSON.stringify(res.data)).toEqual([422, issues]);
    expect(await versions()).toBe(before);
  }
  async function published(run: () => Promise<Res>): Promise<void> {
    const before = await versions();
    const res = await run();
    expect(res.status, JSON.stringify(res.data)).toBe(200);
    expect(await versions()).toBe(before + 1);
  }

  it('a wider role is refused at its id; a covered role is published', async () => {
    const wider = newId();
    await apply(t().builder, [
      addRole(wider, 'x_wider', { rules: { [COMPANY]: { read: { allow: true } } } }),
    ]);
    await refused(() => publishAs(t().builder), [issue(wider)]);
    await discard();
    await apply(t().builder, [
      addRole(newId(), 'x_narrow', {
        rules: { [DEAL]: { read: { allow: true } } },
        tagRules: { secret: 'hidden' },
      }),
    ]);
    await published(() => publishAs(t().builder));
  });

  it('untagging a field their own tag rule hid is refused', async () => {
    const narrow = (await draft()).doc.objects.find((o) => o.key === 'x_narrow')?.id as string;
    await apply(t().builder, [{ op: 'update', id: SECRET, body: SECRET_BODY }]);
    // Their own role and the narrow role would both read the field now.
    await refused(
      () => publishAs(t().builder),
      [issue(BUILDER), issue(narrow)].sort((a, b) => (a.path < b.path ? -1 : 1)),
    );
    await discard();
  });

  it('widening their own role is refused', async () => {
    await apply(t().builder, [
      {
        op: 'update',
        id: BUILDER,
        body: {
          ...BUILDER_BODY,
          rules: { ...BUILDER_BODY.rules, [COMPANY]: { read: { allow: true } } },
        },
      },
    ]);
    await refused(() => publishAs(t().builder), [issue(BUILDER)]);
    await discard();
  });

  it('a rollback to a version with a wider role is refused', async () => {
    const wide = newId();
    await apply(t().owner, [
      addRole(wide, 'x_wide', { rules: { [COMPANY]: { read: { allow: true } } } }),
    ]);
    await published(() => publishAs(t().owner));
    const withWide = (await listVersions(t().ws.db))[0]?.version as number;
    await apply(t().owner, [{ op: 'remove', id: wide }]);
    await published(() => publishAs(t().owner));
    await refused(
      () => call(t().builder, 'builder.rollback', { toVersion: withWide }),
      [issue(wide)],
    );
  });

  it('a support session is checked as the member it entered', async () => {
    const wider = newId();
    await apply(t().owner, [
      addRole(wider, 'x_support', { rules: { [COMPANY]: { read: { allow: true } } } }),
    ]);
    const asBuilder = await supportSession(app, t().builder.userId, t().ws);
    await refused(() => publishAs(asBuilder), [issue(wider)]);
    const asOwner = await supportSession(app, t().owner.userId, t().ws);
    await published(() => publishAs(asOwner));
  });

  it('the staff API is not checked; a write with neither user nor staff is refused', async () => {
    const wider = newId();
    await apply(t().owner, [
      addRole(wider, 'x_staff', { rules: { [COMPANY]: { read: { allow: true } } } }),
    ]);
    const d = await draft();
    const input = { baseVersion: d.baseVersion, expectedRev: d.rev };
    const nobody = { userId: null, staffId: null, requestId: 'publish-delegation-nobody' };
    await expect(
      publish(t().ws.db, nobody, input, publishCheck(nobody, {}, t().ws.db)),
    ).rejects.toMatchObject({
      issues: [issue(wider)],
    });
    // The staff API's `tenantConfig.publish` calls `builder.publish` with this actor and no members.
    const staff = { userId: null, staffId: newId(), requestId: 'publish-delegation-staff' };
    const before = await versions();
    await publish(t().ws.db, staff, input, publishCheck(staff, {}, t().ws.db));
    expect(await versions()).toBe(before + 1);
  });

  it('a publish that removes the last manageMembers role is refused last_admin', async () => {
    const live = await adminBody();
    const without = { ...live, grants: { ...(live.grants as object), manageMembers: false } };
    await apply(t().owner, [{ op: 'update', id: ROLE_IDS.admin, body: without }]);
    await refused(() => publishAs(t().owner), [issue(ROLE_IDS.admin, 'last_admin')]);
    // With another current member holding a role that grants it, the same publish goes through.
    await setUserRoles(t().ws.db, seedActor, t().ws.members.sales.userId, [MANAGER]);
    await published(() => publishAs(t().owner));
  });

  /** The live body of the template's admin role, from the published stack. */
  async function adminBody(): Promise<Record<string, unknown>> {
    const loaded = await loadConfigInput(t().ws.tenantId);
    const found = effectiveConfig({ layers: loaded.layers, doc: loaded.doc }).objects.find(
      (o) => o.id === ROLE_IDS.admin,
    );
    return structuredClone(found?.body) as unknown as Record<string, unknown>;
  }
});
