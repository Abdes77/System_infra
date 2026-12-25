# Review of TWS11S07b · People only as the website shows them

Verdict: the step holds after repairs in `packages/knowledge/src/profile/people.ts`. The call in `extract.ts` and the staff export of the merge are right as they were. No frozen contract file was changed by this review. Reviewed 25 December 2026, 04:10 to 04:37 UTC.

## Part 1: found and repaired

All in `people.ts`, each with cases in `people.test.ts` (428 cases before, 482 now).

| # | How serious | What | Now |
|---|---|---|---|
| 1 | high (privacy) | The exemption "said of the work or of others" let sentences about the person pass: "was treated for cancer", "is being treated for depression", "works with a disability", "has lived experience of depression", "has two children with autism", "one of many people with diabetes", "follows the Muslim faith", "offers prayers as a devout Christian" | refused as `sensitive` |
| 2 | high (privacy) | A party passed behind a word of work: "supports the Democratic Party", "works for the Republican Party", "stödjer Moderaterna" | refused; "trains politicians" stays |
| 3 | high (privacy) | A congregation or a trait passed as a "field": "a member of the Catholic church", "active in the Jewish community", "a Muslim doctor", "a deaf lawyer" | refused; "cancer nurse", "Catholic priest", "Christian counsellor", "member of the Diabetes Association" stay |
| 4 | medium | Personal numbers not found: a point or slash before the last four, points between all parts, broken over a line (with or without the dash), a label with a colon on the line above, the common Swedish label "pnr" before a leading 0, a US number with points | refused |
| 5 | medium | Refused as a personal number although harmless: an American telephone number beside "CPR" ("CPR training 210-310-5555"), and article, order, permit, batch and serial numbers of the form `ddmmyy-nnnn` (Danish form, no check digit), a number below "Telefon:" | stay |
| 6 | low | Services refused in `team`: "pregnancy yoga teacher", "caters for diabetics", "care for pregnant women", "disabled access", "disabled veteran-owned", "Muslim funeral director", "Areas: anxiety, depression" | stay |

One test of the builder's was corrected: "keep the words before a field" expected "Catholic nurse", "Catholic doctor", "Catholic lawyer" and the like to be kept, which was leak 3. Those trades are now tested both ways: behind "cancer" they stay, behind seven traits they are refused. No other expectation was changed, no limit raised.

### Callers and other ways in

- `personalFact` is called by `withoutPersonal` alone, and that by `runKnowledgeExtract` alone. `storeWebsiteFacts` is the only code that inserts a fact from a page, and has that one caller; `items.ts` inserts what a person writes; `narrow.ts`, `sources.ts`, `restore.ts` insert no text.
- The profile takes fields of a fixed form and leaves personal numbers out itself. **One gap: the `alt` text of a picture** is stored and given to readers without the rule. It is no fact and outside the brief: finding TWS11-S07b-8.

### Over-refusal, judged by the brief

- Right by its letter (category `team` and a word of the list): "Member of the plumbers' union since 1990", "Our staff are union members", a founder who is a "cancer survivor".
- Stay: "works in the union trades", a church or hospital as a customer, what a clinic or a care home offers, "disabled access", "we speak Turkish".

### Time

The builder's 5 ms test passes unchanged. With `node --regexp-interpret-all`, 21,234 random repeats made of some 40 pieces (4,000 + 4,000 characters, one fact of each category): worst 3.5 ms in the search; those six inputs measured alone 1.7 to 1.9 ms, against 1.3 to 1.6 ms for the code before this review.

### Planted faults, all red, all taken out

- `people.ts`, 22 faults, red in `people.test.ts`: 16 in the new rules (each rule taken out), and `team_elsewhere` taken out, title not read, quote not read, private details in every category, the count of reasons, the sentence ignored.
- `extract.ts`, 7 faults, red in `extract-people.test.ts`: the call's result not used, origin always `website`, files left out, audit without the counts, audit without its other fields, the log with the text, no log.

