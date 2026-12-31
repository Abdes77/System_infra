STATUS: DONE

`pnpm standby:migrate` now deletes, on each streaming standby, the rows its migrations inserted there, before the primaries are migrated. The steps are in `tools/standby/seeds.mjs` (`openSeeds`, `pendingSeeds`), called by `standbyMigrate`. The copy is never disabled or paused.

Verify: exit 0 in 654 s

(One full `pnpm verify`, after `prune-test-tenants.mjs --all`: 944 files, 33,817 tests passed. No code changed after it. An earlier run was stopped by me half-way, because I changed `seeds.mjs` while it ran.)

## Done when

- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: exit 0, 0, 0. Full verify: the line above.
- `pnpm test tools/standby/test tools/checks/test/ci-workflow`: 12 files, 300 tests passed.
- `ERP_SLOW_TESTS=1 pnpm test tools/standby/test`: 19 files, 301 tests passed. Afterwards `pgrep -fa '[.]tmp/standby/'` prints nothing and `.tmp/standby` is empty.
- No migration file changed: `git status --short packages` is empty. No `expect` line removed from `migrate.test.ts` or `no-leak.test.ts`: the diff has 0 such lines.
- `docs/DECISIONS.md`: 14 lines added at its end, 0 removed (mechanism, why it is right per case, limits, reuse).

## What the tests prove

`migrate-seeds.slow.test.ts` (8 tests, real `migrate()`). While the cases on the streaming standby run, a writer inserts and deletes on the primary and the subscription is polled; it was never seen disabled. Each finished run ends with every table `r`, equal `tableDigests` over all of `standbyTables`, and no mark.
- Seeds of existing tables (random id with a second unique key, identity key, forced row security, a subtransaction), both `ON CONFLICT` forms, updates, existing rows pointed at a seeded parent, new parent and child tables, and a delete trigger that itself writes rows.
- A file failing half-way (and `standby:resume` naming the command), a refused purge, failing primaries, a missing source and a wrong source: each leaves the copy enabled and the mark, and the next run ends equal.
- A standby of role `none` keeps every row and is never marked.
- All migrations of the repository on a pair set up with only the first few: ends equal.
- Published template versions, which a trigger refuses to delete: the run stops, and `standby:init --rebuild` plus a further run ends equal.

With the purge switched off, the seed test and the repository test fail. Without the sequence step the seed test fails; without the foreign key step five tests fail.

Tried by hand, not in a test: SIGKILL of the command at six times (four hit a running command, two came after its end), each next run equal without a mark; `pnpm rehearse:standby`, exit 0 with its targets met (before the last change to `seeds.mjs`, as were the kills; `autobuild/kpi.json` put back).

Times: `seeds.test.ts` (30 tests) takes 0.02 s and the new `no-leak` cases stay within that file's 0.2 s. The slow folder takes 29 s wall time (before: 23 to 28 s); the new file alone 24 s.

## Deviations

Each has its line in `docs/DECISIONS.md`.
- **Added, needed on the real server:**
  - The standby's sequences go 1,000,000 ahead before its migration. Without it an identity-key seed broke the slow test.
  - A row that stays but references a seed row takes back the primary's foreign key value until the primary's update arrives.
  - Rows the primary lacked are looked up again after 1 s.
  - One run at a time per standby (a session advisory lock).
  - `STANDBY_SOURCE_URLS` must reach the primary's own database; otherwise the run is refused.
- **New tables:** a table the subscription does not fill loses all its rows, without a look-up on the primary.
- **Purge without a mark:** it also runs when the standby has applied files its primary has not.
- **Step 5:** it waits for a `standby.beat()` to arrive on a `streaming` standby, not for a log position. If the copy is disabled or late, the run still succeeds but its last line says "not caught up yet" instead of "in step".
- **Tables without a key:** a migration that writes to a copied table without a primary key is refused, because deleting could silently lose a changed row. No such table exists today; the message asks for a key.
- **The limit in the brief is only partly right:** when an app row with a seed's key was written before the purge, `standby:resume` stops again. I tried it: `standby:init --rebuild` sets it right.
- **`tools/standby/watch.mjs`:** `standby:resume` names `pnpm standby:migrate` on either phase of the mark, not only `migrating`.

Rule 14: no search was made; this is platform-specific code. Only code already in the repository was reused.

Skipped: none. The secret `STANDBY_SOURCE_URLS` in CI is left to TS7AS13, as the brief says.

UI deferred: none.
