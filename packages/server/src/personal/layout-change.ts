// What a user changes of their own arrangement: change, undo and reset of `personal.layout`
// (docs/design/part-47.md, section 5; autobuild/SPEC.md Q47.105, Q47.108). Everything is judged by
// `ctx.config`, the app this request's user has: what is not in it answers as what does not exist.
// Each function takes the user `personalCaller` answered for the same `ctx`.
//
// Nobody is told what was arranged (D11): the audit row, the event and the errors hold the user and
// a code, never a target, an id, an operation or a number.
import {
  applyPersonalOps,
  type PersonalBase,
  type PersonalLayout,
  type PersonalOp,
  type ResolvedConfig,
  reconcileLayout,
} from '@erp/config';
import {
  type Change,
  commitChange,
  type PersonalUser,
  type TenantWriteTx,
  ValidationError,
} from '@erp/db';
import { NotFoundError } from '@erp/records';
import type { TenantContext } from '../middleware/context.ts';
import { stayingIds } from './keep.ts';
import {
  dropLayouts,
  hasLayout,
  lockLayout,
  NAVIGATION,
  swapLayout,
  writeLayout,
} from './layouts.ts';
import { loadOwn } from './load.ts';

/** What a target is in the user's app; null for a page that is not in it. */
function baseOf({ navigation, pages }: ResolvedConfig, target: string): PersonalBase | null {
  if (target === NAVIGATION) return { nav: navigation };
  const page = pages.find(({ id }) => id === target);
  return page ? { page } : null;
}

/** The one form of a change the user makes for themselves. */
function ownChange<T>(
  ctx: TenantContext,
  { userId }: PersonalUser,
  apply: (tx: TenantWriteTx) => Promise<T>,
): Change<T> {
  return {
    actor: ctx.actor,
    action: 'personal.changed',
    object: { kind: 'personal', id: userId },
    // `personalCaller` judged it: a user may change what is their own.
    authorize: async () => {},
    validate: async () => {},
    apply,
    audit: () => ({}),
    events: () => [
      { topic: 'personal.changed', payload: { userId }, feed: { subject: 'personal', userId } },
    ],
  };
}

/** Applies `ops` to the layout of `target`, all or none; answers what stands now. */
export async function changeLayout(
  ctx: TenantContext,
  who: PersonalUser,
  target: string,
  ops: PersonalOp[],
): Promise<PersonalLayout> {
  const base = baseOf(ctx.config, target);
  if (base === null) throw new NotFoundError('no such target');
  const keep = await stayingIds(ctx);
  return commitChange(
    ctx.db,
    ownChange(ctx, who, async (tx) => {
      const stored = await lockLayout(tx, who, target);
      const own = await loadOwn(tx, who, ctx);
      const changed = applyPersonalOps(base, stored?.layout ?? {}, ops, own, keep);
      if ('issue' in changed) throw new ValidationError([{ path: 'ops', code: changed.issue }]);
      await writeLayout(tx, who, target, changed.layout);
      return reconcileLayout(base, changed.layout, own, keep);
    }),
  );
}

/** Thrown inside an undo without a row, so that its transaction goes back with the mark it set. */
class NothingToUndo extends Error {}

/**
 * Takes the last change of `target` back; answers what stands now. Without a layout there, and for
 * a page that is not in the user's app, that is an empty one, and nothing is written.
 */
export async function undoLayout(
  ctx: TenantContext,
  who: PersonalUser,
  target: string,
): Promise<PersonalLayout> {
  const base = baseOf(ctx.config, target);
  if (base === null || !(await ctx.db.read((tx) => hasLayout(tx, who, target)))) return {};
  const keep = await stayingIds(ctx);
  try {
    return await commitChange(
      ctx.db,
      ownChange(ctx, who, async (tx) => {
        const layout = await swapLayout(tx, who, target);
        // It went after the look: by a reset, or because the user was forgotten.
        if (layout === null) throw new NothingToUndo();
        return reconcileLayout(base, layout, await loadOwn(tx, who, ctx), keep);
      }),
    );
  } catch (error) {
    if (error instanceof NothingToUndo) return {};
    throw error;
  }
}

/**
 * Back to the company's order: of `target`, or with null of all. A page that left the user's app
 * can be reset too, and nobody is told whether there was something.
 */
export async function resetLayout(
  ctx: TenantContext,
  who: PersonalUser,
  target: string | null,
): Promise<void> {
  await commitChange(
    ctx.db,
    ownChange(ctx, who, (tx) => dropLayouts(tx, who, target)),
  );
}
