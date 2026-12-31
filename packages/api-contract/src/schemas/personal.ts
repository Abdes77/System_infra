// The member `personal` of `config.resolved` (configuration.md §5.14; docs/design/part-47.md,
// section 6): what the signed-in user made of the app for themselves, beside the configuration and
// never in it. The whole shape stands here at once; the server's parts fill it. Shapes only: which
// ids may be named is judged by the server. The user's own names are the text they typed, in no
// language.
import { z } from 'zod';
import { fieldTypeKeySchema } from './records.ts';

/** The order and what is left out of one list of the app (a menu, the children of a block). */
const personalListSchema = z.object({ order: z.array(z.string()), hidden: z.array(z.string()) });

/** An option of an own field: its label is one text, the owner's words, as the field's label is. */
export const personalOptionSchema = z.object({ id: z.string(), label: z.string() });

export const personalSchema = z.object({
  /** What the features, the workspace's settings and the stop for all let this user do. */
  can: z.object({
    layout: z.boolean(),
    fields: z.boolean(),
    pages: z.boolean(),
    share: z.enum(['off', 'users', 'users_and_teams']),
  }),
  /** By target (the navigation, a page), then by list. */
  layouts: z.record(z.string(), z.record(z.string(), personalListSchema)),
  /** Ids of this user's app the workspace lets nobody hide; never one that is not in their app. */
  keep: z.array(z.string()),
  fields: z.array(
    z.object({
      id: z.string(),
      typeId: z.string(),
      label: z.string(),
      type: fieldTypeKeySchema,
      options: z.array(personalOptionSchema),
      position: z.number(),
    }),
  ),
  pages: z.array(z.object({ id: z.string(), title: z.string(), position: z.number() })),
});
export type PersonalAnswer = z.output<typeof personalSchema>;
