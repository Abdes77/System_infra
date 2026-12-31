// The registry of the credentials of `/api/v1` and the kind of an API key (T09AS02,
// docs/design/part-09.md 2.8, 2.11, 2.14): the refused prefixes, `tenantOf` without a read, and
// `verify` in one tenant with the secret compared in every case. Tenants of this file only; keys
// are planted as the migrator.
import { getTenantDb } from '@erp/db';
import { newId } from '@erp/db/id';
import {
  closeConnections,
  createTestTenant,
  purgeTenant,
  type TestTenant,
  withConn,
} from '@erp/db/testing';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  type ApiCredentialKind,
  apiCredentialKinds,
  defineApiCredentialKind,
} from '../../src/api-keys/credentials.ts';
import { mintApiKey } from '../../src/api-keys/format.ts';
import { apiKeyKind } from '../../src/api-keys/kind.ts';
import { sameHash } from '../../src/hash.ts';
import { testApp } from '../../src/testing.ts';
import { overrideFeatures } from '../permissions/support.ts';
import { crmWorkspace, ROLE_IDS } from '../procedures/support.ts';

// This file shares its worker: it starts and ends with fresh modules (vitest.config.ts).
vi.hoisted(() => vi.resetModules());
afterAll(async () => {
  await closeConnections();
  vi.resetModules();
});

// Both keep their real behaviour and count their calls.
vi.mock('../../src/hash.ts', { spy: true });
vi.mock('@erp/db', async (importOriginal) => {
  const db = await importOriginal<typeof import('@erp/db')>();
  return { ...db, getTenantDb: vi.fn(db.getTenantDb) };
});

const NOW = new Date('2026-12-22T12:00:00.000Z');
const at = (ms: number): Date => new Date(NOW.getTime() + ms);

let a: TestTenant;
let b: TestTenant;

interface Planted {
  id: string;
  roleId: string;
  key: string;
  secretHash: string;
}

async function plant(
  t: TestTenant,
  row: { status?: 'active' | 'revoked'; expiresAt?: Date | null } = {},
): Promise<Planted> {
  const id = newId();
  const roleId = newId();
  const { key, secretHash, last4 } = mintApiKey(t.tenantId, id);
  await withConn('migrator', t.target, async (c) => {
    await c.query('begin');
    await c.query(`select set_config('app.tenant_id', $1, true)`, [t.tenantId]);
    await c.query(
      `insert into tenant.api_keys
         (tenant_id, id, name, role_id, secret_hash, last4, status, expires_at, created_by)
       values ($1::uuid, $2::uuid, 'Web shop', $3::uuid, $4, $5, $6, $7::timestamptz, $8::uuid)`,
      [
        t.tenantId,
        id,
        roleId,
        secretHash,
        last4,
        row.status ?? 'active',
        row.expiresAt?.toISOString() ?? null,
        newId(),
      ],
    );
    await c.query('commit');
  });
  return { id, roleId, key, secretHash };
}

/** The key with another secret of the right shape. */
const wrongSecret = (key: string): string => key.slice(0, -1) + (key.endsWith('A') ? 'B' : 'A');

const kindOf = (prefix: string): ApiCredentialKind => ({
  prefix,
  tenantOf: () => null,
  verify: async () => null,
});

beforeAll(async () => {
  a = await createTestTenant({ name: 'API keys A' });
  b = await createTestTenant({ name: 'API keys B' });
});

afterAll(async () => {
  await purgeTenant(a.tenantId);
  await purgeTenant(b.tenantId);
});

beforeEach(() => {
  vi.mocked(sameHash).mockClear();
  vi.mocked(getTenantDb).mockClear();
});

describe('the registry of credential kinds', () => {
  it('holds the kind of API keys once its file is loaded, and the same definition again changes nothing', () => {
    expect(apiCredentialKinds()).toEqual([apiKeyKind]);
    expect(apiKeyKind.prefix).toBe('erpk1_');
    defineApiCredentialKind(apiKeyKind);
    expect(apiCredentialKinds()).toEqual([apiKeyKind]);
  });

  it('refuses a second kind with a prefix that is taken', () => {
    expect(() => defineApiCredentialKind(kindOf('erpk1_'))).toThrow('has a kind already');
    // An equal copy is another definition too.
    expect(() => defineApiCredentialKind({ ...apiKeyKind })).toThrow('has a kind already');
    expect(apiCredentialKinds()).toEqual([apiKeyKind]);
  });

  it('refuses a prefix that starts another, in both directions', () => {
    for (const prefix of ['erpk1_x_', 'erpk1', 'erp', 'e', '']) {
      expect(() => defineApiCredentialKind(kindOf(prefix))).toThrow('one starts the other');
    }
    expect(apiCredentialKinds()).toEqual([apiKeyKind]);
  });

  it('refuses a prefix of another shape', () => {
    for (const prefix of ['_', 'abc', 'Abc1_', 'ab-c_', 'a_b_', ' abc_', 'abc_\n', 'abc_ ']) {
      expect(() => defineApiCredentialKind(kindOf(prefix))).toThrow('invalid prefix');
    }
    expect(apiCredentialKinds()).toEqual([apiKeyKind]);
  });

  it('takes another kind beside it, and neither the list nor a kind can be changed from outside', () => {
    const script = kindOf('erps1_');
    defineApiCredentialKind(script);
    expect(apiCredentialKinds()).toEqual([apiKeyKind, script]);

    (apiCredentialKinds() as ApiCredentialKind[]).length = 0;
    expect(apiCredentialKinds()).toEqual([apiKeyKind, script]);
    for (const kind of [apiKeyKind, script]) {
      expect(() => {
        kind.verify = async () => ({}) as never;
      }).toThrow(TypeError);
      expect(() => {
        kind.prefix = 'x_';
      }).toThrow(TypeError);
    }
  });
});

