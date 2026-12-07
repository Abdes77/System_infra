// A procedure whose feature key is not in FEATURES.
const p = (meta: object) => ({ "~orpc": { meta, route: {}, errorMap: {} } });

export const contract = {
  reports: { run: p({ feature: 'reports', scope: 'tenant' }) },
};
