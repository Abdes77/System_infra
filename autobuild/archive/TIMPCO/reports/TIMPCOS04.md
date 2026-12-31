STATUS: DONE
Built again after the plan was corrected: the earlier attempts stopped at gate points that came from merges of origin/main during the step (the hash of the protected paths, the section of `docs/DECISIONS.md`, the base of check 8). The work is the same patch, applied on e05ff5a3d (main aa4710f4, T13E, merged); every check and the full verify ran again on that tree.

# TIMPCOS04: contracts and callers

Changed frozen files: `docs/contracts/records.md` and `docs/contracts/permissions.md`. Also changed: `tools/contract-frozen.json` (by `pnpm contract:record`). New: `packages/records/test/owner/callers.test.ts`. The four `- TIMPCOS04:` lines and the two record lines of this step in `docs/DECISIONS.md` are in HEAD already (kept by the orchestrator). `autobuild/state.json` is changed by the orchestrator, not by this step.

## Fixed lines

Clause number: §6.17. After a new `git fetch origin` on 22 December 2026 no remote branch holds §6.17 in `docs/contracts/records.md`; `origin/claude/final-build-t12d` holds §6.16.
Clause against code: none
Scan proven: `packages/server/src/zz-scan-proof.ts` (a renamed import of `setRecordOwner` from `@erp/records`) made "only the listed callers use it, and each of them does" fail with `unlisted: ["packages/server/src/zz-scan-proof.ts"]`, 1 failed and 49 passed; the file was removed and the test passes again, 50 of 50. Done again on the merged tree.
Verify: exit 0
1,420.3 s, on e05ff5a3d with the work of this step, 22 December 2026. Test Files 1448 passed, 26 skipped (1474); Tests 53542 passed, 48 skipped (53590), 0 failed. Copy: `.tmp/timpco-verify-TIMPCOS04.json`.

## Done when

- "the four clauses stand in the two documents, with one number everywhere": records.md §6.8 (one sentence after "the time of the transaction."), §6.12 (last row of the table), §6.17 (new, after §6.15); permissions.md §4.3 (last paragraph). All four say §6.17; `grep '§6.16' docs/contracts/*.md` finds nothing. How each point was checked is below.
- "`docs/DECISIONS.md` has the line for TIMPCP": the line that starts `- TIMPCOS04, for TIMPCP:`, in the section "Final build, track TIMPCO" (event `record.updated`, a workflow on `updated` with neither `fields` nor `when`, its case 52).
- "`node tools/checks/frozen.mjs` exits 0": `frozen ok: 53 frozen files match the manifest`. Both record lines name `autobuild/reports/TIMPCOS05.review.md`. `--reviewed` fails only because that report does not exist yet, as the brief says.
- "no file under `packages/*/test/contract/` changed": `git diff --name-only HEAD -- 'packages/*/test/contract' 'packages/*/src'` prints nothing.
- "`callers.test.ts` passes with an empty list": 50 of 50, alone and in the full verify. `const CALLERS: readonly string[] = [];` is one line. The scan is proven above.
- "typecheck, lint, check exit 0": `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`, each exit 0. The package configs leave test files out, so `callers.test.ts` was also checked with `tsc` and a temporary config when it was written: exit 0; the file has not changed since.
- "one full `pnpm verify` exits 0, the copy exists": above.
- The 16 checks of TIMPCOS04 in `autobuild/plan.json`, all run after the full verify: 16 exit 0, the corrected check 8 included.
- What T13E changed: `git diff --name-only e3d1551ff HEAD` over `docs/contracts`, `packages/records`, `packages/permissions`, `packages/db`, `packages/server/src/portal`, `packages/*/test/contract` and the frozen guard lists only `packages/db/test/storage-state.test.ts`. So the hashes of the record lines still hold, and the line of records.md is still the last one for that file. The scan of the new sources finds no use of `setRecordOwner`, no new file that names `owner_id` and no new user of `locked`.

## The clause, point by point

Read against `packages/records/src/store/owner.ts` and what it calls; the test names are of `packages/records/test/owner/write.test.ts` unless another file is named.

- Order of refusals: `typeOf`, then `locked().authorize` (not found, the `update` rule), the maker-and-owner guard, `validate` (with `commandId` in `withCommand`), the version, `computeStored`, `checkRules`, `holdsOn` in `afterSave`. With `commandId` the claim comes before the record is looked for, after `typeOf`.
- `ConflictError` without `fields`: "refuses every version but the stored one with a conflict that names no fields".
- First answer to a giver who lost `read`, `NotFoundError` on the repeat: "does not find the record on a repeat once the giver may no longer read it".
- A repeat with another `ownerId`: "answers a repeat with the first new owner, whatever owner and version it carries". The clause adds the one exception the code allows: a giver who first named themself can have handed the record on since (read from the code, no test of its own).
- `via`: case 74 of `packages/server/test/isolation/record-owner.test.ts`, "a third person's record linked to it opens for the new owner and closes for the giver".
- Portal user's id: read only. The guard compares `actor.userId` and knows no kind of actor; `packages/server/src/portal/rpc.ts` sets the portal user's id there (its context has no store today).
- `effectivePolicy`: "shows in a conflict no hidden field and no computed field that reads one". History action and audit entry: "writes the owner, one history row, one audit row and one event, exactly". Totals: "forgets the tenant's kept totals once it is written, not when it is refused".

## What `callers.test.ts` pins

- Uses of `setRecordOwner`: any file that names it or holds a quoted path to `store/owner`. The export line of `packages/records/src/index.ts` is pinned too, because an export under another name would pass the scan.
- Writers of an owner: only `store/owner.ts` assigns. The files that name `owner_id` are the 11 of the brief; none was added.
- `locked` of `store/write.ts`: only `store/owner.ts`. Taking the whole module counts as taking `locked`.
- Limits: a name put together at run time passes a text scan (stated in the file). `packages/db/src/records-split.ts` copies `owner_id` through a list of columns, so it is held by the pinned list of names, not by the scan for assignments. The real-file proof was done for the first scan; the other two are proven on small texts.

Deviations:

- The record line of records.md stands at the end of the T14E section of `docs/DECISIONS.md`, not in the TIMPCO section with the other five lines: `frozen.mjs` takes the last record line of a file in the whole document, and T14E's line for records.md comes after the TIMPCO section. At the next merge of main it must again be the last one for that file.
- `pnpm contract:record` printed a `merge of:` line for records.md, because HEAD was then the merge of main 9568fb04. That form asks for no clause and no review and would be untrue here, so the line is a normal change record with clause, reason and review (a DECISIONS line says so).
- The scan reads more than the brief names: every folder of `packages/*` except tests, fixtures and build output, so the migrations and online steps too; and folders named `test` inside `packages/*/src`, because `packages/server/src/inbox/channels/test` ships.
- For `.set(…)` only the first argument counts: `packages/runtime/src/offline/overlay.ts` keeps rows in a map with `.set(id, { … ownerId … })`, which writes no table.
- permissions.md §4.3: the sentences are a paragraph of their own at the end of the clause, so a merge touches no existing line.

Notes:

- Trial merges with `git merge-file` before main aa4710f4 was merged, which changed neither document: T12D conflicts with this step only after §6.15 (its §6.16 and our §6.17: keep both, in number order). TINB2 conflicts in §1.8, which it does with `origin/main` alone too. TS10A, T13D and T14F merge clean.

Existing code used (rule 14): nothing was searched for; the step is platform text and a test. The file walk follows `packages/permissions/test/contract/system-importers.test.ts`.

Skipped: none.
