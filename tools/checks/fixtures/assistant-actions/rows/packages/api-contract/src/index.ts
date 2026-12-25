// One fake contract for every case of this check: no import of zod or oRPC. Each procedure breaks
// one rule with its row in `packages/server/src/assistant/rules/index.ts`, or is the good example.
const p = (meta: object) => ({ '~orpc': { meta, route: {}, errorMap: {} } });
const read = { feature: 'core', scope: 'tenant', effect: 'read' };
const change = { feature: 'core', scope: 'tenant', effect: 'change' };
const spend = { feature: 'core', scope: 'tenant', effect: 'spend' };

export const contract = {
  good: { list: p(read), save: p(change), publish: p({ ...change, grant: 'customize' }) },
  records: { create: p(change), update: p({ ...change, grant: 'customize' }) },
  missing: { row: p(read), unimported: p(read) },
  effects: { change: p(change), none: p({ feature: 'core', scope: 'tenant' }) },
  print: { render: p({ ...spend, grant: 'customize' }), outputAttach: p(spend) },
  reports: { export: p({ feature: 'core', scope: 'tenant', grant: [] }) },
  names: {
    removeOne: p(read),
    deleteOne: p(read),
    sendOne: p(read),
    publishOne: p(read),
    rollbackOne: p(read),
    inviteOne: p(read),
    payOne: p(read),
    postOne: p(read),
    deep: { remove: p(read) },
  },
  why: { absent: p(read), blank: p(read) },
  scopes: {
    app: p({ ...read, scope: 'app' }),
    public: p({ ...read, scope: 'public' }),
    lazy: p({ ...read, access: 'lazy' }),
  },
  tenth: { write: p(change) },
  covers: { other: p(change) },
};
