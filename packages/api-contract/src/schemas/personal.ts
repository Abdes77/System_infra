// The member `personal` of `config.resolved` (configuration.md §5.14; docs/design/part-47.md,
// section 6): what the signed-in user made of the app for themselves, beside the configuration and
// never in it. The whole shape stands here at once; the server's parts fill it. Shapes only: which
// ids may be named is judged by the server. The user's own names are the text they typed, in no
// language.
import { placesBehindLater } from '@erp/config';
import { z } from 'zod';
import { fieldOptionSchema } from './config.ts';
import { fieldTypeKeySchema } from './records.ts';

/** The order and what is left out of one list of the app (a menu, the children of a block). */
const personalListSchema = z.object({ order: z.array(z.string()), hidden: z.array(z.string()) });
/** How a user arranged one target (the navigation, a page), by list. */
export const personalLayoutSchema = z.record(z.string(), personalListSchema);

/** The most operations of one change, and the most characters of an id or a target. */
export const PERSONAL_OPS_MAX = 50;
export const PERSONAL_ID_MAX = 200;

/** An id as a request names it. PostgreSQL stores neither a NUL character nor half of a pair. */
const namedSchema = z
  .string()
  .min(1)
  .max(PERSONAL_ID_MAX)
  .refine((text) => !text.includes('\u0000') && !/\p{Cs}/u.test(text));

/** What is arranged: `navigation`, or the id of a page. */
export const personalTargetSchema = namedSchema;

/** The member an admin names; an id as `members.list` gives it. */
export const personalMemberIdSchema = z.uuid();

/** One operation: `PersonalOp` of `@erp/config`, which a type test holds it to. */
const named = { container: namedSchema, id: namedSchema };
export const personalOpSchema = z.discriminatedUnion('op', [
  z.object({ op: z.literal('hide'), ...named }),
  z.object({ op: z.literal('show'), ...named }),
  /** `after` null: first. */
  z.object({ op: z.literal('place'), ...named, after: namedSchema.nullable() }),
]);

/**
 * The operations of one change, in their order. A list that puts something behind an id which a
 * later operation places is refused: sent twice it could give two layouts (`placesBehindLater`).
 */
export const personalOpsSchema = z
  .array(personalOpSchema)
  .min(1)
  .max(PERSONAL_OPS_MAX)
  .refine((ops) => !placesBehindLater(ops));

export const personalSchema = z.object({
  /** What the features, the workspace's settings and the stop for all let this user do. */
  can: z.object({
    layout: z.boolean(),
    fields: z.boolean(),
    pages: z.boolean(),
    share: z.enum(['off', 'users', 'users_and_teams']),
  }),
  /** By target (the navigation, a page), then by list. */
  layouts: z.record(z.string(), personalLayoutSchema),
  /**
   * The whole set of what must stay in this user's app (`mustStay` of `@erp/config`): what the
   * workspace keeps visible, what holds it, and the fields a form cannot be saved without. Never an
   * id that is not in their app. The last one of a list is not named (configuration.md §5.14).
   */
  keep: z.array(z.string()),
  fields: z.array(
    z.object({
      id: z.string(),
      typeId: z.string(),
      label: z.string(),
      type: fieldTypeKeySchema,
      options: z.array(fieldOptionSchema),
      position: z.number(),
    }),
  ),
  pages: z.array(z.object({ id: z.string(), title: z.string(), position: z.number() })),
});
export type PersonalAnswer = z.output<typeof personalSchema>;
