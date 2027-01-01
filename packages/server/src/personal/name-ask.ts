// A member without a name is asked for it once, in a line above their first page (TUI04;
// docs/DECISIONS.md, "KEEPER own name"). `me.get` says whether to ask (`askName`), `me.setName`
// gives the name, `me.nameLater` ends the asking in this workspace for good. Whose name it is, is
// what `personalSelf` answers: the signed-in member, never a preview or a support session.
//
// The name is the account's and stands in the platform database, so it is no row of this tenant:
// the change here is its audit row, which says that the member named themselves and not how.
import {
  commitChange,
  ForbiddenError,
  markNameLater,
  ownRows,
  type PersonalUser,
  platformApi,
  ValidationError,
} from '@erp/db';
import { isNameless, ownNameOf } from '../auth/own-name.ts';
import type { TenantContext } from '../middleware/context.ts';
import { clearPeopleCache } from '../notifications/people.ts';
import { personalSelf } from './makers.ts';

/** The account has a name already; nothing was changed. */
export class AlreadyNamedError extends Error {
  constructor() {
    super('the account has a name already');
    this.name = 'AlreadyNamedError';
  }
}

/**
 * Whether the member is to be asked for their name. Their row is read only when they have none. Not
 * while the workspace takes no changes: the answer could not be kept. A failed read asks nothing
 * and never keeps `me.get` from answering.
 */
export async function asksName(ctx: TenantContext): Promise<boolean> {
  if (!isNameless(ctx.user.name)) return false;
  const { stage } = ctx.runtime.billing;
  if (stage === 'restricted' || stage === 'shut') return false;
  const who = personalSelf(ctx);
  if (who === null) return false;
  try {
    const own = ownRows('personal_users', who);
    const [row] = await ctx.db.read((tx) =>
      tx.query<{ later: boolean }>(
        `select name_later as later from tenant.personal_users where ${own.text}`,
        [...own.params],
      ),
    );
    return row?.later !== true;
  } catch (error) {
    console.error('me.ask_name_failed', {
      tenantId: ctx.tenant.id,
      error: error instanceof Error ? error.name : 'unknown',
    });
    return false;
  }
}

/**
 * The signed-in member, when they are the person the screen asked (`userId`): in a browser where
 * somebody else signed in meanwhile the answer is not theirs. The id is compared and nothing more.
 */
function askedSelf(ctx: TenantContext, userId: string): PersonalUser {
  const who = personalSelf(ctx);
  if (who === null || who.userId !== userId.toLowerCase()) throw new ForbiddenError();
  return who;
}

/** "Later": the member is not asked again in this workspace. The workspace's log does not show it. */
export async function askNameNoMore(ctx: TenantContext, userId: string): Promise<void> {
  const who = askedSelf(ctx, userId);
  await commitChange(ctx.db, {
    actor: ctx.actor,
    action: 'personal.changed',
    object: { kind: 'personal', id: who.userId },
    authorize: async () => {},
    validate: async () => {},
    apply: (tx) => markNameLater(tx, who),
    audit: () => ({}),
    events: () => [{ topic: 'personal.changed', payload: { userId: who.userId } }],
  });
}

/**
 * Gives the member's account its first name. It is set only while the name is still the empty one
 * this request read: of two calls at once one sets it and the other throws `AlreadyNamedError`, as
 * every later call does. The name is written before its audit row, in another database: what fails
 * after it leaves a name without that row, as with every change of a member (`../auth/changes.ts`).
 */
export async function giveOwnName(
  ctx: TenantContext,
  userId: string,
  typed: string,
): Promise<void> {
  const who = askedSelf(ctx, userId);
  const given = ownNameOf(typed);
  const was = ctx.user.name;
  await commitChange(ctx.db, {
    actor: ctx.actor,
    action: 'member.name',
    object: { kind: 'member', id: who.userId },
    authorize: async () => {},
    validate: async () => {
      if ('refusal' in given) throw new ValidationError([{ path: 'name', code: given.refusal }]);
      if (!isNameless(was)) throw new AlreadyNamedError();
    },
    apply: async () => {
      if ('refusal' in given) return;
      if (!(await platformApi().signin_user_name_first(who.userId, was, given.name))) {
        throw new AlreadyNamedError();
      }
    },
    audit: () => ({}),
    events: () => [{ topic: 'member.name', payload: { userId: who.userId } }],
  });
  clearPeopleCache();
}
