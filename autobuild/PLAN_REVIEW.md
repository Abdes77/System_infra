# Review of the plan of track TS9C

One round, 22 December 2026. The plan of 12 steps was written by one planning agent (Opus, high) and attacked by three critics that did not
write it. Each finding was checked against the code, the branches of TS9A and TS9B or the behaviour of `ab.mjs` before the plan was changed.
Fable was not used; what it still owes this track stands in `autobuild/FABLE_OWED.md`.

| Critic | Model, effort | Findings | Must |
| --- | --- | --- | --- |
| Completeness, architecture, isolation, permissions | Opus, high | 10 | 3 |
| Step design, briefs, gate checks and the run around the merge | Opus, high | 9 | 5 |
| Model, effort and cost | Opus, high | 11 | 4 |

## Completeness, architecture, isolation, permissions

1. **A required "stored" case can never be stored** (MUST). Done: Q32.51 corrected in SPEC.md; TS9CS04 names the two cases as live (`thenby-live:`: two date fields; a range on a number) and gives exactly 1,000 pairs data of their own.
2. **60 stored screen answers do not exist** (MUST). Done: TS9CS07 asserts all 45 totals answers of the oracle as stored, exceptions named, and the row "Figures as of" in exactly the matching spreadsheets. Extra queries outside the oracle were optional and are not added.
3. **Exports on the copy break the 120 seconds of two contracts** (MUST). Done: TS9CS05 adds one sentence to permissions.md §5.2 and records.md §6.7 with record lines, both files left its `protect`, the gate looks for the sentence; SPEC.md corrected; TS9CS02 item 4 brings the present wording.
4. **The check for unknown query members does not exist** (SHOULD). Done: TS9CS04 writes it, test `unknown-member-live:`.
5. **"Data as of" can push a sheet out of the workbook** (SHOULD). Done: TS9CS05 states the result at the limit (last row of the first sheet, nothing left out); test `data-as-of:`.
6. **A read that fell back counts as a read of the copy** (SHOULD). Done: common file 2.3 and TS9CS05 count the run that gave the result; test `copy-rerun:`; the CSV export stays as it is.
7. **Nothing runs on a real standby** (SHOULD). Done with one case (`replica-two-keys:` in TS9CS05, `pnpm test:replica` there and in TS9CS11). The export itself is not repeated on the standby: its reads are the store's.
8. **Two keys with `moneyCounts` are not tested** (SHOULD). Done: `thenby-money:` and `convert-two-keys:` through the API (TS9CS04).
9. **The stated permission risk is false** (SHOULD). Done: `createRecordStore` applies `effectivePolicy` itself; TS9CS02 item 2, TS9CS05, TS9CS09 and the common file (2.9) now aim at `MemberAccess.policy`.
10. **Further tenant databases are missing from the staff text** (SHOULD). Done: common file 2.8, TS9CS12 (both `_<ID>` variables and the cause of a wrong `error`).

## Step design, briefs, gate checks and the run around the merge

1. **The pause is never pushed** (MUST). Done: note 2 of plan.json (pause at once, commit, push, check the pushed state).
2. **The sequence stands where nothing prints it** (MUST). Done: the reports of TS9CS01 and TS9CS02 must hold fixed text under `Plan changes needed:`; both gates look for it.
3. **No safe moment to merge main later** (MUST). Done: note 5, never while a step is current; the next merge is at closing.
4. **TS9CS09 has no review** (MUST). Done: Opus, high, with a section "For the reviewer"; the gate wants the line `Verify: exit 0` in the review report when the reviewer changes code.
5. **TS9CS02 contradicts its gate about a red main** (MUST). Done: the running session repairs and verifies before `resume`; the gate keeps the archive folders, the step's own output (nothing changed outside its report folder) and the validation of the copies.
6. **No full verify on the merged tree** (SHOULD). Done: note 3.
7. **The merge will conflict** (SHOULD). Done: note 3 names the rules and `frozen.mjs`.
8. **Stored totals never read on a standby** (SHOULD). Done, as architecture 7; the list of files in `tools/db/replica.mjs` is owned by TS9CS05.
9. **The gate of TS9CS12 cannot see report rows this track made wrong** (SHOULD). Done in part: the gate fails on every line of `report.mjs` that is new. **Rejected:** changing existing rows; `report.mjs` reads the first row of an id, so a new row above it corrects the table with added lines only, as earlier tracks did. **Changed:** the comparison is with the tree of TS9CS02, not with the step's own base, which already holds the records of TS9CS10 and TS9CS11 and would hide the mismatches.

