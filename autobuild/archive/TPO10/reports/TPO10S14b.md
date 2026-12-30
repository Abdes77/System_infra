STATUS: DONE

Step TPO10S14b: a caller that keeps the rules written for TPO2 sends through both wires of Meta against the small
Graph, with every fault at every call. No post was made twice. No fault of `packages/posts-wire-meta/src` was found.

Verify: exit 0
(`pnpm verify`, one full run, 3,378 s: 122,105 tests passed, 63 skipped, 0 failed. No file but this report changed
afterwards.)

## Done when

**1. The tests pass for both wires, at least 80.** `packages/posts-wire-meta/test/caller.test.ts`: 329 tests passed,
18 s. The whole package: 4,165 tests, 20 s. `src` is unchanged (`git diff --stat` on it is empty).

| What | Tests | Histories | Doubled posts |
| --- | --- | --- | --- |
| Each form and fault (7 forms, 10 faults and `acts_late` of 5.5 minutes) | 77 | 29,914 | 0 |
| Several faults in one history, and a person who presses again (`fast-check`, fixed seed) | 4 | 1,200 | 0 |
| By hand | 248 | one or a few each | 0 |

- The 29,914 were counted with a temporary counter, before the last two tests by hand were added. The first row is the
  fault at every call, combined with a death at every call, `secondPublish` `same`, `refused` and `doubles` for what
  has a draft, and `listedAfterMs` 0 and 2 minutes.
- A death: the call goes out, nobody reads its answer, and another process goes on three minutes later. All that the
  caller keeps goes through JSON after every call, not only `done`.
- Doubles are counted by `standing` over all accounts, a day after the end. The expected end stands as a word in the
  table `ENDS` and in the name of the test. It is chosen by the kind of call the fault met, never from an answer.
- While writing, the random histories were run once with 5,000 for each form (20,000): 0 doubled.

**2. Planted faults, each found by `caller.test.ts` alone** (planted, run, restored).

| Fault | Tests that fell | By |
| --- | --- | --- |
| old `ready` believed, Instagram | 12 | two posts: "the first publishing acts a second after the look of minute 15" |
| old `ready` believed, Facebook | 10 | two posts: the same case |
| `refused` for a question after a sending | 14 | `readPrepare`: `refused, invalid` and `refused, no_right`, not `unclear`: "100 / 200 to ... before the second publishing" |
| `not_found` for a publishing, Instagram | 3 | `readPublish`: "it acts between the last question and the second publishing" |
| `not_found` for a publishing, Facebook | 1 | the same |
| `draft_gone` for a Reel being published | 26 | two posts, in 11 tests of the matrix and by hand |
| `refused` for a Reel being published | 26 | end `refused` beside a post, the same |
| "ready" while Meta works on it, `sentAt` set | 2 | two posts: "for 90 seconds after a late finish ..." |
| `ours` false for a missing `application` | 19 | no suggestion: "our own post ... without application" |
| `ours` true for a visitor's post | 12 (24 with another app) | found, though it is his |
| `ours` null for a visitor's post | 6 (12 with another app) | suggested |

More of my own were found too: `PUBLISHED` read as `not_public` or without `isPublic` by the look; `PUBLISHED` or a
published Reel read as ready, as refused, or as gone; `IN_PROGRESS` read as ready; a list that ends after its first
page (not noticed at first; "ours stands on the second page of the list" was added); a wrong time of a post in the
feed; `EXPIRED` read as `not_public`.

**3. Faults of `src`:** none, so there is no new recorded answer. Where the rules for TPO2 say nothing, seven lines
`- TPO10S14b: for TPO2` stand in `docs/DECISIONS.md`, and one about the small Graph.

**4. Gate.** Exit 0 each: `tpo10-checks.mjs step TPO10S14b`, `tpo10-checks.mjs kpi` (38 of 38), and
`tools/verify.mjs --only typecheck`, `--only lint`, `--only check`.

Rule 14: nothing generic in this step.

## For the reviewer

- **What the caller's care hides.** The matrix of faults falls over none of these: an old `ready`, `refused` for a
  question, `not_found` for a publishing, "ready" while Meta works, `ours` wrong for others or without an application,
  `PUBLISHED` read as ready. Only the cases by hand hold them.
- **One planted fault this file does not see:** `reelState` calling a Reel expired or failed where the publishing phase
  says neither `not_started` nor `error` nor `in_progress` (such as `completed` without `publish_status`). I did not
  run other files against it; `test/facebook/reel.test.ts` has rows for such states.
- **One way to two posts is left, and no caller can see it.** The first publishing acts only after the second one went
  out, and Meta takes both. The random histories showed it with a first finish an hour late, so there `acts_late`
  stays at 5.5 minutes or less; the comment beside it says why. Whether Meta takes both are the open questions
  `ig_publish_twice` and `fb_reel_twice`.
- A Reel on its way to the Page is `unclear`, `unknown` in `readPrepare`, not a wait; that is held in the wire's own
  tests. The caller therefore asks again after a minute.
- Instagram ends as `found` without an id when the list cannot be read at the last look. The matrix expects a null id
  in exactly those histories.

Deviations:

- `test/graph/graph.ts` got the options `feedLacks`, `quietMs`, `forgetsPublished`, an `acts` for `tell`, and `visit`
  for Instagram. Without them it answers as before (`pretended.test.ts` is unchanged and passes).
- "A Reel in `unsure` without `ready`": its first video expires unpublished after a lost finish and the second is worked
  on for longer than five waits. After a sending that was only held off, `done` still holds the old `ready`.

Skipped: none.

Plan changes needed: none
