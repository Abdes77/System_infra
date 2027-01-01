# Review of TWS11S09c A tenant restore never confirms again what was withdrawn

Verdict: PASS. Five faults of the step were repaired before its commit (two high, three medium), and one missing test case was added. Four low findings stay open, TWS11-S09c-2 to TWS11-S09c-5. The review read the uncommitted tree first, and then the committed diff `f5630c76d0..e02ca1b3f7`. Nothing was changed in this second pass.

## Found and changed in the step (first pass, part of the commit)

1. **High: an extraction left from before the restore point brought a declined page's facts back.** The removal deletes the page rows; the restore put them back and the hook kept them. `knowledge.extract` looks for the page row and its hash, never at the confirmation, so an event still open (or set waiting again by an undo) made the archived facts active. The hook now deletes the page rows of every page that stays declined, after `givenBy` has read them.
2. **High: item 6 could cost the website its facts for up to 30 days, in the ordinary "this is not us" too.** Clearing the hash of every page also dropped the extractions that still waited, for example when a public page is declined minutes after the website was read. A page with an open `knowledge.page.changed` of its hash now keeps the hash, and that extraction stores after the removal.
3. **Medium: a page the restore left unconfirmed could not be taken back whole.** `givenBy` answered "nothing" for an unconfirmed page, so declining it later left its telephone number in the profile. It now goes by the rows of a reading. A proposal that was never read has none, so nothing changes for it.
4. **Medium: a second restore to another point undid a withdrawal.** A page or picture an earlier restore took away has no live row, so a later one brought a declined page's facts and values back, and a hidden or removed picture as shown. The audit log is asked about such rows, as `knowledge.audience` does. **Differs from the brief**, which has such a page only unconfirmed: a page confirmed again since comes back declined too. Accepted by the session; decision line.
5. **Medium: a missing bucket cleared every picture.** `stat` answers null for a missing bucket as for a missing object. A picture is now lost only when its bytes are missing too, and `NoSuchBucket` is an error of the store. **Outside "Owns"**: `packages/server/src/adapters/object-store.ts`, whose other readers of bytes now fail there instead of answering "no file". Accepted by the session; decision line.
6. **Low: a condition of `givenBy` that no test saw.** The address of another declined page is nobody's; a case was added, the code is unchanged.

Repairs 1 to 5 each have a case that turns red without them.

## The points the review was asked to look at

- **Tenant binding.** Every statement of the hook, of `givenBy` and of what it calls names the swap's tenant. Row protection was shown in a transaction of `erp_admin` (no superuser, no bypass, forced policies): a count without a condition saw no row of another tenant, deletes aimed at the other tenant hit none in six tables, an update without a condition changed own rows only.
- **A throw in the hook** rolls the swap back and ends the run `failed`, with the live rows as before: the existing case of `swap.test.ts`. `before` is read again on another try.
- **Time**, with 400,000 audit rows, 3,000 pictures, 60 pages of the website and 20 declined pages: `before` 3 statements and about 0.25 s, `run` 111 statements and about 0.25 s, about five more for each declined page that was read at the point.
- **Limits of a day.** No reading is started. The next one asks the model at most 60 times (the most pages of a website) of 200 a day by default, once for each removal that archives facts.
- **The command line** loads more files, but no adapter, job or route: acceptable. A late import would move a failure to load into the swap.

## Open

- **TWS11-S09c-2** (low, as ruled): a hidden picture without a file is cleared away, so the next reading may show it. A second way to it was added to the finding: one restore takes the hidden picture away, the daily run deletes its file, a later restore brings the row back.
- **TWS11-S09c-3** (low, as ruled): when the store is away until the attempts of `knowledge.pictures.clear` end, nothing asks again.
- **TWS11-S09c-4** (low, by reading): after a restore `addPublicPage` can give the place of an unconfirmed page away and delete its row alone; its facts and values stay. The repair is in `public-pages.ts`, which this step may not change.
- **TWS11-S09c-5** (low, by reading): a page whose extraction ran between the point and the restore lacks its facts until its text changes; an extraction still open at the restore stores facts of a source that waits for its confirmation.
- Not closed by repair 2: the short moment between an extraction's own change and the closing of its event.
- Not told apart by repair 5: a bucket that exists, but is the wrong one and empty.
- As the rule has it, a page declined and listed again since the point comes back unconfirmed with its facts and values. Declining it then takes them (repair 3).

## The commit and the texts added since the first pass

All 26 files of the commit but the builder's report and `autobuild/state.json` have the checksums of the end of the first pass.

- **The `Packages:` line and its two paragraphs** match `.tmp/TWS11S09c-packages.log`: the folders named, 1738 files passed and 38 skipped, 46181 tests passed and 81 skipped. The log gives 2916 s for the tests alone and does not hold the exit code; 2919 s and exit 0 are the session's word. "All tests" is said of the folders listed, and holds for them. It is not every test that uses the changed code: some under `tools/` and `packages/` do too. The nearest ones were run now, see below.
- "Repaired six things" counts the added case (6) as a repair; it changed no code.
- **The sentence about a waiting extraction** is right, but for the short moment named above.
- **Out of date in the builder's part**, which the report says is from before the repairs: "Open" names two findings of four; "a page with no live row ... its values stay" no longer holds for a page that was once declined; `VERIFY-LINE:` no longer "stands above", the `Packages:` line is in its place. Of these only the counts and lists are covered by that remark in so many words.

## What was run

First pass, on the tree that was committed:

- 18 faults planted one at a time, each taken out and the files compared: 17 red at once, the last one after its new case (6).
- `bash .tmp/session/fresh-db.sh`, then the test line of "Done when": exit 0, 67 files, 1,483 tests, 263 s.
- `pnpm test packages/server/test/files packages/server/test/kept-files packages/server/test/isolation/finder-shared.test.ts packages/server/test/isolation-jobs packages/server/test/jobs tools/checks/test/knowledge-door.test.ts`: exit 0, 21 files, 521 tests.
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: exit 0 each.

Second pass, no code changed, tests the wide run did not hold:

- `pnpm test tools/knowledge/test tools/files/test packages/ai-evals/test/imports.test.ts packages/ai-evals/test/ports.test.ts packages/knowledge/test/imports.test.ts packages/permissions/test/contract/system-importers.test.ts packages/records/test/owner tools/lifecycle/test/deletions-check.test.ts`: exit 0, 14 files, 322 tests. Among them are the way back of public pages, which calls `givenBy`, and the move of logos, which uses the object store.

## Read

The two briefs, the whole diff, `restore.ts`, `public-pages.ts`, `questions.ts`, `profile.ts`, `narrow.ts`, `refresh.ts`, the swap and the replay registry of the restore, and the parts of `extract.ts`, `crawl-job.ts`, `brand-pictures.ts`, `gone.ts`, `merge.ts` and `object-store.ts` that this step calls, races or relies on.

No file was copied from elsewhere, so `THIRD_PARTY.md` needs no row. No frozen contract file (`packages/*/test/contract/**`, `docs/contracts/**`) was changed by the step or the review.

Not checked: a full verify, the browser suites, a real S3 store, a real model, a real snapshot service, and the other tests under `tools/` and `packages/` that import the server package.

Files the review changed (first pass): `public-pages-restore.ts`, `public-pages-values.ts`, `pictures.ts`, `adapters/object-store.ts`, the tests `knowledge-ways-replay`, `public-pages`, `pictures` and `object-store`, `docs/ARCHITECTURE.md`, `docs/DECISIONS.md`, `docs/HOWTO.md`, `autobuild/FINDINGS.md`.