describe('the kind of an API key', () => {
  it('names the tenant of a key without a database call', () => {
    const { key } = mintApiKey(a.tenantId, newId());
    expect(apiKeyKind.tenantOf(key)).toBe(a.tenantId);
    // Also of a tenant that does not exist: nothing is looked up.
    const nobody = newId();
    expect(apiKeyKind.tenantOf(mintApiKey(nobody, newId()).key)).toBe(nobody);
    for (const text of ['', 'erpk1_', `${key} `, key.toUpperCase()]) {
      expect(apiKeyKind.tenantOf(text)).toBeNull();
    }
    expect(getTenantDb).not.toHaveBeenCalled();
  });

  it('answers the principal of a good key, with one read in its tenant', async () => {
    const forever = await plant(a);
    const principal = await apiKeyKind.verify(forever.key, a.tenantId);
    expect(principal).toEqual({
      kind: 'api_key',
      id: forever.id,
      name: 'Web shop',
      roleId: forever.roleId,
      expiresAt: null,
      rate: { kind: 'key', id: forever.id },
      meter: 'api_key_calls',
      requestIdPrefix: `apikey:${forever.id}`,
    });
    expect(vi.mocked(getTenantDb).mock.calls).toEqual([[a.tenantId]]);
    expect(sameHash).toHaveBeenCalledTimes(1);
    expect(JSON.stringify(principal)).not.toContain(forever.key.slice(-43));
    expect(JSON.stringify(principal)).not.toContain(forever.secretHash);

    const ending = await plant(a, { expiresAt: at(1) });
    expect(await apiKeyKind.verify(ending.key, a.tenantId, NOW)).toMatchObject({
      id: ending.id,
      expiresAt: at(1).toISOString(),
    });
  });

  it('refuses a wrong secret, an unknown id, a revoked and an expired key alike, each after one compare', async () => {
    const good = await plant(a);
    const revoked = await plant(a, { status: 'revoked' });
    const expired = await plant(a, { expiresAt: at(-1) });
    const endsNow = await plant(a, { expiresAt: NOW });
    const ofB = await plant(b);
    // B's key id and secret under A's tenant part: the row of B is not seen from A.
    const idOfB = `erpk1_${a.tenantId.replaceAll('-', '')}${ofB.key.slice(38)}`;
    expect(await apiKeyKind.verify(ofB.key, b.tenantId, NOW)).toMatchObject({ id: ofB.id });

    for (const [name, text] of Object.entries({
      'wrong secret': wrongSecret(good.key),
      'unknown id': mintApiKey(a.tenantId, newId()).key,
      revoked: revoked.key,
      'revoked, wrong secret': wrongSecret(revoked.key),
      expired: expired.key,
      'expired, wrong secret': wrongSecret(expired.key),
      'expires at this moment': endsNow.key,
      'a key id of tenant B': idOfB,
    })) {
      vi.mocked(sameHash).mockClear();
      vi.mocked(getTenantDb).mockClear();
      expect([name, apiKeyKind.tenantOf(text)]).toEqual([name, a.tenantId]);
      expect([name, await apiKeyKind.verify(text, a.tenantId, NOW)]).toEqual([name, null]);
      expect([name, vi.mocked(getTenantDb).mock.calls]).toEqual([name, [[a.tenantId]]]);
      // One compare of two hashes of full length, whatever the reason.
      const compared = vi.mocked(sameHash).mock.calls;
      expect([name, compared.length]).toEqual([name, 1]);
      expect(compared[0]?.map((hash) => hash.length)).toEqual([64, 64]);
    }
    expect(await apiKeyKind.verify(good.key, a.tenantId, NOW)).toMatchObject({ id: good.id });
  });

  it('refuses a key of another tenant and a malformed text before any read', async () => {
    const ofB = await plant(b);
    for (const text of [ofB.key, '', `${ofB.key}\n`, 'erpk1_x']) {
      expect(await apiKeyKind.verify(text, a.tenantId)).toBeNull();
    }
    expect(getTenantDb).not.toHaveBeenCalled();
  });

  it('puts nothing of the key into the error of a failed read', async () => {
    const nobody = newId();
    const { key, secretHash } = mintApiKey(nobody, newId());
    const error: unknown = await apiKeyKind.verify(key, nobody).then(
      () => null,
      (caught: unknown) => caught,
    );
    expect(error).toBeInstanceOf(Error);
    const { message, stack, cause } = error as Error;
    const text = [message, stack, String(cause), JSON.stringify(error)].join('\n');
    expect(text).not.toContain(key.slice(-43));
    expect(text).not.toContain(secretHash);
  });
});

describe('the name given to a key', () => {
  it('with a NUL or half a surrogate pair is refused as invalid', async () => {
    const ws = await crmWorkspace();
    try {
      await overrideFeatures(ws.tenantId, { 'api.keys': true });
      const app = testApp();
      for (const name of ['a\u0000b', 'half \ud83d']) {
        const res = await app.fetch(
          new Request(`https://${ws.host}/api/rpc/apiKeys/create`, {
            method: 'POST',
            headers: {
              origin: `https://${ws.host}`,
              cookie: ws.members.admin.session.cookie,
              'content-type': 'application/json',
            },
            body: JSON.stringify({ json: { id: newId(), name, roleId: ROLE_IDS.viewer } }),
          }),
        );
        expect(res.status).toBe(422);
        const { json } = (await res.json()) as { json: { data: { issues: unknown } } };
        expect(json.data.issues).toEqual([{ path: 'name', code: 'invalid' }]);
      }
    } finally {
      await purgeTenant(ws.tenantId);
    }
  }, 120_000);
});
