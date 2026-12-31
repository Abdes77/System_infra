// The two-factor plugin's sign-in challenge on further routes (docs/design/part-05.md sections 2.10
// and 4.2). The library runs its challenge (the after-hook that turns a fresh session into
// `{ twoFactorRedirect: true }` for a person with an authenticator) only after its own credential
// sign-ins. The product signs in by emailed code too, so the hook must also run after that route.
// One helper for both instances: the client instance (./instance.ts) and, from T05S10, the staff
// instance (`@erp/server/auth/two-factor`).
//
// `settlingTwoFactor` keeps the mark on the person (`two_factor_enabled`, which every sign-in reads)
// in step with the authenticator itself (its `two_factor` row), whatever fails in between.
import { scrubError } from '../adapters/scrub.ts';

/** One after-hook of a plugin, as far as the helper reads it. */
interface AfterHook {
  matcher(context: never): boolean;
}

/** A plugin with after-hooks: the shape of the library's `twoFactor(...)`. */
interface WithAfterHooks {
  hooks: { after: readonly AfterHook[] };
}

/**
 * The plugin with each of its after-hooks also run at `path` (exact). Every other part of the
 * plugin, and every route the hooks already ran after, stays as it was; the plugin given is not
 * changed.
 */
export function widenTwoFactorAfter<P extends WithAfterHooks>(plugin: P, path: string): P {
  const after = plugin.hooks.after.map((hook) => ({
    ...hook,
    matcher: (context: { path?: string }) =>
      context.path === path || hook.matcher(context as never),
  }));
  return { ...plugin, hooks: { ...plugin.hooks, after } };
}

/** What `settlingTwoFactor` uses of the library's adapter. */
interface SettleAdapter {
  findOne<T>(input: {
    model: string;
    where: { field: string; value: string }[];
  }): Promise<T | null>;
  update<T>(input: {
    model: string;
    where: { field: string; value: string }[];
    update: Record<string, unknown>;
  }): Promise<T | null>;
  transaction<T>(work: (tx: Omit<SettleAdapter, 'transaction'>) => Promise<T>): Promise<T>;
}

/** The endpoint context of the two routes, as far as the helper reads it. */
interface SettleContext {
  context: {
    adapter: SettleAdapter;
    /** The request's own session, set by the route itself; none at a sign-in's challenge. */
    session?: { user?: { id?: string; twoFactorEnabled?: boolean | null } | null } | null;
  };
}

type Settled = (ctx: SettleContext) => Promise<unknown>;

/** The plugin's routes that change the mark or the row. */
interface WithTwoFactorRoutes {
  endpoints: { enableTwoFactor: unknown; verifyTOTP: unknown; disableTwoFactor: unknown };
}

/**
 * Sets the person's mark to what their authenticator says: on while a sign-in could use it (the
 * library refuses only `verified === false` there), off while there is none or it was never
 * confirmed. The first write locks the person's row, so two of these run one after the other and
 * the later one reads what is committed by then: whoever changes the row settles afterwards, so the
 * last one is right. Returns whether there is an authenticator a sign-in could use.
 */
async function settleMark(adapter: SettleAdapter, userId: string): Promise<boolean> {
  return adapter.transaction(async (tx) => {
    const person = [{ field: 'id', value: userId }];
    const user = await tx.update<{ twoFactorEnabled?: boolean | null }>({
      model: 'user',
      where: person,
      update: { updatedAt: new Date() },
    });
    const row = await tx.findOne<{ verified?: boolean | null }>({
      model: 'twoFactor',
      where: [{ field: 'userId', value: userId }],
    });
    const usable = row !== null && row.verified !== false;
    if (user && (user.twoFactorEnabled === true) !== usable) {
      await tx.update({ model: 'user', where: person, update: { twoFactorEnabled: usable } });
    }
    return usable;
  });
}

/**
 * The plugin with its routes `/two-factor/verify-totp` and `/two-factor/disable` settling the mark
 * at their end. The library writes the mark, then asks for the new session, and only then confirms
 * the authenticator; when removing, it clears the mark, deletes the row and then asks for the
 * session. A refusal or a failure anywhere between (our session hooks, the insert, the cookie)
 * would leave the two apart: a mark without a confirmed authenticator refuses every sign-in, and a
 * confirmed authenticator without the mark is never asked for. The error of the route stays what it
 * is; a settling that fails itself is logged.
 *
 * `/two-factor/enable` settles too: one that read the unconfirmed row just before it was confirmed
 * writes a new, unconfirmed secret over it, and the person must then be able to begin again.
 *
 * `removedUnannounced(ctx)` runs when the removal failed after the authenticator was gone: the
 * person is told although the route did not answer with success.
 */
export function settlingTwoFactor<P extends WithTwoFactorRoutes>(
  plugin: P,
  removedUnannounced: (ctx: never) => Promise<void> = async () => {},
): P {
  const settling = <E>(endpoint: E, removes: boolean): E => {
    const run = endpoint as Settled;
    const settle = async (ctx: SettleContext): Promise<boolean | null> => {
      const userId = ctx.context.session?.user?.id;
      if (!userId) return null;
      try {
        return await settleMark(ctx.context.adapter, userId);
      } catch (error) {
        console.error(`[auth] the authenticator mark was not settled: ${scrubError(error)}`);
        return null;
      }
    };
    const wrapped: Settled = async (ctx) => {
      let answer: unknown;
      try {
        answer = await run(ctx);
      } catch (error) {
        const left = await settle(ctx);
        // The session was read before the removal: it says whether there was one to remove.
        const had = ctx.context.session?.user?.twoFactorEnabled === true;
        if (removes && had && left === false) await removedUnannounced(ctx as never);
        throw error;
      }
      await settle(ctx);
      return answer;
    };
    // The library reads the route's path and options from the function.
    return Object.assign(wrapped, endpoint) as E;
  };
  return {
    ...plugin,
    endpoints: {
      ...plugin.endpoints,
      enableTwoFactor: settling(plugin.endpoints.enableTwoFactor, false),
      verifyTOTP: settling(plugin.endpoints.verifyTOTP, false),
      disableTwoFactor: settling(plugin.endpoints.disableTwoFactor, true),
    },
  };
}
