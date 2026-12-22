// A procedure listed in QUOTA_SITES whose `meta.quota` names another quota.
const p = (meta: object) => ({ "~orpc": { meta, route: {}, errorMap: {} } });

export const QUOTA_SITES = {
  'records.count': ['records.create'],
  'ai.tokens_month': ['ai.ask'],
};

export const contract = {
  records: { create: p({ feature: 'core', scope: 'tenant', quota: 'records.count' }) },
  ai: { ask: p({ feature: 'ai.chat', scope: 'tenant', quota: 'records.count' }) },
};
