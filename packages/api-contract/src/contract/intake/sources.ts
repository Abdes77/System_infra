// `intake.sources.*`: an import from a platform the workspace has a connection to
// (docs/design/part-40-sources.md; autobuild/SPEC.md Q40.335, Q40.336). What a project of it reads,
// chosen by the person who made it. No answer holds a cursor of a read, a mark, a host or a text of
// the vendor but the labels asked for. Asking the vendor writes call records, so `objects` is a
// change, as `connections.test` is.
import { z } from 'zod';
import { procedure } from '../../meta.ts';
import { intakeOptionsInputSchema, intakeRunStateSchema, member } from './projects.ts';

/** Who makes the platform call outside: the grant of `connections.*`. */
const connects = { ...member, grant: 'config.edit.workflows', effect: 'change' } as const;

const byProject = z.object({ projectId: z.string() });
const count = z.number().int();
/** By the name of the parameter, as `list` tells them. */
const paramsSchema = z.record(z.string(), z.array(z.string()));
/** Something left out or changed: its code and how often. */
const noticesSchema = z.array(z.object({ code: z.string(), count }));
/** The name of the account at the vendor; null when it was not asked yet or the vendor has none. */
const accountSchema = z.object({ label: z.string().nullable() }).nullable();
const partStateSchema = z.enum(['waiting', 'reading', 'done', 'left_out']);

export const sources = {
  /** The platforms whose keys are on, each with its connectors whose keys are. */
  list: procedure({ ...member, effect: 'read' }).output(
    z.object({
      sources: z.array(
        z.object({
          key: z.string(),
          kind: z.enum(['crm', 'field_service', 'address_book', 'sheet']),
          connectors: z.array(z.string()),
          /** What a person has to say first, such as the links of sheets. */
          params: z.array(
            z.object({
              name: z.string(),
              /** Catalog key, with its namespace. */
              labelKey: z.string(),
              type: z.literal('text_list'),
              required: z.boolean(),
              max: count,
            }),
          ),
        }),
      ),
    }),
  ),
  /**
   * Makes a project that reads a connection. `VALIDATION`: `unknown_source`; `connection_unusable`
   * for one that is missing, of another platform, switched off or without its keys, all alike; and
   * what `projects.create` refuses.
   */
  create: procedure(connects)
    .input(
      z.object({
        name: z.string(),
        options: intakeOptionsInputSchema.optional(),
        source: z.string(),
        connectionId: z.string(),
      }),
    )
    .output(z.object({ projectId: z.string() })),
  /**
   * One page of what the platform holds; one question to the vendor. `params` left out: the saved
   * ones. `CONFLICT`: `not_a_connected_project`, `project_closed`, `project_removing`, `run_active`,
   * `connection_busy` while an import of another project reads the connection, or the code of the
   * vendor's refusal (`connectors:importErrors`). `VALIDATION`: `rate_limited` after 60 questions of
   * people in an hour for the connection, `choose` included; `params.<name>` `required`, `too_many`
   * or `invalid`; `unknown_param`.
   */
  objects: procedure(connects)
    .input(byProject.extend({ cursor: z.string().optional(), params: paramsSchema.optional() }))
    .output(
      z.object({
        items: z.array(
          z.object({
            key: z.string(),
            label: z.string(),
            /** Null when the platform does not tell. */
            count: count.nullable(),
            changes: z.enum(['since', 'mark', 'full']),
            /** In the saved choice. */
            taken: z.boolean(),
          }),
        ),
        cursor: z.string().nullable(),
        notices: noticesSchema,
      }),
    ),
  /**
   * Saves what to read, 1 to 200 keys of `objects`, each once, with the account the connection reads,
   * for which the vendor is asked once. Refused as `objects` is, and with `other_account`: a project
   * keeps the account it was first read from. `VALIDATION` at `objects`: `required`, `too_many`,
   * `invalid`, `repeated`. A key the platform does not have is found out by the read.
   */
  choose: procedure(connects)
    .input(byProject.extend({ objects: z.array(z.string()), params: paramsSchema.optional() }))
    .output(z.object({ account: accountSchema })),
  /**
   * The choice, and how its newest read goes: null when there was none or it was swept, 30 days
   * after the project was last used. `CONFLICT` `not_a_connected_project`.
   */
  get: procedure({ ...member, effect: 'read' })
    .input(byProject)
    .output(
      z.object({
        source: z.string(),
        connectionId: z.string(),
        account: accountSchema,
        params: paramsSchema,
        objects: z.array(z.string()),
        reading: z
          .object({
            state: intakeRunStateSchema,
            code: z.string().nullable(),
            /** When it goes on by itself. */
            waitsUntil: z.string().nullable(),
            objects: z.array(
              z.object({
                key: z.string(),
                state: partStateSchema,
                rows: count,
                gone: count,
                code: z.string().nullable(),
                notices: noticesSchema,
              }),
            ),
            /** The lists beside the rows, those that were asked for. */
            lists: z.array(
              z.object({
                list: z.enum(['objects', 'pipelines', 'users', 'files']),
                state: partStateSchema,
                items: count,
                code: z.string().nullable(),
                notices: noticesSchema,
              }),
            ),
          })
          .nullable(),
      }),
    ),
};
