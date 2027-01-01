// Whoever stores a role id for others to act with is judged by the version that is published when
// the row is written, and by the roles they hold then: a webhook endpoint (made, changed, started
// again), the default roles of a sign-on connection, the map of the directory's groups and a token
// of the directory feed. Each is asked in both orders: a publish that comes before the write's
// transaction, and one that comes in it. `apiKeys.create` has the same cases in api-keys.test.ts,
// and the writers that take the lock of role assignments theirs in members-portal-roles.test.ts and
// portal-links.test.ts.
import type { ConfigObject } from '@erp/config';
import { commitVersion, getPublished } from '@erp/config/server';
import { newId } from '@erp/db/id';
import { closeConnections, restoreProcessEnv } from '@erp/db/testing';
import { setUserRoles } from '@erp/permissions/server';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { samlTestCredentials } from '../../../../tools/idp-mock/saml.mjs';
import { saveDirectoryMap } from '../../src/scim/mapping.ts';
import { createScimToken, revokeScimToken } from '../../src/scim/tokens.ts';
import { testApp } from '../../src/testing.ts';
import { seedPlan, unique } from '../request-path/support.ts';
import {
  actor,
  clientOf,
  type Directory,
  type Entry,
  issuesOf,
  roleEntry,
} from '../scim/support.ts';
import { rows, verifyDomain } from '../sso/support.ts';
import { HOOK_HOST } from '../webhooks/receiver.ts';
import { COMPANY, crmWorkspace, DEAL } from './support.ts';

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

type Hook = (() => Promise<unknown>) | null;
/** Run once each for a change with this action: right before its transaction, and in it, at its end. */
const hooks = vi.hoisted((): { action: string; ahead: Hook; inside: Hook } => ({
  action: '',
  ahead: null,
  inside: null,
}));
vi.mock('@erp/db', async (importOriginal) => {
  const real = await importOriginal<typeof import('@erp/db')>();
  const once = async (hook: 'ahead' | 'inside', action: string) => {
    const run = hooks[hook];
    if (action !== hooks.action || !run) return;
    hooks[hook] = null;
    await run();
  };
  const commitChange: typeof real.commitChange = async (db, change) => {
    await once('ahead', change.action);
    return real.commitChange(db, {
      ...change,
      async apply(tx) {
        const result = await change.apply(tx);
        await once('inside', change.action);
        return result;
      },
    });
  };
  return { ...real, commitChange };
});

const LESSER = '0190f300-0000-7000-8000-00000000e601';
const MOVING = '0190f300-0000-7000-8000-00000000e602';
const read = { allow: true };
const role = (id: string, key: string, grants: object, rules: object) =>
  ({ id, kind: 'role', key, rev: 1, body: { name: { en: key }, grants, rules } }) as ConfigObject;
/** Whoever holds it manages members and reads deals. */
const lesserRole = role(LESSER, 'x_lesser', { manageMembers: true }, { [DEAL]: { read } });
/** What the lesser admin reads, without managing members. */
const MEMBER = '0190f300-0000-7000-8000-00000000e603';
const memberRole = role(MEMBER, 'x_member', {}, { [DEAL]: { read } });
/** The role that is handed on: what the lesser admin covers, and more than that. */
const NARROW = role(MOVING, 'x_moving', {}, { [DEAL]: { read } });
const WIDE = role(MOVING, 'x_moving', {}, { [DEAL]: { read }, [COMPANY]: { read } });

const { person, group, call } = clientOf(testApp());
let w: Directory;
let groupId: string;
const lesser = <T = { id: string }>(path: string, input?: unknown) =>
  call<T>(w, path, input, w.mover.session);

/** Publishes the tenant's own objects with `object` as given, or without `id`. */
async function publish(object: ConfigObject | null, id = MOVING): Promise<number> {
  const now = await getPublished(w.db);
  if (!now) throw new Error('no published version');
  const doc = now.doc as { objects: ConfigObject[] };
  const others = doc.objects.filter((o) => o.id !== id);
  const { version } = await commitVersion(w.db, actor, {
    source: 'upgrade',
    expectedVersion: now.version,
    pins: now.pins,
    doc: { ...doc, objects: object ? [...others, object] : others } as never,
  });
  return version;
}
const mapTo = (...entries: Entry[]) =>
  saveDirectoryMap(
    w.db,
    actor,
    entries,
    () => {},
    () => {},
  );
