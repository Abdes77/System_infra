// A member's preview as portal roles (T20BS04a; configuration.md §8.3; design part 20, 2.12): drawn as
// the portal draws, read-only, never above the member's own published policy, and with no linked
// record, because a member stands for none. A member role among the ids leaves the portal roles out.
// And `roleVarsUsed`: a portal role that names `user.portalRecord` costs the members no read.
import { newId } from '@erp/db/id';
import { buildAccessPolicy, intersectPolicies, readOnlyPolicy } from '@erp/permissions';
import type { AttributeCache, RoleCache } from '@erp/permissions/server';
import { createRecordStore } from '@erp/records';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { effectiveConfig, rolesOf } from '../../src/index.ts';
import {
  type Access,
  loadAccess,
  loadConfigInput,
  type PreviewOptions,
  resetLoaderCaches,
  roleVarsUsed,
} from '../../src/server/index.ts';
import { purgeTenants, type Tenant, tenantWith } from '../contract/helpers.ts';
import {
  ACCOUNT,
  ACCOUNT_NAME,
  adds,
  baseObjects,
  CLERK,
  CLERK_PAGE,
  CUSTOMER,
  docOf,
  draftOps,
  en,
  entry,
  everything,
  INVOICE,
  INVOICE_NO,
  OPEN_PAGE,
  PORTAL_PAGE,
  page,
  portalRole,
  TICKET,
} from './portal-support.ts';

/** A second portal role, which reads every invoice, a page of it, and one only the draft has. */
const [READER, READER_PAGE, DRAFT_ROLE, DRAFT_PAGE] = [newId(), newId(), newId(), newId()];
/** A member role that reads tickets only. */
const NARROW = newId();
const INBOX_PAGE = newId();
const objects = [
  ...baseObjects,
  portalRole(READER, 'x_reader', { [INVOICE]: { read: { allow: true } } }),
  page(READER_PAGE, 'x_reading', { roles: [READER] }),
  page(INBOX_PAGE, 'x_inbox', { roles: [READER], feature: 'inbox.core' }),
  entry(NARROW, 'role', 'x_narrow', {
    name: en('Narrow'),
    grants: {},
    rules: { [TICKET]: { read: { allow: true } } },
  }),
];

const [clerkId, narrowId] = [newId(), newId()];
const roles: RoleCache = {
  get: async (_db, id) => (id === clerkId ? [CLERK] : [NARROW]),
  clear: () => undefined,
};
let t: Tenant;

const previewAs = (
  userId: string,
  asRoles: string[] | undefined,
  options: Partial<PreviewOptions> = {},
  attributes?: AttributeCache,
) =>
  loadAccess({
    tenantId: t.tenantId,
    user: { id: userId },
    features: ['core', 'inbox.core'],
    roles,
    ...(attributes ? { attributes } : {}),
    preview: { stack: 'full', readOnly: false, ...options, ...(asRoles ? { asRoles } : {}) },
  });
const own = (userId: string) =>
  loadAccess({ tenantId: t.tenantId, user: { id: userId }, features: ['core'], roles });
const pagesOf = (access: Access) => (access.drawn ?? access.config).pages.map((p) => p.id).sort();
const storeOf = (access: Access) =>
  createRecordStore({
    db: t.db,
    schema: access.schema,
    policy: access.policy,
    actor: { userId: clerkId, staffId: null, requestId: 'portal-preview-test' },
  });
const writable = (access: Access) =>
  Object.values(access.policy.types).some(
    (p) => p.create.allow || p.update.allow || p.delete.allow,
  );

