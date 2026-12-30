# TS10BmergemainA: independent review of merge c74b6ade9

No code changes needed. The merge is right in every point asked, and migration 3813 is right. **The full `pnpm verify` ended red (exit 1)**: one test of 72,566, a known time-limit failure of main (finding 1).

## Findings

| # | Severity | Finding | Changed |
|---|---|---|---|
| 1 | medium, not of this merge | The full `pnpm verify` failed on `tools/db/prune-test-tenants.test.ts`, "touches no tenant inside a cutoff … (d)", at its 120 s limit. It is in `autobuild/FINDINGS.md` since 21 December (T15J, TADT, TADN, T13D). It deletes every closed test tenant other runs left; a likely cause is the amount of them in my well-used `erp_test` (823 MB), not proven. Alone afterwards: 41 of 41 in 30 s. The branch's trigger of 3302 adds little to a purge: 40 tenants with 858 records in 252 to 351 ms with it, 236 to 263 ms without. | nothing |
| 2 | low, not of this merge | `packages/server/test/inbox/send/window.test.ts`, "through the job", works near its 5 s limit on main and here alike (measurement below). | nothing; no limit raised |
| 3 | low, not of this merge, not in the findings yet | `packages/server/test/request-path/request-path.test.ts`, "a locked tenant answers 402 on every procedure …", also works near 5 s, because it calls every procedure. It timed out once (5,016 ms) in my run of 140 files; 4,792 ms in the full verify. Alone, three rounds: main 4.3, 4.3, 4.5 s; merged 4.0, 4.1, 4.2 s; this repository 4.3, 4.7, 4.4 s. A line in `autobuild/FINDINGS.md` is for the orchestrator (I write only this report). | nothing |
| 4 | note | `node tools/checks/frozen.mjs --reviewed` fails here on `docs/DECISIONS.md` lines 3815 to 3819 (merge of T07D, 14 December). This clone is shallow and those merges are not in it. The line of this merge is not among the failures. | nothing |

## 1. Behaviour of both sides

- For `tenant-db.ts`, `storage.ts`, `errors.ts` of the contract, `docs/API.md`, `computed.ts`, `contract.ts` of the records and both inbox jobs, the lines merged-against-ours are exactly the lines main changed since the merge base. `app.ts`, `rpc.ts`, `middleware/errors.ts` and the two portal files were read whole.
- Both APIs answer in the same order: `TENANT_BUSY` 429, `TENANT_MOVING` 503 (30 s), `RECORD_TYPE_MOVING` 503 (5 s), then the report, then `SERVICE_UNAVAILABLE` 503 (60 s, reported once) or 500. `Retry-After` is set by code and status together. The one `reportable` excepts `RECORD_TYPE_MOVING` only.
- `authorizeProcedure`, the network gate, the audit export and the origin exemptions are main's.
- Main's record writers in the inbox (`ingest.ts`, `media.ts`, `outbound.ts`, approving a draft) hand the error on. Discarding a draft swallows every error by design.
- Transaction prologue: identical to main but for the text of the lock key, which `recordsLockKey(1)` builds as the same SQL. Tenant setting and limits, then `hosting.enter` with the shared lock, then the storage state; reads and the migrator as in main. By reading, no lock cycle: `hosting.enter` takes its shared lock first, and a fence asks for the exclusive records lock only after both.
- No line that either side added is missing from the shared documents.

## 2. Migration 3813

