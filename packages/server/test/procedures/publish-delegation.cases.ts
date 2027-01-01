// T12DS06: the delegation rule on publish and rollback (design part 12, 2.13; Q12.40;
// configuration.md §7.14, §7.15). A lesser builder (`config.edit.roles`, `config.edit.data`,
// `config.publish`) cannot make live a role wider than their own rights: a new wider role, their
// own role widened, a field untagged that their own tag rule hid, or a rollback to a version with
// a wider role, each refused at `objects.<id>` with nothing written; a covered role is published.
// A support session is checked as its member; the staff API is not checked. A publish that leaves
// no current member with `manageMembers` is refused `last_admin`. The same cases run on a tenant
// in storage 1 (`publish-delegation.test.ts`) and on one in storage 2
// (`publish-delegation-rows.test.ts`), each made once; the tests of a tenant run in order.
import { type ConfigObject, type DraftOp, effectiveConfig } from '@erp/config';
import {
  applyDraftOps,
  getDraft,
  listVersions,
  loadConfigInput,
  publish,
} from '@erp/config/server';
import { newId } from '@erp/db/id';
import { createRoleCache, getUserRoleIds, setUserRoles } from '@erp/permissions/server';
import { createRecordStore, type RecordTypeDef } from '@erp/records';
import { systemPolicy } from '@erp/records/system';
import { beforeAll, describe, expect, it } from 'vitest';
import { storageOf, toRows } from '../../../config/src/server/convert.ts';
import { publishCheck } from '../../src/procedures/publishing.ts';
import { testApp } from '../../src/testing.ts';
import { supportSession } from '../device/support.ts';
import { overrideFeatures } from '../permissions/support.ts';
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
type Who = Member | { cookie: string };
type View = { open: boolean; rev: number; baseVersion: number; doc: { objects: ConfigObject[] } };
type Res = { status: number; data: { data?: { issues?: unknown } } };