const { certificate } = samlTestCredentials();
const connection = () => ({
  protocol: 'saml',
  name: unique('Company ID'),
  status: 'active',
  saml: {
    entityId: 'https://idp.example/entity',
    ssoUrl: 'https://idp.example/sso',
    certificates: [certificate],
  },
  defaultRoleIds: [MOVING],
});
const endpoint = () => ({
  id: newId(),
  name: unique('Books'),
  url: `https://${HOOK_HOST}/${unique('hook')}`,
  events: ['record.updated'],
  roleId: MOVING,
});
const madeEndpoint = async () => {
  const input = endpoint();
  const made = await lesser('webhooks.create', input);
  expect(made.status, JSON.stringify(made.data)).toBe(200);
  return input.id;
};
const table = (name: string, columns: string) =>
  rows(w, `select ${columns} from tenant.${name} where tenant_id = $1::uuid order by ctid`);

/** One way to hand the role on: its audit action, the issue of a refusal, and what it leaves. */
interface Way {
  action: string;
  refusal: string;
  /** Prepares it while the lesser admin covers the role, and answers the call. */
  ready(): Promise<() => Promise<{ status: number; data: unknown }>>;
  stored(): Promise<unknown>;
}
const OF_ROLE = `roleIds.${MOVING}:exceeds_own_rights`;
const RUN_AS = 'roleId:run_as_exceeds';
const endpoints = () => table('webhook_endpoints', 'id, url, status, version, role_id');
const WAYS: Record<string, Way> = {
  'a webhook endpoint made': {
    action: 'webhook.create',
    refusal: RUN_AS,
    ready: async () => () => lesser('webhooks.create', endpoint()),
    stored: endpoints,
  },
  'a webhook endpoint sent elsewhere': {
    action: 'webhook.update',
    refusal: RUN_AS,
    async ready() {
      const id = await madeEndpoint();
      const url = `https://${HOOK_HOST}/${unique('other')}`;
      return () => lesser('webhooks.update', { id, expectedVersion: 1, url });
    },
    stored: endpoints,
  },
  'a paused webhook endpoint started again': {
    action: 'webhook.resume',
    refusal: RUN_AS,
    async ready() {
      const id = await madeEndpoint();
      await rows(
        w,
        `update tenant.webhook_endpoints set status = 'paused', paused_reason = 'failing'
          where tenant_id = $1::uuid and id = $2::uuid returning id`,
        [id],
      );
      return () => lesser('webhooks.resume', { id });
    },
    stored: endpoints,
  },
  'a webhook endpoint given a new secret': {
    action: 'webhook.rotate',
    refusal: RUN_AS,
    async ready() {
      const id = await madeEndpoint();
      return () => lesser('webhooks.rotateSecret', { id });
    },
    stored: () => table('webhook_endpoints', 'id, secret_box'),
  },
  'the default roles of a connection': {
    action: 'sso.connection.save',
    refusal: OF_ROLE,
    ready: async () => () => lesser('signin.ssoSave', connection()),
    stored: () => table('sso_connections', 'id, status, version, default_role_ids'),
  },
  "the map of the directory's groups": {
    action: 'directory.map_set',
    refusal: OF_ROLE,
    async ready() {
      await mapTo();
      return () => lesser('signin.directoryMapSet', { entries: [roleEntry(groupId, MOVING)] });
    },
    stored: () => table('directory_group_map', 'group_id, target_id'),
  },
  'a token of the directory feed': {
    action: 'scim.token.create',
    refusal: OF_ROLE,
    async ready() {
      await mapTo(roleEntry(groupId, MOVING));
      return () => lesser('signin.scimTokenCreate', { name: 'mine' });
    },
    stored: () => table('scim_tokens', 'id, revoked_at'),
  },
};

beforeAll(async () => {
  const seeded = await crmWorkspace(
    await seedPlan(['core', 'signin.scim', 'signin.sso', 'webhooks.core']),
    [lesserRole, memberRole, NARROW],
  );
  const domain = `${unique('d')}.example`;
  await verifyDomain(seeded, domain);
  w = { ...seeded, domain, token: await createScimToken(seeded.db, actor, 'directory') };
  groupId = (await group(w)).id;
  await person(w);
  // Nobody holds more than the lesser admin covers: the first role of a map takes what is held.
  for (const { userId } of Object.values(w.members)) await setUserRoles(w.db, actor, userId, []);
}, 180_000);

beforeEach(async () => {
  hooks.ahead = null;
  hooks.inside = null;
  await setUserRoles(w.db, actor, w.mover.userId, [LESSER]);
  // The ones of the cases before count against the limit.
  await rows(w, 'delete from tenant.webhook_endpoints where tenant_id = $1::uuid');
  await publish(NARROW);
  const tokens = (await table('scim_tokens', 'id::text as id, name, revoked_at')) as {
    id: string;
    name: string;
    revoked_at: unknown;
  }[];
  for (const t of tokens) {
    if (t.name === 'mine' && t.revoked_at === null) await revokeScimToken(w.db, actor, t.id);
  }
});

