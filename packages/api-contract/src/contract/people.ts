// `people`: the members of the tenant by name, for every member (docs/design/part-07.md 2.10,
// 4.1). Only `id` and `name`, never an email or a role; `members.*` (grant `manageMembers`)
// remains the way to those.
import { z } from 'zod';
import { procedure } from '../meta.ts';

const read = { feature: 'core', scope: 'tenant' } as const;

/** Characters of a `query`. */
export const PEOPLE_QUERY_MAX = 80;
/** User ids in one call. */
export const PEOPLE_IDS_MAX = 100;
/** People in one answer to a `query` or the plain list. */
export const PEOPLE_LIMIT_MAX = 20;

export const personSchema = z.object({ id: z.string(), name: z.string() });

export const people = {
  /**
   * With `ids`: those of them who are members of this tenant, in the order given. Otherwise the
   * members whose name has a word starting with `query` (any case), or all of them, by name, at
   * most `limit` (default 10).
   */
  list: procedure({ ...read, effect: 'read' })
    .input(
      z.object({
        query: z.string().max(PEOPLE_QUERY_MAX).optional(),
        ids: z.array(z.string()).max(PEOPLE_IDS_MAX).optional(),
        limit: z.number().int().min(1).max(PEOPLE_LIMIT_MAX).optional(),
      }),
    )
    .output(z.object({ people: z.array(personSchema) })),
};
