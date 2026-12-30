// Company sign-on as a first factor (docs/design/part-12.md 2.20, step T12ES06b): the effective
// policy accepts `sso` while the tenant holds `signin.sso` and has an active connection, whatever its
// stored row says and also with neither sign-in key, and without the key only where the stored row
// relies on it: it requires company sign-on or names no other method (J-3); never on the platform address and
// never through `SIGNIN_METHODS`. `@erp/db` is wrapped with a counter, so a test sees every
// statement `policyOf` sends.
import { newId } from '@erp/db/id';
import { closeConnections, createTestTenant, withConn } from '@erp/db/testing';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { deployedMethods, SWITCHABLE_METHODS } from '../../src/auth/signin-methods.ts';
import {
  acceptableFirstFactors,
  DEFAULT_POLICY,
  effectivePolicy,
  LEGACY_POLICY,
  policyOf,
  type SigninPolicyRow,
  satisfies,
  survivesMethodCut,
} from '../../src/auth/signin-policy.ts';
import { testApp } from '../../src/testing.ts';
import { crmWorkspace, type Workspace } from '../procedures/support.ts';

// This file shares its worker: it starts and ends with fresh modules (vitest.config.ts).
vi.hoisted(() => vi.resetModules());
afterAll(async () => {
  await closeConnections();
  vi.resetModules();
});

/** What the counter saw while `on`. */
const probe = vi.hoisted(() => ({ on: false, log: [] as string[] }));

vi.mock('@erp/db', async (importOriginal) => {
  const real = await importOriginal<typeof import('@erp/db')>();
  return {
    ...real,
    getTenantDb: (...args: Parameters<typeof real.getTenantDb>) => {
      const db = real.getTenantDb(...args);
      if (!probe.on) return db;
      const read: typeof db.read = (fn) =>
        db.read((tx) =>
          fn({
            tenantId: tx.tenantId,
            query: (text: string, params?: readonly unknown[]) => {
              probe.log.push(text);
              return tx.query(text, params);
            },
          } as typeof tx),
        );
      return { read } as typeof db;
    },
    platformApi: (...args: Parameters<typeof real.platformApi>) => {
      if (probe.on) probe.log.push('platform_api');
      return real.platformApi(...args);
    },
  };
});

/** Runs `fn` with the counter on; what it sent. */
async function counted<T>(fn: () => Promise<T>): Promise<{ result: T; sent: string[] }> {
  probe.log = [];
  probe.on = true;
  try {
    const result = await fn();
    return { result, sent: [...probe.log] };
  } finally {
    probe.on = false;
  }
}

const EVERYTHING = ['password', 'passkey', 'google', 'microsoft', 'totp'];
const SSO = 'signin.sso';
const BOTH = ['signin.methods', 'signin.policy'];
const ACTIVE = { ssoActive: true };
const INACTIVE = { ssoActive: false };
const ROW: SigninPolicyRow = {
  methods: ['email-code', 'password'],
  second_factor: 'optional',
  idle_minutes: 60,
  remember_idle_days: 7,
  absolute_hours: 48,
};
const row = (methods: string[]): SigninPolicyRow => ({ ...ROW, methods });

type Status = 'draft' | 'active' | 'disabled';
interface Owner {
  tenantId: string;
  target: Awaited<ReturnType<typeof createTestTenant>>['target'];
}

async function tenantSql(owner: Owner, text: string, params: unknown[] = []): Promise<void> {
  await withConn('migrator', owner.target, async (c) => {
    await c.query('begin');
    await c.query(`select set_config('app.tenant_id', $1, true)`, [owner.tenantId]);
    await c.query(text, params);
    await c.query('commit');
  });
}
const connection = (owner: Owner, status: Status) =>
  tenantSql(
    owner,
    `insert into tenant.sso_connections (tenant_id, id, protocol, name, status, oidc_issuer, oidc_client_id)
     values ($1::uuid, $2::uuid, 'oidc', 'Company', $3, 'https://idp.test', 'client')`,
    [owner.tenantId, newId(), status],
  );
