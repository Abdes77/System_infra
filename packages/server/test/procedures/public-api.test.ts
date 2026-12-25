// `publicApi.self` and `publicApi.schema` (docs/design/part-09.md 2.13, 4.2; step T09AS07): what a
// key may learn of itself and of its workspace's record types. The keys are called at `/api/v1` as
// a program calls them; the tenant is on the seeded CRM template.
import { contract } from '@erp/api-contract';
import { type ConfigObject, effectiveConfig, type ResolvedRecordType } from '@erp/config';
import { commitVersion, getPublished, loadConfigInput } from '@erp/config/server';
import { newId } from '@erp/db/id';
import { withConn } from '@erp/db/testing';
import { call } from '@orpc/server';
import { beforeAll, describe, expect, it } from 'vitest';
import type { z } from 'zod';
import type { RequestContext } from '../../src/middleware/context.ts';
import { procedures } from '../../src/procedures/index.ts';
import { type TestApp, testApp } from '../../src/testing.ts';
import { keyFor, v1 } from '../api-keys/support.ts';
import { overrideFeatures } from '../permissions/support.ts';
import {
  AMOUNT,
  answer,
  COMPANY,
  crmWorkspace,
  DEAL,
  LIMITED_ROLE,
  ROLE_IDS,
  ROLE_NAMES,
  type RoleName,
  type Workspace,
} from './support.ts';

const MOVING_ROLE = '0190f300-0000-7000-8000-00000000c701';
const CASE_MS = 60_000;
const ROLE_OF: Record<RoleName, string> = { ...ROLE_IDS, limited: LIMITED_ROLE };
const EXPIRES = new Date('2099-01-02T03:04:05.000Z');

interface Self {
  key: { id: string; name: string; expiresAt: string | null };
  role: { id: string; name: Record<string, string> };
  tenant: { id: string; name: string };
}
interface Schema {
  recordTypes: ResolvedRecordType[];
}
type Key = { id: string; key: string };

const movingRules = (amount?: 'hidden') => ({
  [DEAL]: { read: { allow: true }, ...(amount ? { fields: { [AMOUNT]: amount } } : {}) },
});
const movingRole = {
  id: MOVING_ROLE,
  kind: 'role',
  key: 'x_moving',
  rev: 1,
  body: { name: { en: 'Moving' }, grants: {}, rules: movingRules() },
} as unknown as ConfigObject;

let a: Workspace;
let app: TestApp;
const keys = {} as Record<RoleName | 'moving', Key>;

async function ask<T>(
  name: 'self' | 'schema',
  key: Key,
  input?: unknown,
  on: TestApp = app,
): Promise<T> {
  const res = await v1(on, a.host, key.key, `publicApi/${name}`, input);
  expect(res.status, `${name}: ${JSON.stringify(res.body)}`).toBe(200);
  const schema = contract.publicApi[name]['~orpc'].outputSchema as z.ZodType;
  expect(schema.parse(res.body), name).toEqual(res.body);
  return res.body as T;
}

/** The types without the conditions of their access, which name the user for a member. */
const withoutConditions = (types: ResolvedRecordType[]) =>
  types.map((type) => ({
    ...type,
    access: Object.fromEntries(
      Object.entries(type.access).map(([action, rule]) => [action, { allow: rule.allow }]),
    ),
  }));

const fieldIds = (schema: Schema, typeId: string): string[] =>
  schema.recordTypes.find((t) => t.id === typeId)?.fields.map((f) => f.id) ?? [];

beforeAll(async () => {
  a = await crmWorkspace('standard', [movingRole]);
  await overrideFeatures(a.tenantId, { 'api.keys': true });
  for (const role of ROLE_NAMES) keys[role] = await keyFor(a, ROLE_OF[role]);
  keys.moving = await keyFor(a, MOVING_ROLE);
  app = testApp();
}, 120_000);

