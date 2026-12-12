// The local superuser that `pnpm db:setup` creates (tools/db/lib.mjs names the same one). Used by
// tests of the role checks (`@erp/db/testing` re-exports it) and by the fake restore source
// (`@erp/db/snapshot-fake`), which works only against a local server. No app code uses it.

/** The local superuser that `pnpm db:setup` creates; its password protects only a dev machine. */
export const LOCAL_SUPERUSER = { name: 'local_superuser', password: 'local_superuser_pw' };
