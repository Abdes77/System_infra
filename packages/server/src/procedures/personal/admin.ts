// `personal.admin.*` (docs/design/part-47.md, section 5; autobuild/SPEC.md Q47.109): the one
// importer of `resetUser`. The grant `manageMembers` is the contract's and was checked before the
// handler; `personalCaller` judges the admin like any other caller.
//
// Nobody is told whether the member had arranged anything (D11): the answer, the audit row, the
// event and the statements are the same with and without, and none holds a target or a number.
import { commitChange, type PersonalUser } from '@erp/db';
import { tenantMember } from '../../auth/members.ts';
import { type TenantContext, tenantContext } from '../../middleware/context.ts';
import { dropLayouts } from '../../personal/layouts.ts';
import { personalCaller, resetUser } from '../../personal/makers.ts';
import { impl } from '../base.ts';

/** Removes everything `target`, a member of the context's tenant, arranged. */
async function resetMember(ctx: TenantContext, target: PersonalUser): Promise<void> {
  const { userId } = target;
  await commitChange(ctx.db, {
    actor: ctx.actor,
    action: 'personal.reset',
    object: { kind: 'personal', id: userId },
    // The contract's grant judged it.
    authorize: async () => {},
    validate: async () => {},
    apply: async (tx) => {
      // How many went is told to nobody.
      await dropLayouts(tx, target, null);
    },
    audit: () => ({}),
    events: () => [
      { topic: 'personal.changed', payload: { userId }, feed: { subject: 'personal', userId } },
    ],
  });
}

export const admin = {
  reset: impl.personal.admin.reset.handler(async ({ input, context }) => {
    const who = await personalCaller(context, 'change', 'layout');
    const ctx = tenantContext(context);
    const member = await tenantMember(who.tenantId, input.userId, ctx.auth);
    if (member !== null) await resetMember(ctx, resetUser(ctx, input.userId));
    return { ok: true };
  }),
};