## Model, effort and cost

1. **The gate of TS9CS02 can block the track** (MUST). Done, as step design 5.
2. **TS9CS09 may repair unreviewed** (MUST). Done, as step design 4.
3. **The Fable question is open** (MUST). Done: the rows stand in `autobuild/FABLE_OWED.md`; note 6 has the rule for closing.
4. **K3 "not worse" has no sound baseline** (MUST). Done: TS9CS08 runs `k3-compare.mjs` against the merged tree of TS9CS02, TS9CS10 again when the measured code changed; both gates check the base commit and the step. K5 and K6 say that main's number is from another machine.
5. **The new isolation file never meets the old layout** (SHOULD). Done: in the gate of TS9CS07.
6. **K1, K2, legacy and selftest run twice in TS9CS11** (SHOULD). Done: the gate takes a pass only when it is newer than the last change of code; one that ended on its limit needs a finding and is run to its end; anything else fails.
7. **Four of five test files run twice in the gate of TS9CS07** (SHOULD). Done: they run inside `kpi:k1` and `kpi:k2`.
8. **Long suites run four times per reviewed step** (SHOULD). Done: common file, "Reviewers". The gate is unchanged.
9. **The answer time is measured twice** (SHOULD). Done: TS9CS10 keeps the reading of TS9CS08 only when `git diff` over the measured code is empty; the gate makes the same comparison. The list of paths also has the migrations and the lock file.
10. **Tuning is not proven, an untuned run is tested for nothing** (SHOULD). Done: the gate of TS9CS08 runs `pnpm test:rollups` when anything in `packages/records/src` changed since the step before.
11. **One proof is written twice** (SHOULD). Done: `stored-export:` of TS9CS05 goes through the API request, the job and the downloaded file and covers Q32.56; `export-stored.test.ts` is gone.

## Left as it is

- `ab.mjs validate` warns that the last step is not of kind `accept`: acceptance comes first because the documents report its readings.
- What the briefs say about TS9B comes from its plan; TS9CS02 compares it with the merged code.

## Replan of 23 December 2026: TS9A merged, TS9B not

TS9A's head `0873399ae` is in this branch; TS9B has 8 of its 19 steps in code. Written by the planning agent, not attacked by critics again; `replan`, the stop after the
moved step and the order of `next` were tried with the real `ab.mjs` in a scratch copy.

- **TS9CS05 is split.** TS9CS05a (before the merge): the export's store on the reporting handle, "Data as of", the fall-backs, the isolation cases 1 and 3, one case on the real standby. It is complete and useful without TS9B, and touches no file TS9B's branch or briefs name; the gate protects those. TS9CS05b (after it): `rollups`, `computedAt` against `tx.asOf`, the two contract sentences, "Figures as of" in a file, two keys on the standby.
- **Corrected against TS9A's code:** `storeDeps` holds the effective policy, so the policy question is answered and only tested. New in TS9CS05a: a copy that says "still being prepared" (`FieldNotReadyError`, `FILTER_INDEX_FILLING`) must not leave a block empty, as the CSV export already does; TS9A's replica file promotes the standby in its last case, so `pnpm test:replica` runs its files one after the other, that one last.
- **TS9CS06 stays behind the merge.** It needs TS9A only, but it edits the files TS9BS11 edits: the staff contract, the handlers' index, the audit list and four test lists.
- **TS9CS02** compares the later briefs with TS9B only, and also whether TS9A's `readsCopy` and TS9B's stored totals fit together after the merge.
- **TS9CS04 changes a contract.** TS9B's records.md §6.7 now says "A query with `thenBy` is always computed on the records."; the step changes that sentence with its record line, and the gate looks for it.
- The isolation cases `TS9C case 1` and `case 3` moved from TS9CS07 to TS9CS05a; case 2 now also covers both export jobs beside B's stored rows. No check, review or model was lowered.
- Ids in the sections above are the old ones: TS9CS05 there means TS9CS05a and TS9CS05b.
