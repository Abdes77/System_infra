# TS7BS16c: review

No error was found in the product code of the step. Two small gaps were closed, one in a test and one in the documentation. No frozen contract file is changed.

## Found and changed

1. **Low, test** (tools/regions/test/set.test.ts, "keeps the error of a URL that cannot be read"). `isThisMachine` counts a URL that `new URL` cannot read as this machine and leaves the refusal to `connect`. The driver does read one such form: two hosts that each have a port (`localhost:5432,db.example.test:5432`). It is safe today because `assertDirectUrl` refuses the URL before the driver sees it, but no case held that. The case now has this URL and expects the exact sentence `a database URL is not a valid URL`; it still compares with `--list`. The behaviour is unchanged.
2. **Low, docs** (docs/HOWTO.md, "Add an open webhook route", `elsewhere`). The isolation test also expects an empty body from such a route, which the section did not say. Added.

## Checked, no change needed

- **Ways left to open `na` on a hosted platform database.** `platform.regions.open` is written by tools/regions/set.mjs, by `openRegion` of tools/db/regions-target.mjs and by tests. Migration 3110 seeds `na` and `ca` closed. The target's own run uses the `localhost` URLs of `localDbEnv`; the other caller is the scratch fixture of the tests. What remains is a tunnel through a local port and the migrator's own SQL, both named in the builder's report.
- **The refusal.** It comes before a connection, and it holds no host, URL or typed id that is not a region. A `host` in the query, no host, several hosts and a pooler are refused. On this machine the command works as before, also with no URL set (target `dev`) and with `--target`.
- **One bad credential.** Only a `SealError` with at least one key in the ring leaves a database out, and always with its line. All other errors keep `regions.list_failed`. No unsafe role that was seen before is hidden: earlier the whole list fell back to the environment's ids, now the healthy databases are checked too. Without `onUnopened`, `tenantDatabaseIds` rejects as before; only `localDatabaseIds` passes it.
- **The reporting copy.** The three cases in packages/db/test/regions/guard.test.ts cover item 3 of the brief.
- **HOWTO.** The names in both sections were compared with the code: `DELIVERIES`, `Side`, `seedSide`, `requestTo`, `touched`, `NOTHING`, `wrongRegionRefusal`, `regionCursor`, `localDispatchIds`, `twoRegions`, the names and folders of `region-sweeps`. Asking `wrongRegionRefusal` and throwing again writes one log line, not two (one a minute per database).
- **Changed assertion.** One, in database-loops.test.ts, as the brief says; it is stricter.

## Commands run

- set, both closed files, packages/server/test/{regions,signup,isolation/regions}, packages/server-admin/test/tenants, packages/db/test/{regions,registry,hosting,role-safety} and the two jobs files, in one run before my two edits: 54 files, 610 tests passed. After them set.test.ts and both closed files again: 50 passed.
- With `na` opened right after `regionScratch()` both closed files fail (6 failed, 2 passed); then restored.
- `ERP_SLOW_TESTS=1`, the two regions slow tests: 7 passed.
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: exit 0. `region-sweeps.mjs`, `frozen.mjs --reviewed`: exit 0. docs/HOWTO.md against the merge base: 65 added, 0 removed.
- Not run, as the brief says: the full `pnpm verify` and the `kpi:*` commands (the gate runs them).
