// The ways into a member's or a machine's rights that came after the portal roles (merge of main into
// track T20B): the default roles of a sign-on connection, the map of the directory's groups and the
// token of its feed (T12E), API keys (T09A) and outgoing webhooks (T09E). A portal role gives none of
// them anything (configuration.md §3.6, §5.13): each refuses it, and an id that is a portal role's
// although a stored row names it gives nothing. Workspaces of this file only.
import type { ConfigObject } from '@erp/config';
import { newId } from '@erp/db/id';
import { closeConnections, purgeTenant } from '@erp/db/testing';
import { getUserRoleIds } from '@erp/permissions/server';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { samlTestCredentials } from '../../../../tools/idp-mock/saml.mjs';
import { findOrCreateUser } from '../../src/auth/index.ts';
import { roleAccess } from '../../src/role-access.ts';
import { recomputeMembers } from '../../src/scim/mapping.ts';
import { createScimToken } from '../../src/scim/tokens.ts';
import { saveSsoConnection } from '../../src/sso/connections.ts';
import { ensureMembership } from '../../src/sso/membership.ts';
import { testApp } from '../../src/testing.ts';
import { crmWorkspace, DEAL, ROLE_IDS, type Workspace } from '../procedures/support.ts';
import { newEndpoint } from '../procedures/webhooks-support.ts';
import { seedPlan, unique } from '../request-path/support.ts';
import { actor, clientOf, type Directory, issuesOf, roleEntry } from '../scim/support.ts';
import { rows, verifyDomain } from '../sso/support.ts';

// This file shares its worker: it starts and ends with fresh modules (vitest.config.ts).
vi.hoisted(() => vi.resetModules());
afterAll(async () => {
  await closeConnections();
  vi.resetModules();
});

const { sales: SALES } = ROLE_IDS;
const PORTAL = newId();
const portalRole = {
  id: PORTAL,
  kind: 'role',
  key: 'x_portal_ways',
  rev: 1,
  body: {
    name: { en: 'Customer' },
    audience: 'portal',
    grants: {},
    rules: { [DEAL]: { read: { allow: true } } },
  },
} as unknown as ConfigObject;
const { certificate } = samlTestCredentials();
const saml = (over: object = {}) => ({
  protocol: 'saml' as const,
  name: 'Company ID',
  status: 'active' as const,
  saml: {
    entityId: 'https://idp.example/entity',
    ssoUrl: 'https://idp.example/sso',
    certificates: [certificate],
  },
  ...over,
});

const { person, group, call, setMap } = clientOf(testApp());
let w: Directory;
/** A workspace without the feed: its connection adds people itself. */
let b: Workspace;

beforeAll(async () => {
  const seeded = await crmWorkspace(
    await seedPlan([
      'core',
      'portal',
      'signin.scim',
      'signin.sso',
      'org.units',
      'api.keys',
      'webhooks.core',
    ]),
    [portalRole],
  );
  const domain = `${unique('d')}.example`;
  await verifyDomain(seeded, domain);
  b = await crmWorkspace(await seedPlan(['core', 'signin.sso']), [portalRole]);
  w = { ...seeded, domain, token: await createScimToken(seeded.db, actor, 'directory') };
}, 180_000);
afterAll(async () => {
  await purgeTenant(w.tenantId);
  await purgeTenant(b.tenantId);
});

describe('a portal role is refused', () => {
  it('as a default role of a sign-on connection and in the map of the directory', async () => {
    for (const defaultRoleIds of [[PORTAL], [SALES, PORTAL]]) {
      const res = await call(w, 'signin.ssoSave', saml({ defaultRoleIds }));
      expect([res.status, issuesOf(res)]).toEqual([422, ['roleIds:portal_role']]);
    }
    const g = await group(w);
    const res = await call(w, 'signin.directoryMapSet', {
      entries: [roleEntry(g.id, SALES), roleEntry(g.id, PORTAL)],
    });
    expect([res.status, issuesOf(res)]).toEqual([422, ['roleIds:portal_role']]);
    expect((await call(w, 'signin.directoryMapGet')).data).toEqual({ entries: [] });
  });

  it('as the role of an API key and of an outgoing webhook, like no role at all', async () => {
    for (const roleId of [PORTAL, newId()]) {
      const key = await call(w, 'apiKeys.create', { id: newId(), name: 'Key', roleId });
      expect([key.status, issuesOf(key)]).toEqual([422, ['roleId:role_not_found']]);
      const hook = await call(w, 'webhooks.create', newEndpoint({ roleId }));
      expect(hook.status).toBe(422);
      expect(issuesOf(hook)).toContain('roleId:role_not_found');
    }
    // What a key, an endpoint and a run of a stored row act by: nothing, as for a role that is gone.
    expect(await roleAccess(w.db, PORTAL, 'portal-member-ways')).toBeNull();
    expect(await roleAccess(w.db, SALES, 'portal-member-ways')).not.toBeNull();
  });
});

describe('a stored row that names a portal role', () => {
  it('of the map gives its member nothing, and stops no token of the feed', async () => {
    const anna = await person(w);
    const g = await group(w, [anna]);
    await setMap(w, roleEntry(g.id, SALES));
    await rows(
      w,
      `insert into tenant.directory_group_map (tenant_id, group_id, target_kind, target_id)
       values ($1::uuid, $2::uuid, 'role', $3::uuid)`,
      [g.id, PORTAL],
    );
    await recomputeMembers(w.db, actor, 'all');
    expect(await getUserRoleIds(w.db, anna.userId)).toEqual([SALES]);
    const token = await call(w, 'signin.scimTokenCreate', { name: 'second' });
    expect(token.status, JSON.stringify(token.data)).toBe(200);
    // Taking it out of the map again is nobody's right to be asked for.
    await setMap(w, roleEntry(g.id, SALES));
  });

  it('of a connection gives nobody who signs on anything', async () => {
    const userId = await findOrCreateUser(`${unique('ways')}@example.test`);
    const stored = saml({ defaultRoleIds: [PORTAL, SALES] });
    const connection = await saveSsoConnection(b.db, actor, stored, (ids) => [...ids]);
    expect(await ensureMembership(b.tenantId, userId, connection)).toEqual({ added: true });
    expect(await getUserRoleIds(b.db, userId)).toEqual([SALES]);
  });
});
