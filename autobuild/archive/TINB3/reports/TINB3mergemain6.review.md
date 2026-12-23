VERDICT: FIX

Note (seventh merge of main, 18 December 2026): TINB3's finding, F-34 since the third merge of main, is renumbered F-34 -> F-36, because track TKNW took F-34 and F-35 on main and F-36 is the next free id (docs/DECISIONS.md, "TINB3 seventh merge of main"). Where this review means TINB3's finding it now names it F-36.

Independent review of the three merges of `main` into TINB3 after cbd554f9: 3d15a697 (T08D), f92a4eef (T11D) and d6ebebf5 (T10B). I did not see the work. I read `git show --remerge-diff` of each merge. For every file either parent changed since the merge base, I checked mechanically that every line that parent added is in the merge result. I diffed the two frozen-contract files against both parents of d6ebebf5, compared `docs/security/findings.json` and `findings.lock.json` with main (51dc3a2d), and ran the checks and tests below.

## Findings

- **MUST, fixed: `node tools/checks/findings.mjs --schema` exited 1 after the merges.** In `docs/THREAT_MODEL.md`, the row "Report pages and exports (part 10, T10B)" came from main through d6ebebf5, and main fails this check too. Its proof cell named `` `packages/server/test/isolation/reports.test.ts` (T10B cases 1 to 5) ``, and the check reads that item as a file that does not exist. I made the same repair TINB3S09 and the T07D merge made to the print row: the proof cell now names only the test file, and the note "(isolation T10B cases 1 to 5 in `reports.test.ts`)" now ends the control column. Nothing else in the row changed. I added a record line at the end of `docs/DECISIONS.md`. This was a document fix, so I added no code test; `--schema` itself is the test, and it now exits 0.
- **SHOULD, not changed (outside what a reviewer may edit): `autobuild/FINDINGS.md`.** In d6ebebf5, main's T10B item "  8. `packages/records/test/scope-index-review/implies.test.ts` …" landed after TINB3's four lines that follow the TDSN line. It therefore reads as a sub-item of the TINB3 K4 finding of 3d15a697. On main it comes right after the TDSN line, and it was already detached from T10B's items 1 to 7 there. No line was lost. Moving it back after the TDSN line would make the file read correctly and match main's layout. A reviewer may not edit files under `autobuild/` other than this report, so I tried the move and then reverted it. It is left to the orchestrator or the chain session.
- **Note, no action needed: `autobuild/kpi.json` in f92a4eef took main's readings** for K1, K2 and K4, which were measured on a different tree. The K1 and K2 gates I ran rewrote K1 and K2 with readings of this tree (see below). K4 still holds main's T11D reading.
- **Note: frozen-file status of `packages/api-contract/test/contract.test.ts`.** This file is not under `packages/*/test/contract/`, so it is not in `tools/contract-frozen.json`, and `frozen.mjs` does not guard it. CLAUDE.md treats it as a frozen contract test, and the record line is the last TINB3 merge line of `docs/DECISIONS.md` (now second to last, after my line). Frozen files changed by these merges: none under `packages/*/test/contract/**` or `docs/contracts/**`. Contract-test file changed: `/home/user/System_infra/packages/api-contract/test/contract.test.ts`.

## What I checked

- **3d15a697 (T08D):** one conflict, in `docs/KPI_LOG.md`. Both sides' rows were kept (TINB3's S083 K4 rows, then main's T08D-close K6 row).
- **f92a4eef (T11D):** `autobuild/FINDINGS.md`, `docs/DECISIONS.md` and `docs/KPI_LOG.md` kept both sides. `autobuild/kpi.json` took main's side (see the note above). No other file lost a line of either parent.
- **d6ebebf5 (T10B):** `autobuild/FINDINGS.md`, `docs/DECISIONS.md` and `docs/KPI_LOG.md` kept both sides. `docs/DECISIONS.md` lost no line of main, and the merge's record line was appended at the end.
- **`packages/config/src/features.ts` and the contract test's "feature keys" case.** Compared with main, the only difference is `inbox.ai.reply` appended last. Compared with TINB3, the only difference is `reports.pages` and `reports.export` inserted before it. So main's keys come first and `inbox.ai.reply` is last.
  - The test title now ends "…then the schedule keys schedule.core and schedule.calendly, then reports.pages and reports.export, then the AI reply key inbox.ai.reply, re-exported unchanged from @erp/config". It names every key of both sides.
  - Keys start off: no plan, seed, migration or template in `packages/*/src`, `packages/db/migrations`, `tools` or `templates` grants `inbox.ai.reply`, `reports.pages` or `reports.export`. The only lists are the features of procedures, jobs, blocks and notification kinds.
- **Findings:** the ids are F-01 to F-33 exactly as on main, with every entry byte-identical to main. F-36 (F-34 at these merges) is TINB3S10's only finding. The lock file differs from main only by the F-36 entry.
- **Working tree before my changes:** clean at d6ebebf5.

## Commands run

- `git show --remerge-diff --stat`, then the full output, for 3d15a697, f92a4eef and d6ebebf5: conflicts as listed above.
- A line-survival script over every file that either parent changed since the merge base, for each merge. The only lines not carried over were `autobuild/kpi.json` (f92a4eef, main's readings taken) and the old contract-test titles (replaced by the merged title).
- `git diff 51dc3a2d d6ebebf5` and `git diff f92a4eef d6ebebf5` of the contract test and `features.ts`: as described above.
- `pg_ctlcluster 16 main start`: already running.
- `node tools/checks/frozen.mjs --reviewed`: exit 0 ("52 frozen files match the manifest and are reviewed"), before and after my changes.
- `node tools/checks/findings.mjs --schema`: exit 1 before the fix (the T10B proof cell), exit 0 after it.
- `node tools/checks/findings.mjs --inventory`: exit 0.
- `node tools/checks/findings.mjs --report`: exit 0.
- `pnpm exec tsx tools/db/prune-test-tenants.mjs --all`: exit 0 (deleted 1752, failed 0).
- `pnpm test packages/api-contract packages/config packages/server/test/inbox packages/server/test/binding packages/db/test/tenant-tables.test.ts packages/server/test/billing-stage`: exit 0, 87 files, 1919 tests passed.
- `pnpm kpi:k1 --gate`: exit 0. K1: 0 leaks (1851 cases, 0 failed; tenant tables covered 78 of 78; tenant procedures covered 169 of 169; tenant jobs covered 41 of 41).
- `pnpm kpi:k2 --gate`: exit 0. K2: 100% (12945 of 12945 matrix cases).
- `pnpm test tools/checks/test/findings`: exit 0, 2 files, 46 tests.

## Changed

- `/home/user/System_infra/docs/THREAT_MODEL.md`: proof cell of the T10B row (one line).
- `/home/user/System_infra/docs/DECISIONS.md`: one line appended at the end.
- `/home/user/System_infra/autobuild/kpi.json`: written by the K1 and K2 gates.