- **Replacing is right.** The row says a pack was applied; what the pack made (entity settings, accounts as records) goes back with the restore. A kept row would claim a pack whose content is gone. Kind `restore` in the manifest says the same. `legal_entities` is the precedent (no `DELETE` for the app roles, named in point 3).
- **Otherwise it is 3812.** The function differs in one name and one comment. Owner and grants are the same (only `erp_migrator` may run it).
- **Number order.** Migrated three ways: a fresh database; a database of main (1420, no 3811) upgraded; a database of this branch before the merge (3812, no 1420) upgraded. The schema dumps have the same lines and the rule has the same hash in all three, and in `erp_test`.
- **Main's other new tables.** `network_policy`, `ai_conversations`, `ai_messages`: `refuse`, erp_admin may not write them. `import_schedules`: `replace`, kind `restore`. `inbox_widget_sessions`, `inbox_wa_templates`: `replace`, but kind `keep`, so the engine never names them, and erp_admin may write them anyway. None has a trigger, so none needs `leave`.
- **The tests prove it.** With the rule of 3812 put back in a scratch database, 15 tests fail, real restores in `packages/server-admin/test/restore/swap.test.ts` among them; with 3813, 67 of 67 pass.

## 3. Frozen files

| File | Verdict |
|---|---|
| `docs/contracts/tenancy.md` | **Approved.** The only frozen file both sides changed. The text is both sides' word for word: main's clauses, and this branch's addition to §2.5. That addition holds for 3813 too ("or one a restore must replace"). The record line has the right hash and both parents. |
| `docs/contracts/configuration.md` | Approved: main's, unchanged |
| `docs/contracts/permissions.md` | Approved: main's, unchanged |
| `docs/contracts/records.md` | Approved: main's, unchanged |
| `packages/db/test/contract/client-role.allow.json` | Approved: main's, unchanged |
| `packages/db/test/contract/client-role.test.ts` | Approved: main's, unchanged |
| `packages/db/test/contract/write-path.test.ts` | Approved: main's, unchanged |
| `packages/server/test/contract/preview-rights.test.ts` | Approved: main's, unchanged |

`node tools/checks/frozen.mjs`: ok, 53 files.

## 4. Changed tests

- `functions.test.ts`: nothing is lost by leaving out the `ai_messages` sort. The rule refuses both AI tables, and the file now asserts `invalid_table` for every refused table, which is stricter than main's list.
- The 13 files with `remainingMs: () => 20_000`: one added property each, required by the type of `JobContext`. No assertion changed.
- `contract.test.ts` holds the statuses of both sides. `rule.test.ts` got one more needed table, no looser expectation.

## 5. `window.test.ts`: not slower than main

Copies of main and of the merge, each with a fresh database of its own, run in turn, eight rounds, with a longer limit for the measurement only:

| | "through the job", ms | Median |
|---|---|---|
| main | 5176, 3065, 3840, 4537, 4425, 5521, 3728, 4632 | 4,481 |
| merged | 3695, 4098, 3887, 3804, 4573, 4668, 3764, 4160 | 3,993 |
| this repository on `erp_test` | 5523, 3926, 3340, 3848, 3602, 4584 | 3,887 |

With every statement logged, both sent 39,663 log entries of statements; the database time was 5,444 ms (main) and 5,558 ms (merged), one run each. So the merge sends nothing more; the spread is the machine's. The case is slow because it runs 36 combinations in turn. It passed in the full verify.

## Commands

| Command | Result |
|---|---|
| `node tools/verify.mjs --only typecheck`, `lint`, `check` | exit 0 each |
| `ERP_CONTRACT=1 npx vitest run` on restore, tenant lock, type-moves guard, storage state, contract and tenant tests of `packages/db`; server isolation, records-moving, request-path, portal; `server-admin` restore; `api-contract`; job runner; record store | exit 1: 139 of 140 files, 5,312 of 5,313 tests passed; the one failure is finding 3 |
| `pnpm verify`, once, to its end | **exit 1** after 2,342 s: typecheck, lint and check ok; tests 72,515 passed, 1 failed (finding 1), 50 skipped |
| `npx vitest run tools/db/prune-test-tenants.test.ts` | exit 0, 41 of 41 |

Not run: a second full verify, the browser suites, `pnpm test:split`, the KPIs. After the verify, `prune-test-tenants.mjs --all` left no closed tenant in `erp_test`. My scratch databases are dropped.