const setStatus = (owner: Owner, status: Status) =>
  tenantSql(owner, 'update tenant.sso_connections set status = $2 where tenant_id = $1::uuid', [
    owner.tenantId,
    status,
  ]);
const storeRow = (owner: Owner, methods: string[]) =>
  tenantSql(
    owner,
    `insert into tenant.signin_policy
       (tenant_id, methods, second_factor, idle_minutes, remember_idle_days, absolute_hours)
     values ($1::uuid, $2::text[], 'optional', 60, 7, 48)`,
    [owner.tenantId, methods],
  );

describe('the deployment switch', () => {
  it('SIGNIN_METHODS cannot name sso', () => {
    expect(SWITCHABLE_METHODS).not.toContain('sso');
    expect(() => deployedMethods({ SIGNIN_METHODS: 'sso' })).toThrow(/"sso"/);
    expect(() => deployedMethods({ SIGNIN_METHODS: 'sso' }, ['sso'])).toThrow(/"sso"/);
  });
});

describe('acceptableFirstFactors and survivesMethodCut', () => {
  it('sso with the key only, whatever is deployed', () => {
    expect(acceptableFirstFactors([SSO], [])).toEqual(['email-code', 'sso']);
    expect(acceptableFirstFactors([SSO], EVERYTHING)).toEqual(['email-code', 'sso']);
    expect(acceptableFirstFactors([SSO, 'signin.methods'], ['password'])).toEqual([
      'email-code',
      'password',
      'sso',
    ]);
    for (const features of [[], ['core'], BOTH]) {
      expect(acceptableFirstFactors(features, EVERYTHING)).not.toContain('sso');
    }
    expect(survivesMethodCut(['sso'], [SSO], [])).toBe(true);
    expect(survivesMethodCut(['sso'], BOTH, EVERYTHING)).toBe(false);
  });

  it('never on the platform address, nor as a deployed method', () => {
    for (const deployed of [[], EVERYTHING, ['sso'], [...EVERYTHING, 'sso']]) {
      expect(acceptableFirstFactors(null, deployed)).not.toContain('sso');
      expect(acceptableFirstFactors(BOTH, deployed)).not.toContain('sso');
      expect(survivesMethodCut(['sso'], null, deployed)).toBe(false);
    }
  });
});