These ran before two last small changes (more words for goods and papers in one list, "Christian counsellor"); they were not planted again after them.

## Part 2: the merges of main

1. **Staff export: right.** Planted: the bytes read by the row's `object_key`, with a row that names another tenant's object. Red: `packages/server-admin/test/export-delete/export-delete.test.ts`, "archives the pictures of the website with their bytes, hidden ones too". No new test was needed. Also red: position saved before the bytes, no pictures part, entry named by the wrong table, not counted in the progress (`lifecycle/export.test.ts`, the cut in the pictures part), hidden pictures left out (`export-delete.test.ts`). The resume is right: position and bytes are saved together after each unit, and a cursor from before the merge continues. `storedPictureIds` gives ids of the handle's tenant only.
2. **The two tests of main's: right, not weakened.** `totals-lifecycle.test.ts` names the one hook exactly. `inbox/ai/knowledge.test.ts` asks a business whose knowledge is on; with the old control the isolation case would have proven nothing.
3. **`knowledge-door-allow.json`, `generate.ts`: true.** `coreFacts` calls `readKnowledge` as `replyReader` (`speaksTo: 'public'`), and the audience is a condition of the SQL. Planted: that reader speaks to `members`; red in the `old-names` tests. `procedures/knowledge.ts`: only the handle's tenant, `searchReader` for the search; nothing found.
4. **The CONTRACT line of 7f0e0f3f: true.** Compared with main's 6ace32de that text has exactly three more lines, `door_count`, `door_use`, `door_clean`; the text of today differs from `origin/main` (fccd63fb6) by the same three. `node tools/checks/frozen.mjs --reviewed`: ok, 54 files (it was red before the merge was committed).

## The builder's three questions

1. Yes, writings were missing: row 4. Still not found: ten single digits with blanks and no label; a number whose century stands on another line; a bare number that starts with 0.
2. Yes, it was too wide: rows 1 to 3. Still ambiguous and kept: "supports the union", "studies religion", "works with depression".
3. Yes, a little: rows 5 and 6. What stays refused is TWS11-S07b-10.

His deviations are sound. The 36 faults he left green were not looked at again.

## Open (in `autobuild/FINDINGS.md`)

- TWS11-S07b-8: the `alt` text of a picture passes no rule. Closed by the next step of TWS11 that touches `brand-pictures.ts` of `packages/knowledge`.
- TWS11-S07b-9: a person is seen only in category `team` or behind a title, as the brief says; "Anna Berg has diabetes" filed under `other` is stored. The chain session decides.
- TWS11-S07b-10: harmless `team` facts that stay refused (union, survivor, a clinic's list in brackets). The chain session decides.

## Ran, on the final code

- `pnpm test packages/knowledge packages/server/test/knowledge` with the two export tests, `totals-lifecycle.test.ts` and `inbox/ai/knowledge.test.ts`: 54 files, 2,283 passed.
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: ok. Lint was red once, for the format of a line of mine.
- `git diff --numstat` of `extract.ts` against aecf52e6b: 10 added (limit 12); not touched here.
- Not run: the full `pnpm verify` and the browser suites, as told. **Run 7 does not cover the changes of this review.**

Read: the brief, the common file, the builder's report, the diffs named in `REVIEW_ADD.md`, `MERGE_REPORT.md`; `people.ts`, `personal-number.ts`, `verifyFacts`, `extract.ts` (the handler), both test files whole; parts of `retrieve.ts`, `readers.ts`, `read.ts`, `brand.ts`, `brand-pictures.ts`, `items.ts`, `sources.ts`, `narrow.ts`, `restore.ts`, `export.ts`. Of the merges only the points of part 2 were read, not every resolved file.

`THIRD_PARTY.md`: nothing was copied. Changed: `packages/knowledge/src/profile/people.ts`, `packages/knowledge/test/profile/people.test.ts`, two lines in `docs/DECISIONS.md`, three rows in `autobuild/FINDINGS.md`. No planted fault is left.
