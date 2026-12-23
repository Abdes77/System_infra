// T20BS01 (design part 20, 2.10; Q20.20): the ids of portal roles in `tenant.user_roles` give a member
// nothing in `loadAccess`: no rule, no page, no grant, alone and beside a role of a member. A publish
// refuses a portal role with a grant and a changed audience without a line of its own.
import { newId } from '@erp/db/id';
import { GRANT_KEYS } from '@erp/permissions';
import { createRoleCache, setUserRoles } from '@erp/permissions/server';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  applyDraftOps,
  type ConfigDoc,
  type DraftOp,
  getDraft,
  loadAccess,
  type PreviewOptions,
  publish,
  resetLoaderCaches,
} from '../../src/server/index.ts';
import {
  invalid,
  purgeTenants,
  refuses,
  type Tenant,
  tenantWith,
  userActor,
} from '../contract/helpers.ts';

const INVOICE = newId();
const TICKET = newId();
const CUSTOMER = newId();
const CLERK = newId();
const PORTAL_PAGE = newId();
const CLERK_PAGE = newId();
const en = (text: string) => ({ en: text });
const everything = {
  read: { allow: true },
  create: { allow: true },
  update: { allow: true },
  delete: { allow: true },
};

const entry = (id: string, kind: string, key: string, body: Record<string, unknown>) => ({
  id,
  kind,
  key,
  rev: 1,
  body,
});
const type = (id: string, key: string) =>
  entry(id, 'record_type', key, { name: en(key), pluralName: en(key), storage: 'json' });
const page = (id: string, key: string, role: string) =>
  entry(id, 'page', key, {
    title: en(key),
    params: [],
    vars: [],
    root: { id: newId(), type: 'text', v: 1, settings: { text: en(key) } },
    roles: [role],
  });
const customer = {
  name: en('Customer'),
  audience: 'portal',
  grants: {},
  rules: { [INVOICE]: everything },
  homePageId: PORTAL_PAGE,
};
const DOC = {
  schemaVersion: 2,
  objects: [
    type(INVOICE, 'x_invoice'),
    type(TICKET, 'x_ticket'),
    entry(CUSTOMER, 'role', 'x_customer', customer),
    entry(CLERK, 'role', 'x_clerk', {
      name: en('Clerk'),
      grants: { manageMembers: true },
      rules: { [TICKET]: everything },
    }),
    page(PORTAL_PAGE, 'x_portal', CUSTOMER),
    page(CLERK_PAGE, 'x_desk', CLERK),
  ],
} as unknown as ConfigDoc;

/** A member who was given only the portal role, one with a role beside it, and one with that role only. */
const [ONLY, BESIDE, PLAIN, NOBODY] = [newId(), newId(), newId(), newId()] as const;
let tenant: Tenant;

const accessOf = (userId: string, preview?: PreviewOptions) =>
  loadAccess({
    tenantId: tenant.tenantId,
    user: { id: userId },
    features: ['core'],
    preview,
    roles: createRoleCache(),
  });

beforeAll(async () => {
  resetLoaderCaches();
  tenant = await tenantWith(DOC, []);
  await setUserRoles(tenant.db, userActor, ONLY, [CUSTOMER]);
  await setUserRoles(tenant.db, userActor, BESIDE, [CLERK, CUSTOMER]);
  await setUserRoles(tenant.db, userActor, PLAIN, [CLERK]);
});
afterAll(async () => {
  resetLoaderCaches();
  await purgeTenants();
});

describe('a member whose `user_roles` hold a portal role', () => {
  it('alone: no rule, no page and no grant, as somebody without any role', async () => {
    const access = await accessOf(ONLY);
    expect(access.policy.types).toEqual({});
    expect(access.config.heldRoleIds).toEqual([]);
    expect(access.config.recordTypes).toEqual([]);
    expect(access.config.pages).toEqual([]);
    expect(access.config.homePageId).toBeUndefined();
    expect(Object.values(access.config.grants)).toEqual(GRANT_KEYS.map(() => false));
    const nobody = await accessOf(NOBODY);
    expect(access.policy).toEqual(nobody.policy);
    expect(access.config).toEqual(nobody.config);
  });

  it('beside a role of a member: what that role gives, nothing more', async () => {
    const [beside, plain] = [await accessOf(BESIDE), await accessOf(PLAIN)];
    expect(beside.config.heldRoleIds).toEqual([CLERK]);
    expect(Object.keys(beside.policy.types)).toEqual([TICKET]);
    expect(beside.config.pages.map((p) => p.id)).toEqual([CLERK_PAGE]);
    expect(beside.config.grants.manageMembers).toBe(true);
    expect(beside.policy).toEqual(plain.policy);
    expect(beside.config).toEqual(plain.config);
  });

  it('a preview of the draft gives and draws no more; as the portal role it draws its page only', async () => {
    const full: PreviewOptions = { stack: 'full', readOnly: false };
    const own = await accessOf(ONLY, full);
    // §8.3: drawn as the portal draws the role, with nothing of it above the member's own rights.
    const viewed = await accessOf(ONLY, { ...full, asRoles: [CUSTOMER] });
    for (const access of [own, viewed]) {
      expect(access.policy.types).toEqual({});
      expect(access.config.recordTypes).toEqual([]);
      expect(Object.values(access.config.grants).some(Boolean)).toBe(false);
    }
    expect(own.config.heldRoleIds).toEqual([]);
    expect(own.config.pages).toEqual([]);
    expect(own.drawn?.pages).toEqual([]);
    expect(viewed.config.heldRoleIds).toEqual([CUSTOMER]);
    expect(viewed.drawn?.pages.map((p) => p.id)).toEqual([PORTAL_PAGE]);
  });
});

describe('a publish', () => {
  const tryOut = async (op: DraftOp) => {
    const draft = await getDraft(tenant.db);
    const { baseVersion, rev } = await applyDraftOps(tenant.db, userActor, {
      expectedRev: draft?.rev ?? 0,
      ops: [op],
    });
    return () => publish(tenant.db, userActor, { baseVersion, expectedRev: rev });
  };
  const update = (body: Record<string, unknown>) =>
    ({ op: 'update', id: CUSTOMER, body }) as unknown as DraftOp;

  it('refuses a portal role with a grant, and another audience than the published one', async () => {
    const granted = await tryOut(update({ ...customer, grants: { customize: true } }));
    await refuses(granted, invalid([`objects.${CUSTOMER}`, 'portal_role_grant']));
    const { audience: _audience, ...members } = customer;
    const changed = await tryOut(update(members));
    await refuses(changed, invalid([`objects.${CUSTOMER}`, 'audience_changed']));
    await refuses(
      await tryOut(update({ ...members, audience: 'members' })),
      invalid([`objects.${CUSTOMER}`, 'audience_changed']),
    );
  });
});
