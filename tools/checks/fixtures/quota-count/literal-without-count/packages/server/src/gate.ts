export const ask = (tenantId, limits) => quotaRefusal({ tenantId, limits }, 'records.count');
