# TPO10S14b: review

No fault in `packages/posts-wire-meta/src`, and none in the caller. Four gaps in the tests, all closed in
`packages/posts-wire-meta/test/caller.test.ts` (329 tests before, 391 now). No other code file was changed, and no
frozen contract file.

## Found and changed

1. **Medium: no test ever ended as `refused`.** The brief asks that every end agree with what stands there, but
   nothing reached this one: a caller that ended a refused publishing as unsure, took a refused draft for held, or
   passed over the state `refused` of a look, stayed green. So did six faults of `src` about failed states. Added:
   100 and 368 to the first publishing, for each form; a file the network does not take; a Reel whose fault shows
   only after the finish was taken; a state that says it failed, after a lost publishing.
2. **Medium: `EXPIRED` before a second publishing at Instagram was never tried** (`draft_gone` from `readPrepare` with
   `sentAt` set; the review line of TPO10S08c names it as where a second post would come from). A caller that made a
   new container at once, without reading the list, stayed green. Added for the three forms: the first post stands
   there (suggested, one container, unsure), and it does not (list read, made anew, found).
3. **Medium: a post could be taken for ours without a test falling.** Two faults in `isOurs` and `entryOf` of
   `src/facebook/look.ts` were not seen by this file: a post of another Page through our own app as `ours: true`, and
   a planned post, which nobody sees, as public. Added: a fourth kind of writer in `BY` (12 tests), and a planned post.
4. **Low: rules kept by the caller and held by nothing.** Added: `not_yet` between two `not_public` counts the two
   anew; *send it again* sends nothing after `not_yet`; a state that would begin anew before the first sending does
   not after it (`upload_failed`, `2207032`); 100/33 to a second sending of pictures is `unclear`; `expired` or `error`
   where the answer does not say that nothing was published is `unclear`. The last covers the guard in `reelState`
   near the one planted fault the builder's report says this file does not see.

## Planted faults

Each one planted alone, `caller.test.ts` run, the file restored; `git diff` shows `src` unchanged.

**The table of the brief**, planted again, with the tests that fell of 391: old `ready` believed 21 (Instagram), 11
(Facebook); `refused` for a question 14; `not_found` for a publishing 3 (Instagram), 1 (Reel); a Reel being published
as gone 27, as refused 27; "ready" while Meta works 2; `ours` false 19; `ours` of a visitor true 12, null 6.

**My own:**

| Fault in `src` | Fell before | Falls now |
| --- | --- | --- |
| another Page through our app is ours | 0 | 12 |
| a planned post is public | 0 | 1 |
| another app's post has `ours` null | 12 | not run again |
| Instagram's list says `ours: true` | 5 | not run again |
| a failed Reel, by the look: gone / `not_public` | 0 / 0 | 2 / 2 |
| a Reel Meta works on, by the look: `not_public` | 1 | 3 |
| Instagram `ERROR`, by the look: gone / `not_public` | 0 / 0 | 3 / 3 |
| Instagram `IN_PROGRESS`, by the look: `not_public` | 0 | 6 |
| Instagram `ERROR` while preparing: anew after a sending / ready | 0 / 0 | 3 / 4 |
| a failed Reel while preparing: gone | 0 | 1 |
| a failed upload of a Reel: anew after a sending | 0 | 1 |
| `reelState` without the guard `isUnpublished` | 0 | 2 |
| a Reel on its way to the Page is ready | 7 | not run again |
| `not_found` to a post with pictures is `refused` | 0 | 2 |
| code 100 is `unclear` | 0 | 7 |
| 5xx is `refused` | 52 | not run again |
| an unreadable 429 is `later` | 28 | not run again |
| the day's limit reached is not seen | 2 | not run again |
| the publishing's answer: an id without `_`, or the container's own id, taken | 0 / 0 | 0 / 0 |

The last row stays unseen here: the small Graph never gives such an answer. I did not run the package's other files
against it.

**In the caller**, twelve of its rules broken one at a time: six were noticed before (two looks 5 minutes apart, the
list after a look says gone, the fifth wait, "no" to a second publishing, the last look, two of ours are none). The
six others are those of points 1, 2 and 4, and all fall now.

## Checked

- The caller against each line for TPO2 in `docs/DECISIONS.md`, the later one where two differ: kept. The new lines of
  this step contradict none of them.
- The cases by hand against the list of the brief, one by one: all there.
- `test/graph/graph.ts`: each new option leaves the answers as they were when it is not set.
- What the caller's care hides, beside what the builder lists: its own wait of a minute hides a missing wait after a
  lost upload, and a second publishing is looked for whatever the wire says of it. The tests for those hold the wire's
  answer only for 506 and 100/33.
- The builder's note stands: a first publishing that acts after the second went out doubles where Meta takes both, and
  no caller can see it.

## Ran

- Exit 0 each: `tpo10-checks.mjs step TPO10S14b`, `tpo10-checks.mjs kpi` (38 of 38), `tools/verify.mjs --only
  typecheck`, `--only lint`, `--only check`.
- `pnpm test packages/posts-wire-meta`: 4,227 passed, 16 s. The slowest test of `caller.test.ts` takes 0.6 s.
- No full `pnpm verify`: `TPO10-COMMON.md` section 5 asks for none, as nothing outside the package was changed.
- `autobuild/state.json` differs in the working tree; it did before I began, and I did not touch it.

Read: the brief, `TPO10-COMMON.md`, the diff, the lines for TPO2, `src/errors.ts`, `src/facebook/{look,reel,post}.ts`,
`src/instagram/{look,post}.ts`, `test/graph/{graph,stage,files,refusals}.ts` in part. No page of Meta: the step adds no
fact and no recorded file. Nothing was copied from elsewhere, so `THIRD_PARTY.md` needs no row.
