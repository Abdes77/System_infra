# Plan review of TBLK2, 31 December 2026

One round, by an agent that did not write the plan: 6 MUST, 5 SHOULD. Each was checked against the code first; all 11 held and are applied. TBLK1's copy of this file lives in its own branch and comes back in `main`'s archive.

## MUST

1. The statements of S02, S03 and S06 could not use the indexes they ask for (`nulls last`, a forced collation, the position as a filter). Applied, after the plans were seen on PostgreSQL 16.16: `notNull`, an `order` of its own, the position as a row comparison; the tests of S03 and S06 want the cursor in `Index Cond`.
2. The merge of main in S14 moved or dropped this track's run files without a conflict. Applied after trying it in a copy, with and without `autobuild/steps/` in main (it has 50 files there today; `plan.json`, `SPEC.md`, `state.json` and this file are lost in both cases): `tblk2.sh keep-own` repairs and proves; `joined` asks for our files too. `publish` merged main in the same plain way and now uses it as well.
3. `verified` for S15 and S16 searched one subject only. Applied: the last 60 commits of any subject with the same code; the local runs of S14 and, for S16, of S15. Tried in a copy with a made-up answer of GitHub: passes after a merge by `publish`, fails when a code file differs.
4. A hidden default sort showed itself in the order and the cursor. Applied: never used (S02); by id alone, or refused where the twin refuses (`inbox.leads`, S05); a row of `viewCases` (S09).
5. The 240 s of K1 cannot be met here with or without this track. Applied: both runs go to their end and exit 0; what S09 adds takes at most 40 s in K1 and 10 s in K2. No limit is touched.
6. S12 and S13 could change the tests of the review. Applied: the three files are in `protect`; a wrong expectation is `STATUS: BLOCKED` with the finding's id.

## SHOULD

7. A cursor in a list without a sortable column lost its place with its row. Applied (S04, S06): `order(row)` gives the values that make the order, the cursor carries them; a view without any order is an error at start.
8. `Intl.Collator('und')` takes the language of the process (measured: `sv-SE`). Applied (S04): `'en'`, with a test under another environment.
9. `people.all` gave more than `people.list`. Applied (S04, SPEC.md 18): the twin's text, ids and limits, no next page, compared directly; the full list is `members.all`.
10. KB2 would have been read from the default part, and would have left 5,000 customers for K3. Applied (S10, S15): the past months first through `pnpm db:parts --from`; the fleet removed in a `finally` and on a signal.
11. The KPI "same as the twin" rested on a word in a report. Applied (S14, plan.json): the test asserts at least 1,000 rounds and 0 differences, the gate reads its line.

## Warnings of `ab.mjs validate`

Meant, and explained in the last note of plan.json: the last step is `docs`; M4 has no `integrate`; S12 and S13 protect files that S11 writes.
