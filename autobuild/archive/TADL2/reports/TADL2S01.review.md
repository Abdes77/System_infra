# Review of TADL2S01: cases first

Six problems found, all repaired in the data and its test. No product code exists in this step.

## Found and changed

1. **Serious (money). Going on after a pause had no broken points.** All 26 points of Q41.1588 were asked of the first start (`DRAFT`/`DRAFT`) only.
   Q41.1589 asks for them on every line and names `resume`; a binding that skipped them there would have passed. Added: all 26 for `resume` (`start-351` to `376`),
   and 21 cases on three other lines: group active over a draft, both active, ran out (`start-377` to `397`).
2. **Serious (money). A half-done start that its own next run refuses had no case.** After `open_group` a person adds a LinkedIn campaign or changes the budget, or the last day
   passes: the change ends `failed`, and the group must be paused and counted. Added `killed-82` to `84`.
3. **Serious (money). An empty group was tested only with creates that began after the read.** One still open since before it can appear after the list was written.
   Added `start-398` to `401`.
4. **Medium (contradiction). `order-19` let the upload to another picture's address leave**, while `attacks-158` and Q41.1509 say that nothing is sent.
   Corrected: `image_put` is not sent and the change ends `image_failed`.
5. **Medium. Ways to delete an account that were missing**: encoded dots, capitals in the path, an encoded id. Also a creative by the URN of a LinkedIn campaign, a person's
   right to the account, and B's group under B's account. Added `attacks-333` to `338`.
6. **Small.** `errors-82` did not say which start it means, and a refused `open_group` ends otherwise (`killed-11`): it now has `at: resume`. Two exception cases
   added: a removed second row of ours, and an input with a parent (`start-402`, `403`). Operation names under `calls` were not checked against the wire; they are now.

There are four new tests and two stricter ones in `cases.test.ts`. Six faults planted in the data were each found by a failing test, and the files were restored.

Cases now, 1,166: order 70, start 403, killed 84, end-days 101, bids 60, errors 110, attacks 338. The builder's report has the earlier numbers.

## Open, not settled here

- **Money, for TADL2S05 and TADL2S11.** A LinkedIn campaign says `ACTIVE`, its end is over and our row says it is paused. By Q41.1591 `setRun` then leaves without
  `startAgain`, and without reading the group or `under`. The later end alone may start it again. No case settles it; a line stands in `docs/DECISIONS.md`.
- **For TADL2S09.** `attacks-158` and `159` need the door to compare the picture in the upload address with the id it was passed. On TADH's branch at `783d0a829` the door
  only asks that some id is passed. The brief of S09 does not list this rule.
- **For TADL2S11.** A new end day that is itself over has no case; the spec names no code for it.

## Checked, nothing to change

- I wrote twelve attacks before opening the case files. The gaps above come from comparing them with the cases.
- The start table, worked out from the spec by my own script: all 180 pairs of words are equal, for a group and for a LinkedIn campaign alone.
- By reading: the steps of `order.json` against the table of Q41.1587; the second table of Q41.1589; end days and their epoch values; bid rows; error verdicts; the exception line by line.
- `TADL2-4` against the spec, the two dependency lines, and the seven files. Nothing was copied from elsewhere, so `THIRD_PARTY.md` needs no row. No frozen contract file was changed.

## Commands

- `pnpm test packages/server/test/advertising/platforms/linkedin`: 33 passed.
- `tadl2-checks.mjs` `casefiles`, `free`, `scope`, `verified`, and `report` with its three labels: ok. `pnpm install --frozen-lockfile`: passes.
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: each exit 0. The types of the tests, with a config below `.tmp/` (removed again): exit 0.
- The full `pnpm verify` was not run, as section 1 of the contract says for reviewers.

Changed after the full run: `packages/server/test/advertising/platforms/linkedin/cases.test.ts`, `cases/{start,killed,order,errors,attacks}.json` in the same folder, `docs/DECISIONS.md` (three lines).
