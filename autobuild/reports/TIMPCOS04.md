STATUS: BLOCKED
The work is complete and 15 of the 16 checks exit 0; the check "product code changed in the contract step" compares with 7353f3d1d, the commit before the merge of main e3d1551ff, and is impossible as written.
Attempt 1: the gate refused it with "changed files it must not touch", because origin/main was merged (e3d1551ff) after the step was issued and the gate compared the protected paths with the tree before that merge; the work was kept unchanged.
Attempt 2: the gate found no `- TIMPCOS04` line for TIMPCP in the section "Final build, track TIMPCO" of `docs/DECISIONS.md`: after that merge the section is no longer the last one, and this step's lines stood at the end of the file.
Attempt 3: five of the six lines were moved, unchanged, to the end of the TIMPCO section; the record line of `docs/contracts/records.md` stays at the end of the file (see Deviations). Nothing else changed.

# TIMPCOS04: contracts and callers

Changed frozen files: `docs/contracts/records.md` and `docs/contracts/permissions.md`. Also changed: `tools/contract-frozen.json` (by `pnpm contract:record`), `docs/DECISIONS.md` (six new lines). New: `packages/records/test/owner/callers.test.ts`. `autobuild/state.json` is changed too, by the orchestrator, not by this step.

## Fixed lines

Clause number: §6.17. After `git fetch origin` on 22 December 2026, in attempts 1 and 2, no remote branch held §6.17 in `docs/contracts/records.md`; `origin/claude/final-build-t12d` holds §6.16.
Clause against code: none
Scan proven: `packages/server/src/zz-scan-proof.ts` (a renamed import of `setRecordOwner` from `@erp/records`) made "only the listed callers use it, and each of them does" fail with `unlisted: ["packages/server/src/zz-scan-proof.ts"]`, 1 failed and 49 passed; the file was removed and the test passes again, 50 of 50 (run in attempt 1).
Verify: exit 0
1,445.5 s, ended 08:59 UTC on 22 December 2026, in attempt 1. Test Files 1438 passed, 26 skipped (1464); Tests 53413 passed, 48 skipped (53461), 0 failed. Copy: `.tmp/timpco-verify-TIMPCOS04.json`. The run still counts: it ran on e3d1551ff with these same sources, and no file that `git ls-files -co --exclude-standard` lists under packages, apps, tools, templates and docs/contracts (the gate's own list) is newer than the copy. Only `docs/DECISIONS.md` changed since; the check that reads it ran again.

## Done when

- "the four clauses stand in the two documents, with one number everywhere": records.md §6.8 (one sentence after "the time of the transaction."), §6.12 (last row of the table), §6.17 (new, after §6.15); permissions.md §4.3 (last paragraph). All four say §6.17; `grep '§6.16' docs/contracts/*.md` finds nothing. How each point was checked is below.
- "`docs/DECISIONS.md` has the line for TIMPCP": the line that starts `- TIMPCOS04, for TIMPCP:`, now in the section "Final build, track TIMPCO" (event `record.updated`, a workflow on `updated` with neither `fields` nor `when`, its case 52).
- "`node tools/checks/frozen.mjs` exits 0": `frozen ok: 53 frozen files match the manifest`. Both record lines name `autobuild/reports/TIMPCOS05.review.md`. `--reviewed` fails only because that report does not exist yet, as the brief says.
- "no file under `packages/*/test/contract/` changed": `git diff --name-only HEAD -- 'packages/*/test/contract' 'packages/*/src'` prints nothing.
- "`callers.test.ts` passes with an empty list": 50 of 50, run again in attempt 3. `const CALLERS: readonly string[] = [];` is one line. The scan is proven above.
- "typecheck, lint, check exit 0": `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`, each exit 0, run again in attempt 3. The package configs leave test files out, so `callers.test.ts` was also checked with `tsc` and a temporary config in attempt 1: exit 0.
- "one full `pnpm verify` exits 0, the copy exists": above.
- The 16 checks of TIMPCOS04 in `autobuild/plan.json`, all run in attempt 3: 15 exit 0, check 8 exits 1.
- Check 8 ("product code changed in the contract step") fails because of the merge, not of this step, and this step cannot repair it. It compares `packages/*/src` with the last TIMPCOS03 commit (7353f3d1d), and origin/main was merged after that commit (e3d1551ff). It lists 63 files, exactly those of `git diff --name-only 7353f3d1d e3d1551ff -- 'packages/*/src/*'`; against HEAD nothing under `packages/*/src` is changed or new. Compared with HEAD, or with e3d1551ff, the check passes. The plan belongs to the orchestrator, so it was not edited.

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

- Attempt 3 was asked to move all six lines of `docs/DECISIONS.md` into the TIMPCO section. With all six moved, `node tools/checks/frozen.mjs` failed: "docs/contracts/records.md: the last record line has sha256 1fdb7aee…, the manifest has e501c34d…". The guard takes the last record line of a file in the whole document, and T14E's line for records.md stands in a later section. So this one line stays at the end of the document, where `docs/HOWTO.md` puts it; the four `- TIMPCOS04` lines and the record line of permissions.md were moved.
- `pnpm contract:record` printed a `merge of:` line for records.md, because HEAD is the merge of main 9568fb04. That form asks for no clause and no review and would be untrue here, so the line is a normal change record with clause, reason and review (a DECISIONS line says so).
- The scan reads more than the brief names: every folder of `packages/*` except tests, fixtures and build output, so the migrations and online steps too; and folders named `test` inside `packages/*/src`, because `packages/server/src/inbox/channels/test` ships.
- For `.set(…)` only the first argument counts: `packages/runtime/src/offline/overlay.ts` keeps rows in a map with `.set(id, { … ownerId … })`, which writes no table.
- permissions.md §4.3: the sentences are a paragraph of their own at the end of the clause, so a merge touches no existing line.

Notes:

- In attempt 1 a first full verify was stopped by me after a few seconds to correct one sentence of §6.17 (when the command id is claimed); the hash and record line were renewed and the run above started on the final files.
- Trial merges with `git merge-file` in attempt 1: T12D conflicts with this step only after §6.15 (its §6.16 and our §6.17: keep both, in number order). TINB2 conflicts in §1.8, which it does with `origin/main` alone too. TS10A, T13D and T14F merge clean.
- `origin/main` has moved on to aa4710f44 (T13E) or later since the merge in this branch; this step did not merge it. At the next merge of main the last record line of each contract file must again be the one with the manifest's hash.

Existing code used (rule 14): nothing was searched for; the step is platform text and a test. The file walk follows `packages/permissions/test/contract/system-importers.test.ts`.

Skipped: none.
