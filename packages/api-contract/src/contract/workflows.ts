// `workflows`: a tenant's workflows (docs/design/part-08.md 2.24, 2.26, 4.3). `check` gives the
// editor the detail of a body's problems: each issue with its step path and, for a formula, its
// character positions, checked against the caller's draft schema with the fields hidden from the
// caller removed, and the feature keys the body needs that are off. Needs the feature
// `workflows.core` and the grant `config.edit.workflows` (`customize` implies it).
import { z } from 'zod';
import { procedure } from '../meta.ts';

const edit = {
  feature: 'workflows.core',
  scope: 'tenant',
  grant: 'config.edit.workflows',
} as const;

/** A lower-case UUID, as `newId()` makes them. */
const idSchema = z.string().regex(/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/);

/** One problem of a body: where (`steps.<step id>.when`, `trigger.fields.0`), what, and for a
 * formula the characters it covers. */
export const workflowIssueSchema = z.object({
  path: z.string(),
  code: z.string(),
  from: z.number().int().optional(),
  to: z.number().int().optional(),
  message: z.string().optional(),
});

export const workflows = {
  /**
   * The problems of `body` as the workflow `id` of the caller's draft (an id the draft does not
   * hold is a new workflow), sorted by path, code, then `from`; a body of the wrong shape
   * answers its shape issues. A type or field hidden from the caller is answered exactly like
   * one that does not exist. `features`: the keys the body needs that are off, sorted.
   */
  check: procedure({ ...edit, effect: 'read' })
    .input(z.object({ id: idSchema, body: z.unknown() }))
    .output(z.object({ issues: z.array(workflowIssueSchema), features: z.array(z.string()) })),
};
