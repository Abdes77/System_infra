// The effective sign-in policy (docs/design/part-05.md sections 2.5 and 2.8, step T05S03a): every
// row of the table of 2.5 for the deployed sets that matter, both fallbacks, `satisfies`,
// `limitsFor` and `policyOf`.
import { createTestTenant, withConn } from '@erp/db/testing';
import { describe, expect, it } from 'vitest';
import {
  DEFAULT_POLICY,
  effectivePolicy,
  LEGACY_POLICY,
  limitsFor,
  policyOf,
  type SigninPolicy,
  type SigninPolicyRow,
  satisfies,
} from '../../src/auth/signin-policy.ts';

const HOUR = 3600;
const DAY = 86400;
const ALL_FIRST = ['email-code', 'password', 'passkey', 'google', 'microsoft'];

const NONE: string[] = [];
const PASSWORD_ONLY = ['password'];
const ALL_FIRST_DEPLOYED = ['password', 'passkey', 'google', 'microsoft'];
const EVERYTHING = ['password', 'passkey', 'google', 'microsoft', 'totp'];
const TOTP_ONLY = ['totp'];

const ROW: SigninPolicyRow = {
  methods: ['email-code', 'password', 'passkey'],
  second_factor: 'required',
  idle_minutes: 60,
  remember_idle_days: 7,
  absolute_hours: 48,
  version: 4,
};
const ROW_LIMITS = {
  idleSeconds: 60 * 60,
  rememberIdleSeconds: 7 * DAY,
  absoluteSeconds: 48 * HOUR,
};
/** Company sign-on is required of nobody (docs/design/part-12.md 2.20). */
const NO_SSO_REQUIRED = { ssoRequired: false, breakGlassUserId: null, ssoDomains: [] };

describe('effectivePolicy: legacy tenant (neither key)', () => {
  it.each([
    ['dormant', NONE],
    ['everything deployed', EVERYTHING],
  ])(
    'is the emailed code, optional second factor, 30 days idle, 90 days total, no box (%s)',
    (_n, deployed) => {
      for (const row of [null, ROW]) {
        expect(effectivePolicy(row, [], deployed)).toEqual({
          methods: ['email-code'],
          secondFactor: 'optional',
          idleSeconds: 30 * DAY,
          rememberIdleSeconds: null,
          absoluteSeconds: 90 * DAY,
          ...NO_SSO_REQUIRED,
        });
      }
      expect(effectivePolicy(null, ['core', 'builder'], deployed)).toEqual(LEGACY_POLICY);
    },
  );
});

describe('effectivePolicy: a key and no row', () => {
  it('signin.methods with every method deployed: all five, optional, 12 h, stay 30 days, total 90 days', () => {
    const p = effectivePolicy(null, ['signin.methods'], EVERYTHING);
    expect(p.methods).toEqual(ALL_FIRST);
    expect(p.secondFactor).toBe('optional');
    expect(p.idleSeconds).toBe(12 * HOUR);
    expect(p.rememberIdleSeconds).toBe(30 * DAY);
    expect(p.absoluteSeconds).toBe(90 * DAY);
  });

  it('signin.methods cuts the five down to the emailed code plus the deployed first factors', () => {
    expect(effectivePolicy(null, ['signin.methods'], PASSWORD_ONLY).methods).toEqual([
      'email-code',
      'password',
    ]);
    expect(effectivePolicy(null, ['signin.methods'], ALL_FIRST_DEPLOYED).methods).toEqual(
      ALL_FIRST,
    );
    // totp is a second factor, never a first one
    expect(effectivePolicy(null, ['signin.methods'], TOTP_ONLY).methods).toEqual(['email-code']);
  });

  it('a dormant deployment leaves the emailed code, with the limits of the key', () => {
    const p = effectivePolicy(null, ['signin.methods'], NONE);
    expect(p.methods).toEqual(['email-code']);
    expect(p.idleSeconds).toBe(12 * HOUR);
    expect(p.rememberIdleSeconds).toBe(30 * DAY);
  });

  it('signin.policy alone without a row is the default cut to the emailed code', () => {
    const p = effectivePolicy(null, ['signin.policy'], EVERYTHING);
    expect(p.methods).toEqual(['email-code']);
    expect(p.secondFactor).toBe('optional');
    expect(p.idleSeconds).toBe(12 * HOUR);
    expect(p.absoluteSeconds).toBe(90 * DAY);
  });

  it('signin.policy and signin.methods without a row give the default', () => {
    expect(effectivePolicy(null, ['signin.policy', 'signin.methods'], EVERYTHING)).toEqual(
      DEFAULT_POLICY,
    );
  });

  it('a row is ignored without signin.policy', () => {
    const p = effectivePolicy(ROW, ['signin.methods'], EVERYTHING);
    expect(p.methods).toEqual(ALL_FIRST);
    expect(p.secondFactor).toBe('optional');
    expect(p.idleSeconds).toBe(12 * HOUR);
  });
});

