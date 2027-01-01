// `views.people.*`: `people.list` as a view. It asks the same function (../people.ts) with the same
// text, ids and limit, and what comes back is the whole answer: no name is reached by turning pages.
import { peopleAll } from '@erp/module-registry';
import { listView } from '../../module-views/index.ts';
import { listPeople } from '../../notifications/people.ts';
import { impl } from '../base.ts';

export const people = {
  all: impl.views.people.all.handler(
    listView(
      peopleAll,
      async (ctx, { query, ids }, { limit }) => {
        const found = await listPeople(ctx.tenant.id, {
          ...(query !== null && { query }),
          ...(ids !== null && { ids }),
          // Above the twin's highest, 20, it is read as 20.
          ...(limit !== undefined && { limit }),
        });
        return found.map(({ id, name }) => ({ id, values: { name } }));
      },
      { whole: true },
    ),
  ),
};
