export const ask = (tenantId, limits) =>
  quotaRefusal({ tenantId, limits, count: undefined }, 'records.count');
