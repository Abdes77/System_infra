# Review: T18L, merge of main at c504fa1d67

Independent review of merge 43eb78f2f1 (parents 244c508b80, the track, and c504fa1d67, main; base 5656e4d24a). The reviewer did not make the merge. By reading only: no test, typecheck or lint was run, only `node tools/checks/frozen.mjs --reviewed`.

**Verdict: the merge is right, and nothing of main needs a change for the ledger.** One blank line was put back (finding 1, uncommitted).

## Findings

1. **Trivial, fixed.** `docs/DECISIONS.md`: resolving the conflict dropped the empty line before `## Final build, track T18L` (line 18268). Put back. The file now has 18,396 lines, which is the base plus both sides' additions.

No finding of severity high, medium or low.

## Nothing lost

- Every file that one side alone changed is identical to that side.
- The six files both sides changed (`docs/ARCHITECTURE.md`, `docs/DECISIONS.md`, `docs/HOWTO.md`, `docs/RUNBOOK.md`, `packages/server/src/testing.ts`, `pnpm-lock.yaml`): the non-empty lines each side added or removed are the same against the other parent in the result as against the base.
- `testing.ts` keeps `ledger.core` off by default and has main's `waitForLock`. `pnpm-lock.yaml` has `@erp/ledger` in the server and `react-dom` as a dependency of the runtime.
- No conflict marker is left. No frozen contract file came with main. The frozen check passes (54 files), also after the fix.

## Main's changes against the ledger

- **Counting.** `count.ts` takes its tables from the manifest, so the five ledger tables are counted by the existing merge of keys. Main adds only the number of open public links, read from `portal_links`.
- **Replay.** The new built-in step `portal.links.revoke` touches `portal_links` alone. The ledger registers no replay hook and has no list of the built-in steps; the two test files that list them (`imports.test.ts`, `swap.test.ts`) have the new name.
- **Swap and kept books.** `rt_ledger_entry` and `rt_ledger_line` stay `guard`: a change to them since the restore point still refuses the run. Accounts, balances and settings are `restore`. The new step runs after the rows are replaced, the versions raised and the totals rebuilt, and reads or writes no ledger row. No ledger trigger is deferred or stands on `portal_links`.
- **Command log.** It is still kept, and main changes nothing there. Postings stay covered by the guard of the entries.
- **Locks.** The ledger's own source takes no advisory lock. Its row locks, and those of the entity and currency helpers it calls, are taken inside `commitChange`, after the tenant's records lock is held shared. The swap holds that lock exclusively before its first row lock, so no ledger write can hold a row the swap waits for. Main's new last place in the order (rows of `portal_links`) is a table the ledger never locks.
- **Test locks.** No test file of the track takes a waiting session advisory lock, so none has to move to `waitForLock` or `holdLock`. The one advisory lock in a test the track changed (`record-version.test.ts`) is a transaction lock on the product's own key and was there before. The waits in the ledger tests look for sessions blocked by their own process, so polling elsewhere does not disturb them. Main adds no check that forbids the plain lock.
- **Narrowed tenant lists** (`own-tenants.ts`). No test of the track calls `templates.versions` or `upgrades.candidates`.
- **Route limiter and webhooks.** The ledger has no open route and no webhook.
- **`pnpm portal:end-links`.** It writes `portal_links` and its audit row and event through `commitChange`; no ledger table is involved.
- **Closed lists.** Main adds no table, feature key, migration or check. `restore/versions.ts`, `VERSIONED` and the empty form of `ledger_settings` are the track's and unchanged.

## Not checked here

Main's restore tests with the ledger tables in the same database were read, not run: `restore/swap`, `restore/imports`, `restore/portal-links`, `restore/record-version`, `lifecycle/ledger-accounts` and `tools/portal/test/end-links`. They, typecheck, lint and `pnpm verify` remain to be run on the merged state.
