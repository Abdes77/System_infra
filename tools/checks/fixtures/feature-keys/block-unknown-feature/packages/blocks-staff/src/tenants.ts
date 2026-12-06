// A block written with `satisfies` whose feature key is not in FEATURES.
type BlockDefinition<S> = { type: string; version: number; feature: string; settings: S };

export const tenantList = {
  type: 'staff.tenantList',
  version: 1,
  feature: 'staff.tenants',
  settings: {},
} satisfies BlockDefinition<object>;