describe('effectivePolicy', () => {
  it('a tenant with signin.sso only (legacy): the emailed code and sso, the legacy limits', () => {
    for (const deployed of [[], EVERYTHING]) {
      expect(effectivePolicy(null, [SSO], deployed, ACTIVE)).toEqual({
        ...LEGACY_POLICY,
        methods: ['email-code', 'sso'],
      });
    }
    expect(LEGACY_POLICY.methods).toEqual(['email-code']);
  });

  it('the key and an active connection add sso to the default', () => {
    expect(effectivePolicy(null, [SSO, ...BOTH], EVERYTHING, ACTIVE)).toEqual({
      ...DEFAULT_POLICY,
      methods: ['email-code', 'password', 'passkey', 'google', 'microsoft', 'sso'],
    });
    expect(effectivePolicy(null, [SSO, 'signin.policy'], [], ACTIVE).methods).toEqual([
      'email-code',
      'sso',
    ]);
  });

  it('not with the key alone, nor with a connection alone where no row relies on it', () => {
    for (const stored of [null, ROW, row(['email-code', 'sso'])]) {
      for (const keys of [[], ['signin.methods'], ['signin.policy'], BOTH]) {
        const withKey = [SSO, ...keys];
        expect(effectivePolicy(stored, withKey, EVERYTHING).methods).not.toContain('sso');
        expect(effectivePolicy(stored, withKey, EVERYTHING, INACTIVE).methods).not.toContain('sso');
        expect(effectivePolicy(stored, keys, EVERYTHING, ACTIVE).methods).not.toContain('sso');
      }
    }
  });

  it('not on the platform address', () => {
    for (const deployed of [[], EVERYTHING, ['sso']]) {
      expect(effectivePolicy(null, null, deployed, ACTIVE).methods).not.toContain('sso');
      expect(effectivePolicy(row(['sso']), null, deployed, ACTIVE).methods).not.toContain('sso');
    }
  });

  it('a stored row without sso still accepts it, with the limits of the row', () => {
    const p = effectivePolicy(ROW, [SSO, ...BOTH], EVERYTHING, ACTIVE);
    expect(p.methods).toEqual(['email-code', 'password', 'sso']);
    expect(p.idleSeconds).toBe(3600);
    expect(satisfies(p, ['sso'])).toBe(true);
  });

  it('a row of sso alone stays sso alone, and is the emailed code once the connection is off', () => {
    const stored = row(['sso']);
    const keys = [SSO, ...BOTH];
    expect(effectivePolicy(stored, keys, EVERYTHING, ACTIVE).methods).toEqual(['sso']);
    expect(effectivePolicy(stored, keys, EVERYTHING, INACTIVE).methods).toEqual(['email-code']);
  });

  it('a row whose methods are all cut accepts sso alone, and nothing without it', () => {
    const p = effectivePolicy(row(['password']), [SSO, 'signin.policy'], [], ACTIVE);
    expect(p.methods).toEqual(['sso']);
    expect(effectivePolicy(row(['password', 'sso']), [SSO], [], INACTIVE).methods).toEqual([]);
  });

  it('a row that relies on it keeps it without the key, while a connection is active (J-3)', () => {
    const required = { ...ROW, sso_required: true };
    for (const stored of [required, row(['sso'])]) {
      for (const keys of [[], BOTH]) {
        const p = effectivePolicy(stored, keys, EVERYTHING, ACTIVE);
        expect(p).toEqual(effectivePolicy(stored, [SSO, ...BOTH], EVERYTHING, ACTIVE));
        expect(p.methods).toContain('sso');
      }
    }
    // The connection off: nobody is required, and a row of sso alone is the emailed code.
    expect(effectivePolicy(required, [], EVERYTHING, INACTIVE)).toMatchObject({
      methods: ['email-code', 'password'],
      ssoRequired: false,
    });
    expect(effectivePolicy(row(['sso']), [], EVERYTHING, INACTIVE).methods).toEqual(['email-code']);
  });
});

describe('policyOf', () => {
  const env = {};
  const holding = (keys: string[]) => ({ tenantFeatures: async () => keys });

  it('follows the status of the connection, and only its own tenant has it', async () => {
    const [tenant, other] = await Promise.all([createTestTenant(), createTestTenant()]);
    const methods = async (id: string) => (await policyOf(id, holding([SSO]), env)).policy.methods;
    expect(await methods(tenant.tenantId)).toEqual(['email-code']);
    await connection(tenant, 'draft');
    expect(await methods(tenant.tenantId)).toEqual(['email-code']);
    await setStatus(tenant, 'active');
    expect(await policyOf(tenant.tenantId, holding([SSO]), env)).toEqual({
      policy: { ...LEGACY_POLICY, methods: ['email-code', 'sso'] },
      version: 0,
      row: null,
    });
    expect(await methods(other.tenantId)).toEqual(['email-code']);
    await setStatus(tenant, 'disabled');
    expect(await methods(tenant.tenantId)).toEqual(['email-code']);
  });

  it('one statement for the row, one more for the connection with signin.sso only', async () => {
    const tenant = await createTestTenant();
    await connection(tenant, 'active');
    await storeRow(tenant, ['email-code']);
    const run = (keys: string[]) => counted(() => policyOf(tenant.tenantId, holding(keys), env));

    // The row is read whatever the keys; it does not rely on company sign-on.
    for (const keys of [[], ['core'], ['signin.methods'], BOTH]) {
      const plain = await run(keys);
      expect(plain.sent, keys.join()).toHaveLength(1);
      expect(plain.sent[0]).toContain('tenant.signin_policy');
      expect(plain.result.policy.methods).toEqual(['email-code']);
    }

    const only = await run([SSO]);
    expect(only.sent).toHaveLength(2);
    expect(only.sent[1]).toContain('tenant.sso_connections');
    const all = await run([SSO, ...BOTH]);
    expect(all.sent).toHaveLength(2);
    expect(all.result).toMatchObject({ policy: { methods: ['email-code', 'sso'] }, version: 1 });

    // The platform address reads nothing.
    expect((await counted(() => policyOf(null, {}, env))).sent).toEqual([]);
  });
});

