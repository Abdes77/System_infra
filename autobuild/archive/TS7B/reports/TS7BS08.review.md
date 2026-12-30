# TS7BS08 · Review

No changes needed.

Checked:

- **Diff.** One new test file, three lines at the end of docs/DECISIONS.md, the builder's report, and the orchestrator's `autobuild/state.json`. No source file, migration or frozen contract file changed; no copied file, so no row for THIRD_PARTY.md. `regionScratch`, the functions of tools/db/databases.mjs and `passwordsOf` are reused; no second implementation found.
- **Code against the brief.** Read env.ts, registry.ts and regions.ts, and the named parts of queue.ts, change-feed.ts and tenant-db.ts. Each function of item 1 has its case in `na` and is covered under `eu`; `na1` is registered with region `na`, as the guard of TS7BS12 needs.
- **Do the cases fail when they should?** Three changes of packages/db/src/env.ts, each tried on the final test file and put back (compared with a copy: identical):
  - Only the app-role branch of `loadDbEnv` asks for `main` again: 4 of the 8 `na` cases fail (`environmentUrl`, `configuredDatabaseIds`, `tenantDatabaseIds`, the missing key). `databaseUrl`, `openTenantPool` and the tenant's read do not call `loadDbEnv`; `dispatchDatabaseIds` uses its dispatch branch, which I left alone. The builder's count of 5 fits a change of both branches.
  - `mainOptional` always false (every reader asks for `main`): all 8 `na` cases fail, both `eu` cases pass. So no case is empty.
  - `mainOptional` true in every region: the `eu` case without `TENANT_DATABASE_URL` fails, as it should.
- **Secrets.** Caught errors and `console.warn` lines are searched for the URLs, passwords and keys. The registry, pool, seal and URL files of packages/db/src write no other console line.
- **Later steps.** Searched the briefs of TS7BS09 to TS7BS16, TS7BS11b and TS7BS16b for these functions and variables: nothing contradicts the code, so "Plan changes needed: none" holds for them.

Commands:

- `pnpm db:setup && pnpm db:migrate && pnpm db:migrate --target multi`: exit 0
- `pnpm test packages/db/test/regions/registry-env.test.ts`: 10 passed; three further runs exit 0; also 10 passed with `pnpm test:split`
- `pnpm test packages/db/test/regions`: 44 passed
- `pnpm test packages/server/test/regions packages/jobs/test/region-loops.test.ts`: 110 passed
- `pnpm test packages/db/test/registry`: 99 passed
- `node tools/checks/frozen.mjs`: exit 0, 53 frozen files match
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: exit 0 each

Not run: the full `pnpm verify`, as the brief says (the gate runs it).
