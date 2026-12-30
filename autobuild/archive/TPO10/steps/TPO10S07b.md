# TPO10S07b: The Facebook sending: versions, ends, other ids

## Gate

As `TPO10-COMMON.md` section 4, with step `TPO10S07b`.

## Outcome

A second reading of TPO10S05 found seven ways in which a sending to Facebook mixes two versions, never ends, or believes an answer that says nothing; the report of TPO10S07 names an eighth, at both networks (rule 8). After this step a sending that is taken up again carries the files it was begun with, comes to an end, and nothing unclear leads to a second Reel (Q58.1003, Q58.1004).

## Read

- `autobuild/steps/TPO10-COMMON.md`
- `packages/posts-wire-meta/src/{facebook/post,facebook/reel,instagram/post,errors,read,time}.ts`; `test/facebook/*.test.ts`; `test/recorded/requests.ts`
- `docs/research/posting-meta.md`: `fb.photo`, `fb.reel.start`, `fb.reel.upload`, `fb.reel.status`, `fb.reel.finish`
- `packages/posts/src/wire.ts` (`Prepared`, `WireWait`, `WireErrorClass`); `grep -n 'TPO9S04: for TPO2' docs/DECISIONS.md` (what the caller does with each answer)

## Owns

`packages/posts-wire-meta/src/facebook/{post,reel}.ts`; `src/instagram/post.ts` (`readMade`, rule 2, and `readPublish`, rule 8, nothing else); `src/time.ts` and `src/errors.ts` (new helpers only, nothing there changes); `test/facebook/{post,reel}.test.ts`, `test/instagram/post.test.ts`, `test/recorded/**`; `docs/DECISIONS.md`.

## Do not change

- The paths under `protect` of this step.
- The requests: address, headers and body stay sign for sign, and no `request.json` changes. The good run of a Reel stays four calls: begin, upload, state, finish.

## Interfaces

**The rule over all: an answer that is unclear stays unclear.** A new beginning by the wire, or a word that lets the caller begin anew (`not_found`, `draft_gone`), stands only where Meta names the end.

1. **Whose files.** `values.files` is the `mediaId`s of `t.media` in order, as JSON, as in `src/instagram/post.ts`; written with the first picture's id, and with a Reel's `video_id`. A `done` with a `photo.<i>` or a `draftId` whose `files` are missing or other ones is a `TypeError` in `prepare` and in `publish`: else the old picture goes out under the new price.
2. **A request that names only the account cannot find something of ours gone.** While preparing, `not_found` in answer to `fb.photo`, `fb.reel.start` and Instagram's `readMade` is `refused` with the same code; so is it in answer to `fb.post` without pictures (`readPublishPost(r, t)`). `not_found` would begin anew for ever, for it is a missing right. One exception: `-2/2207020` for the container of a row stays `not_found`, `draft_gone`, for there Meta names the children that expired.
3. **A failed upload has a way back, once.** `reelState` gets the state `upload_failed`: `video_status` `upload_failed`, or an `uploading_phase` with `status` `error` or an `error`/`errors` that says something, and nothing else in error. While preparing, with `t.sentAt` null and no `values.again`, everything is made anew: `draftId` and `keptUntil` null, `addresses` empty, `values` `{ again: '1' }` alone, as Instagram does. Else `refused`, `upload`.
4. **`gone`, `failed` and `upload_failed` only where the answer says that nothing was published:** `publishing_phase.status` `not_started` or `error`, or `publish_status` `error`. Otherwise null. The rows before stay first: `published` is `public`; a name nobody knows null; publishing `in_progress` `working`; complete without `publish_status` null. An answer with `video_status` alone, or a `publishing_phase` that is a text, so ends nothing.
5. **The state of another video.** An `id` in the answer that is not `draftId` makes it `unclear`; without an `id` the answer counts.
6. **`otherIds`** never holds the Page's own id: `readPublishReel(r, t, done)`.
7. **`publishReel`** throws a `TypeError` when `sent` or `ready` is missing.
8. **Nothing found at the publishing is `unclear`, `unknown`:** every `not_found` in answer to `ig.publish` (100/33, 803, `-2/2207020`), `fb.reel.finish`, and `fb.post` with pictures. While `sending`, `not_found` lets the caller drop the draft and begin anew. But it can answer a second publishing whose first one did go through, and the wire cannot tell the two apart: `t.sentAt` is set before the first already. The look decides: a container that expired says `EXPIRED` there, and is then made anew. Nothing is lost but a minute.

**When the state is asked** (`fb.reel.status`):

