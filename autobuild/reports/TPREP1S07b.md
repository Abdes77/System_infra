STATUS: DONE

TPREP1S07b "The photos of a checklist". The draft `autobuild/failed/TPREP1S07b-ahead.patch` was applied as the brief says, read against the brief and run for the first time. Its design is kept. One fault was repaired: a device time beyond the year 9999 is written in a way PostgreSQL does not read, so it is capped before the database makes it "now" (`packages/server/src/checklists/photos.ts`). Three test additions: that time, an upload claimed by who is no person (an API key), and the assistant's card of `setPhotoAside`.

Verify: exit 0 in 4903 s

Test tenants: before 799, after 238

Red run: test-2, run 1, exit 1, tree 68d753c97cbc9af4: packages/server-admin/test/lifecycle/export-moved.test.ts > the export of a tenant with a moved record type (target moved) > holds the tenant's rows of its generated table and of its placement, and nothing of B

All eleven parts are green on one code, tree 68d753c97cbc9af4: ten in run 1, `test-2` in run 2.

About the red run: the export ended `running` instead of `done` (line 169). This step changed no file of `packages/server-admin` or `packages/db`, and no photo is part of that test. The file passed alone once (vitest then said that its servers were slow to close), and `test-2` passed in run 2 on unchanged code. **The cause is not proven and nothing was repaired.** What the log shows: the case ended after 1.3 s, so its up to 100 rounds each came back at once with `running`. That fits an operation whose lease somebody else holds: a lifecycle tick without a list of tenants claims any due operation of the shared test database (`claimOperation(run, null)` in `packages/server-admin/src/lifecycle/tick.ts`), and this test dates its own clock to 23 December. Which test would have done it, I did not find. It may come back.

## Done when

- **The step's tests.** `node autobuild/steps/tprep1-checks.mjs both 'pnpm test packages/server/test/checklists packages/server/test/files packages/server/test/isolation packages/server/test/assistant packages/server/test/billing-stage packages/permissions/test/matrix/part-50.test.ts packages/api-contract packages/i18n'`: exit 0 in 657 s, before the last edits. On the final code `packages/server/test/checklists` and `assistant/card.test.ts` ran again (exit 0 in 57 s), and the full verify covers the rest.
- **The limits.** `photos.test.ts`, "of a call: 100 go in, the 101st is refused"; "of a checklist: the 301st is refused, also when two come at once"; "of a point: one more than its `most` is refused, also when two come at once".
- **Set aside before and after the lock; twice.** "is there for a complete checklist and refused after the lock"; "keeps the first reason when it is set aside twice, one after the other or at once".
- **What is not signed.** "signs only clean photos of this checklist, and says why not for each other": one of another checklist, of another company, still being checked, refused, without a file, let go. K1 has both procedures with B's checklist and B's photo.
- **Without a file store, and without the feature.** "a workspace without photos", three cases: the checklist works, adding is `no_photos_here`, by a link too.
- **The bundle.** "checklists/photos.ts bundles without better-auth, auth/, billing/ or procedures/", and the same for `index.ts`.
- **`node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`.** Exit 0 (88 s, 27 s, 144 s), and again as parts of the full verify.

**The tests fail without the code.** Four faults, put in together and taken out again, turned four tests red, one each: no cap on the time, a file that is not `clean` signed, no question for the lock in `setPhotoAside`, no limit of 300. The other rules were not tried this way.

K2 (`part-50.test.ts`) has both procedures for each right, session, stage and feature; its floor went from 108 to 180 cases.

## Count baseline

Compared first, with the renames below given by `--moves`: exit 0. Then written: 3858 files, 174,713 tests, 92 skipped (before: 3813 files, 173,072 tests). Without the renames 195 names were missing, far more than the brief foretold. Each was matched to a test of the same file that ran and passed; none is a real loss.

- Main's, foretold by the brief: `packages/blocks/test/chat/chat.test.tsx` (1), `packages/server/test/ai/actions.test.ts` (1), `packages/inbox-widget-client/test/attacks.test.ts` (4, now four cases each), `tools/test/e2e-shards.test.ts` (1).
- Main's, not in the brief:
  - `packages/market/test/hostile.test.ts` (147) and `speed.test.ts` (26), rewritten by TSHO18: blocks of 1,000 values are now four of 250, and "times" is now "times the CPU time", with counted cases beside.
  - `apps/admin/src/views/shell.test.tsx` (1) and `apps/admin/test/personal-switch.test.tsx` (1), changed by TUI19.
- This step's:
  - `packages/server/test/isolation/cross-cutting.test.ts` (12): its titles name the first and last procedure of each of six groups over all tenant procedures, and the borders moved with the number of procedures (the merge may have moved them too). The file is unchanged.
  - `packages/permissions/test/matrix/part-50.test.ts` (1): "at least 108 cases" is now 180.

## Decisions

Decision: `photoLinks` answers one entry per asked id, in their order: `{ url, expiresAt }` or `{ reason }` (`unknown`, `scanning`, `refused`, `no_photos_here`). It repeats no id, because K1 counts a foreign id in an answer as a leak.
Decision: every photo counts for the 300, refused and set-aside ones too; for a point's `most` those two do not count. A point that says nothing of photos takes 20. Codes: `too_many_in_call`, `too_many_photos`, `too_many_for_item`.
Decision: the same photo id for the same point is one photo, also with a second upload, which is left to the sweep; for another point or checklist it is `photo_id_taken`. A photo through a link has the id of its file.
Decision: only pictures a browser shows are taken (`file_type`). A `takenAt` still to come becomes now, one that is no time becomes empty.
Decision: a photo of a complete checklist may be set aside until the lock. A second time keeps the first reason and writes nothing; the same command after the lock answers what it did.
Decision: setting aside and `addChecklistPhotos` raise the checklist's version; the inner `addPhotos` does not, so S05 raises it once.
Decision: a photo that is set aside is still signed for who may read the checklist, since it stays and is marked.

For later steps: `addChecklistPhotos` needs `features` on `c`, which design 5.1 does not name. It holds the checklist and the files but no record, because the right comes from the link: the calling module asks for that right and holds its link. TPREP4 registers its file holder under `action_links` (`LINK_FILE_HOLDER`); until then adding by a link throws.

Deviations:
- The assistant class of `photoLinks` is `never`; design 6.1 says `r`. HOWTO asks for `never` where a link works by itself, as for `files.download`.
- `checklists.get` keeps the file states of S04 in `scan` (`infected`, `failed`); only `photoLinks` says `refused`.
- Outside "Owns", to wire the step in: the contract, the assistant's names, rule and texts, `packages/i18n/locales`, the `checklists` row of `docs/ARCHITECTURE.md`, the isolation world (a photo for each tenant's checklist), and the list of reads in `billing-stage/matrix.test.ts`.
- `git apply --3way` left the draft in the git index. Nothing was committed. `autobuild/state.json` was changed before I began and I did not touch it.
- Existing code (rule 14): no search; the step is about our own rows, on `files/take.ts` and the object store adapter that exist.
- No screen belongs to this step.

Skipped: none. The file store in the tests is the local one; a real S3 bucket was not tried.
