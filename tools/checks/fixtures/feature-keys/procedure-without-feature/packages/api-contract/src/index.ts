// A procedure whose meta names no feature key.
const p = (meta: object) => ({ "~orpc": { meta, route: {}, errorMap: {} } });

export const contract = {
  me: { get: p({ feature: 'core', scope: 'tenant' }) },
  records: { list: p({ scope: 'tenant' }) },
};
