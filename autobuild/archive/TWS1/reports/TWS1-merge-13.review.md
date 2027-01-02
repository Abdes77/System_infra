# Review of merges 12 and 13 (tenant isolation, database limits)

One problem found and repaired (1), one open one confirmed that S12 already owns (2). Full `pnpm verify` not run.

## Found

1. **Medium, repaired: a check of a silent reporting copy could take a shared connection for good.** New with 7d1b77d195.
   - How: the check gives up (2 s) while its question to the copy still waits in the line. `end({ timeout: 0 })` left it there, so it got a connection later and asked a copy that never answers.
   - Effect, tried: with `tenantConnections: 2` and no `statementMs`, every later transaction hung. With `statementMs: 5000` all waited 5 s; with 2000, the site app's value, nothing was held.
   - Repair in `packages/db/src/db-limits.ts`: a pool that ends with 0 seconds refuses those that wait and opens nothing more. Any other end is as before (waiting transactions still run).
   - Case: `packages/db/test/db-limits.test.ts`, "a check of a silent reporting copy that gave up while it waited keeps no connection". Red without the repair.
2. **Medium, open, for S12 (its brief names it): `onOneConnection` sends no parameter types.** Confirmed with two platform connections and `statementMs: 1000`: two statements with a parameter on connections that go silent, and both connections are still lost 8 s later. Without a parameter they come back. The merges did not cause it.

## The five points

1. **`rows` is right in every branch.** Own limit: the shorter of the two, typed. No limits set: the pool, as in main. Limits set: `onOneConnection`; the migrator has none. Every parameter of a call with its own limit has a cast in its SQL. By reading, no caller of `poolOf` lost its limit, and neither merge brought another way to the platform database into `packages/*/src` or `apps`.
2. **Reporting copy.** Besides problem 1:
   - 60 reads at once of two tenants in two databases, checks dropped in between, limits of 1, 2 and 3: each read its own tenant and database.
   - Another database given as the copy is refused, and the read runs on the database itself.
   - A nested read of a copy with a limit of 2 can wait for a check that waits for it. It ends after 2 s on the database itself. With 3 it does not happen.
   - Staleness was not tried with a real standby; the lag rules in `reporting.ts` are main's and unchanged.
3. **The restore case is as strict as before.** B is read before the parents are written, all its tables are compared after, and the parents go only to A. A rule that wrongly refused a table would drop it from this case, but `packages/db/test/restore/rule.test.ts` compares the rule with the manifest for every table.
4. **The rule covers the seven tables.** On a database of its own, as `erp_admin`: stage, replace, merge and a two-dimensional list, for the seven names and seven other spellings, and a page already in the stage. `sites`, `site_versions`, `site_approvals` and `site_flags` always answer `invalid_table`; the withdrawal stayed. The other three are taken; `erp_admin` may write them anyway.
5. **No line is missing** in seven files both sides changed in merge 13: `tenant-db.ts` (but the two joined lines), `tenant-tables.ts`, `features.ts`, `packages/db/src/index.ts`, `client-role.extras.json`, `isolation/world.ts`, `tenancy.md`.

## Faults planted, each red, all taken out

- The shorter limit dropped: "a call with a limit of its own ends at the shorter of the two".
- `typedTexts` dropped: `registry/unanswered.test.ts`.
- The copy's connection outside the shared ones: "the checks of three reporting copies", 5 instead of 3.

## Run

- `packages/db` and `tenant-restore.test.ts`: 238 files, 5,527 passed, exit 0.
- `verify.mjs --only typecheck` and `--only lint`: 0 and 0. `--only check` was not run.
- Scratch databases and experiment files are removed.

Changed: `packages/db/src/db-limits.ts`, `packages/db/test/db-limits.test.ts`, `packages/db/test/db-limits.child.ts`. No frozen contract file, no copied file.
