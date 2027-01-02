import { describe, expect, it } from 'vitest';
import { FAIR_USE, fairUseOf } from '../src/index.ts';

describe('fairUseOf', () => {
  it('names the twenty-five keys of the design with their defaults', () => {
    expect(Object.values(FAIR_USE).map((k) => [k.key, k.default])).toEqual([
      ['rate.tenant', 6000],
      ['rate.user', 600],
      ['rate.key', 300],
      ['rate.portal', 120],
      ['rate.links', 600],
      ['rate.linksTenant', 6000],
      ['rate.perLink', 120],
      ['db.concurrent', 4],
      ['records.count', null],
      ['storage.bytes', null],
      ['ai.tokens_month', null],
      ['ai.overage', 0],
      ['webhooks.deliveries_month', 50_000],
      ['import.rows', 5000],
      ['ai.conversationDays', 90],
      ['assistant.user_day', 200],
      ['assistant.tenant_day', 5000],
      ['datasources.calls_month', 20000],
      ['imports.schedules', 10],
      ['api.calls_month', 100_000],
      ['api.keys_max', 10],
      ['portal.users', 1000],
      ['portal.links', 1000],
      ['limits.enforce', null],
      ['limits.enforce_quotas', null],
    ]);
  });

  it('gives the defaults for empty limits: no quota, enforce absent', () => {
    expect(fairUseOf({})).toEqual({
      rateTenant: 6000,
      rateUser: 600,
      rateKey: 300,
      ratePortal: 120,
      rateLinks: 600,
      rateLinksTenant: 6000,
      ratePerLink: 120,
      dbConcurrent: 4,
      recordsCount: null,
      storageBytes: null,
      aiTokensMonth: null,
      aiOverage: 0,
      webhooksDeliveriesMonth: 50_000,
      importRows: 5000,
      aiConversationDays: 90,
      assistantUserDay: 200,
      assistantTenantDay: 5000,
      dataSourceCallsMonth: 20000,
      importSchedules: 10,
      apiCallsMonth: 100_000,
      apiKeysMax: 10,
      portalUsers: 1000,
      portalLinks: 1000,
      limitsEnforce: null,
      limitsEnforceQuotas: 0,
    });
  });

  it('takes a raised or lowered value and a quota from the map', () => {
    const f = fairUseOf({
      'rate.tenant': 12000,
      'rate.user': 5,
      'rate.links': 50,
      'rate.linksTenant': 900,
      'rate.perLink': 12,
      'db.concurrent': 8,
      'records.count': 100000,
      'storage.bytes': 1_000_000_000,
      'ai.tokens_month': 2_000_000,
      'import.rows': 20000,
      'ai.conversationDays': 30,
      'assistant.user_day': 201,
      'assistant.tenant_day': 0,
      'datasources.calls_month': 7,
      'imports.schedules': 25,
      'api.calls_month': 250_000,
      'api.keys_max': 3,
      'portal.users': 2500,
      'portal.links': 10,
      'limits.enforce': 1,
    });
    expect(f).toMatchObject({
      rateTenant: 12000,
      rateUser: 5,
      rateKey: 300,
      rateLinks: 50,
      rateLinksTenant: 900,
      ratePerLink: 12,
      dbConcurrent: 8,
      recordsCount: 100000,
      storageBytes: 1_000_000_000,
      aiTokensMonth: 2_000_000,
      importRows: 20000,
      aiConversationDays: 30,
      assistantUserDay: 201,
      assistantTenantDay: 0,
      dataSourceCallsMonth: 7,
      importSchedules: 25,
      apiCallsMonth: 250_000,
      apiKeysMax: 3,
      portalUsers: 2500,
      portalLinks: 10,
      limitsEnforce: 1,
    });
  });

  it.each([-3, 1.5, Number.NaN, Number.POSITIVE_INFINITY, Number.MAX_SAFE_INTEGER + 2])(
    'a value of %s is not a whole number of 0 or more: the default, and no quota',
    (bad) => {
      const f = fairUseOf({
        'rate.tenant': bad,
        'rate.user': bad,
        'rate.key': bad,
        'rate.portal': bad,
        'rate.links': bad,
        'rate.linksTenant': bad,
        'rate.perLink': bad,
        'db.concurrent': bad,
        'import.rows': bad,
        'ai.conversationDays': bad,
        'assistant.user_day': bad,
        'assistant.tenant_day': bad,
        'datasources.calls_month': bad,
        'imports.schedules': bad,
        'api.calls_month': bad,
        'api.keys_max': bad,
        'portal.users': bad,
        'portal.links': bad,
        'records.count': bad,
        'storage.bytes': bad,
        'ai.tokens_month': bad,
      });
      expect(f).toEqual(fairUseOf({}));
    },
  );

  it('a value that is not a number falls back too', () => {
    const f = fairUseOf({ 'rate.user': '9', 'records.count': null } as never);
    expect(f.rateUser).toBe(600);
    expect(f.recordsCount).toBeNull();
  });

  it('limits.enforce takes only 0 or 1', () => {
    expect(fairUseOf({ 'limits.enforce': 0 }).limitsEnforce).toBe(0);
    expect(fairUseOf({ 'limits.enforce': 1 }).limitsEnforce).toBe(1);
    for (const v of [2, -1, 0.5, Number.NaN])
      expect(fairUseOf({ 'limits.enforce': v }).limitsEnforce).toBeNull();
  });

  it('limits.enforce_quotas is 1 only for the number 1, and leaves limits.enforce as it is', () => {
    const on = fairUseOf({ 'limits.enforce_quotas': 1 });
    expect([on.limitsEnforceQuotas, on.limitsEnforce]).toEqual([1, null]);
    for (const v of [0, 2, -1, 0.5, Number.NaN])
      expect(fairUseOf({ 'limits.enforce_quotas': v }).limitsEnforceQuotas).toBe(0);
    expect(fairUseOf({ 'limits.enforce': 1 }).limitsEnforceQuotas).toBe(0);
  });

  it('ai.overage is 1 only for the number 1', () => {
    expect(fairUseOf({ 'ai.overage': 1 }).aiOverage).toBe(1);
    for (const v of [0, 2, -1, 0.5, Number.NaN])
      expect(fairUseOf({ 'ai.overage': v }).aiOverage).toBe(0);
    expect(fairUseOf({ 'ai.overage': '1' } as never).aiOverage).toBe(0);
  });

  it('reads only its own keys, not inherited ones', () => {
    const inherited = Object.create({ 'rate.user': 7 }) as Record<string, number>;
    expect(fairUseOf(inherited).rateUser).toBe(600);
  });
});
