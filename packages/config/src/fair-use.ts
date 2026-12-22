// The fair-use limits of a tenant (docs/design/part-06.md 4.2, track T06C). Pure and browser-safe.
// Values come from `tenant_runtime.limits` (the plan's, then the tenant override laid over it),
// read the way `configLimitsOf` reads its keys: a value that is not a positive whole number takes
// the key's default. A quota key without a value has no default and means "no quota" (`null`).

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
  /** Tenant transactions at once, per process. */
  dbConcurrent: { key: 'db.concurrent', default: 4 },
  /** Live records; no quota without a value. */
  recordsCount: { key: 'records.count', default: null },
  /** Stored file bytes; no quota without a value. */
  storageBytes: { key: 'storage.bytes', default: null },
  /** AI tokens per calendar month (UTC); no quota without a value. */
  aiTokensMonth: { key: 'ai.tokens_month', default: null },
  /** Rows in one import. */
  importRows: { key: 'import.rows', default: 5000 },
  /** Portal users of the tenant, whatever their status. */
  portalUsers: { key: 'portal.users', default: 1000 },
  /** Public links that are neither expired nor revoked. */
  portalLinks: { key: 'portal.links', default: 1000 },
  /** 1 enforces, 0 observes, absent leaves it to `LIMITS_ENFORCE`. */
  limitsEnforce: { key: 'limits.enforce', default: null },
} as const;

/** The tenant's values by member of `FAIR_USE`; `null` is "no quota" or "not set". */
export interface FairUse {
  rateTenant: number;
  rateUser: number;
  rateKey: number;
  ratePortal: number;
  dbConcurrent: number;
  recordsCount: number | null;
  storageBytes: number | null;
  aiTokensMonth: number | null;
  importRows: number;
  portalUsers: number;
  portalLinks: number;
  /** 1 enforce, 0 observe, `null` absent. */
  limitsEnforce: 0 | 1 | null;
}

const positive = (v: unknown): v is number =>
  typeof v === 'number' && Number.isSafeInteger(v) && v > 0;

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
      | 'dbConcurrent'
      | 'importRows'
      | 'portalUsers'
      | 'portalLinks',
  ): number => {
    const v = read(member);
    return positive(v) ? v : FAIR_USE[member].default;
  };
  const quota = (member: 'recordsCount' | 'storageBytes' | 'aiTokensMonth'): number | null => {
    const v = read(member);
    return positive(v) ? v : null;
  };
  const enforce = read('limitsEnforce');
  return {
    rateTenant: orDefault('rateTenant'),
    rateUser: orDefault('rateUser'),
    rateKey: orDefault('rateKey'),
    ratePortal: orDefault('ratePortal'),
    dbConcurrent: orDefault('dbConcurrent'),
    recordsCount: quota('recordsCount'),
    storageBytes: quota('storageBytes'),
    aiTokensMonth: quota('aiTokensMonth'),
    importRows: orDefault('importRows'),
    portalUsers: orDefault('portalUsers'),
    portalLinks: orDefault('portalLinks'),
    limitsEnforce: enforce === 0 || enforce === 1 ? enforce : null,
  };
}
