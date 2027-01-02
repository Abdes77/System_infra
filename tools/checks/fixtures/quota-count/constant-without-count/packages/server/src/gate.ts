export const ask = (tenantId, limits) => checkQuota({ tenantId, limits }, RECORDS_COUNT.key, 3);