describe('effectivePolicy: signin.policy with a row', () => {
  const both = ['signin.methods', 'signin.policy'];

  it("takes the row's methods, second factor and limits", () => {
    const p = effectivePolicy(ROW, both, EVERYTHING);
    expect(p).toEqual({
      methods: ['email-code', 'password', 'passkey'],
      secondFactor: 'required',
      ...ROW_LIMITS,
      ...NO_SSO_REQUIRED,
    });
  });

  it('cuts the row to the deployed first factors', () => {
    expect(effectivePolicy(ROW, both, PASSWORD_ONLY).methods).toEqual(['email-code', 'password']);
    expect(effectivePolicy(ROW, both, ['google', 'totp']).methods).toEqual(['email-code']);
  });

  it('without signin.methods only the emailed code survives, the limits stay the row', () => {
    const p = effectivePolicy(ROW, ['signin.policy'], EVERYTHING);
    expect(p.methods).toEqual(['email-code']);
    expect(p.idleSeconds).toBe(ROW_LIMITS.idleSeconds);
    expect(p.absoluteSeconds).toBe(ROW_LIMITS.absoluteSeconds);
  });

  it('a row without the emailed code and with nothing deployed falls back to the emailed code', () => {
    const row = { ...ROW, methods: ['password', 'google'], second_factor: 'optional' };
    expect(effectivePolicy(row, both, NONE).methods).toEqual(['email-code']);
    expect(effectivePolicy(row, both, ['passkey']).methods).toEqual(['email-code']);
    // not dropped to the emailed code when a method the row names is deployed
    expect(effectivePolicy(row, both, ['password']).methods).toEqual(['password']);
  });

  it('a row with no stay-signed-in days offers no box', () => {
    const p = effectivePolicy({ ...ROW, remember_idle_days: null }, both, EVERYTHING);
    expect(p.rememberIdleSeconds).toBeNull();
  });

  it('the row value optional stays optional', () => {
    expect(
      effectivePolicy({ ...ROW, second_factor: 'optional' }, both, EVERYTHING).secondFactor,
    ).toBe('optional');
  });
});

describe('effectivePolicy: the platform address', () => {
  it('dormant: the emailed code, optional, as legacy', () => {
    expect(effectivePolicy(null, null, NONE)).toEqual(LEGACY_POLICY);
    expect(effectivePolicy(ROW, null, NONE)).toEqual(LEGACY_POLICY);
  });

  it('not dormant: the emailed code plus the deployed first factors, optional, 12 h / 30 days / 90 days', () => {
    const p = effectivePolicy(null, null, ALL_FIRST_DEPLOYED);
    expect(p.methods).toEqual(ALL_FIRST);
    expect(p.secondFactor).toBe('optional');
    expect(p.idleSeconds).toBe(12 * HOUR);
    expect(p.rememberIdleSeconds).toBe(30 * DAY);
    expect(p.absoluteSeconds).toBe(90 * DAY);
    expect(effectivePolicy(null, null, ['google', 'totp']).methods).toEqual([
      'email-code',
      'google',
    ]);
  });

  it('never reads a tenant row, and a second factor is never required', () => {
    const p = effectivePolicy(ROW, null, EVERYTHING);
    expect(p.secondFactor).toBe('optional');
    expect(p.idleSeconds).toBe(12 * HOUR);
  });

  it('a deployment with only totp is not dormant: the emailed code with the default limits', () => {
    const p = effectivePolicy(null, null, TOTP_ONLY);
    expect(p.methods).toEqual(['email-code']);
    expect(p.idleSeconds).toBe(12 * HOUR);
  });
});

