// `changes`: the change feed (docs/design/part-06.md 2.2, 2.5, 4.1). A signed-in member asks what
// changed since their cursor and learns only what their own record store lets them see: a record
// type only when their policy allows `read` on it, ids only as `getMany` of their own store
// returned them (docs/contracts/permissions.md §5.2). All of it needs the feature `changes.feed`.
import { z } from 'zod';
import { procedure } from '../meta.ts';

/** The longest cursor text the server reads; anything longer is unreadable (a reset). */
export const FEED_CURSOR_MAX = 120;

export const changesSinceInputSchema = z.object({
  /** The cursor of the last answer; null for the first poll. */
  cursor: z.string().max(FEED_CURSOR_MAX).nullable(),
});

export const changesSinceOutputSchema = z.object({
  /** The cursor of the next poll. */
  cursor: z.string(),
  /** The cursor was not usable: re-read everything on screen and go on with `cursor`. */
  reset: z.boolean(),
  /** Too much changed to name it: re-read everything on screen. `types` is empty. */
  all: z.boolean(),
  /**
   * Per record type the caller may read: the changed ids their store returned (at most 200), and
   * `partial` when that list is not complete (more ids changed, or some changed id was not
   * returned: deleted, or not the caller's to see).
   */
  types: z.array(z.object({ typeId: z.string(), ids: z.array(z.string()), partial: z.boolean() })),
  /** The subjects that changed for everyone or for the caller, sorted. */
  subjects: z.array(z.string()),
  /** `me.get`'s number: when it differs from the one the browser holds, re-read `me.get`. */
  permissionsVersion: z.number(),
  /** `me.get`'s configuration version. */
  configVersion: z.number(),
  /** Seconds until the next poll (at least 15). */
  pollSeconds: z.number(),
});

export const changes = {
  /**
   * What changed in the caller's tenant since `cursor`, filtered by the caller's own rights. No
   * cursor: a cursor at the present and empty lists. An unusable cursor (unreadable, another
   * database or epoch, older than 13 days, ahead of the database): `reset: true`. `access:
   * 'lazy'`: a poll that finds nothing new is answered from the process's memory, without loading
   * the caller's access (docs/design/part-06.md 2.3).
   */
  since: procedure({ feature: 'changes.feed', scope: 'tenant', effect: 'read', access: 'lazy' })
    .input(changesSinceInputSchema)
    .output(changesSinceOutputSchema),
};