beforeAll(async () => {
  resetLoaderCaches();
  t = await tenantWith(docOf(...objects), []);
  const store = storeOf(await own(clerkId));
  await store.create(ACCOUNT, { values: { [ACCOUNT_NAME]: 'One' } });
  await store.create(INVOICE, { values: { [INVOICE_NO]: 'One 1' } });
  await draftOps(
    t,
    adds(portalRole(DRAFT_ROLE, 'x_later', { [INVOICE]: everything })),
    adds(page(DRAFT_PAGE, 'x_later', { roles: [DRAFT_ROLE] })),
  );
});
beforeEach(() => resetLoaderCaches());
afterAll(async () => {
  resetLoaderCaches();
  await purgeTenants();
});

describe('a preview as portal roles', () => {
  it('as one: its pages as the portal draws them, no grant, and never a write', async () => {
    const access = await previewAs(clerkId, [READER]);
    expect(pagesOf(access)).toEqual([READER_PAGE]);
    expect(access.config.heldRoleIds).toEqual([READER]);
    expect(access.config.roles.map((r) => r.id)).toEqual([READER]);
    expect(Object.values(access.config.grants).some(Boolean)).toBe(false);
    expect(access.config.recordTypes.map((x) => x.id)).toEqual([INVOICE]);
    // The clerk may read invoices and so may the role: the intersection does; nothing is written.
    expect((await storeOf(access).list({ typeId: INVOICE })).rows).toHaveLength(1);
    expect(writable(access)).toBe(false);
    // Control: the clerk's own preview writes, and draws the page of every member.
    const mine = await previewAs(clerkId, undefined);
    expect(writable(mine)).toBe(true);
    expect(pagesOf(mine)).toEqual([CLERK_PAGE, OPEN_PAGE].sort());
  });

  it('the customer role shows no linked record: a member stands for none', async () => {
    const access = await previewAs(clerkId, [CUSTOMER]);
    expect(pagesOf(access)).toEqual([PORTAL_PAGE]);
    expect(access.config.homePageId).toBe(PORTAL_PAGE);
    for (const typeId of [ACCOUNT, INVOICE]) {
      expect((await storeOf(access).list({ typeId })).rows).toEqual([]);
      expect((await storeOf(await own(clerkId)).list({ typeId })).rows).toHaveLength(1);
    }
  });

  it('as two: the pages of both, and their published rules together', async () => {
    const access = await previewAs(clerkId, [READER, CUSTOMER]);
    expect(pagesOf(access)).toEqual([PORTAL_PAGE, READER_PAGE].sort());
    expect(access.config.heldRoleIds).toEqual([CUSTOMER, READER].sort());
    const effective = effectiveConfig(await loadConfigInput(t.tenantId));
    const theirs = rolesOf(effective, [READER, CUSTOMER], undefined, 'portal');
    const member = await own(clerkId);
    expect(access.policy).toEqual(
      readOnlyPolicy(
        intersectPolicies(
          member.policy,
          buildAccessPolicy(theirs, { id: clerkId, portalRecord: null }),
        ),
      ),
    );
  });

  it('one beside a member role is left out: the preview is that of the member role', async () => {
    const both = await previewAs(clerkId, [READER, NARROW]);
    const alone = await previewAs(clerkId, [NARROW]);
    expect(both).toEqual(alone);
    expect(both.config.heldRoleIds).toEqual([NARROW]);
    expect(pagesOf(both)).toEqual([OPEN_PAGE]);
    expect(Object.keys(both.policy.types)).not.toContain(INVOICE);
  });

  it('one only the draft has: its page is drawn and no record is given', async () => {
    const access = await previewAs(clerkId, [DRAFT_ROLE]);
    expect(pagesOf(access)).toEqual([DRAFT_PAGE]);
    expect(access.config.recordTypes).toEqual([]);
    expect(Object.values(access.policy.types).some((p) => p.read.allow)).toBe(false);
    // In a preview of the published roles (`pages`) it names no live role: the own preview.
    const pages = await previewAs(clerkId, [DRAFT_ROLE], { stack: 'pages', readOnly: true });
    expect(pages).toEqual(await previewAs(clerkId, undefined, { stack: 'pages', readOnly: true }));
  });

  it("is never above the user's own policy", async () => {
    const access = await previewAs(narrowId, [READER]);
    expect(access.config.recordTypes).toEqual([]);
    expect(access.policy.types[INVOICE]?.read.allow ?? false).toBe(false);
    const refused = await storeOf(access)
      .list({ typeId: INVOICE })
      .then(
        () => 'accepted',
        (e: { code?: string }) => e.code,
      );
    expect(refused).toBe('FORBIDDEN');
  });

  it("the preview of the user's own roles is unchanged, also with an id that is no role", async () => {
    expect(await previewAs(clerkId, [newId()])).toEqual(await previewAs(clerkId, undefined));
  });
});

