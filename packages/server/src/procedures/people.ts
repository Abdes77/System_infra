// `people.list`: the members of the request's tenant by name, for any member (docs/design/part-07.md
// 2.10). The request path has already checked the feature `core`; the handler reads only the
// request's tenant id, so ids of another tenant's users find nothing.

import { tenantContext } from '../middleware/context.ts';
import { listPeople } from '../notifications/people.ts';
import { impl } from './base.ts';

export const people = {
  list: impl.people.list.handler(async ({ input, context }) => {
    const t = tenantContext(context);
    return {
      people: await listPeople(t.tenant.id, {
        ...(input.query !== undefined ? { query: input.query } : {}),
        ...(input.ids !== undefined ? { ids: input.ids } : {}),
        ...(input.limit !== undefined ? { limit: input.limit } : {}),
      }),
    };
  }),
};
