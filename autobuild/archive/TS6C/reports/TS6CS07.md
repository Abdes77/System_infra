STATUS: DONE

# TS6CS07: the queue finds its databases and credentials in the registry

A process that runs the queue now opens a registry database as `erp_dispatch` with no variable for it. It reads the sealed credential with its own platform role, through `platform_api.dispatch_endpoint` (platform migration 3023).

## Done when

- `node autobuild/steps/ts6c-checks.mjs cases TS6CS07`: `ok`; the new test file takes 1.1 s (limit 12 s).
- `node autobuild/steps/ts6c-checks.mjs migrations TS6CS07`: `ok`.
- `node autobuild/steps/ts6c-checks.mjs contract TS6CS07`: `ok`.
- `pnpm db:migrate` twice, and twice each with `--target multi` and `--target split`: exit 0 all six times.
- `pnpm test:contract packages/db/test/contract`: 1520 passed.
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: exit 0.
- The full run: 57924 passed, 48 skipped, 0 failed; 1,672 s.

Verify: exit 0

K1 run: 2544 cases, 0 failed. Run twice, before and after the last change to queue.ts, with the same result. I did not run `pnpm kpi:k1 --gate`; the gate does.

The full verify was started twice. I stopped the first run myself, before it ended, to correct a fault found on re-reading: `openQueue` took a password refused by the *platform* for one refused by the tenant database, logged a refetch and tried again. The case `dispatch-no-leak:` now covers it. The run reported above is the second one, on the final code.

Item 6 (the operator command seals for `dispatch`): the case `dispatch-sealed:` runs `add` and `set-credential --role dispatch` through the command's own `main`, then opens the queue with that credential.

A pool pushed out, once for real (temporary test, not kept): a transaction of 6.5 s on such a pool completes with a process limit of 30 s and fails with the default.

Rule 14: nothing generic in this step

Decided: six lines in docs/DECISIONS.md, besides the `- CONTRACT` line:
- without `DISPATCH_TENANT_DATABASE_URL`, `queueDatabases` answers `[]` with no platform call, and `openQueue` still refuses;
- a retired database that the environment still names (see "For the reviewer");
- a malformed `DATABASE_SECRET_KEYS` counts as a credential that does not open (`BAD_KEY_RING`);
- the 60 s of an unusable credential count from the start of the look, and are kept in registry.ts;
- `openQueue` stops a pg-boss whose start failed, so no pool is left behind;
- `databaseSizeBytes` waits 10 s by default, then rejects with `TIMEOUT`; the statement is not cancelled.

Changed frozen contract file: `docs/contracts/tenancy.md` (§1.7, one sentence; §3, one row).

Changed existing test: the case of `describe('dispatch')` in packages/db/test/registry/registry.test.ts said that `dispatch` knows its environment alone. It now says environment first, then its own sealed credential. The file's header and one comment were adapted to match.

Deviations:
- In packages/db/src/tenant-db.ts the comment of `keepPool` also changed: it still said "within 5 s".
- `queueDatabases` keeps its memory of unusable credentials in registry.ts (`dispatchCredentialOpens`), beside the caches and their clock, not in queue.ts.

Skipped: none. The step has no live check.

UI: none.

## For the reviewer

- **Known gap, retired databases.** `databases_list` (frozen) leaves retired rows out, so a retired database that the environment still names looks like one without a row. A process that saw it listed earlier leaves it out (tested); a process started after the retirement serves it as `shared`. This includes a retired **restored copy**. It can be closed by removing `DISPATCH_TENANT_DATABASE_URL_<ID>` at retirement, or by a platform function that tells retired ids. TS6CS08 meets this.
- **Delay for TS6CS08.** The list is cached for 60 s. If the worker asks every 60,000 ms and a timer fires a millisecond early, it gets the old list and sees a new database only at the next look, after about 120 s and not 70 s. A credential added after an `active` row can also take up to two looks.
- `databaseSizeBytes` on a database that hangs leaves its one statement waiting on the admin pool after the limit.