describe('signin.policyGet and signin.policySet', () => {
  let app = testApp();
  let w: Workspace;
  let owner: Owner;

  interface PolicyAnswer {
    policy: { methods: string[] };
    available: { methods: string[] };
    version: number;
  }
  const call = async <T>(path: string, input?: unknown) =>
    (await app.as(w.members.admin.session, w.host).call(path, input)) as {
      status: number;
      data: T;
    };
  const get = async () => (await call<PolicyAnswer>('signin.policyGet')).data;
  const set = (methods: string[], version: number) =>
    call<{ version: number; data?: { issues: unknown[] } }>('signin.policySet', {
      version,
      policy: {
        methods,
        secondFactor: 'optional',
        idleMinutes: 60,
        rememberIdleDays: 1,
        absoluteHours: 48,
      },
    });
  const grant = (features: Record<string, boolean>) =>
    withConn('migrator', 'platform', (c) =>
      c.query(
        `insert into platform.tenant_overrides (tenant_id, features) values ($1::uuid, $2::jsonb)
         on conflict (tenant_id) do update
           set features = platform.tenant_overrides.features || $2::jsonb`,
        [w.tenantId, JSON.stringify(features)],
      ),
    );

  beforeAll(async () => {
    w = await crmWorkspace();
    const [found] = await withConn('migrator', 'platform', (c) =>
      c.query('select database_id from platform.tenants where id = $1::uuid', [w.tenantId]),
    );
    const id = String(found?.database_id ?? 'main');
    owner = { tenantId: w.tenantId, target: id === 'main' ? 'tenant' : `tenant:${id}` };
    await grant({ 'signin.policy': true, [SSO]: true });
  }, 60_000);

  it('offer and accept sso only while a connection is active', async () => {
    const unavailable = {
      status: 422,
      data: { data: { issues: [{ path: 'policy.methods', code: 'method_unavailable' }] } },
    };
    expect(await get()).toMatchObject({
      policy: { methods: ['email-code'] },
      available: { methods: ['email-code'] },
    });
    expect(await set(['email-code', 'sso'], 0)).toMatchObject(unavailable);

    await connection(owner, 'active');
    expect(await get()).toMatchObject({
      policy: { methods: ['email-code', 'sso'] },
      available: { methods: ['email-code', 'sso'] },
      version: 0,
    });
    // The caller's own session (the emailed code) must meet the policy: sso alone locks them out.
    expect(await set(['sso'], 0)).toMatchObject({
      status: 422,
      data: { data: { issues: [{ path: 'policy.methods', code: 'own_session' }] } },
    });
    expect(await set(['email-code', 'sso'], 0)).toMatchObject({
      status: 200,
      data: { version: 1, applied: true },
    });

    await setStatus(owner, 'disabled');
    expect((await get()).available.methods).toEqual(['email-code']);
    expect(await set(['email-code', 'sso'], 1)).toMatchObject(unavailable);

    // An active connection without the key offers nothing. A new app: one app keeps the features
    // of a tenant for 30 s (`RUNTIME_TTL_MS`).
    await setStatus(owner, 'active');
    await grant({ [SSO]: false });
    app = testApp();
    expect((await get()).available.methods).toEqual(['email-code']);
    expect(await set(['email-code', 'sso'], 1)).toMatchObject(unavailable);
  });
});
