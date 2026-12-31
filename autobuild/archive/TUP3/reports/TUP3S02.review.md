# Review of TUP3S02

One finding of medium severity, repaired; one missing case, added.

Ran: the step's named tests of `packages/db`, `packages/server` and `packages/server-admin` in one `pnpm test`, before any change -> 16 files, 187 tests passed. After the repair: the same files with all of `packages/server/test/personal` and `packages/server/test/export` -> 27 files, 336 tests passed; `pnpm test:contract` with the three named paths -> 9 files, 2226 tests passed; `pnpm db:migrate` twice -> `migrate: ok, 0 file(s) applied`; `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check` -> each `verify: ok`. `pnpm verify` was not run (the brief forbids it here), nor K1, K2 or the browser suites. The builder's whole run is older than the change to `packages/server-admin/src/lifecycle/export.ts`.
Planted: all 6 of the brief turned a test red: `markPersonal` behind the delete (the 20 rounds and the case of the lock), the tenant alone in place of `ownRows` in `load` and in the removal (one case each, and the check `personal-tables`), the screen in `load` (1 case), `forgetPages` without `for update` (3 cases, the 20 rounds among them), no version in the entry (2 cases, `record-version.test.ts` among them), the table out of `UNEXPORTED_PERSONAL_TABLES` (2 cases). 3 of my own: the feed row without its user (2 cases, one of them new); a batch without its limit (red only with the case added here); the rows of the change feed back in the export (red with the case added here). Each was put back; the diff afterwards was the same as before.
Callers: `ownPages` and `forgetPages` are used by `parts/pages.ts` only, `pagesPart` by `parts.ts` only (from there load.ts, sweep.ts and forget.ts); `removeOwnPage` by tests only until TUP3S03. `UNEXPORTED_PERSONAL_TABLES` is read by `lifecycle/export.ts`, `tools/rehearse/restore.mjs` (takes the whole list, so it follows by itself; not run) and `export-secrets.test.ts`. `REMOVALS` is read by `restore/versions.ts` and its tests.
Read: the brief, the whole diff, the builder's report, `packages/db/src/personal.ts`, `change-feed.ts`, the predicate in `logs.ts`, migration 0600, `packages/server/src/personal/` (forget, batch, parts, load), `restore/versions.ts`, `reportTotals` of `restore/engine.ts`, `lifecycle/export.ts`, the cut of a restore's row in `export-columns.ts`, the user filter in `packages/server/src/feed/filter.ts`. The builder's report has no line `Repaired from TUP3S01:`.

## Findings

1. **Medium, repaired: the workspace's archive told which colleague had changed something of their own.** A removal writes a row of `tenant.change_log` with `subject = 'personal'` and the user's id, as the brief orders, and the full export held that table with its column `user_id`. The audit row and the event were left out, this row was not. The export's case of the builder put its page in by SQL, so it never met the row. This is the first code that writes such a row, and the changes of S03 and S04 would have written more.
   Changed: `ROWS_KEPT_OUT` in `packages/server-admin/src/lifecycle/export.ts` leaves out the rows `personal` that name a user. A row `personal` without a user is about the workspace's setting and stays. New case in `personal-layer.test.ts`, "holds nothing of a member's own change: not its audit row, its event or its row of the change feed": it removes a page with `removeOwnPage` and was red before the repair. One line in `docs/DECISIONS.md`.
2. Low, case added: nothing held `forgetPages` to `PERSONAL_LIMITS.batchRows`. New case in `pages-part.test.ts`: 501 pages go in batches of 500, 1 and 0.
3. Low, no change, for TUP3S08: the paragraphs of `docs/ARCHITECTURE.md` about the archive (lines 4245 and 16540) name only `personal_users`; they need `personal_pages` and the rows of the change feed.

## Can a tenant's admin tell that a colleague has a page?

After the repair I found no way. The log leaves out `personal.changed` in the statement; the archive holds neither the table, the audit row, the event nor the feed row, and its manifest is the same with and without a page; a restore's row is cut of every `personal_*` table in `tables` and `versions`, and its sums leave them out; the live feed gives a row with a user to that user alone; no webhook has a topic `personal.`.

## Checked and right

- Table, checks, indexes and protection are as the brief says, and so are the order of locks, the audit row and event, the lists, the world and C47-7 with its count.
- Rows `personal.changed` without a version raise the number a restore gives, never lower it, as the builder's line in `docs/DECISIONS.md` says.
- No frozen file and no path the builder may not change was touched, by the builder or by this review. No code was copied and no package added.
