// What a part may ask for besides a feature key: the entitlements of a company (`PartDef.entitlement`
// of @erp/site). Asked when a version is saved (store.ts), when a page or a preview is made (pages.ts),
// and by the loader that reads what only an entitled company may show (plans.ts).

/** The entitlement of the company that owns the platform; staff switch it on by an override only. */
export const STAFF_ENTITLEMENT = 'staff';

/** Which entitlements a company with these features has: `staff`, by the feature of that name. */
export const entitlementsOf = (features: Iterable<string>): string[] =>
  [...features].includes(STAFF_ENTITLEMENT) ? [STAFF_ENTITLEMENT] : [];
