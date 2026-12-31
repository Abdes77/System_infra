// `personal.pages`: the pages a member made for themselves (docs/design/part-47.md section 6, track
// TUP3). Whose pages is never asked: it is the member who is signed in. A page of a colleague, one
// of another workspace, one that was removed and an id that never existed are the same `NOT_FOUND`.
//
// Every refusal of what is on a page is `VALIDATION` with a path and a code: `title` `required` or
// `too_long`; below `root` the codes of `screens.share`, and `root` `too_large`; `pages` `too_many`
// at the 31st page; `commandId` `invalid_format`. A hidden type, field or record and one that never
// existed read the same. The contract itself takes any text as `title` and anything as `root`,
// because a repeated command is answered before its content is judged. `FORBIDDEN` to a preview, and
// to a support session that changes something.
//
// No `publicApi`: a page is one person's, and an API key has a role and no person. The inputs are no
// strict objects, as in `screens.check`: a strict one would send an unknown name back.
import { z } from 'zod';
import { procedure } from '../../meta.ts';
import { type ScreenDraftNode, screenDraftSchema, screenSchema } from '../../schemas/screen.ts';

const own = { feature: 'personal.pages', scope: 'tenant' } as const;

const id = z.string().max(100);

/**
 * The first block of the page, with the others below it: described as the `root` of a screen, and
 * judged by the server alone (`checkScreen`), with the member's own rights.
 */
const root = z
  .unknown()
  .meta(
    z.toJSONSchema(screenDraftSchema, { io: 'input' }).properties?.root as z.GlobalMeta,
  ) as unknown as z.ZodType<ScreenDraftNode>;

export const pages = {
  /**
   * Keeps a new page, last in the member's menu. What is stored is what the member may show now,
   * with ids made by the server. The same `commandId` again answers the first page and writes
   * nothing, whatever else the call says; once that page was removed, it makes a new one.
   */
  create: procedure({ ...own, effect: 'change' })
    .input(z.object({ title: z.string(), root, commandId: z.string().max(100) }))
    .output(z.object({ pageId: z.string() })),
  /**
   * Changes the title, what is on the page, or its place: 0 is the first, and a place past the end
   * the last. At least one of the three. Only this page gets a new version. A stale
   * `expectedVersion` is `CONFLICT`, which says nothing of the page.
   */
  update: procedure({ ...own, effect: 'change' })
    .input(
      z
        .object({
          id,
          title: z.string().optional(),
          root: root.optional(),
          position: z.number().int().min(0).optional(),
          expectedVersion: z.number().int(),
        })
        .refine((page) => [page.title, page.root, page.position].some((v) => v !== undefined), {
          message: 'nothing_to_change',
        }),
    )
    .output(z.object({ version: z.number().int() })),
  /** Deletes the page for good. */
  remove: procedure({ ...own, effect: 'change' })
    .input(z.object({ id }))
    .output(z.object({ ok: z.literal(true) })),
  /**
   * The page as the member may see it now: a block, a column, a sort key or a filter goes with the
   * right, field, type or record it names, and comes back with it, for what is kept does not change.
   * `removed` counts what went and nothing says what it was; `screen` is null when nothing is left,
   * also of a page that can no longer be read. The title is the member's own text and always comes.
   * Every answer has new block ids.
   */
  get: procedure({ ...own, effect: 'read' })
    .input(z.object({ id }))
    .output(
      z.object({
        title: z.string(),
        screen: screenSchema.nullable(),
        removed: z.number().int().min(0),
        version: z.number().int(),
      }),
    ),
  /** The member's pages in the order of their menu, without what is on them. */
  list: procedure({ ...own, effect: 'read' }).output(
    z.object({
      pages: z.array(
        z.object({
          id: z.string(),
          title: z.string(),
          position: z.number().int(),
          version: z.number().int(),
        }),
      ),
    }),
  ),
};