- **Before the finish.** `values.ready` is `t.now` and no longer `'1'`. At 60 seconds or more, or lying ahead of `t.now`, `prepareReel` asks again: after a lost finish *send it again* would else finish a second time.
- **Before a repeated upload** (Meta's page, "Get the Upload Status"). `values.begun` is `t.now` at the answer to the begin. While `sent` is missing, the upload is given out when `begun` is younger than 60 seconds; at 60 seconds or more, or lying ahead, the state is asked first:
  - upload complete: `sent` and `ready` are set, no second upload;
  - `unseen` with `uploading_phase.status` `not_started`: `begun` is `t.now`, and the upload goes out again;
  - else as in the table below; not complete is the wait.
- An `unclear` answer to the upload has a `retryAfterMs` of at least 60,000, so the state comes before the next upload.

| `reelState` | While preparing |
| --- | --- |
| `public` | `unclear`, `already_public` (the line for TPO2 of TPO10S07 holds for both networks) |
| `working` with publishing `in_progress`; null | `unclear`, `unknown` |
| `gone` | `not_found`, `draft_gone` |
| `failed` | `refused`, `media` |
| `upload_failed` | rule 3 |
| `unseen`, or `working` otherwise | ready when the upload is complete, else the wait |

Every `not_found` in answer to `fb.reel.status` (100/33, 803) is `unclear`, `unknown`: it can be a missing right, and a second Reel would stand beside the first. Only the state `gone` says `draft_gone`.

**For TPO2**, each a line in `docs/DECISIONS.md` and under `For TPO2:` of the report:

- `refused` in answer to a publishing, when an earlier one has no known end, also after a person sent it again: the target goes by `lost` to `unsure` and is looked for, never to `refused`. The wire cannot know of the earlier one.
- At Facebook too, a new version and `renew` after `refused` begin with `NOTHING_PREPARED`: the wire notices other files, not another alternative text or mark of a file already uploaded. Where an earlier sending has no known end, it is looked for first.
- The upload of a Reel without an answer is repeated after a minute at the earliest; the wire then asks before it uploads.
- A wait of a Reel means that the upload is not complete, and it can stay so for ever. After the fifth: with `sentAt` null begin with `NOTHING_PREPARED`, within the cap for what is repeated while preparing; with `sentAt` set it is no new beginning: the target goes to `unsure` and is looked for.

## Done when

- Rule 1: a picture replaced, two swapped, one more, one fewer, a Reel's file replaced, `files` missing: each throws in `prepare` and in `publish`; a `done` stopped after every call and put back through JSON goes on with the same files.
- Rule 2: 100/33 and 803 at the first and at a later picture, at a Reel's begin, at a child, at a container of one picture, of a row and of a Reel, and at a post of words are `refused` with their code; `-2/2207020` at a row's container is `not_found`. A recorded `error-<case>.json` for `fb.photo`, `fb.reel.start` and `ig.child`.
- Rule 3: both forms of the failed upload begin anew once, the second time `refused`, `upload`; with `sentAt` set the first time already; a failed processing beside it is `failed`. Rule 4: every row of the table in `test/facebook/reel.test.ts` once with publishing `not_started`, once without the phase, once with the phase as a text; `expired` and `error` beside publishing `in_progress`, complete and `error`.
- Rules 5 to 7: another `id`, the same, none; a `post_id` that is the Page, the video, another; `publishReel` without `sent`, without `ready`, without both.
- Rule 8: the three codes at each of the three requests, with `sentAt` null, just now and an hour old, and with a wait named by a header; a container published by a first call without an answer, the second one answered 100/33: `unclear`, then the look finds it, and no second container is made.
- `ready` and `begun` 59 and 60 seconds old and lying ahead; an old one of each answered by every row, by 100/33 and by 803; a lost upload that Meta did carry out: no second upload; one it did not: exactly one more; a finish without an answer, then sent again ten minutes later: the next call is the state.
- **Histories:** a small caller in `test/facebook/reel.test.ts` (the lines of TPO9S04 and those above) and a small Meta that keeps uploads and Reels, 2,000 histories with a fixed seed: answers lost before and after the act, a finish that acts minutes later, states that contradict each other, a person who sends again. **Never two Reels, and each history ends within 200 calls while preparing.**
- Old tests change only so, each reason in `docs/DECISIONS.md`: `done` holds `files`, `begun` and the time in `ready`; `published` has the code `already_public`; the rows without a publishing phase that were `gone` or `failed` are null; `upload_failed` with nothing else in error has its own state; an `unclear` upload names its wait; 100/33 and `-2/2207020` at `media_publish` are `unclear` (`test/instagram/post.test.ts`); two readers take the plan. None is removed.
- The gate's commands exit 0; the report has its `Verify:` line.

## Out of scope

The look (TPO10S08); resuming an upload by `offset` (Meta's page has it for a file sent as bytes); the counting of what is repeated (TPO2).

## Review

As `TPO10-COMMON.md` section 5. Above all: is there an answer, or an order of answers, after which a second Reel is begun beside one that is public or on its way, and is there one after which a sending never ends? Write ten histories of your own.
