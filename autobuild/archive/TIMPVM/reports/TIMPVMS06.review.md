# Review of TIMPVMS06

One fault in the source and five gaps in the tests, all repaired. One fault in a file of track TIMPV1 is reported below and not changed.

## Found and changed

In `packages/server/src/intake/sources/microsoft_contacts.ts`:

1. **Medium: a default folder that is gone stopped every read of changes for good.** A 404 for the children of the mark's `home` gave `not_found`, while the same for every other folder of the mark is `cursor_expired`. If the id of the default folder changes, the mark would never have been given up.
   `inMark` now counts the mark's `home` too, so it is `cursor_expired` and everything is read anew. In a whole read it stays `not_found`, as the brief of TIMPVMS05 says. Test: "a 404 for the default folder of the mark: its children or its people". A line is in docs/DECISIONS.md.

In `packages/server/test/intake/sources/microsoft-contacts.test.ts` (tests only):

2. **Medium: "a folder gone at any stage after that" tried one stage.** The loop had a `break` at the first `cursor_expired`, which came at stage 1 for every folder. It now goes through every page but the last of an undisturbed read, for three folders, listed and not, with people who moved into each of them, and expects the loss at more than three stages of the read itself.
3. **Medium: the second person of a lookup page who needs the name of a folder stays in `q`.** Nothing failed when that person was dropped, which loses them without a word. New test.
4. **Medium: a 404 for the name during a lookup, for a folder of the mark.** Nothing failed when it became `folder_gone` and `deleted`. New test: `cursor_expired`, nobody deleted.
5. **Medium: a 404 for the name at a page of the people of a folder of the mark.** The old test passed by way of the walk, the lookup or the token only. New test.
6. **Low: `import_home` before the top list when the mark's `home` is `null`.** Nothing failed without it. New test: the folder below a default folder filled later is found in the same read.

Points 3, 4 and 6 were found by taking the rule out and running `changes`, `lookups`, `lost state` and `hostile answers` (without the long stage tests, `moved` and the kit cases, which may cover some). Of 16 rules taken out one at a time, 13 made a test fail at once, two of them only through the new tests of points 1 and 5; the other three do so now. The source was put back after each and compared byte for byte.

## Not changed: for track TIMPV1, TIMPVMS07 and TIMPVW

- **Medium: many deletions in a row end in `bad_answer`.** `packages/server/src/intake/sources/run.ts` lines 927 and 938 count a page as empty when it has no rows, also when it has `deleted`, and line 946 stops after 6,000 in a row (`EMPTY_PAGES`, line 718).
  This source needs up to 14 such pages for 25 removed people, so about 10,700 deletions with no row between them stop the read of changes, and again at each try from the same mark. A page with `deleted` should not count as empty. Found by reading and reckoning, not run; the file is frozen for this step. Until it is changed, a whole read is the way out.

No frozen contract file changed. No file was copied from elsewhere, and no duplicate of existing code was found.

## Checked

- The diff against each rule of the brief: `settle`, the queue, both calls of a lookup page, the walk first, the tokens read from `q.since` and never copied, `me`, 25 rows, the empty 204 or 304, the notices (once each at the end of the walk or the default folder), the place with `q` at every stage and its size.
- `moved` tests every page of a whole read and of a read of changes, as the brief wants.
- The full run of the step's report: the copy has 73,392 tests, 73,341 passed, 0 failed, 51 pending, begun 2026-12-23T20:49:58Z, this step's describes in it with the numbers the report gives; the hashes of the seven shared files are still the same.

## Run, with the changes in place

- `pnpm exec vitest run packages/server/test/intake/sources/microsoft-contacts.test.ts`: exit 0, 143 passed (138 before), the 40 kit cases among them
- `.tmp/intake-sources/microsoft_contacts.json`: `rows` 428, `missing`, `repeated`, `badRequests`, `badBuilds` and `found` 0; `requests` 680 this time (679 in the step's report)
- `pnpm exec tsc --noEmit -p .tmp/ms-ts-TIMPVMS06.json`: exit 0
- `node tools/verify.mjs --only typecheck` and `--only lint`, side by side: exit 0
- `node tools/verify.mjs --only check`: exit 0, `pnpm check ok in 97.4 s`
- No new full `pnpm verify`: the change is under `intake/sources` only, and the gate note asks for none then.
