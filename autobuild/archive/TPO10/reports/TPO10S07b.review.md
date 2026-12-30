# Review of TPO10S07b: The Facebook sending: versions, ends, other ids

One gap in the tests found and closed. No fault found in the code; nothing in `src` changed.

## Found

1. **Medium, repaired: no test held the row that keeps a second finish away from a Reel that may be public.** In `reelState`, "publishing complete without `publish_status` is null" could be deleted and all 1,484 tests still passed: the only row for it had a finished processing, which ends as null anyway. With `processing_phase` `in_progress` the state would be `working`, the wire would say ready, and a second finish would follow. The code was right.
   - `packages/posts-wire-meta/test/facebook/reel.test.ts`: the row `processing, though publishing is complete without publish_status`. With the line taken out it now fails.

## Seen and left

- **A second finish of the same video is still possible** after a lost one, when the state says that the file is being processed and nothing at all on the publishing (history 2 below), or still says `not_started`. The brief's table asks for "ready" there. The finish names the same `video_id`, so no second Reel is begun; that Meta makes no second one of it is said by no page. The builder's report names it too; it belongs to the live check.
- `expired` beside publishing `not_started`, while a lost finish is still on its way, begins a second Reel. The brief takes that answer as Meta naming the end. The histories of the step leave it out on purpose and say so.
- That a sending ends rests on the caller's cap over the whole preparation: an upload lost each time and answered `not_started` each time goes round for ever in the wire alone. The line for TPO2 in `docs/DECISIONS.md` says so.
- `ageOf` and `namesOfFiles` stand twice (also in `src/instagram/post.ts`), and `keepingDraft` there does what `notFoundAs('unclear', ...)` does. The brief lets this step change only `readMade` and `readPublish` in that file. For a later step that owns it.

## Ran

- `node autobuild/steps/tpo10-checks.mjs step TPO10S07b`: `tpo10 step TPO10S07b: ok`.
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: each `verify: ok`.
- `pnpm test packages/posts-wire-meta`: 11 files, 1,486 tests passed.
- No full `pnpm verify`: only a test file of this package was changed (common brief, section 5).
- The step's histories with 40,000 other seeds (5,000 to 44,999), in a copy that was removed again: never two Reels, each ends within 200 calls while preparing, no upload of a file that Meta has whole.

## Histories of my own

Eleven orders of answers, written by hand and run against the wire outside the repository:

| Order | What the wire did |
| --- | --- |
| finish lost, then published | `already_public` |
| finish lost, processing, no word on the publishing | ready, second finish of the same video (see above) |
| finish lost, processing, publishing complete without a word | `unclear` |
| finish lost, 100/33, 803, `expired` alone, published | `unclear` three times, then `already_public` |
| upload lost, not started, lost again, running, whole | two uploads, state before each further step, one finish |
| upload failed twice | made anew once, then `refused`, `upload` |
| finish lost, upload failed beside publishing `in_progress`, then `not_started` | `unclear`, then `refused`, `upload`; no new begin |
| begin lost, second begin, the state of the first video says expired | `unclear`, then goes on with its own video |
| expired before any finish | `draft_gone`, begun anew, one finish |
| the clock ten minutes back, finish lost, publishing, complete, published | state asked again; `unclear` twice, `already_public` |
| 100/33 at the begin, the upload, the state and the finish | `refused` at the begin, `unclear` at the others |

## Tests put to the proof

38 places changed one at a time, the package's tests run, the file restored (`git status` shows none of `src`). 37 were noticed; the other is the finding above. Some of them:

| Change | A test that failed |
| --- | --- |
| `ready`, `begun` asked again `>` for `>=` 60 s | "answered with a 500 with 5 seconds waits long enough" |
| `begun` not looked at | recorded, `fb.reel.upload` `request.json` |
| the id of the answer not compared | "an answer about another video is unclear, one without an id counts" |
| an end believed without a word on the publishing | table, "expired" |
| publishing `in_progress` not first | table, "upload_failed, though publishing" |
| made anew with `sentAt` set | "is refused once a sending has begun" |
| made anew more than once | "is begun anew once, then refused" |
| `not_found` handed on at the state, the finish, the begin | "nothing found ..." for each |
| an unclear upload without its minute | "is unclear for a minute and leaves done" |
| a second upload although `sent` is set | table, "not started, uploading" |
| the Page's id in `otherIds` | "a finish with a post_id names it in otherIds" |
| `publishReel` without `sent` | "publish without sent" |
| files not compared, Reel and pictures | "whose file", "whose files" |
| `not_found` at `fb.post` always `refused`, always `unclear` | "nothing found", with pictures and of words |
| a row's child treated as its container, one picture as a row (Instagram) | "-2/2207020 at a new container is refused" |
| a time that lies ahead counts as young | `reel.test.ts` |
| the wait of a header dropped in `notFoundAs` | "nothing found" in `post.test.ts` |

## Checked besides

- Each rule 1 to 8 and each row of the brief's table against `src/facebook/{post,reel}.ts`, `readMade` and `readPublish`; each answer followed to the caller by the TPO9S04 lines.
- Old tests: compared by name with the commit before the step, none removed; the changed expectations are those the brief lists. No `request.json` changed; no protected path changed.
- The new recorded files against `docs/research/posting-meta.md`: shape, page, day; `confirmed` is false with a note. Meta's pages were not opened: the step changed no fact there.
- The lines for TPO2 stand in `docs/DECISIONS.md` and in the report.
- Read: the brief, the common brief, the diff, `src/{errors,read,time}.ts`, `src/facebook/{post,reel}.ts`, `src/instagram/post.ts`, `packages/posts/src/wire.ts`, the sections `fb.reel.*` and "Error codes" of the research page.

No frozen contract file changed. No file was copied from elsewhere.
