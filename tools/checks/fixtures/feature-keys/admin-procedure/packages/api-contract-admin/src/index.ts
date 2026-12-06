// A staff procedure whose feature key is not in FEATURES.
const p = (meta: object) => ({ "~orpc": { meta, route: {}, errorMap: {} } });

export const adminContract = {
  tenants: { list: p({ feature: 'admin.nope', scope: 'staff' }) },
};