describe('effectivePolicy: the two fallbacks', () => {
  const both = ['signin.methods', 'signin.policy'];

  it('never an empty method list: the emailed code', () => {
    for (const deployed of [NONE, TOTP_ONLY, ['google']]) {
      const row = { ...ROW, methods: ['password'] };
      const p = effectivePolicy(row, both, deployed);
      expect(p.methods).toEqual(['email-code']);
    }
    expect(effectivePolicy({ ...ROW, methods: [] }, both, EVERYTHING).methods).toEqual([
      'email-code',
    ]);
  });

  it('required falls back to optional when neither totp nor passkey is deployed', () => {
    for (const deployed of [NONE, PASSWORD_ONLY, ['google', 'microsoft']]) {
      expect(effectivePolicy(ROW, both, deployed).secondFactor).toBe('optional');
    }
  });

  it('required stays required when totp or passkey is deployed', () => {
    for (const deployed of [['totp'], ['passkey'], ['password', 'totp'], EVERYTHING]) {
      expect(effectivePolicy(ROW, both, deployed).secondFactor).toBe('required');
    }
  });
});

describe('satisfies', () => {
  const policy = (methods: string[], secondFactor: 'optional' | 'required'): SigninPolicy => ({
    ...DEFAULT_POLICY,
    methods,
    secondFactor,
  });
  const open = policy(ALL_FIRST, 'optional');
  const strict = policy(ALL_FIRST, 'required');

  it('optional: one accepted first factor is enough', () => {
    for (const m of ALL_FIRST) expect(satisfies(open, [m])).toBe(true);
    expect(satisfies(open, ['email-code', 'totp'])).toBe(true);
  });

  it('no first factor, no match: a second factor alone or nothing', () => {
    expect(satisfies(open, [])).toBe(false);
    expect(satisfies(open, ['totp'])).toBe(false);
    expect(satisfies(open, ['backup-code'])).toBe(false);
    expect(satisfies(strict, ['totp', 'backup-code'])).toBe(false);
  });

  it('a first factor the policy does not accept does not count', () => {
    expect(satisfies(policy(['email-code'], 'optional'), ['password'])).toBe(false);
    expect(satisfies(policy(['email-code'], 'optional'), ['password', 'email-code'])).toBe(true);
    // a passkey session on a policy that does not accept passkey is not saved by its being a second factor
    expect(satisfies(policy(['email-code'], 'required'), ['passkey'])).toBe(false);
  });

  it('required: a first factor alone is not enough', () => {
    for (const m of ['email-code', 'password', 'google', 'microsoft']) {
      expect(satisfies(strict, [m])).toBe(false);
    }
  });

  it('required: a first factor plus totp or a backup code is enough', () => {
    for (const first of ['email-code', 'password', 'google', 'microsoft']) {
      expect(satisfies(strict, [first, 'totp'])).toBe(true);
      expect(satisfies(strict, [first, 'backup-code'])).toBe(true);
    }
  });

  it('required: a passkey counts as both factors', () => {
    expect(satisfies(strict, ['passkey'])).toBe(true);
    expect(satisfies(strict, ['email-code', 'passkey'])).toBe(true);
    expect(satisfies(policy(['passkey'], 'required'), ['passkey'])).toBe(true);
  });

  it('required: the emailed code plus a passkey is enough when the emailed code alone is the accepted method', () => {
    expect(satisfies(policy(['email-code'], 'required'), ['email-code', 'passkey'])).toBe(true);
  });
});

