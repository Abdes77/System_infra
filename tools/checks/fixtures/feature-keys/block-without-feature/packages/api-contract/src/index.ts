const p = (meta: object) => ({ "~orpc": { meta, route: {}, errorMap: {} } });

export const contract = { me: { get: p({ feature: 'core', scope: 'tenant' }) } };
