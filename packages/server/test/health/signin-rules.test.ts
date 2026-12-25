// Readiness says when a saved sign-in rule cannot be met by what this deployment has switched on
// (J-3): such a rule is never read as less, so people stay outside until staff help. The verdict
// carries a code only; which workspaces it is, `pnpm signin:rules` says (tools/signin/rules.ts).
import { createTestTenant, withConn } from '@erp/db/testing';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { SigninPolicyRow } from '../../src/auth/signin-policy.ts';
import { type UnmetRuleSeams, unmetRule, unmetRuleFinder } from '../../src/auth/unmet-rules.ts';
import { gatherReadinessFacts } from '../../src/health/facts.ts';

const row = (methods: string[], second = 'optional', required = false): SigninPolicyRow => ({
  methods,
  second_factor: second,
  idle_minutes: 60,
  remember_idle_days: 1,
  absolute_hours: 48,
  sso_required: required,
});
const EVERYTHING = ['password', 'passkey', 'google', 'microsoft', 'totp'];

describe('unmetRule', () => {
  it('a rule none of whose methods is deployed', () => {
    expect(unmetRule(row(['passkey']), [], ['password', 'totp'], false)).toBe('methods');
    expect(unmetRule(row(['password', 'google']), [], [], false)).toBe('methods');
    expect(unmetRule(row(['passkey']), [], EVERYTHING, false)).toBeNull();
    expect(unmetRule(row(['passkey', 'email-code']), [], [], false)).toBeNull();
    // Company sign-on is a way in where it serves; a connection switched off is the emailed code.
    expect(unmetRule(row(['passkey', 'sso']), ['signin.sso'], [], true)).toBeNull();
    expect(unmetRule(row(['passkey', 'sso']), [], [], true)).toBe('methods');
    expect(unmetRule(row(['sso']), [], [], false)).toBeNull();
  });

  it('a second factor required where no authenticator is deployed', () => {
    expect(unmetRule(row(['email-code'], 'required'), [], ['password'], false)).toBe(
      'second-factor',
    );
    expect(unmetRule(row(['email-code', 'passkey'], 'required'), [], ['passkey'], false)).toBe(
      'second-factor',
    );
    expect(unmetRule(row(['email-code'], 'required'), [], ['totp'], false)).toBeNull();
    // A passkey and company sign-on are both factors at once.
    expect(unmetRule(row(['passkey'], 'required'), [], ['passkey'], false)).toBeNull();
    expect(unmetRule(row(['sso'], 'required', true), [], [], true)).toBeNull();
  });
});

describe('unmetRuleFinder', () => {
  /** Two databases with `perDatabase` workspaces each; `bad` are the ones with an unmet rule. */
  function fleet(perDatabase: number, bad: Set<string>, over: UnmetRuleSeams = {}) {
    const asked: string[] = [];
    const clock = { now: 0 };
    const seams: UnmetRuleSeams = {
      deployed: () => ['password'],
      databases: async () => ['a', 'b'],
      tenants: async (id, after, limit) => {
        const all = Array.from(
          { length: perDatabase },
          (_, i) => `${id}${String(i).padStart(4, '0')}`,
        );
        return all.filter((t) => after === null || t > after).slice(0, limit);
      },
      unmet: async (tenantId) => {
        asked.push(tenantId);
        return bad.has(tenantId);
      },
      now: () => clock.now,
      budgetMs: 1_000,
      ...over,
    };
    return { find: unmetRuleFinder(seams), asked, clock };
  }

  it('looks at every workspace of every database, and a clean look is kept for a day', async () => {
    const { find, asked, clock } = fleet(250, new Set());
    expect(await find()).toBe(false);
    expect(new Set(asked).size).toBe(500);
    clock.now += 86_399_000;
    expect(await find()).toBe(false);
    expect(asked).toHaveLength(500);
    clock.now += 2_000;
    await find();
    expect(asked).toHaveLength(1_000);
  });

  it('answers true from the first one found, and looks at that one again each time', async () => {
    const bad = new Set(['b0003']);
    const { find, asked } = fleet(10, bad);
    expect(await find()).toBe(true);
    asked.length = 0;
    expect(await find()).toBe(true);
    expect(asked).toEqual(['b0003']);
    // Loosened: the others are looked at before it says no.
    bad.clear();
    expect(await find()).toBe(false);
  });

  it('is bounded in time: unknown until a later call has seen the rest', async () => {
    const clock = { now: 0 };
    const seen: string[] = [];
    const { find } = fleet(40, new Set(['b0039']), {
      now: () => clock.now,
      unmet: async (id) => {
        clock.now += 50;
        seen.push(id);
        return id === 'b0039';
      },
    });
    expect(await find()).toBeNull();
    expect(seen.length).toBeLessThan(40);
    let calls = 1;
    while ((await find()) === null) calls += 1;
    expect(calls).toBeGreaterThan(1);
    // Nothing was looked at twice.
    expect(new Set(seen).size).toBe(seen.length);
  });

  it('one that cannot be read makes the answer unknown, never "no"', async () => {
    const moving = new Set(['a0001']);
    const { find } = fleet(3, new Set(), {
      unmet: async (id) => {
        if (moving.has(id)) throw new Error('moving');
        return false;
      },
    });
    expect(await find()).toBeNull();
    moving.clear();
    expect(await find()).toBe(false);
  });

  it('asks nothing where every method is deployed', async () => {
    const { find, asked } = fleet(3, new Set(['a0001']), { deployed: () => EVERYTHING });
    expect(await find()).toBe(false);
    expect(asked).toEqual([]);
  });

  it('reads a real workspace: its row, never one of another', async () => {
    const [strict, plain] = await Promise.all([createTestTenant(), createTestTenant()]);
    await withConn('migrator', strict.target, async (c) => {
      await c.query('begin');
      await c.query(`select set_config('app.tenant_id', $1, true)`, [strict.tenantId]);
      await c.query(
        `insert into tenant.signin_policy (tenant_id, methods, second_factor, idle_minutes,
           remember_idle_days, absolute_hours) values ($1::uuid, '{passkey}', 'optional', 60, 1, 48)`,
        [strict.tenantId],
      );
      await c.query('commit');
    });
    const of = (tenantId: string, deployed: string[]) =>
      unmetRuleFinder({
        deployed: () => deployed,
        databases: async () => ['one'],
        tenants: async (_id, after) => (after === null ? [tenantId] : []),
      })();
    expect(await of(strict.tenantId, ['password'])).toBe(true);
    expect(await of(strict.tenantId, ['passkey'])).toBe(false);
    expect(await of(plain.tenantId, ['password'])).toBe(false);
  });
});

describe('the fact', () => {
  afterEach(() => vi.restoreAllMocks());
  const deps = { checkRole: async () => {}, ping: async () => {}, env: {} };

  it('comes from the seam, is null without it and when it cannot be read; the log names nobody', async () => {
    const log = vi.spyOn(console, 'error').mockImplementation(() => {});
    const fact = async (read?: () => Promise<boolean | null>) =>
      (await gatherReadinessFacts({ ...deps, ...(read ? { signinRuleUnmet: read } : {}) }))
        .signinRuleUnmet;
    expect(await fact()).toBeNull();
    expect(await fact(async () => false)).toBe(false);
    expect(await fact(async () => true)).toBe(true);
    expect(log.mock.calls.flat().join(' ')).toContain('pnpm signin:rules');
    expect(
      await fact(async () => {
        throw new Error('no');
      }),
    ).toBeNull();
  });
});