describe('publicApi.self', () => {
  it(
    'answers the key, its role and its workspace for a key of each role, and nothing else',
    async () => {
      const names: Record<RoleName, string> = {
        admin: 'Admin',
        sales: 'Sales',
        viewer: 'Viewer',
        limited: 'Limited',
      };
      const tenant = await answer<{ tenant: { name: string } }>(
        app.as(a.members.admin.session, a.host).call('me.get'),
      );
      for (const role of ROLE_NAMES) {
        const self = await ask<Self>('self', keys[role]);
        expect(self, role).toEqual({
          key: { id: keys[role].id, name: 'Test key', expiresAt: null },
          role: { id: ROLE_OF[role], name: expect.objectContaining({ en: names[role] }) },
          tenant: { id: a.tenantId, name: tenant.data.tenant.name },
        });
      }
    },
    CASE_MS,
  );

  it('gives the end of a key that has one, and takes nothing from the request', async () => {
    const ending = await keyFor(a, ROLE_IDS.viewer, { expiresAt: EXPIRES });
    const self = await ask<Self>('self', ending, {
      key: { id: keys.admin.id },
      role: { id: ROLE_IDS.admin },
      tenant: { id: newId() },
    });
    expect(self.key).toEqual({ id: ending.id, name: 'Test key', expiresAt: EXPIRES.toISOString() });
    expect(self.role.id).toBe(ROLE_IDS.viewer);
    expect(self.tenant.id).toBe(a.tenantId);
  });

  it('answers a request without a body, the form the published document gives', async () => {
    for (const name of ['self', 'schema'] as const) {
      const operation = `https://${a.host}/api/v1/publicApi/${name}`;
      const headers = { authorization: `Bearer ${keys.viewer.key}` };
      const res = await app.fetch(new Request(operation, { method: 'POST', headers }));
      expect(res.status, name).toBe(200);
      expect(await res.json(), name).toEqual(await ask(name, keys.viewer));
    }
  });

  it('a role that is gone since the key was checked is refused, as the request path does', async () => {
    const context = {
      apiKey: { id: newId(), name: 'Gone', roleId: newId(), expiresAt: null },
      tenant: { id: a.tenantId, name: 'Gone' },
      db: a.db,
      runtime: {},
      schema: {},
      policy: {},
      store: {},
    } as unknown as RequestContext;
    for (const procedure of [procedures.publicApi.self, procedures.publicApi.schema]) {
      await expect(call(procedure, undefined, { context })).rejects.toMatchObject({
        code: 'FORBIDDEN',
      });
    }
  });
});

describe('publicApi.schema', () => {
  it(
    'gives a key of each role the record types and fields a member of that role gets',
    async () => {
      for (const role of ROLE_NAMES) {
        const got = await ask<Schema>('schema', keys[role]);
        const member = await answer<{ config: Schema }>(
          app.as(a.members[role].session, a.host).call('config.resolved'),
        );
        expect(member.status, role).toBe(200);
        expect(Object.keys(got), role).toEqual(['recordTypes']);
        expect(got.recordTypes.length, role).toBeGreaterThan(0);
        expect(withoutConditions(got.recordTypes), role).toEqual(
          withoutConditions(member.data.config.recordTypes),
        );
        // No condition of a key names a person.
        expect(JSON.stringify(got), role).not.toContain(a.members[role].userId);
      }
    },
    CASE_MS,
  );

  it(
    'never names a hidden field, nor a type the role may not touch',
    async () => {
      const limited = await ask<Schema>('schema', keys.limited);
      const self = await ask<Self>('self', keys.limited);
      expect(JSON.stringify([self, limited])).not.toContain(AMOUNT);
      expect(limited.recordTypes.map((t) => t.id)).toEqual([DEAL]);
      expect(fieldIds(limited, DEAL).length).toBeGreaterThan(0);
      expect(limited.recordTypes[0]?.fields.map((f) => f.key)).not.toContain('amount');

      const admin = await ask<Schema>('schema', keys.admin);
      expect(admin.recordTypes.map((t) => t.id)).toContain(COMPANY);
      expect(fieldIds(admin, DEAL)).toContain(AMOUNT);
    },
    CASE_MS,
  );

  it(
    'holds nothing of pages, navigation, views, roles or grants',
    async () => {
      const { objects } = effectiveConfig(await loadConfigInput(a.tenantId));
      const others = objects.filter((o) => o.kind !== 'record_type' && o.kind !== 'field');
      for (const kind of ['role', 'page', 'nav_item']) {
        expect(others.map((o) => o.kind)).toContain(kind);
      }
      for (const role of ROLE_NAMES) {
        const text = JSON.stringify(await ask<Schema>('schema', keys[role]));
        for (const other of others) expect(text, `${role}: ${other.kind}`).not.toContain(other.id);
        expect(text).not.toContain('grants');
      }
    },
    CASE_MS,
  );
});

