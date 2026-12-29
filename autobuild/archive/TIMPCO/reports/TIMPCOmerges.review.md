# TIMPCO: independent review of the three later merges of main

Reviewed on 24 December 2026 at `47be3cfd2` (branch `claude/final-build-timpco`) by a reviewer that did not see the work.
Scope: merges `550c1f743`, `3fae27d1d`, `686c666d2`, the own commits `f7390e6b8`, `9d4006b58`, `47be3cfd2`, and what
main's changes in `packages/records/src` do to `setRecordOwner`.

## Verdict

**Approved.** No "must". Six notes, none of which stops the merge.

`setRecordOwner` still hands over only a record the caller made and still owns, with the rights of `update`; main's stored
totals follow a hand-over; no line of main's was lost in the files compared; hashes and record lines agree.

## Findings

No must.

- **N1, note (for the first caller, TIMPCP).** `docs/design/part-40-settings.md:594-595` and the title of
  `packages/server/test/isolation/record-owner.test.ts:668` say that totals follow a hand-over within 60 seconds. That holds
  for the totals memory only. With `totals.rollups` on, a stored total may be 120 seconds old (permissions.md §5.2, "Age").
  Scenario: the giver of a role "own records" hands one of 4 over and asks for their count: 4, while the live answer is 3
  (seen in my scratch test), until the next pass, at most 120 seconds. This is main's contract, the answer carries `computedAt`,
  and `fresh: true` gives 3 at once. So it is no fault of the merge, but records.md §6.17 speaks only of the totals in `deps.totals`,
  and nothing in the track's documents names the 120 seconds. Suggestion: the caller asks with `fresh` after a hand-over,
  and the design says 120 seconds for such tenants.
- **N2, note.** `docs/DECISIONS.md:10420-10421`: the two CONTRACT lines of 24 December cite `TIMPCOmerge.review.md`, written on
  23 December, which cannot have seen those files. The lines say how they came to be (merge lines made change records), and I
  checked what they claim: the track's clauses are the same, word for word, at `03fa71fed`, `550c1f743` and HEAD, and the rest is
  main's text. This report can be named as the review of the merged files.
- **N3, note.** `docs/DECISIONS.md:10419` says that the readings of `autobuild/kpi.json` and `docs/acceptance/suites.json` "are
  measured again on the merged tree". Both files are main's unchanged at HEAD, and the track's last line in `docs/KPI_LOG.md` is of
  23 December. Either the readings are still to come or the sentence should go.
- **N4, note.** `autobuild/handoff/TIMPCO/HANDOVER.md` describes the state after `550c1f743` (what is not pushed, "250 passed");
  two merges came after it. Somebody who takes over from it would repeat the wrong merge.
- **N5, note (for TIMPCP).** The history row of a hand-over has the action `update` and carries the command id, so main's
  `versionOfCommand` (`packages/records/src/store/history.ts`) answers its version for that id like any save's. A hand-over sent
  with the command id of an open assistant proposal on the same record by the same person would make that proposal read as
  carried out (`packages/server/src/ai/proposals.ts:292`; the last step by reading). Not reachable today: nothing calls
  the function and the server makes the ids of proposals. A caller should make its own id.
- **N6, note.** No permanent test hands a record over while the split runs, or around the key `totals.rollups`. My scratch tests
  passed on both (below); main tests the copy and the key in general. One test like the first would keep it so.

## Point 3: what happens to a hand-over

