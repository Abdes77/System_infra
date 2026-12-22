// The two-factor plugin's sign-in challenge on further routes (docs/design/part-05.md sections 2.10
// and 4.2). The library runs its challenge (the after-hook that turns a fresh session into
// `{ twoFactorRedirect: true }` for a person with an authenticator) only after its own credential
// sign-ins. The product signs in by emailed code too, so the hook must also run after that route.
// One helper for both instances: the client instance (./instance.ts) and, from T05S10, the staff
// instance (`@erp/server/auth/two-factor`).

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
