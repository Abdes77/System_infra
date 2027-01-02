// `workflowHooks`: the incoming endpoints of a webhook workflow (docs/design/part-08.md 2.39, 4.5).
// An administrator lists, adds, rotates and removes them. The endpoint's URL is
// `https://<workspace host>/api/hooks/<id>`; an outside system calls it signed with the endpoint's
// secret. The secret is shown exactly once, by `create` and by `rotate`; no other answer holds it.
// Whoever holds a secret starts the workflow as its role, so `create` and `rotate` also need every
// right of that role, as publishing the workflow does (`FORBIDDEN` else); `list` says in `mayIssue`
// whether the caller has them.
// Needs the feature `workflows.incoming` and the grant `config.edit.workflows` (`customize`
// implies it).
import { z } from 'zod';
import { procedure } from '../meta.ts';

const edit = {
  feature: 'workflows.incoming',
  scope: 'tenant',
  grant: 'config.edit.workflows',
} as const;

/** A lower-case UUID, as `newId()` makes them. */
const idSchema = z.string().regex(/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/);

/** One endpoint as `list` shows it: never its secret. */
export const workflowHookItemSchema = z.object({
  id: z.string(),
  /** `https://<subdomain>.<TENANT_DOMAIN>/api/hooks/<id>`. */
  url: z.string(),
  createdAt: z.string(),
  /** When the secret was last replaced; null when never. */
  rotatedAt: z.string().nullable(),
  /** A removed endpoint: every call to it answers 404. */
  disabled: z.boolean(),
});
export type WorkflowHookItem = z.infer<typeof workflowHookItemSchema>;

export const workflowHooks = {
  /** The endpoints of the workflow `workflowId`, removed ones too, oldest first. */
  list: procedure({ ...edit, effect: 'read' })
    .input(z.object({ workflowId: idSchema }))
    .output(
      z.object({
        items: z.array(workflowHookItemSchema),
        /**
         * Whether the caller has the rights `create` and `rotate` need for this workflow; never in a
         * preview that changes nothing. An account that is read-only refuses them all the same.
         */
        mayIssue: z.boolean(),
      }),
    ),
  /**
   * Adds the endpoint `id` to the published webhook workflow `workflowId` (`NOT_FOUND` for any
   * other id) and answers its secret: the one time it is shown besides `rotate`. `FORBIDDEN` for a
   * caller who does not hold all of the role the workflow runs as. An id in use is `VALIDATION`
   * code `id_taken`.
   */
  create: procedure({ ...edit, effect: 'change' })
    .input(z.object({ id: idSchema, workflowId: idSchema }))
    .output(z.object({ id: z.string(), url: z.string(), secret: z.string() })),
  /**
   * Gives the endpoint a new secret and answers it; the old one is refused from now on. `FORBIDDEN`
   * as for `create`, `NOT_FOUND` also when its workflow is published no more.
   */
  rotate: procedure({ ...edit, effect: 'change' })
    .input(z.object({ id: idSchema }))
    .output(z.object({ secret: z.string() })),
  /** Removes the endpoint: every call to it answers 404 from now on. */
  remove: procedure({ ...edit, effect: 'change' })
    .input(z.object({ id: idSchema }))
    .output(z.object({ ok: z.literal(true) })),
};