How it reaches stored totals (code): `setRecordOwner` raises `version` and emits `record.updated` with `typeId` and `id`; `writeFeed`
(`packages/db/src/write-path.ts`) turns that into a `tenant.change_log` row in the same transaction. `syncBatch`
(`store/rollup/sync.ts`) reads those rows and `applyRecords` (`store/rollup/maintain.ts`) compares the record's version with its row in
`totals_rollup_members`, takes away what the member row says (the giver's key) and adds what the record says now, in one statement.
`owner.ts` neither reads nor writes the three tables. A role "own records" makes `ownerId` a dimension (`rollup/plan.ts`), so the owner is
really stored there. Until the pass, `rollupsOf` sees a waiting change: `fresh` is computed live, others may get a total up to 120 seconds old.

1. **While the split (0250) is half done: nothing is lost, and the hand-over behaves as before and after it.** Proven by a scratch test and by
   code. In state `copying` it writes the old table; the guard notes the id and the engine copies the row again because its version is higher,
   `owner_id` included (`RECORD_COLUMNS` in `packages/db/src/records-split.ts`). At the flip it waits for the exclusive lock and then writes the
   new table. Scratch test: 8 records and a live rollup on `ownerId`; hand-overs after the begin, after the copy (one with a command id, one after a
   pass of the upkeep during `copying`), inside the flip and after it. All six had the new owner, the same maker and version 2; the repeat of the
   command after the flip wrote nothing; totals 2 and 6, the rollup stayed `live` and sound. The copy keeps the version, so stored totals need no rebuild.
2. **While the key is off: the hand-over works as usual and every total is computed live.** By code: `context.ts` gives `rollups` only with the key,
   and `totals.sync` is skipped; by scratch test: `skipped`, live count right.
3. **After the key is switched on later:** it depends on whether the daily `totals.check` ran in between (it runs without the key too). All four by scratch test.
   - It ran (the normal case, within a day): the rollups were set `disabled` (`feature_off`) and their rows and members deleted. The plan makes
     new ones, **built from the records**. The hand-over is in them.
   - It did not run yet: the old rollup is **kept, not rebuilt**, and catches up from the change log, where the hand-over stands. Same rollup id, right
     totals, sound rows. If its last pass is less than 120 seconds old, it may still answer the old count in that time (N1); later it does not answer until
     it has caught up.
   - It did not run for more than 12 days (`TOTALS_REBUILD_AFTER_DAYS`; the log keeps 14): replaced (`horizon`) and built from the records.
     I moved `synced_at` back by 13 days for this.
   - Never on before: no rollup exists; built from the records.

`checkWrite` (scratch test and code): it decides on the stored row, so it follows a hand-over at once: the giver of a rule "change own" gets `ForbiddenError`, of
"read own" `NotFoundError`, the new owner passes. A save checked before the hand-over and sent after it is refused by `update` itself. `checkWrite` knows
only create and update, says so for the condition on the new row, and never asks the maker: it must not be used as the check of a hand-over
(it passed where the hand-over was `ForbiddenError`). `versionOfCommand`: N5; an update with the command id of a hand-over is refused (`ValidationError`).

Main's other changes: the `legalEntity` check and defaults act only on values that are sent, a hand-over sends none; `switchOffRollupsOf` is for
computed values written without a new version, a hand-over raises it; `rollups` and `explainTotals` reach only the public `totals`, so the store context that `owner.ts` builds is
still the one of `createRecordStore`.

## Point 4: the documents

- `records.md` against main's side of each merge: one line differs, §6.8, by exactly the track's sentence (compared by program); all else is
  added: the row in §6.12, §6.17, the row in §8. Main's two points on stored totals (`computedAt`, `advice`) stand whole before §6.8.
- "Only `setRecordOwner` changes `owner_id` afterwards" is still true: stored totals hold a copy of the owner, the split copies the whole row, and
  no other shipped file assigns the column (`callers.test.ts` and my own search).
- `permissions.md`: only the track's paragraph in §4.3 is added; §5.2 is main's.
- The hashes in `tools/contract-frozen.json` match both files at each of the three merges and at HEAD. DECISIONS has CONTRACT lines with clause and
  reason for §4.3, §6.8, §6.12, §6.17, §8 and `owner-callers.allow.json`; the last merge is recorded with its two parents.
- Lines of main's, compared by program for the conflicting files at each merge: none lost, but the six declarations in `write.ts` that got the
  word `export` (explained, TIMPCOS01), §6.8 and the two hashes. No file of main's is missing, but `autobuild/specs/TIMPCO/SPEC.md`, which moved to the archive.
  The track's own lines that are gone are its readings in `kpi.json` and `suites.json` and two merge lines; both explained in DECISIONS.

## Frozen files reviewed

What I judged is the track's clauses, that they fit main's text beside them, and that the merge lost or bent nothing. Main's own clauses in these files
(such as `legalEntity`, §5.6, stored totals) are main's work with their own record lines; I did not judge them on their merits.

| File | sha256 | At | Verdict |
|---|---|---|---|
| `docs/contracts/permissions.md` | 9d68bcc5ff36270ef373ef8aea24922f03d7ef47973bda5fd8f9cf7a3095e9cd | `550c1f743` | approved |
| `docs/contracts/records.md` | cc49cc15efc258d8bdfe882b857feafe16b91a2fd1e4d097457c632bbfeb67fa | `550c1f743` | approved |
| `docs/contracts/permissions.md` | a9fa08be7c155fb23f86035bf70168f5dca98bfecfa0493c4f10e99503b6cd9a | `3fae27d1d`, `686c666d2`, `47be3cfd2` | approved |
| `docs/contracts/records.md` | 12753be66a214e049cfdd49815e613bf8362a45172e681534e2e95240a4302c7 | `3fae27d1d`, `686c666d2`, `47be3cfd2` | approved |
| `packages/records/test/contract/owner-callers.allow.json` | 37517e5f3dc66819f61f5a7bb8ace1921282415f10551d2defa5c3eb0985b570 | `47be3cfd2`, unchanged since `03fa71fed` | approved: the list is empty |

The state at `550c1f743` was first compared by program only; I read it itself after the first version of this report, when the record lines were to cite
it. There, `permissions.md` is main's file (`8858454a1`) plus the track's one paragraph in §4.3. `records.md` is main's file plus the track's sentence in §6.8,
the row in §6.12, §6.17 and the row in §8. Against the track's side (`03fa71fed`) the merge changes exactly what main had changed, in both files. The clauses agree with
`owner.ts`, which is the same at `03fa71fed` and HEAD. I ran the tests at `47be3cfd2` only, not at `550c1f743`.

## Planted faults

One at a time, in a separate worktree, taken back after each. "Owner" is `packages/records/test/owner` with both `record-owner` files (272 tests),
"rollup" is `owner/stored-totals.test.ts` with `packages/records/test/rollup` (648 tests).

| Point | Fault | Red | Where |
|---|---|---|---|
| a | event topic `record.owner`: no change-log row | 12 of owner | `stored-totals.test.ts` (both storages), `write.test.ts` |
| a | event without `typeId` | 6 of owner | the same two files |
| a | version not raised | 104 of owner | `stored-totals.test.ts`, `write.test.ts`, `rights.test.ts` and others |
| a | upkeep skips a record whose values did not change | 51 of rollup | `stored-totals.test.ts`, `maintain`, `oracle`, `store-rollups`, `sync` |
| a | `fresh` ignored | 2 of rollup | `store-answer.test.ts` (not the owner test) |
| b | added to the new owner, not taken from the giver | 64 of rollup | `stored-totals.test.ts`, `maintain`, `sync`, `isolation` and others |
| b | the member row keeps the giver's key | 13 of rollup | `maintain`, `sync`, `oracle` (not the owner test) |
| c | maker not asked | 21 of owner | `rights.test.ts`, case 71 |
| c | owner not asked | 29 of owner | `rights`, `write`, `review`, cases 71 and 72 |
| c | an actor without a user passes | 5 of owner | `record-owner.test.ts` (system, staff, workflow as a role), `rights` |
| c | right of `delete` instead of `update` | 41 of owner | `rights`, `review`, `tags-actions`, cases 72 to 74 |
| c | `update` rule not asked on the new row | 19 of owner | `rights`, `review`, `tags-actions`, case 41 |
| c | policy not made effective (hidden fields) | 7 of owner | `write`, case 73 |
| d | the first workspace's connection answers for all | 89 of owner | case 40 and most owner files |
| d | a record not found is looked for in the other workspaces | 1 of owner | case 40 |
| d | row security of the record tables off, in a scratch database | 1 of 20 | case 40 |
| d | the kept totals of another key are forgotten | 3 of owner | `write`, case 74 |

My first form of "looked for in the other workspaces" turned nothing red: it knew only workspaces that had handed something over before, so it
leaked nothing. The form in the table knows every workspace a store was made for, and case 40 caught it. No fault of (a) to (d) stayed unseen.

## What I ran

Test database `erp_test`, one thing at a time, all in the worktree at HEAD.

| Command | Exit | Result |
|---|---|---|
| `vitest run packages/records/test/owner packages/records/test/contract packages/permissions/test/contract` | 0 | 20 files, 2,062 passed |
| `vitest run` of the two `record-owner` files, `part-32`, `record-storage`, `record-type-moves` (isolation), `packages/records/test/rollup`, `check-write`, `history`, `matrix/part-40-settings` | 0 | 26 files, 2,053 passed |
| `vitest run` of the owner folder and both `record-owner` files, `RECORDS_TEST_LAYOUT=legacy` | green | 9 files, 272 passed (exit code not kept) |
| `vitest run` of `totals-sync`, `totals-check`, `totals-plan`, `packages/server/test/totals`, `computed-write-copying`, `records-split-store`, `cross-cutting` | green | 8 files, 127 passed (exit code not kept) |
| `pnpm check` | 0 | 40 checks and their selftest |
| `node tools/checks/frozen.mjs --reviewed` | 0 | 54 files match and are reviewed |
| `node tools/checks/e2e-gate.mjs --reviewed` | 0 | ok |
| `tsc --noEmit` in `packages/records`; `biome check` of its `src` and `test/owner` | 0; no error | clean |
| scratch tests: split (1), key (4), `checkWrite` and `versionOfCommand` (1) | green | 6 passed |

None of the tests known to be slow or red by chance failed in these runs. The worktree, the scratch tests and the scratch database are removed.

## What I read

`CLAUDE.md`; the merges against both parents (`--cc`, `--remerge-diff`, and a comparison by program); the difference from main 4b92b1610 to HEAD; `owner.ts`,
`write.ts`, `rights.ts`, `after-write.ts`, all of `store/rollup`, `match.ts`, `plan.ts`, `types.ts`; what changed in `computed.ts`, `history.ts`, `get.ts`, `index.ts`,
`contract.ts`, `actions.ts`, `condition.ts`, `command-log.ts`; migration 3200; `records-split.ts`, `write-path.ts` (in part); the jobs `totals.sync`, `totals.check`, `totals.plan`;
`context.ts`, `ai/proposals.ts` and `ai/actions.ts` (in part); records.md §6.7, §6.8, §6.12, §6.17, §8; permissions.md §4.3, §5.2; the track's part of DECISIONS,
ARCHITECTURE and HOWTO; the owner tests in part.

## Not checked

- No full `pnpm verify`, no `kpi:k1`, no browser suite, no speed measurement.
- The three-database settings (`test:split`), the slow rollup oracle, and `kpi:ks2`.
- Main's own work beyond what a hand-over touches: `entity-values.ts`, `numbering.ts`, `pattern.ts`, bundles 6 and 8 and part 50 were not reviewed.
- Hand-overs racing with a pass of the upkeep at the same moment, beyond main's own tests of writers beside the upkeep; a restore of a workspace after a hand-over.
- The review of the function itself at `03fa71fed` was taken as given.

## The fifth and sixth merge

Reviewed on 24 December 2026 at `c96ea7818` by the same reviewer, that again did not see the work. Scope: the merges `999ad4f5e` (main 1a4435b2d) and
`c96ea7818` (main 09b89123d), and the own commits `0d0a9a308`, `61e98adab`, `acd363a2f`. The sections above stay as they were written at `47be3cfd2`.

### Verdict of this section

**Approved.** No "must". Three notes, M1 to M3; none stops the merge.

- **M1, note.** `autobuild/handoff/TIMPCO/HANDOVER.md` names as "Local only, not pushed" the merges up to `686c666d2`; `999ad4f5e` and `c96ea7818` are missing
  (the branch on the remote is still `03fa71fed`), and its K1 result is the one before TIMPCO-F7. The recipe in it ("merge the newest main once") stays right.
- **M2, note.** `docs/DECISIONS.md:10748` says the readings of `autobuild/kpi.json` and `docs/acceptance/suites.json` are measured again on the merged tree. For K2, K3
  and K6 in `kpi.json` that is now so (`acd363a2f`, before these two merges). `suites.json` is main's, unchanged. The K2 reading has no line in `docs/KPI_LOG.md`;
  K3, K6 and KS2 have one, and the values of K3 and K6 agree in both files. N3 is thereby answered for the most part.
- **M3, note.** The new readings meet their targets with little room: grouped total 912.9 ms of 1,000, navigation 139.4 ms of 150 (main's own readings: 430 and
  102.9 ms). TIMPCO-F7 says this container's speed changes, and nothing calls the function, so I do not count it against the track; but I did not measure
  the cause, and `kpi.json` now carries the slower values into main.

### 1. The two merges

Compared by program, line by line and in order, against both parents.

| Merge | File | Lines of main lost | Lines of the track lost |
|---|---|---|---|
| `999ad4f5e` | `FINDINGS.md`, `DECISIONS.md`, `KPI_LOG.md` | 0 | 0 |
| `c96ea7818` | `DECISIONS.md`, `KPI_LOG.md` | 0 | 0 |
| `c96ea7818` | `FINDINGS.md` (no conflict) | 0 | 1: TIMPCO-F4, reworded by hand |

No conflict mark is left, and only these files were touched by hand. The new text of TIMPCO-F4 is better than the old one: line 166 of `kpi.test.ts` does count
`again` outcomes, not time, and T09E-F2 describes that failure; the timing failure is kept apart. What was missing there is an `again` outcome, though, not shown to be an
answer. The rest of the tree is main's plus the track's own files; the code the track changes is still `store/owner.ts`, `store/write.ts` and `src/index.ts` of
`packages/records`. No frozen file changed since `47be3cfd2`: the last three hashes in "Frozen files reviewed" hold at `999ad4f5e` and `c96ea7818` too.

### 2. What main brought since 4b92b1610

- Nothing in it names `setRecordOwner`, and nothing changed in `packages/permissions`, `packages/db`, `docs/contracts`, `tools/checks` or the frozen manifest.
- `packages/records/src`: only `formula/modes.ts` (derives the mode of computed fields from the schema; no database) and two exports in `model/index.ts`.
- `packages/builder/src/formulas/names.ts` has the words `owner` and `created_by` as names a formula may use; it reads and writes no record.
- `packages/intake`, `packages/server/src/intake/ai-map*.ts`, `tools/seed`, `templates/crm/intake`: `ownerId` is a target in an import plan (`system: 'ownerId'`), a kind of target that
  `packages/intake/src/plan.ts` had before. The new code makes and scores plans; it opens no database and writes no record. Whoever builds the step that
  carries a plan out has to give the owner with the new record; an import that changes the owner of an existing record would need this function and its list.
- New writes in `tools/seed` go to the platform tables of plans, not to records.
- The files that name `owner_id` are the same as at `47be3cfd2`, so `callers.test.ts` is still true: its list, "only `store/owner.ts` assigns it" and the empty list of callers. It passes.

### 3. What the documents say about this review

- `docs/DECISIONS.md:10756`: right (what was approved, no must, six notes, 17 faults each turned a test red). "Faults" above also tells of a first form that was
  without effect. The two CONTRACT lines now cite this report, and it names both files with those hashes.
- `docs/DECISIONS.md`, the line for the first caller: the four points are what N1, N5, the paragraph on `checkWrite` and N6 say; I checked `checkWrite` in the code again.
- FINDINGS TIMPCO-F3 to F7 do not speak of this review and do not blame the track. F3: the test does expect planned workers "whatever the statistics say". F7 corrects F5 and F6
  openly. I did not measure their times again. `HANDOVER.md`: "approved, no must" is right; otherwise M1.

### 4. Planted fault and runs

In a separate worktree at `c96ea7818`, removed afterwards.

| Command | Exit | Result |
|---|---|---|
| `vitest run packages/records/test/owner packages/records/test/formula packages/records/test/contract packages/server/test/isolation/record-owner` (both files) | 0 | 26 files, 1,504 passed |
| `node tools/checks/frozen.mjs --reviewed` | 0 | 54 files match and are reviewed |
| `tsc --noEmit` in `packages/records` | 0 | clean |
| `vitest run packages/permissions/test/matrix/part-40-settings` | green | 1,297 passed (exit code not kept) |
| fault: the maker is not asked in `owner.ts` (`maker !== user` taken out); owner folder and both `record-owner` files | 1 | 21 of 272 red: 20 in the owner folder, and case 71 |
| the same after the fault was taken back | 0 | 272 passed |

### Not checked in this section

Full `pnpm verify`, `kpi:k1`, `kpi:k2`, `pnpm check`, browser suites and speed; the legacy layout again; the merits of main's own work (formula editor, TIMPA, TIMPP, planning files).
