// `personal.admin.*`: what an admin does with a member's own layer (docs/design/part-47.md,
// section 5; autobuild/SPEC.md Q47.109). The one place of the group whose input names a user.
import { z } from 'zod';
import { procedure } from '../../meta.ts';
import { personalMemberIdSchema } from '../../schemas/personal.ts';

export const admin = {
  /**
   * Puts everything a member arranged (the menu and all pages) back to the company's; their own
   * fields and pages stay. The answer never tells whether there was something, nor whether the id
   * is a member's: for an id that is not, as `members.list` spells it, nothing is written.
   */
  reset: procedure({
    feature: 'personal.layout',
    scope: 'tenant',
    grant: 'manageMembers',
    effect: 'change',
  })
    .input(z.object({ userId: personalMemberIdSchema }))
    .output(z.object({ ok: z.literal(true) })),
};