describe("the member's attributes in a preview as portal roles", () => {
  it('count in their own rules and never in those of the portal roles', async () => {
    const [team, staff] = [newId(), newId()];
    const colleagues = {
      v: 1,
      root: { op: 'in', left: { field: 'ownerId' }, right: [{ var: 'user.colleagues' }] },
    };
    // A member role with a role variable, so the attributes are read, and a portal role with it.
    const other = await tenantWith(
      docOf(
        ...baseObjects,
        entry(staff, 'role', 'x_staff', {
          name: en('Staff'),
          grants: {},
          rules: {
            [INVOICE]: everything,
            [TICKET]: { read: { allow: true, when: colleagues } },
          },
        }),
        portalRole(team, 'x_team', { [INVOICE]: { read: { allow: true, when: colleagues } } }),
      ),
      [],
    );
    const attributes: AttributeCache = {
      get: async () => ({
        orgUnits: [],
        orgUnitsBelow: [],
        groups: [],
        colleagues: [clerkId],
        primaryOrgUnit: null,
      }),
      clear: () => undefined,
    };
    const base = {
      tenantId: other.tenantId,
      user: { id: clerkId },
      features: ['core'],
      roles: { get: async () => [staff], clear: () => undefined },
      attributes,
    };
    const mine = await loadAccess(base);
    const viewed = await loadAccess({
      ...base,
      preview: { stack: 'full', readOnly: false, asRoles: [team] },
    });
    // Control: the attributes were read, and stand in the member's own rule.
    expect(viewed.attributes?.colleagues).toEqual([clerkId]);
    expect(JSON.stringify(mine.policy.types[TICKET])).toContain(clerkId);
    const effective = effectiveConfig(await loadConfigInput(other.tenantId));
    const theirs = rolesOf(effective, [team], undefined, 'portal');
    expect(theirs).toHaveLength(1);
    expect(viewed.policy).toEqual(
      readOnlyPolicy(
        intersectPolicies(
          mine.policy,
          buildAccessPolicy(theirs, { id: clerkId, portalRecord: null }),
        ),
      ),
    );
    expect(JSON.stringify(viewed.policy.types[INVOICE])).not.toContain(clerkId);
  });
});

describe('roleVarsUsed and a portal role', () => {
  it('a portal role that names user.portalRecord does not make the members read attributes', async () => {
    const stack = await loadConfigInput(t.tenantId);
    // The customer role is live and names the variable.
    expect(JSON.stringify(stack.doc)).toContain('user.portalRecord');
    expect(roleVarsUsed(stack)).toBe(false);
    const never: AttributeCache = {
      get: async () => {
        throw new Error('no attribute is read');
      },
      clear: () => undefined,
    };
    const access = await previewAs(clerkId, [CUSTOMER], {}, never);
    expect(access.attributes).toBeNull();
    // Control: the same rule in a role of members does.
    const asMember = structuredClone(stack.doc.objects).map((o) =>
      o.id === CUSTOMER && 'body' in o
        ? { ...o, body: { ...(o.body as object), audience: 'members' } }
        : o,
    );
    expect(
      roleVarsUsed({ layers: [], doc: { schemaVersion: 2, objects: asMember } } as never),
    ).toBe(true);
  });
});