describe.each(Object.entries(WAYS))('%s', (_name, way) => {
  const before = (run: () => Promise<unknown>) => {
    hooks.action = way.action;
    hooks.ahead = run;
  };

  it('is refused when the role grew past the caller before the write', async () => {
    const act = await way.ready();
    const stored = await way.stored();
    before(() => publish(WIDE));
    const res = await act();
    expect(hooks.ahead, 'published in between').toBeNull();
    expect.soft(res.status, JSON.stringify(res.data)).toBe(422);
    expect.soft(issuesOf(res)).toEqual([way.refusal]);
    expect(await way.stored()).toEqual(stored);
  });

  it('is written once when the publish in between changes nothing for the caller', async () => {
    const act = await way.ready();
    const stored = await way.stored();
    before(() => publish(NARROW));
    const res = await act();
    expect(hooks.ahead, 'published in between').toBeNull();
    expect(res.status, JSON.stringify(res.data)).toBe(200);
    expect(await way.stored()).not.toEqual(stored);
  });

  it('is refused when the caller lost the role that covers it before the write', async () => {
    const act = await way.ready();
    const stored = await way.stored();
    before(() => setUserRoles(w.db, actor, w.mover.userId, []));
    const res = await act();
    expect(hooks.ahead, 'taken in between').toBeNull();
    expect.soft(res.status, JSON.stringify(res.data)).toBe(422);
    expect(await way.stored()).toEqual(stored);
  });

  it('makes a publish wait that comes in its transaction', async () => {
    const act = await way.ready();
    const order: string[] = [];
    let publishing: Promise<unknown> | undefined;
    const { version } = (await getPublished(w.db)) ?? {};
    let during: number | undefined;
    hooks.action = way.action;
    hooks.inside = async () => {
      publishing = publish(WIDE).then(() => order.push('published'));
      await new Promise((resolve) => setTimeout(resolve, 300));
      order.push('checked');
      during = (await getPublished(w.db))?.version;
    };
    const res = await act();
    await publishing;
    expect(res.status, JSON.stringify(res.data)).toBe(200);
    expect(during).toBe(version);
    expect(order).toEqual(['checked', 'published']);
  });
});

describe('a webhook endpoint is written only by who manages members then', () => {
  const ways: [string, string, (id: string) => [string, object]][] = [
    ['made', 'create', () => ['create', endpoint()]],
    ['sent elsewhere', 'update', (id) => ['update', { id, url: `https://${HOOK_HOST}/other` }]],
    ['renamed', 'update', (id) => ['update', { id, name: 'Renamed' }]],
    ['stopped', 'update', (id) => ['update', { id, status: 'disabled' }]],
    ['started again', 'resume', (id) => ['resume', { id }]],
    ['given a new secret', 'rotate', (id) => ['rotateSecret', { id }]],
  ];
  it.each(ways)('%s', async (what, action, inputOf) => {
    const id = await madeEndpoint();
    if (what === 'started again') {
      await rows(
        w,
        `update tenant.webhook_endpoints set status = 'paused', paused_reason = 'failing'
          where tenant_id = $1::uuid and id = $2::uuid returning id`,
        [id],
      );
    }
    const whole = () => table('webhook_endpoints', '*');
    const stored = await whole();
    const [name, input] = inputOf(id);
    const versioned = name === 'update' ? { ...input, expectedVersion: 1 } : input;
    hooks.action = `webhook.${action}`;
    hooks.ahead = () => setUserRoles(w.db, actor, w.mover.userId, [MEMBER]);
    const res = await lesser(`webhooks.${name}`, versioned);
    expect(hooks.ahead, 'taken in between').toBeNull();
    expect.soft(res.status, JSON.stringify(res.data)).toBe(403);
    expect(await whole()).toEqual(stored);
    // With the grant the same call is written.
    await setUserRoles(w.db, actor, w.mover.userId, [LESSER]);
    expect((await lesser(`webhooks.${name}`, versioned)).status).toBe(200);
  });
});

it('a token is judged by a role of the map that is live again since the request began', async () => {
  await mapTo(roleEntry(groupId, MOVING));
  // Gone, the role gives nothing, so the token is allowed; back and wide, it is not.
  await publish(null);
  hooks.action = 'scim.token.create';
  hooks.ahead = () => publish(WIDE);
  const res = await lesser('signin.scimTokenCreate', { name: 'mine' });
  expect(hooks.ahead, 'published in between').toBeNull();
  expect(res.status, JSON.stringify(res.data)).toBe(422);
  expect(issuesOf(res)).toEqual([OF_ROLE]);
});
