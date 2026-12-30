STATUS: DONE

TPO10S07b: The Facebook sending: versions, ends, other ids.

Verify: exit 0

(Full `pnpm verify`, run once on the final code: 2517 test files passed and 34 skipped, 115840 tests passed and 63 skipped, `verify: ok in 2799.3 s`, `TPO10-EXIT 0`. That is longer than the 1,000 to 1,950 s the common brief names.)

## Built

- `packages/posts-wire-meta/src/facebook/reel.ts`: one `stepOf` for `prepareReel` and `readPrepareReel`; `files`, `begun`, `ready` as a time, `again`; the state `upload_failed`; a failure or `gone` only where the answer says that nothing was published; the id of the answer compared.
- `packages/posts-wire-meta/src/facebook/post.ts`: `files`; `not_found` by what the request names; `namesOfFiles` and `checkFiles`, which `reel.ts` uses too.
- `packages/posts-wire-meta/src/instagram/post.ts`: `readMade` and `readPublish`, and the import.
- New helpers: `ageOf` in `src/time.ts`, `notFoundAs` in `src/errors.ts`.
- Tests: `test/facebook/{post,reel}.test.ts`, `test/instagram/post.test.ts`, `test/recorded/**`. Eight lines in `docs/DECISIONS.md`.

## Done when

All proved by `pnpm test packages/posts-wire-meta`: 11 files, 1484 tests passed.

1. **Rule 1.** `whose files` (`post.test.ts`): replaced, the first replaced, swapped, one more, one fewer, `files` missing, each in `prepare` and `publish`. `whose file` (`reel.test.ts`): the same for a Reel. Stopped after every call and put back through JSON: `stopped after %i calls ...` in both files.
2. **Rule 2.** `nothing found` in the three test files: 100/33, 803 and `-2/2207020` at the first and a later picture, a begin, a child, a container of one picture, of a row and of a Reel, a post of words and one with a link. Only `-2/2207020` at a row's container is `not_found`. Recorded: `error-gone-or-no-right.json` for `fb.photo`, `fb.reel.start`, `ig.child`.
3. **Rules 3 and 4.** `a failed upload`: both forms (and `error`/`errors` of the phase) anew once, then `refused`, `upload`; with `sentAt` set the first time already. The table has 56 rows; each runs again with publishing `not_started`, without the phase and with the phase as a text. `expired` and `error` stand beside publishing `in_progress`, complete and `error`.
4. **Rules 5 to 7.** `an answer about another video is unclear, one without an id counts` (every row, 7 wrong ids, 3 good ones); `a finish with a post_id names it in otherIds` (the Page, the video, another); `publish without sent / ready / both`.
5. **Rule 8.** The three codes at `ig.publish`, `fb.reel.finish` and `fb.post`, with `sentAt` null, now and an hour old, and with a named wait. `a first publishing without an answer, a second one with 100/33, then the state PUBLISHED`: no second container; with `EXPIRED` it is made anew. The look of TPO10S08 does not exist yet, so `prepare`'s question for the state stands in for it.
6. **Times.** `ready and begun %i seconds old` (0, 59, 60, 600, one second ahead); each row of the table and the three codes for a fresh `sent`, an old `ready` and an old `begun`; the lost upload carried out and not carried out; the lost finish sent again ten minutes later.
7. **Histories.** 2,000 with the seeds 0 to 1,999: never two Reels, each ends, the most calls while preparing were 90 when last measured, and no upload ever goes to a file that Meta has whole. Nine more tests hold that the histories are not empty (over 800 published, over 120 with a second finish and one Reel, over 200 with a late finish and a person who sends again, and so on).
8. **Old tests.** Changed only as the brief lists, reasons in the last line of `docs/DECISIONS.md`; none removed. No `request.json` changed; the good run of a Reel is still four calls.
9. **Commands.** `node autobuild/steps/tpo10-checks.mjs step TPO10S07b`: `tpo10 step TPO10S07b: ok`. `node tools/verify.mjs --only lint`: ok. Typecheck and check were not run apart in that form; `pnpm verify` contains them (both ok), and `pnpm --filter @erp/posts-wire-meta typecheck` shows no error.

Besides, 38 changes were made to the five files of `src`, one after the other, and the tests of this step run: each change failed at least one test, and the files were restored (same checksum of the diff). Ten of them were noticed by the first three tests of the histories, among them believing `expired` without a publishing phase, 100/33 at the state or the finish, and the state of another video.

Rule 14: nothing generic in this step. The random numbers of the histories come from our own `packages/ads-signals/test/random.ts`.

## For TPO2:

- `refused` in answer to a publishing, when an earlier one has no known end, also after a person sent it again: the target goes by `lost` to `unsure` and is looked for, never to `refused`.
- At Facebook too, a new version and `renew` after `refused` begin with `NOTHING_PREPARED`: the wire notices other files, not another alternative text or mark of a file already uploaded. Where an earlier sending has no known end, it is looked for first.
- The upload of a Reel without an answer is repeated after a minute at the earliest; the wire then asks before it uploads.
- A wait of a Reel means that the upload is not complete, and it can stay so for ever. After the fifth: with `sentAt` null begin with `NOTHING_PREPARED`, within the cap for what is repeated while preparing; with `sentAt` set the target goes to `unsure` and is looked for. The cap has to count over the whole preparation: a lost upload is followed by a good answer to the state, so a count that starts again at each success never ends.
- `already_public` while `preparing` now comes from a Reel too.

## For the reviewer

- The histories are only as good as the small Meta in them. It never says plainly that nothing was published of a Reel that is on its way (`expired` or a failure beside publishing `not_started`). If the real Meta does, `gone` and `failed` would begin a second Reel; the brief takes that answer as Meta naming the end.
- It also takes a second finish of the same video as no second Reel. No page of Meta says so. A second finish is possible in two cases: the state says `not_started` while a lost finish is still on its way, or it says only that the file is being processed, without a word on the publishing (`working`, ready by the brief's table).

Deviations:

- Not named in the brief: `not_found` in answer to the **upload** of a Reel is `unclear` with a wait of at least a minute, by the brief's rule over all. As `not_found` it would have begun anew.
- A begin keeps only `again` of the earlier `values`, so an old `sent` or `ready` never stands beside a new video.
- `ageOf` in `src/time.ts` and `namesOfFiles` in `src/facebook/post.ts` say the same as two private helpers of `src/instagram/post.ts`, and `notFoundAs('unclear', ...)` the same as its `keepingDraft`. This step may change only `readMade` and `readPublish` there, so they stand twice; a later step that owns the file can join them.
- Three recorded files beyond the brief for `fb.reel.status`: `answer-made-anew.json`, `error-expired.json`, `error-published.json` (`confirmed` false, with a note).

Skipped: none. No live check belongs to this step.
