# TPO10S14b: The caller: no post twice

## Gate

As `TPO10-COMMON.md` section 4, with step `TPO10S14b`; besides `node autobuild/steps/tpo10-checks.mjs kpi`.

## Outcome

A caller that keeps every rule written for TPO2 sends through the two wires against the small Graph of TPO10S14, through every fault at every call, and never makes a post twice. Its own care hides faults of the wire, so the tests hold what the wire answered too, not only how it ended.

## Read

- `autobuild/steps/TPO10-COMMON.md`
- The caller's rules: `grep -niE '\bfor [^.:]*\bTPO2\b' docs/DECISIONS.md` (of TPO9S04, TPO9S08c, TPO10S07 to S08c, TPO10S12 and those that begin `- TPO10:`; where two differ, the later one)
- `packages/posts-wire-meta/test/graph/**`, `test/pretended.test.ts`, `test/lost.ts`; `packages/posts/src/wire.ts`; `packages/posts/src/stand-in/sending.ts`
- `docs/research/posting-meta.md`: single sections, where the small Graph needs a new answer. **Open `src/` only where a test fails, and to plant the faults**

## Owns

`packages/posts-wire-meta/test/caller.test.ts`, `test/graph/**`, new files under `test/recorded/`; `packages/posts-wire-meta/src/**` where a test shows a fault, with a test beside it; `docs/DECISIONS.md`.

## Do not change

- The paths under `protect` of this step; `test/pretended.test.ts` but to add. The caller of the 2,000 histories in `test/facebook/reel.test.ts` stays less careful than this one: it sees faults that this one hides.

## What is built

- **The caller in short**, in `test/caller.test.ts`:
  - `prepare` until null, then `publish` at once; on `unclear`, `accepted` or no answer it looks at 1, 5, 15 and 60 minutes;
  - the second step again only on `not_public` at two looks at least 5 minutes apart, so never at the look of minute 5, and through `prepare`;
  - found by the lines of TPO10S08c; at Facebook a fitting post with `ours` null is a suggestion to the person and no more;
  - anew from the first call only after `draft_gone`, or `not_found` while preparing; with `sentAt` set, at Instagram only after the list (step `media`) was read once more without a fit (with any fit nothing new is made and the end is unsure; a single one is the suggestion to the person, for nothing says that ours was published). A Reel at Facebook has no list: the state Meta names is enough. With `sentAt` null a Reel at Facebook is begun anew after the fifth wait too. The cap for all that is repeated while preparing is five;
  - `already_public` while preparing is looked for; so is, with `sentAt` set, a `refused`, a fifth wait or a reached cap there;
  - after `later` its wait, then on through `prepare` (`quota`: each hour, at most 24 times); `sign_in` before or at the first publishing ends as held and not there;
  - an error in answer to a look or to a second publishing, whatever its class, is no move.
- It writes down every request (`spoken` of `test/lost.ts`) and every answer as the wire read it.
- **One test for each form and fault**, for Facebook words, pictures, Reel, and Instagram picture, row, Reel: the fault at every call, with a kill after every call (`done` through JSON), with `secondPublish` as told (a Reel's at Facebook is the small Graph's own), and with `listedAfterMs` of 2 minutes; `acts_late` also with 5.5 minutes. **Doubled posts: 0**, counted by `standing(now)` over all accounts: nothing stands on another one. Every end agrees with it: found and there, refused or held and not there, or unsure. Each test names the end it expects (found, refused, held, unsure) as a word and does not work it out from the answers: a caller that ends everything as unsure never contradicts the network.
- **By hand**, for no shared case falls over it:
  - Reel, and Instagram's three, with `secondPublish: 'doubles'`: the first publishing acts 15 minutes and 1 second after it was sent, the look of minute 15 still says `not_public`, the next call comes 2 seconds later: `prepare` asks the state although `done` holds a `ready`, the answer is `already_public`, no second publishing goes out, one post, found. The same where a person sends again and the publishing acts after the look that comes first;
  - a Reel with `secondPublish: 'doubles'`: the first finish acts after the look of minute 15, and for 90 seconds Meta says only `processing_phase` `in_progress` beside `publishing_phase` `not_started`, with the upload complete: `readPrepare` answers a wait, no second finish goes out, then `already_public`, one post, found;
  - the same forms, with a container or Reel that never went out: the question for the state, and Instagram's for the limit, is refused once (100 without a subcode, 200) before the second publishing: **`readPrepare` answers `unclear`**, and one post is found;
  - the same forms: the first publishing acts between the last question and the second publishing, which the small Graph answers with 100/33: **`readPublish` answers `unclear`, `unknown`**, no draft is dropped, one post, found by the look;
  - an Instagram Reel that Meta works on for 7 minutes: after the fifth wait it is asked every 15 minutes, one container, one post;
  - a copy by somebody else, with our words or our link, before ours and alone: at Facebook never found, changed or deleted, whether Meta names the app or not, **nor suggested where `from` names a visitor and `application` is not ours**; at Instagram after `isPublic` one fit is taken only at the last look, two give no id; a post without text is found at Facebook alone;
  - our own post at Facebook: found where Meta leaves out `from`; where it leaves out `application`, or both, unsure, **with exactly this post as the suggestion**;
  - a person sends again: a look first, and while it cannot be read nothing goes out; a container 25 hours old that is public, one post; the same that says `EXPIRED` although it is public: the list is read, nothing new is made, unsure with this post as the suggestion; a Reel in `unsure` without `ready`, one finish;
  - a Reel whose state says `expired`, then `error`, beside a publishing `in_progress`, and is public at the next look: one post, one video begun; a Reel whose state says `published`, or that is being published, while it is prepared;
  - 401, 404 and 429, each with an empty body and with a page of HTML, at `publish`: it looks, as after a lost answer, and never sends blindly; code 506 after a lost sending: the look finds the first one.

## Done when

- The tests above pass for both wires, at least 80; the report counts tests, histories and doubled posts.
- A planted fault in `src` for each row is found by `test/caller.test.ts` alone, by what the row names (tried and restored; the report says which test fell):

  | Fault | Falls by |
  | --- | --- |
  | an old `ready` believed, at both networks | two posts, first case by hand |
  | `refused` said for a question after a sending | the answer of `readPrepare` |
  | `not_found` said for a publishing, at both networks | the answer of `readPublish` |
  | `draft_gone` or `refused` said for a Reel being published | two posts, or the end refused beside a post |
  | "ready" said for a Reel Meta still works on, with `sentAt` set | two posts, the case with 90 seconds |
  | `ours` false for a missing `application` | no suggestion |
  | `ours` true, then null, for a visitor's post | found, then suggested |

- Every fault of `src` that was found is repaired with a recorded answer or a test of its own. Where a rule for TPO2 does not say what to do, the careful way is taken and written as a line for TPO2 in `docs/DECISIONS.md`.
- The gate's commands exit 0; the package's tests stay under 60 s; the report has its `Verify:` line, and `Plan changes needed:` (or `none`).

## Out of scope

The sender, the database, two workers at once (TPO2).

## Review

As `TPO10-COMMON.md` section 5. Above all: does the caller keep each line for TPO2, and which fault does its care hide? Plant three faults of your own that let a post go out twice, or be taken for another's.
