// The fair-use limits of a tenant (docs/design/part-06.md 4.2, track T06C). Pure and browser-safe.
// Values come from `tenant_runtime.limits` (the plan's, then the tenant override laid over it),
// read by the one rule of every limit (`isLimitValue`): a whole number of 0 or more counts, and 0
// allows none; a key that is not there, or holds anything else, takes the key's default. The quotas of stored amounts have no default: without a value there is no quota
// (`null`). The calls of data sources have one, so every tenant has that quota.

import { isLimitValue } from './limits.ts';

/** The keys of the limits, in the plan and in an override. */
export const FAIR_USE = {
  /** Requests a minute, the whole tenant, per process. */
  rateTenant: { key: 'rate.tenant', default: 6000 },
  /** Requests a minute per signed-in user. */
  rateUser: { key: 'rate.user', default: 600 },
  /** Requests a minute per API key. */
  rateKey: { key: 'rate.key', default: 300 },
  /** Requests a minute per portal visitor. */
  ratePortal: { key: 'rate.portal', default: 120 },
  /** Requests a minute with a public link, per client address; acts in every mode (T20D). */
  rateLinks: { key: 'rate.links', default: 600 },
  /** Requests a minute with a public link, the whole tenant; acts in every mode (T20D). */
  rateLinksTenant: { key: 'rate.linksTenant', default: 6000 },
  /** Requests a minute per public link; acts in every mode (T20D). */
  ratePerLink: { key: 'rate.perLink', default: 120 },
  /** Tenant transactions at once, per process. */
  dbConcurrent: { key: 'db.concurrent', default: 4 },
  /** Live records; no quota without a value. */
  recordsCount: { key: 'records.count', default: null },
  /** Stored file bytes; no quota without a value. */
  storageBytes: { key: 'storage.bytes', default: null },
  /** AI tokens per calendar month (UTC); no quota without a value. */
  aiTokensMonth: { key: 'ai.tokens_month', default: null },
  /** 1: tokens above `ai.tokens_month` are billed instead of refused; anything else is 0. */
  aiOverage: { key: 'ai.overage', default: 0 },
  /** Calls of the outgoing webhooks per calendar month (UTC). */
  webhooksDeliveriesMonth: { key: 'webhooks.deliveries_month', default: 50_000 },
  /** Rows in one import. */
  importRows: { key: 'import.rows', default: 5000 },
  /** Days a stored chat conversation is kept after its last answer (T13D; the server caps it). */
  aiConversationDays: { key: 'ai.conversationDays', default: 90 },
  /** Turns with the assistant per user and UTC day; refused in both modes of the limits. */
  assistantUserDay: { key: 'assistant.user_day', default: 200 },
  /** Turns with the assistant of the workspace per UTC day; refused in both modes too. */
  assistantTenantDay: { key: 'assistant.tenant_day', default: 5000 },
  /** Calls of data sources to outside systems per calendar month (UTC). */
  dataSourceCallsMonth: { key: 'datasources.calls_month', default: 20000 },
  /** Import schedules of the workspace. */
  importSchedules: { key: 'imports.schedules', default: 10 },
  /** Calls by API key per calendar month (UTC). */
  apiCallsMonth: { key: 'api.calls_month', default: 100_000 },
  /** API keys of a tenant at once. */
  apiKeysMax: { key: 'api.keys_max', default: 10 },
  /** Portal users of the tenant, whatever their status. */
  portalUsers: { key: 'portal.users', default: 1000 },
  /** Public links that are neither expired nor revoked. */
  portalLinks: { key: 'portal.links', default: 1000 },
  /** 1 enforces, 0 observes, absent leaves it to `LIMITS_ENFORCE`. */
  limitsEnforce: { key: 'limits.enforce', default: null },
  /**
   * 1: the amounts of this tenant (the quotas and the ceilings) refuse whatever the mode is, while
   * its request rates and its database work stay in the mode; anything else is off.
   */
  limitsEnforceQuotas: { key: 'limits.enforce_quotas', default: null },
} as const;