describe('limitsFor', () => {
  const at = new Date('2026-03-01T10:00:00.000Z');
  const secs = (d: Date, s: number) => new Date(d.getTime() + s * 1000);

  it('remember off: the idle limit from now', () => {
    const l = limitsFor(DEFAULT_POLICY, false, at, at);
    expect(l.remember).toBe(false);
    expect(l.idleSeconds).toBe(12 * HOUR);
    expect(l.expiresAt).toEqual(secs(at, 12 * HOUR));
    expect(l.absoluteExpiresAt).toEqual(secs(at, 90 * DAY));
  });

  it('remember on: the stay-signed-in idle limit', () => {
    const l = limitsFor(DEFAULT_POLICY, true, at, at);
    expect(l.remember).toBe(true);
    expect(l.idleSeconds).toBe(30 * DAY);
    expect(l.expiresAt).toEqual(secs(at, 30 * DAY));
  });

  it('remember on where the policy offers no box: the plain idle limit, remember false', () => {
    const noBox = { ...DEFAULT_POLICY, rememberIdleSeconds: null };
    const l = limitsFor(noBox, true, at, at);
    expect(l.remember).toBe(false);
    expect(l.idleSeconds).toBe(12 * HOUR);
  });

  it('legacy: 30 days idle whatever the choice', () => {
    for (const remember of [true, false]) {
      const l = limitsFor(LEGACY_POLICY, remember, at, at);
      expect(l.idleSeconds).toBe(30 * DAY);
      expect(l.remember).toBe(false);
    }
  });

  it('the total limit counts from authenticatedAt, not from now', () => {
    const now = secs(at, 80 * DAY);
    const l = limitsFor(DEFAULT_POLICY, true, at, now);
    expect(l.absoluteExpiresAt).toEqual(secs(at, 90 * DAY));
    // 30 days from now would be day 110: capped at day 90
    expect(l.expiresAt).toEqual(secs(at, 90 * DAY));
  });

  it('the idle end stays when it is before the total limit', () => {
    const now = secs(at, 10 * DAY);
    const l = limitsFor(DEFAULT_POLICY, false, at, now);
    expect(l.expiresAt).toEqual(secs(now, 12 * HOUR));
  });

  it('a session past its total limit expires at the total limit, not later', () => {
    const now = secs(at, 100 * DAY);
    const l = limitsFor(DEFAULT_POLICY, true, at, now);
    expect(l.expiresAt).toEqual(secs(at, 90 * DAY));
  });

  it("uses the row's limits", () => {
    const p = effectivePolicy(ROW, ['signin.policy', 'signin.methods'], EVERYTHING);
    expect(limitsFor(p, false, at, at).expiresAt).toEqual(secs(at, HOUR));
    // 7 days idle would pass the 48 h total limit: capped
    expect(limitsFor(p, true, at, at).expiresAt).toEqual(secs(at, 48 * HOUR));
    expect(limitsFor(p, true, at, at).absoluteExpiresAt).toEqual(secs(at, 48 * HOUR));
    expect(limitsFor(p, true, at, secs(at, 40 * HOUR)).expiresAt).toEqual(secs(at, 48 * HOUR));
  });
});

