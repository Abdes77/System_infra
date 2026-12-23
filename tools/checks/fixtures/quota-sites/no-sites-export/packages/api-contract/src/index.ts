// A contract package that exports no QUOTA_SITES.
const p = (meta: object) => ({ "~orpc": { meta, route: {}, errorMap: {} } });

export const contract = {
  records: { create: p({ feature: 'core', scope: 'tenant' }) },
};