/** The tenant's values by member of `FAIR_USE`; `null` is "no quota" or "not set". */
export interface FairUse {
  rateTenant: number;
  rateUser: number;
  rateKey: number;
  ratePortal: number;
  rateLinks: number;
  rateLinksTenant: number;
  ratePerLink: number;
  dbConcurrent: number;
  recordsCount: number | null;
  storageBytes: number | null;
  aiTokensMonth: number | null;
  /** 1: use above `aiTokensMonth` is billed (while the tenant pays), 0: it is refused. */
  aiOverage: 0 | 1;
  webhooksDeliveriesMonth: number;
  importRows: number;
  aiConversationDays: number;
  assistantUserDay: number;
  assistantTenantDay: number;
  dataSourceCallsMonth: number;
  importSchedules: number;
  apiCallsMonth: number;
  apiKeysMax: number;
  portalUsers: number;
  portalLinks: number;
  /** 1 enforce, 0 observe, `null` absent. */
  limitsEnforce: 0 | 1 | null;
  /** 1: the amounts refuse whatever `limitsEnforce` says, 0: they follow the mode. */
  limitsEnforceQuotas: 0 | 1;
}

/** The fair-use values of a tenant from its limits (`ctx.limits`: plan, then override). */
export function fairUseOf(limits: Readonly<Record<string, number>>): FairUse {
  const read = (member: keyof typeof FAIR_USE): unknown =>
    Object.hasOwn(limits, FAIR_USE[member].key) ? limits[FAIR_USE[member].key] : undefined;
  const orDefault = (
    member:
      | 'rateTenant'
      | 'rateUser'
      | 'rateKey'
      | 'ratePortal'
      | 'rateLinks'
      | 'rateLinksTenant'
      | 'ratePerLink'
      | 'dbConcurrent'
      | 'webhooksDeliveriesMonth'
      | 'importRows'
      | 'aiConversationDays'
      | 'assistantUserDay'
      | 'assistantTenantDay'
      | 'dataSourceCallsMonth'
      | 'importSchedules'
      | 'apiCallsMonth'
      | 'apiKeysMax'
      | 'portalUsers'
      | 'portalLinks',
  ): number => {
    const v = read(member);
    return isLimitValue(v) ? v : FAIR_USE[member].default;
  };
  const quota = (member: 'recordsCount' | 'storageBytes' | 'aiTokensMonth'): number | null => {
    const v = read(member);
    return isLimitValue(v) ? v : null;
  };
  const enforce = read('limitsEnforce');
  return {
    rateTenant: orDefault('rateTenant'),
    rateUser: orDefault('rateUser'),
    rateKey: orDefault('rateKey'),
    ratePortal: orDefault('ratePortal'),
    rateLinks: orDefault('rateLinks'),
    rateLinksTenant: orDefault('rateLinksTenant'),
    ratePerLink: orDefault('ratePerLink'),
    dbConcurrent: orDefault('dbConcurrent'),
    recordsCount: quota('recordsCount'),
    storageBytes: quota('storageBytes'),
    aiTokensMonth: quota('aiTokensMonth'),
    aiOverage: read('aiOverage') === 1 ? 1 : FAIR_USE.aiOverage.default,
    webhooksDeliveriesMonth: orDefault('webhooksDeliveriesMonth'),
    importRows: orDefault('importRows'),
    aiConversationDays: orDefault('aiConversationDays'),
    assistantUserDay: orDefault('assistantUserDay'),
    assistantTenantDay: orDefault('assistantTenantDay'),
    dataSourceCallsMonth: orDefault('dataSourceCallsMonth'),
    importSchedules: orDefault('importSchedules'),
    apiCallsMonth: orDefault('apiCallsMonth'),
    apiKeysMax: orDefault('apiKeysMax'),
    portalUsers: orDefault('portalUsers'),
    portalLinks: orDefault('portalLinks'),
    limitsEnforce: enforce === 0 || enforce === 1 ? enforce : null,
    limitsEnforceQuotas: read('limitsEnforceQuotas') === 1 ? 1 : 0,
  };
}
