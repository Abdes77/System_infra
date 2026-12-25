# Review: export-delete.test.ts taken early from the keeper's branch (T12H)

File: `packages/server-admin/test/export-delete/export-delete.test.ts`. Read by comparison only; no test was run.

| rev | commit | blob of the file |
|---|---|---|
| origin/main | fccd63fb63f93ec871f86f1bf6579edced6a0bf7 | 853030413e9176004949ff28b0ab1d09fb1a2bce |
| merge base | b069e2035d6d9f1ce5a3ecde15fcf144e3bffd26 | 853030413e9176004949ff28b0ab1d09fb1a2bce |
| origin/claude/keeper-repairs-2-c | b1730e9394df9573d5ef93ce381dd737969b7fbd | 7f27de35404f4e527578077194af117356cec773 |

Both tips were checked against the remote (`git ls-remote`). Main's file equals the merge base, so main
has nothing in this file that the new version loses. The file is unchanged on the branch since 77dcf59d1.

## The change
The case "archives the record table of the tenant's layout only: records_v2 for a split tenant" is cut in two.
Its second half (legacy tenant B) is now the next `it`. The helper `idsOf` moves, unchanged, from the case to
the `describe`. One comment is reworded, one added. Ignoring indentation, no other line was removed.

## 1. Assertions, cases, inputs: nothing lost
- 153 `expect(` before and after; the lines holding them are identical and in the same order. Cases 18 -> 19.
- Split half keeps 6: live > 0, stale > 0, the manifest count, the ids of records_v2, no stale id in the
  archive, and the checks inside `archiveOf(c, 'split')`.
- Legacy half keeps 4: no records_v2 entry, ids of `records` equal, notLive > 0, no notLive id in the archive;
  plus the checks inside `downloaded(b)`. `notLive > 0` and `stale > 0` keep the id loops from running empty.
- No set-up moved into a hook. `beforeAll`/`afterAll` are the same. No skip, only, retry or concurrent.
- State: `c` stays a local of the split case and the legacy half never read it. The legacy case uses only `b`
  and `owner`, both from `beforeAll`, so each case also stands alone with `-t`. Nothing is handed from one to
  the other. In file order the actions on the database are the same as before, so later cases see the same state.
- Gain: a failure in the split half no longer hides the legacy half.
- The old case name is kept, so `tools/test/count.mjs --compare` sees one added case and no missing one.

## 2. Timeouts and limits: none changed in the file
The lines with a limit are identical (20_000 twice, 120_000, the poll of 20_000/20). No limit was added to the
two cases; each has the default 5 s. In effect the pair now has 5 s each instead of 5 s together.
The split case still makes a tenant and a whole export. docs in main (autobuild/FINDINGS.md:416) measured the
old case at 4.9 to 6.4 s; the "about 2 s" in the new comment was not measured here.

## 3. Other files of the branch needed: none
Imports are the same as in main's version. The directly imported test helpers, the stripe mock and the product
files export.ts and procedures/delete.ts have equal blobs. `packages/server/src/testing.ts` and
`lifecycle/delete.ts` differ only because main is ahead; the branch did not change them. The one product file
the branch changes is `packages/builder/src/forms/SettingsForm.tsx`, unrelated.

## 4. Planted faults the old file catches and the new one misses
- Functional, whole file run in its order: none. `unusedRecordTable` (export.ts:106) broken for legacy is
  caught by the new case (and by the case of A); broken for split, by the split case. A layout remembered
  from the split export and used for the next legacy one is still caught, as the exports run in the same order
  and process.
- Only when the legacy case runs alone (`-t`) or shuffled: that remembered-layout fault is missed.
  `-t` with the old full title now runs the split half only; the shared prefix of the title runs both.
- Slowness only: an export slow enough to put two exports over 5 s, but not one, turned the old case red and
  leaves the new ones green. That is the purpose of the change; the 5 s limit was not an export-speed check.

VERDICT: pass
Reasons: every assertion and input is kept in the same order, no limit is edited, nothing passes emptily, no
other file of the branch is needed, main's version loses nothing, and no functional fault escapes a run of the file.
