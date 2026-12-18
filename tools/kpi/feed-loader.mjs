// T06AS10: the resolve hook of `pnpm kpi:feed`'s harness (registered by feed-hooks.mjs). Every
// import that resolves to the entry point of `@erp/db` (by its package name or its path) gets
// the counting wrapper `feed-db-count.ts` instead, except the wrapper's own import of it: the
// same effect as the `vi.mock('@erp/db')` of packages/server/test/feed/memory.test.ts. Imports
// inside `@erp/db` (relative, to its own files) are left as they are.
const REAL = new URL('../../packages/db/src/index.ts', import.meta.url).href;
const WRAPPER = new URL('./feed-db-count.ts', import.meta.url).href;

export async function resolve(specifier, context, nextResolve) {
  const found = await nextResolve(specifier, context);
  if (found.url === REAL && context.parentURL !== WRAPPER) {
    return { ...found, url: WRAPPER, shortCircuit: true };
  }
  return found;
}