/** The cases on one tenant of `storage`, as the describe block of that name. */
export const publishDelegationCases = (storage: 'storage 1' | 'storage 2') =>
  describe(storage, () => {
    let tenant: Tenant;
    const t = () => tenant;
    beforeAll(async () => {
      const ws = await crmWorkspace('standard', extra);
      // `access.rules` for the role that follows a link, `access.tags` for the field's tags and the tag rules.
      const features = { 'records.formulas': true, 'access.rules': true, 'access.tags': true };
      await overrideFeatures(ws.tenantId, features);
      if (storage === 'storage 2') {
        await toRows(ws.db);
        expect(await storageOf(ws.db)).toBe(2);
      }
      const builder = ws.members.limited;
      await setUserRoles(ws.db, seedActor, builder.userId, [BUILDER]);
      tenant = { ws, owner: ws.members.admin, builder };
    }, 120_000);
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
    /** A call answered from the whole draft with writes on (`x-config-preview: live`). */
    const previewLive = async (who: Member, path: string, input: unknown): Promise<Res> => {
      const res = await app.fetch(
        new Request(`https://${t().ws.host}/api/rpc/${path.split('.').join('/')}`, {
          method: 'POST',
          headers: {
            origin: `https://${t().ws.host}`,
            cookie: who.session.cookie,
            'content-type': 'application/json',
            'x-config-preview': 'live',
          },
          body: JSON.stringify({ json: input }),
        }),
      );
      const body = (await res.json()) as { json?: unknown };
      return { status: res.status, data: (body.json ?? {}) as Res['data'] };
    };
    /** A record of a type only a draft has, as a live preview of `who` once left one. */
    const leaveRecord = async (who: Member, typeId: string): Promise<void> => {
      const type = { id: typeId, key: 'x_left', storage: 'json', fields: [] } as RecordTypeDef;
      const store = createRecordStore({
        db: t().ws.db,
        schema: { types: [type] },
        policy: systemPolicy(),
        actor: { userId: who.userId, staffId: null, requestId: 'publish-delegation-left' },
      });
      await store.create(typeId, { values: {} });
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

    // Review: the builder's "New record type" (`addTypeOps`) gives the roles that may customize all
    // four actions on the type in the same draft; the admin must be able to publish that.
    it('a new record type is published with the roles on it; one a version ever held is not new', async () => {
      const allow = { allow: true };
      const all = { read: allow, create: allow, update: allow, delete: allow };
      const typeId = newId();
      const roleId = newId();
      const typeOp = (id: string) => ({
        op: 'add',
        object: {
          id,
          kind: 'record_type',
          key: `x_t_${id.slice(-8)}`,
          body: { name: en('Project'), pluralName: en('Projects'), storage: 'json' },
        },
      });
      const live = await adminBody();
      const adminOn = (id: string) => ({
        op: 'update',
        id: ROLE_IDS.admin,
        body: { ...live, rules: { ...(live.rules as object), [id]: all } },
      });
      await apply(t().owner, [
        typeOp(typeId),
        adminOn(typeId),
        addRole(roleId, 'x_projects', { rules: { [typeId]: { read: allow } } }),
      ]);
      await published(() => publishAs(t().owner));

      // The type goes and comes back under its id: its records would come back with it.
      await apply(t().owner, [
        { op: 'update', id: ROLE_IDS.admin, body: live },
        { op: 'remove', id: roleId },
        { op: 'remove', id: typeId },
      ]);
      await published(() => publishAs(t().owner));
      const again = newId();
      const back = [
        typeOp(typeId),
        addRole(again, 'x_projects_b', { rules: { [typeId]: { read: allow } } }),
      ];
      await apply(t().builder, back);
      await refused(() => publishAs(t().builder), [issue(again)]);
      await discard();

      // The lesser builder makes a type of their own; it opens no other type to them.
      const own = newId();
      const onOwn = newId();
      await apply(t().builder, [
        typeOp(own),
        addRole(onOwn, 'x_own', {
          rules: { [own]: { read: allow }, [COMPANY]: { read: allow } },
        }),
      ]);
      await refused(() => publishAs(t().builder), [issue(onOwn)]);
      await apply(t().builder, [
        {
          op: 'update',
          id: onOwn,
          body: { name: en('x_own'), grants: {}, rules: { [own]: { read: allow } } },
        },
      ]);
      await published(() => publishAs(t().builder));
    });

    // Second review: records of a type no version ever held may exist all the same. A preview with
    // live actions wrote them until configuration.md §8.3 gave previews the published record types;
    // now it cannot, so the records such a preview left are made here through the store.
    it("a new type with another person's records is judged as any other; the publisher's own trial is not in the way", async () => {
      const allow = { allow: true };
      const all = { read: allow, create: allow, update: allow, delete: allow };
      const typeId = newId();
      const typeOp = {
        op: 'add',
        object: {
          id: typeId,
          kind: 'record_type',
          key: `x_t_${typeId.slice(-8)}`,
          body: { name: en('Trial'), pluralName: en('Trials'), storage: 'json' },
        },
      };
      const live = await adminBody();
      await apply(t().owner, [
        typeOp,
        {
          op: 'update',
          id: ROLE_IDS.admin,
          body: { ...live, rules: { ...(live.rules as object), [typeId]: all } },
        },
      ]);
      const made = await previewLive(t().owner, 'records.create', { typeId, values: {} });
      expect(made.status, JSON.stringify(made.data)).toBe(404);
      await leaveRecord(t().owner, typeId);
      await discard();

      const reader = newId();
      const readerOp = addRole(reader, 'x_trial', { rules: { [typeId]: { read: allow } } });
      await apply(t().builder, [typeOp, readerOp]);
      await refused(() => publishAs(t().builder), [issue(reader)]);
      await discard();

      // The one who wrote the records publishes the type with the roles on it.
      const own = newId();
      const ownType = { ...typeOp, object: { ...typeOp.object, id: own, key: 'x_t_own_trial' } };
      const onOwn = addRole(newId(), 'x_own_trial', { rules: { [own]: { read: allow } } });
      const builderBody = (await draft()).doc.objects.find((o) => o.id === BUILDER)?.body as {
        rules: object;
      };
      await apply(t().builder, [
        ownType,
        onOwn,
        {
          op: 'update',
          id: BUILDER,
          body: { ...builderBody, rules: { ...builderBody.rules, [own]: all } },
        },
      ]);
      await leaveRecord(t().builder, own);
      await published(() => publishAs(t().builder));
    });

    it('`neverHeld` names only ids in no version and no pinned template layer', async () => {
      const fresh = newId();
      let got: string[] | undefined;
      const d = await getDraft(t().ws.db);
      const op = addRole(newId(), 'x_probe', { rules: {} }) as unknown as DraftOp;
      const view = await applyDraftOps(t().ws.db, seedActor, {
        expectedRev: d?.rev ?? 0,
        ops: [op],
      });
      const stop = new Error('stop');
      await expect(
        publish(
          t().ws.db,
          seedActor,
          { baseVersion: view.baseVersion, expectedRev: view.rev },
          async ({ neverHeld }) => {
            // DEAL is the template's, BUILDER the tenant's own.
            got = await neverHeld([fresh, DEAL, BUILDER, fresh, 'no id']);
            throw stop;
          },
        ),
      ).rejects.toBe(stop);
      expect(got).toEqual([fresh]);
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

    // T12D repair, finding 2.
    it('a lesser builder can neither strip nor remove a role wider than their own', async () => {
      const live = await adminBody();
      await apply(t().builder, [
        { op: 'update', id: ROLE_IDS.admin, body: { ...live, grants: {}, rules: {} } },
      ]);
      await refused(
        () => publishAs(t().builder),
        [issue(ROLE_IDS.admin), issue(ROLE_IDS.admin, 'last_admin')],
      );
      await discard();
      await apply(t().builder, [{ op: 'remove', id: MANAGER }]);
      await refused(() => publishAs(t().builder), [issue(MANAGER)]);
      await discard();
      // A role they cover may be narrowed and removed.
      const own = newId();
      const reads = {
        rules: { [DEAL]: { read: { allow: true } } },
        tagRules: { secret: 'hidden' },
      };
      await apply(t().builder, [addRole(own, 'x_covered', reads)]);
      await published(() => publishAs(t().builder));
      await apply(t().builder, [{ op: 'remove', id: own }]);
      await published(() => publishAs(t().builder));
    });

    // T12D repair, finding 1: the rule reads the same, the field it compares is made to fit it.
    it('a formula cannot open the records a condition of their own role holds back', async () => {
      const [region, regional] = [newId(), newId()];
      const regionBody = { typeId: COMPANY, name: en('Region'), order: 91, type: 'text' };
      const north = {
        v: 1,
        root: { op: 'eq', left: { field: region }, right: { value: 'north' } },
      };
      const member = t().ws.members.sales;
      const heldBefore = await getUserRoleIds(t().ws.db, member.userId);
      await apply(t().owner, [
        { op: 'add', object: { id: region, kind: 'field', key: 'x_region', body: regionBody } },
        addRole(regional, 'x_regional', {
          grants: { 'config.edit.data': true, 'config.publish': true },
          rules: { [COMPANY]: { read: { allow: true, when: north } } },
        }),
      ]);
      await published(() => publishAs(t().owner));
      await setUserRoles(t().ws.db, seedActor, member.userId, [regional]);
      const computed = { ...regionBody, computed: { formula: '"north"' } };
      await apply(member, [{ op: 'update', id: region, body: computed }]);
      await refused(() => publishAs(member), [issue(regional)]);
      // The owner reads every company: the same draft is theirs to publish.
      await published(() => publishAs(t().owner));
      await setUserRoles(t().ws.db, seedActor, member.userId, heldBefore);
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

    // Repairs 17 of chain E: the link rule asks for an update of the company, and so does the write.
    it('a formula cannot open the deals another role reads through the companies it may update', async () => {
      const [region, link, linker, editor] = [newId(), newId(), newId(), newId()];
      const allow = { allow: true };
      const regionBody = { typeId: COMPANY, name: en('Zone'), order: 93, type: 'text' };
      const south = {
        v: 1,
        root: { op: 'eq', left: { field: region }, right: { value: 'south' } },
      };
      const linkBody = {
        typeId: DEAL,
        name: en('Co'),
        order: 94,
        type: 'reference',
        targetTypeId: COMPANY,
      };
      await apply(t().owner, [
        { op: 'add', object: { id: region, kind: 'field', key: 'x_zone', body: regionBody } },
        { op: 'add', object: { id: link, kind: 'field', key: 'x_zone_co', body: linkBody } },
        addRole(linker, 'x_linker', {
          rules: {
            [COMPANY]: { read: allow, update: { allow: true, when: south } },
            [DEAL]: { read: { allow: true, via: [{ field: link, action: 'update' }] } },
          },
        }),
        addRole(editor, 'x_editor', {
          grants: { 'config.edit.data': true, 'config.publish': true },
          rules: { [COMPANY]: { read: allow, create: allow, update: allow, delete: allow } },
        }),
      ]);
      await published(() => publishAs(t().owner));
      const member = t().ws.members.sales;
      const heldBefore = await getUserRoleIds(t().ws.db, member.userId);
      await setUserRoles(t().ws.db, seedActor, member.userId, [editor]);
      const computed = { ...regionBody, computed: { formula: '"south"' } };
      await apply(member, [{ op: 'update', id: region, body: computed }]);
      await refused(() => publishAs(member), [issue(linker)]);
      await published(() => publishAs(t().owner));
      await setUserRoles(t().ws.db, seedActor, member.userId, heldBefore);
    });

    // Repairs 17 of chain E.
    it('a role under the id of a removed one that somebody still has needs manageMembers', async () => {
      const old = newId();
      const reads = {
        rules: { [DEAL]: { read: { allow: true } } },
        tagRules: { secret: 'hidden' },
      };
      const member = t().ws.members.sales.userId;
      const heldBefore = await getUserRoleIds(t().ws.db, member);
      await apply(t().builder, [addRole(old, 'x_old', reads)]);
      await published(() => publishAs(t().builder));
      const withOld = (await listVersions(t().ws.db))[0]?.version as number;
      await setUserRoles(t().ws.db, seedActor, member, [...heldBefore, old]);
      await apply(t().builder, [{ op: 'remove', id: old }]);
      await published(() => publishAs(t().builder));

      const held = { ...issue(old), message: 'role_still_held' };
      await apply(t().builder, [addRole(old, 'x_old', reads)]);
      await refused(() => publishAs(t().builder), [held]);
      await discard();
      await refused(() => call(t().builder, 'builder.rollback', { toVersion: withOld }), [held]);
      // Nobody has it any more: the builder may. Who manages members may in any case.
      await setUserRoles(t().ws.db, seedActor, member, heldBefore);
      await published(() => call(t().builder, 'builder.rollback', { toVersion: withOld }));
      await apply(t().builder, [{ op: 'remove', id: old }]);
      await setUserRoles(t().ws.db, seedActor, member, [...heldBefore, old]);
      await published(() => publishAs(t().builder));
      await published(() => call(t().owner, 'builder.rollback', { toVersion: withOld }));
      await setUserRoles(t().ws.db, seedActor, member, heldBefore);
    });

    it('a link deletes its records along only by who may delete them all', async () => {
      const link = newId();
      const linkBody = {
        typeId: DEAL,
        name: en('Along'),
        order: 92,
        type: 'reference',
        targetTypeId: COMPANY,
      };
      const op = (onDelete?: string) => ({
        op: 'add',
        object: {
          id: link,
          kind: 'field',
          key: 'x_along',
          body: { ...linkBody, ...(onDelete ? { onDelete } : {}) },
        },
      });
      const along = { ...issue(link), message: 'field_cascades' };
      await apply(t().builder, [op('cascade')]);
      await refused(() => publishAs(t().builder), [along]);
      await discard();
      await apply(t().builder, [op()]);
      await published(() => publishAs(t().builder));
      const change = { op: 'update', id: link, body: { ...linkBody, onDelete: 'cascade' } };
      await apply(t().builder, [change]);
      await refused(() => publishAs(t().builder), [along]);
      // The owner deletes every deal: the same draft is theirs to publish.
      await published(() => publishAs(t().owner));
      const withAlong = (await listVersions(t().ws.db))[0]?.version as number;
      // Left as it is, it is in nobody's way; taking it back is allowed, bringing it back is not.
      await apply(t().builder, [
        { op: 'update', id: link, body: { ...linkBody, onDelete: 'cascade', order: 93 } },
      ]);
      await published(() => publishAs(t().builder));
      await apply(t().builder, [{ op: 'update', id: link, body: linkBody }]);
      await published(() => publishAs(t().builder));
      await refused(() => call(t().builder, 'builder.rollback', { toVersion: withAlong }), [along]);

      // A record type of their own takes its records along from the start.
      const lines = newId();
      const mine = (await draft()).doc.objects.find((o) => o.id === BUILDER)?.body as {
        rules: object;
      };
      await apply(t().builder, [
        {
          op: 'add',
          object: {
            id: lines,
            kind: 'record_type',
            key: 'x_lines',
            body: { name: en('Line'), pluralName: en('Lines'), storage: 'json' },
          },
        },
        {
          op: 'add',
          object: {
            id: newId(),
            kind: 'field',
            key: 'x_of_deal',
            body: { ...linkBody, typeId: lines, targetTypeId: DEAL, onDelete: 'cascade' },
          },
        },
        {
          op: 'update',
          id: BUILDER,
          body: { ...mine, rules: { ...mine.rules, [lines]: { read: { allow: true } } } },
        },
      ]);
      await published(() => publishAs(t().builder));
    });

    it('a rollback that leaves nobody who manages members is refused last_admin', async () => {
      const live = await adminBody();
      const without = { ...live, grants: { ...(live.grants as object), manageMembers: false } };
      const sales = t().ws.members.sales.userId;
      const heldBefore = await getUserRoleIds(t().ws.db, sales);
      // A version in which only the role MANAGER manages members, while somebody holds that role.
      await setUserRoles(t().ws.db, seedActor, sales, [MANAGER]);
      await apply(t().owner, [{ op: 'update', id: ROLE_IDS.admin, body: without }]);
      await published(() => publishAs(t().owner));
      const onlyManager = (await listVersions(t().ws.db))[0]?.version as number;
      const staff = { userId: null, staffId: newId(), requestId: 'publish-delegation-back' };
      const d = await applyDraftOps(t().ws.db, staff, {
        expectedRev: (await draft()).rev,
        ops: [{ op: 'update', id: ROLE_IDS.admin, body: live } as unknown as DraftOp],
      });
      await publish(
        t().ws.db,
        staff,
        { baseVersion: d.baseVersion, expectedRev: d.rev },
        publishCheck(staff, {}, t().ws.db),
      );
      await setUserRoles(t().ws.db, seedActor, sales, heldBefore);
      await refused(
        () => call(t().owner, 'builder.rollback', { toVersion: onlyManager }),
        [issue(ROLE_IDS.admin, 'last_admin')],
      );
    });

    it('a publish that removes the last manageMembers role is refused last_admin', async () => {
      const live = await adminBody();
      const without = { ...live, grants: { ...(live.grants as object), manageMembers: false } };
      await apply(t().owner, [{ op: 'update', id: ROLE_IDS.admin, body: without }]);
      await refused(() => publishAs(t().owner), [issue(ROLE_IDS.admin, 'last_admin')]);
      // A role left with someone who is no member of the workspace saves nobody.
      await setUserRoles(t().ws.db, seedActor, newId(), [MANAGER]);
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
