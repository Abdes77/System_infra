// `templates.versions` and `upgrades.candidates` read the published configuration of every active
// tenant, one tenant after another, and the shared `erp_test` holds the active tenants of every
// file running at the same time (about 500 under the full suite): a case that calls them takes
// longer with each (TFX2S01, order 1111). A file narrows their list of active tenants to its own:
// the list is still the answer of the real query, and every read of tenant data stays real.
//
//     vi.mock('@erp/db', async (importOriginal) =>
//       (await import('../own-tenants.ts')).withOwnTenants(await importOriginal()),
//     );

export const owned = {
  ids: new Set<string>(),
  /** The lists of active tenants narrowed so far. */
  narrowed: 0,
};

/** The query of the active tenants of `templates.versions` and `upgrades.candidates`. */
const ACTIVE_TENANTS =
  /^\s*select id::text as id\b[\s\S]*\bfrom platform\.tenants\s+where status = 'active'/;

type Db = typeof import('@erp/db');

/** `@erp/db` with the active tenants of these two procedures narrowed to `owned.ids`. */
export const withOwnTenants = (real: Db): Db => ({
  ...real,
  authDb(...args: Parameters<Db['authDb']>) {
    const db = real.authDb(...args);
    const query: typeof db.query = async <R extends Record<string, unknown>>(
      text: string,
      params?: readonly unknown[],
    ) => {
      const rows = await db.query<R>(text, params);
      if (!ACTIVE_TENANTS.test(text)) return rows;
      owned.narrowed += 1;
      return rows.filter((r) => owned.ids.has(String(r.id)));
    };
    return { ...db, query };
  },
});