describe('the published configuration', () => {
  it(
    'a published change shows in the next call of both, a draft does not',
    async () => {
      const admin = (path: string, input?: unknown) =>
        app.as(a.members.admin.session, a.host).call(path, input);
      const seen = async () => ({
        fields: fieldIds(await ask<Schema>('schema', keys.moving), DEAL),
        role: (await ask<Self>('self', keys.moving)).role.name.en,
      });
      const before = await seen();
      expect(before).toMatchObject({ role: 'Moving' });
      expect(before.fields).toContain(AMOUNT);

      const opened = await answer<{ draft: { rev: number } }>(admin('builder.draftGet'));
      expect(opened.status, JSON.stringify(opened.data)).toBe(200);
      const drafted = await answer<{ rev: number; baseVersion: number; issues: unknown[] }>(
        admin('builder.draftApply', {
          expectedRev: opened.data.draft.rev,
          ops: [
            {
              op: 'update',
              id: MOVING_ROLE,
              body: { name: { en: 'Moved' }, grants: {}, rules: movingRules('hidden') },
            },
          ],
        }),
      );
      expect(drafted.status, JSON.stringify(drafted.data)).toBe(200);
      expect(drafted.data.issues).toEqual([]);
      expect(await seen()).toEqual(before);

      const published = await answer(
        admin('builder.publish', {
          baseVersion: drafted.data.baseVersion,
          expectedRev: drafted.data.rev,
        }),
      );
      expect(published.status, JSON.stringify(published.data)).toBe(200);
      const after = await seen();
      expect(after.role).toBe('Moved');
      expect(after.fields).toEqual(before.fields.filter((id) => id !== AMOUNT));

      // A role removed by a later version: the key has no access left.
      const now = await getPublished(a.db);
      if (!now) throw new Error('no published version');
      const doc = now.doc as { schemaVersion: number; objects: ConfigObject[] };
      await commitVersion(
        a.db,
        { userId: null, staffId: null, requestId: 'public-api-test' },
        {
          source: 'upgrade',
          expectedVersion: now.version,
          pins: now.pins,
          doc: { ...doc, objects: doc.objects.filter((o) => o.id !== MOVING_ROLE) },
        },
      );
      for (const name of ['self', 'schema']) {
        const res = await v1(app, a.host, keys.moving.key, `publicApi/${name}`);
        expect(res.status, name).toBe(403);
      }
    },
    CASE_MS,
  );
});

describe('who is answered', () => {
  it('a session gets 404 on /api/rpc, whatever its role', async () => {
    for (const role of ROLE_NAMES) {
      for (const name of ['publicApi.self', 'publicApi.schema']) {
        const res = await answer(app.as(a.members[role].session, a.host).call(name));
        expect(res.status, `${role} ${name}`).toBe(404);
        expect(res.data, `${role} ${name}`).toMatchObject({ code: 'NOT_FOUND' });
      }
    }
  });

  it(
    'with api.keys off a key gets 404',
    async () => {
      await overrideFeatures(a.tenantId, { 'api.keys': false });
      try {
        // A new app: nothing of the tenant's state is cached in it.
        const off = testApp();
        for (const name of ['self', 'schema']) {
          const res = await v1(off, a.host, keys.admin.key, `publicApi/${name}`);
          expect(res.status, name).toBe(404);
          expect(res.body, name).toMatchObject({ code: 'NOT_FOUND' });
        }
      } finally {
        await overrideFeatures(a.tenantId, { 'api.keys': true });
      }
    },
    CASE_MS,
  );

  it('no answer holds the key, its hash or its last characters', async () => {
    const made = await keyFor(a, ROLE_IDS.admin);
    const self = await ask<Self>('self', made, undefined, testApp());
    const schema = await ask<Schema>('schema', made, undefined, testApp());
    const stored = await withConn('migrator', 'tenant', async (c) => {
      await c.query('begin');
      try {
        await c.query(`select set_config('app.tenant_id', $1, true)`, [a.tenantId]);
        return await c.query('select secret_hash, last4 from tenant.api_keys where id = $1::uuid', [
          made.id,
        ]);
      } finally {
        await c.query('rollback');
      }
    });
    const { secret_hash: hash, last4 } = stored[0] as { secret_hash: string; last4: string };
    const text = JSON.stringify([self, schema]);
    for (const secret of [made.key, hash, 'last4', 'secretHash', 'secret_hash']) {
      expect(text).not.toContain(secret);
    }
    // `last4` is four characters, which an id may hold by chance: the members are listed instead.
    expect(made.key.endsWith(last4)).toBe(true);
    expect(Object.keys(self)).toEqual(['key', 'role', 'tenant']);
    expect(Object.keys(self.key).sort()).toEqual(['expiresAt', 'id', 'name']);
    expect(Object.values(self.key)).not.toContain(last4);
  });
});