describe('policyOf', () => {
  const env = { SIGNIN_METHODS: 'password,passkey,totp' };
  // "Nothing built" is passed through the seam (`builtMethods: []`), never read from BUILT_METHODS,
  // so these deployments are dormant whatever the variable says.
  const NOTHING_BUILT = { builtMethods: [] as string[] };
  const features = (list: string[]) => ({ tenantFeatures: async () => list, ...NOTHING_BUILT });

  it('the platform address (null) is dormant here', async () => {
    const r = await policyOf(null, NOTHING_BUILT, env);
    expect(r.policy).toEqual(LEGACY_POLICY);
    expect(r.version).toBe(0);
  });

  it('a tenant with neither key is legacy and reads no row', async () => {
    const tenant = await createTestTenant();
    const r = await policyOf(tenant.tenantId, features(['core']), env);
    expect(r.policy).toEqual(LEGACY_POLICY);
    expect(r.version).toBe(0);
  });

  it('the default reader reads the runtime features of the tenant (a plan without the keys: legacy)', async () => {
    const tenant = await createTestTenant();
    const r = await policyOf(tenant.tenantId, {}, env);
    expect(r.policy).toEqual(LEGACY_POLICY);
  });

  it('a tenant with signin.methods only has the default and ignores a stored row', async () => {
    const tenant = await createTestTenant();
    await insertRow(tenant);
    const r = await policyOf(tenant.tenantId, features(['signin.methods']), env);
    expect(r.policy.idleSeconds).toBe(12 * HOUR);
    expect(r.policy.methods).toEqual(['email-code']); // nothing is built, so nothing is deployed
    expect(r.version).toBe(0);
  });

  it('a tenant with signin.policy and no row has the default', async () => {
    const tenant = await createTestTenant();
    const r = await policyOf(tenant.tenantId, features(['signin.policy']), env);
    expect(r.policy.idleSeconds).toBe(12 * HOUR);
    expect(r.version).toBe(0);
  });

  it('a tenant with both keys and a row has the row, with its version', async () => {
    const tenant = await createTestTenant();
    await insertRow(tenant);
    const r = await policyOf(tenant.tenantId, features(['signin.methods', 'signin.policy']), env);
    expect(r.policy.idleSeconds).toBe(60 * 60);
    expect(r.policy.rememberIdleSeconds).toBe(7 * DAY);
    expect(r.policy.absoluteSeconds).toBe(48 * HOUR);
    expect(r.policy.methods).toEqual(['email-code']);
    expect(r.policy.secondFactor).toBe('optional'); // nothing deployed: the fallback
    expect(r.version).toBe(1);
  });

  it('a tenant with both keys and no row has the default (cut to the emailed code here)', async () => {
    const tenant = await createTestTenant();
    const r = await policyOf(tenant.tenantId, features(['signin.methods', 'signin.policy']), env);
    expect(r.policy).toEqual({ ...DEFAULT_POLICY, methods: ['email-code'] });
    expect(r.version).toBe(0);
  });

  it('a tenant with signin.policy only and a row has the row, cut to the emailed code', async () => {
    const tenant = await createTestTenant();
    await insertRow(tenant);
    const r = await policyOf(tenant.tenantId, features(['signin.policy']), env);
    expect(r.policy).toEqual({
      methods: ['email-code'],
      secondFactor: 'optional',
      ...ROW_LIMITS,
      ...NO_SSO_REQUIRED,
    });
    expect(r.version).toBe(1);
  });

  it('the default reader sees keys granted by an override, and then reads the row', async () => {
    const tenant = await createTestTenant();
    await insertRow(tenant);
    await withConn('migrator', 'platform', async (c) => {
      for (const key of ['signin.methods', 'signin.policy']) {
        await c.query('insert into platform.features (key) values ($1) on conflict do nothing', [
          key,
        ]);
      }
      await c.query(
        `insert into platform.tenant_overrides (tenant_id, features)
         values ($1, '{"signin.methods": true, "signin.policy": true}'::jsonb)`,
        [tenant.tenantId],
      );
    });
    const r = await policyOf(tenant.tenantId, NOTHING_BUILT, env);
    expect(r.policy).toEqual({
      methods: ['email-code'],
      secondFactor: 'optional',
      ...ROW_LIMITS,
      ...NO_SSO_REQUIRED,
    });
    expect(r.version).toBe(1);
  });

  it('a row of another tenant is never read', async () => {
    const a = await createTestTenant();
    const b = await createTestTenant();
    await insertRow(a);
    const r = await policyOf(b.tenantId, features(['signin.policy']), env);
    expect(r.version).toBe(0);
    expect(r.policy.idleSeconds).toBe(12 * HOUR);
  });

  it('with SIGNIN_METHODS unset and the real BUILT_METHODS the platform address and a tenant with both keys are dormant', async () => {
    const unset = {};
    const platform = await policyOf(null, {}, unset);
    expect(platform.policy).toEqual(LEGACY_POLICY);
    expect(platform.version).toBe(0);
    const both = { tenantFeatures: async () => ['signin.methods', 'signin.policy'] };
    const bare = await createTestTenant();
    expect(await policyOf(bare.tenantId, both, unset)).toEqual({
      policy: { ...DEFAULT_POLICY, methods: ['email-code'] },
      version: 0,
    });
    const withRow = await createTestTenant();
    await insertRow(withRow);
    expect(await policyOf(withRow.tenantId, both, unset)).toEqual({
      policy: {
        methods: ['email-code'],
        secondFactor: 'optional',
        ...ROW_LIMITS,
        ...NO_SSO_REQUIRED,
      },
      version: 1,
    });
  });

  async function insertRow(tenant: Awaited<ReturnType<typeof createTestTenant>>) {
    await withConn('migrator', tenant.target, async (c) => {
      await c.query('begin');
      await c.query(`select set_config('app.tenant_id', $1, true)`, [tenant.tenantId]);
      await c.query(
        `insert into tenant.signin_policy
           (tenant_id, methods, second_factor, idle_minutes, remember_idle_days, absolute_hours)
         values ($1::uuid, '{email-code,password,passkey}', 'required', 60, 7, 48)`,
        [tenant.tenantId],
      );
      await c.query('commit');
    });
  }
});
