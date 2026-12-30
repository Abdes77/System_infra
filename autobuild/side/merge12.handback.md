# T15I merge 12: main ce3475a2dd into the track

Merge commit 4fdf0d30f0, pushed. Parents 5297a6dd2a and ce3475a2dd; merge base b7b7de539b, the main of merge 11.
Main brings bundles 13 to 16, TADY, TIP10, the cut of the first load and the keeper's repairs up to 25. No repair commit was needed.

## Conflicts (15 files) and how they were joined
- **DECISIONS, THREAT_MODEL, KPI_LOG, FINDINGS:** main's block, then ours; the T15I section stays last in DECISIONS.
- **contract.test.ts:** main's title with `invoicing.core` after `finance.periods`; the key list was joined by git.
- **tenant-tables.ts and its test:** both tables; 67 restore (65 + `invoicing_settings` + `personal_users`), 80 keep (75 + 5), 8 guard.
- **procedures/audit.ts:** both comments; the code of both sides was joined by git. **testing.ts, billing/support.ts:** main's form (`TENANT_FEATURES` and `PLAN_FEATURES` exported) without `invoicing.core`.
- **advance-notices(.slow).test.ts, advance-support.ts:** main's. All files of the ten keeper commits we had ahead are main's now, byte for byte.
- **kpi.json, suites.json, count-baseline.json:** main's. **contract-frozen.json:** recorded anew. `plan.json`, `state.json`, SPEC, PLAN_REVIEW: ours.
- Proof by script: every path that one side alone changed has that side's blob; for the joined ones ours + main's - base was counted per line, and only the titles and counts above differ. Our side deletes no file of main.

## What git did not report, repaired in the merge
- **Main's archive of TUI08 held our plan.** Main moved `autobuild/{plan,state}.json`, SPEC and PLAN_REVIEW to `autobuild/archive/TUI08`; git followed the move and wrote our versions there. All four are main's again. The commands in NEEDS.md do not catch this: after every merge compare `autobuild/archive` with main.
- **DECISIONS, contract line of merge 9** (`permissions.md`, ec89630e): main's line e46387ac names the same parent 41d8bd72, which may be a parent once. Ours is a change record now, hash unchanged, as was done at merges 7 and 9. It names the review T15IS10, because `T15Imerge9.review.md` judged the joined text but names the file without its folder. The reviewer should look at this line.

## Looked for, nothing needed
- **Tags:** no new code of main assumes a template without field tags. The configuration of a public link leaves `tags` out and hides by the role; offline, device and labels are unchanged by main.
- **Migrations:** 1520 and 1521 meet no number of main; both local databases took main's 10. **Jobs, audit:** `personal.changed` and the funds jobs touch no invoice row. **First load:** nothing of ours uses what is loaded late now.
- **`personal-tables`** and the other checks are green with our code. No limit was raised.

## Ran here, on 4fdf0d30f0
- `pnpm typecheck`, `pnpm lint`, `pnpm check`: exit 0. `frozen --reviewed`: ok, 54 files.
- One vitest run, the folders of the order (`packages/server/test/audit*` does not exist; `procedures/audit*` instead), and server personal, shell, portal links, job accounts; server-admin export-delete and restore; db client-role; config and blocks link-config; tools/seed: 326 files, 10,292 passed, 1 skipped, 0 failed.
- NOT run: full verify, K1 to K7, browser suites, packages/records, `t15i-checks`.

## Corrections for the briefs (not made)
**The patch `t15i-T15IS17b.on-merge9.patch` no longer applies:** ARCHITECTURE, DECISIONS, HOWTO, `delete.ts`, `retained.ts`. Its test files, `contract.ts` and 1522 still find their places, but 1522 is wrong, below.
1. **T15IS17b, the number.** Old: platform migration `1522` with four kinds. New: a number above 4172, `4175` (4173 is taken; 4174 on T18L's branch, 4179 on T16C's), with `audit`, `documents`, `documentfiles`, `adsfunds`, `adscharges`, `adsrefunds`, `payments`. Why: files run by number and 4172 writes the whole list. In a new database 1522 would lose `payments`; in one that has 4172 it would refuse main's three. Look again before the step: T18L and T16C write the whole list too, and neither names `payments`.
2. **T15IS17b, the entry.** Old: `{ kind, table, at, id, changed }`. New: with `books: true`. Why: main counts the years by `countedFrom` for such entries, so point (c) is built: prove it, change nothing in `delete.ts` but untrue comments.
3. **T15IS17b, the list.** Old: "`RETAINED_ON_DELETION` is an empty list", "The list is empty". New: it holds three tables of advertising money; `payments` is added. The order in `endWritesUnless` has advertising money too.
4. **T15IS17b, Owns.** Add `packages/server-admin/test/lifecycle/advertising.test.ts`, the last case: it names the whole list and needs the fourth entry.
5. **plan.json, T15IS17b check:** old `/platform/1522_`, new `/platform/4175_`, and its message. **T15IS17b, 18 and 19, title of 18 in plan.json, NEEDS.md line 107:** 1522 becomes 4175.
6. **T15IS19, start reading.** Old: the K6 row `T15IMAIN`, 350.03 kB on main b7b7de539b. New: a new row on ce3475a2dd and a new line `- T15I merge3:`. Why: main's shell is about 341 kB now; against 350.03 a growth of almost 9 kB would pass. T15IS18's `ready` reads the same line.
7. **T15IS20, HOWTO.** Old: correct "empty today" and the kinds of `1517`. New: add the payments to the list and name `4175` for `4172`; the note on `changed` stays. In the RUNBOOK `kept_rows_changed` can come from advertising money too.
8. **T15IS17a:** nothing. Its paths, functions and test names are there; main changed nothing in `packages/records/src`, `server/src/ai` or `records.md`.

## Doubts
1. T18L (4174) and T16C (4179) must take `payments` into their lists, or the last one in main drops it. Their chains must be told; I wrote nothing to the board.
2. Nobody has reviewed this merge yet.
