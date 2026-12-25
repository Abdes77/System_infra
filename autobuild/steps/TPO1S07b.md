# TPO1S07b · Uploads through the door

## Outcome

A file can be uploaded to the address a network handed out for exactly this target, and to no other; such an address lets anybody upload,
so it is treated like a secret, and no caller ever sees it.

## Read

- docs/design/part-58.md 7.2, "An upload to an address the network returned" and "Size and time"; section 6, points 2 to 5
- packages/posts/src/wire.ts (`uploadOf`, `bodyOf`, `Prepared`, `WireWait`, `PublishAnswer`), files.ts (parts); packages/posts/src/stand-in/wire.ts lines 60 to 90 and 215 to 295; packages/posts/test/walk/meta.ts lines 125 to 165, others.ts lines 185 to 225
- packages/server/src/posts/upload-box.ts (TPO1S07e), transport.ts (TPO1S07), answers.ts; packages/server/src/connectors/send/request.ts (`checkRequest`, `checkContentType`, `UploadPlace`)

## Owns

- packages/server/src/posts/uploads.ts; the branch for `upload` and `uploadOf` in transport.ts; packages/server/test/posts/uploads.test.ts
- packages/server/test/adapters/max-request-bytes.test.ts: `mayName` gets one more file, `posts/uploads.ts`, by its full name (and the title)

## Do not change

- packages/posts/**; packages/server/src/connectors/send/**, posts/upload-box.ts (a fault there: report it).

## What to build

- **`sendForChannel` takes `upload: { targetId, box, bytesOf }` beside `ask`, for `prepare` and `publish` only** (the last part can be what publishes: `lastPartPublishes` in packages/posts). The wire chooses its next step by `done.addresses` and builds the upload from it. So after status, switch and seal, and **before the request is built**, the door opens the box with the
  `channelId` **of this call** and the network of its row (`openPrepared`) and gives the wire that copy of `done`. `prepared_mixed` and `not_available` are `not_sent` without the alarm, `wrong_account` with it; nothing leaves.
- With `prepare` and `publish`, a plan with media and without `upload` is a `TypeError`: the wire would begin the file anew. **`look` takes the plan with its media, never `upload`**, and its `done` has `addresses` empty.
- **What the door answers for these two**: `ready` (nothing left to prepare), `not_sent`, `lost`, or `answered` with `status` and exactly one of `prepared` (`done` with `addresses` empty, and its new box), `wait` (`ms`, `most`; `done` and box stay as they are), `published` (the `PublishAnswer`), or `error`. **`answered` also carries `tokenSince`**, as every answer of TPO1S07 does (null for an upload without the token), and so does a `not_sent` with `error`: TPO1S09 compares it. The door reads the answer itself, with `readPrepare` or `readPublish` and the same
  copy (the contract: "the answer to exactly `prepare(t, done)`"). `error` is what that reader says, not `errorOf` alone, which is null for every 2xx, passed through `answers.ts`; `unclear` is `lost`. **Neither body nor headers are handed out**: YouTube's address comes in `location`.
- **Once the request has left, nothing is thrown**: a reader that throws, an address that is not good and a box that cannot be sealed are `lost`; the old `done` and box stay valid. **An address may not leave beside the box**: when `namesAddress` finds one of the old or the new box, or any other at the upload place, in anything the door would hand out, the answer is `lost`, with one log line of our ids only.
- **The server, not the wire, decides that it is an upload**: the address is, sign for sign, `addresses[key]` of the opened box, before and after the copy. `uploadOf` without a box is not sent. The network's row (`uploadPlaceOf`, TPO1S07e) goes to `checkRequest` as `upload` and says whether the token goes along; where it does not, any secret is refused. Facebook's Reel has `uploadOf`, the token of the row's
  own Page and a JSON body, **no `bodyOf`**. An upload names no account: it passes the check of the account by this proof only; all other checks hold. Method and size are bounded, no redirect is followed.
- **`bytesOf(part)`** is the caller's function that reads a piece by the tenant's handle. Asked once a call, only for a request with `bodyOf`, before the slot. **First** `mediaId` must be one of `ask.plan.media` and `0 <= from < to <= bytes` of that file, whole numbers: else `wrong_account`, and nothing is read; a wrong wire could send another file of the same company. A throw or another
  length than `to - from`: not sent. The sender gets bytes, never `bodyOf`, `uploadOf` or `account`.
- **A form in parts**: `bodyOf` without `uploadOf` passes **only for a network in a closed table of `uploads.ts`** (X alone, on its API host; the seam can add one with `form`, TPO1S07d), only as `multipart/form-data`, and only when `before` and `after` name no account (and no `{{secret:`: `bad_text` when the plan holds it, as in TPO1S07d), by the words accounts.ts knows for any network (`urn:li:organization:`, `page_id`, `from`, `target_id`, `ids`). At every other network
  it is `wrong_account`, before `bytesOf` is asked: such a request has no `body`, so our reader of accounts sees nothing, and a wrong wire of LinkedIn could post as another organisation of the same person. `checkRequest` takes JSON only, but for its `upload` place. After its own checks of the form the door gives that request's own host and path as this place; `connectors/send` stays as it is. More checks: `before` and `after` name no `access_token`, `method` or `batch`, read by `memberName`, with and without quotation marks
  and as `name*=`; the boundary of the content type stands in them only: **bytes that hold `--<boundary>` are refused**, since a wire is pure, its boundary can be guessed, and a customer's file could add a member to the form.
- **The larger body.** Above 262,144 bytes the gate wants `maxRequestBytes` in its policy, and `max-request-bytes.test.ts` allows that word under `advertising/` and in `adapters/egress.ts` only. `uploads.ts` alone reads it from the wire's request and gives `transport.ts` the `bodyLimit` and the `bodyPolicy`, only for a request with `bodyOf`, at most 6,291,456.
  **This is no weakening** (DECISIONS line, and in both reports): the test is there so that no code raises the gate's limit that does not check whose request it is. It allows one more file by name, behind the door's checks, no folder and no pattern. Its planted cases stay, and `posts/transport.ts`, `posts/uploads/other.ts` and `posts/fake/wire.ts` join them as offenders.
- **401 without a token** (`answers.ts`, TPO1S07d), by its status alone, also when the wire says `unclear`: at `prepare` `refused`, `address_gone`; at `publish` `lost`. Never `sign_in`.
- No log line, error, report or row holds the address or its path, also not through `EgressError.call.path`.
- Tests that send bytes through the seam use `vendor: 'linkedin'`: at `meta` the sender reads every body as JSON, and no wire of Meta sends bytes.
- `Plan changes needed:` has a line for TPO2: the claim (`sending`) is committed before `publish` is called, which this step cannot see to; `address_gone` begins that file anew; `lost` at `publish` is `unsure`; `status` is for `post_attempts` (5814). And one for TPO8, TPO10, TPO11 and the tracks of TikTok, X and YouTube: an address stands in `addresses` and nowhere else.

## Verify on this machine

- First `pg_ctlcluster 16 main start`. The gate does not run the full verify (`autobuild/CHAIN_C.md`, difference 8). You run it once, when your work and your lines in `docs/DECISIONS.md` are complete, with the machine to itself, **in parts**: the whole took 111 minutes here with two test workers (6,673 s), and a background command lasts 120 at most, so **expect it to be cut off once**; that is no failure.
  `mkdir -p .tmp; node autobuild/steps/tpo1-verify.mjs TPO1S07b >> .tmp/verify-TPO1S07b.log 2>&1; echo "exit $?" >> .tmp/verify-TPO1S07b.log`, as a background command with a timeout of 7,200,000 ms. It is the gate GitHub runs: typecheck, lint, check, and every test file once, in eight shards. Wait with foreground commands of under ten minutes: `timeout 590 sh -c 'while pgrep -f "[t]po1-verify.mjs TPO1S07b" >/dev/null; do sleep 10; done'; tail -3 .tmp/verify-TPO1S07b.log`.
  **Only a run that was cut off goes on** (time limit, restart, signal): nothing runs any more and the log does not end with an `exit` line, or ends with `exit 143`. Start the same command again: it goes on with the missing parts, and repeats nothing that is green. **A red part makes the whole run red**: repair, then all parts again, never one part until it is green. A change of a file or a package begins anew too. Only at `exit 0`, copy its last line, which begins with `Verify: exit 0, in parts`, into `autobuild/reports/TPO1S07b.md`, alone on its line.
- **When your prompt says that the full verify is shared** (with TPO1S07c; `autobuild/RUN.md`, "One full verify for a group"), do not run it. Run the commands this step's gate has, and the tests of every package you touched, and write in the place of its line `Verify: shared, not run by the builder`. The track session runs it once on the commit that holds the whole group, after the reviews, and puts the line in. The reviewer then starts none either. Without that sentence in your prompt you run it yourself, as above.
- While you work, run independent quick suites together. A test or script of yours should end in about a minute where it stays reliable.
- A failing test this step can have caused is repaired in the code. One it cannot touch, and that passes alone, and is of a known kind (order 591), is named in the report; then the **whole** run is started again, once, by the same command with `--again "<test file>: <why>"` behind the step's name. Red once more: it is not green, and the step is not done. Known:
  `packages/server/test/limits/import-start.test.ts` on a fresh `erp_test` (run `pnpm test tools/seed/platform.test.ts` once before). No limit is raised, no test loosened,
  skipped, dropped or retried. Leave no process running.
- You may add lines to `docs/DECISIONS.md`, at the end, under `## Final build, track TPO1`: `- TPO1S07b: <choice and why>`.
- Your report has these lines, each starting its line, repeated for each item, with `none` when there is nothing: `Open points:`, `For Fable:`, `For the live check:`, `Plan changes needed:`. Later
  steps read only them.

## For the reviewer

- You have not seen the work. Read the diff against this brief. For what the whole-branch review (TPO1S18, Fable) should look at again, write one line each: `For Fable: …`. Try to send bytes, or a token, to a host of your choice: through the box, the key, the copy of the request, a redirect.
- **This brief's rule for the verify command holds, not the one in `autobuild/RULES.md`** (a full run takes about 111 minutes here). If you changed something, run this step's commands and the tests of the packages you
  touched, and write one line into `autobuild/reports/TPO1S07b.review.md`: the last line of a full run in parts (`node autobuild/steps/tpo1-verify.mjs TPO1S07b.review`, by the builder's rules), else `Verify: not run, <the commands you ran>`. A full run only when you changed
  `packages/egress`, `packages/db` or `packages/config`, or when the builder's log is missing and its report leaves doubt.
- List every changed frozen file by its full path, with your verdict. Write `Open points:` and `For Fable:` lines into your report too, each starting its line.

## Done when

- with the pretended networks a video in several parts, one network whose last part publishes, and pictures after each other: `prepare` until `ready`, then `publish`, `done` and box stored as JSON between two calls: every file is begun once, and no address, whole or as path, stands in what the door answers; `wait` keeps the box; `look` for a post with a video is answered. The real `google`, a post with a picture: `prepare` is `ready` and sends nothing, `publish` gives `published`; its 404: `error` `refused`, `place_gone`; its 503: `lost`
- 200 with half a body, at `prepare` and at `publish`; a reader that throws; an address that is not good; sealing that fails; a wire that keeps the address in `values` or `draftId`, also there alone, or gives it in `location`: `lost`, no throw, no address in the answer, and the old `done` and box go through again
- `done` and box of two answers mixed, an emptied box, the box of C1 with `channelId` C2 (C1 active and paused), B's box in A's call: nothing at the gate
- media without `upload`, `upload` with `look`: `TypeError`; `bytesOf` that throws or gives one byte less; a `mediaId` outside the plan, `from` = `to`, `to` over the size, 0.5: nothing sent, for the last four nothing read either; not asked without `bodyOf`
- the Reel of `test/walk/meta.ts` passes with the Page's token; X's form of `test/walk/others.ts`, through the seam and without a price, arrives byte for byte; with a file that holds the boundary, `name=access_token`, `name*=utf-8''access%5Ftoken`, `name="ACCESS_TOKEN[0]"`, or a member `page_id` it is refused; LinkedIn and Google with `bodyOf` on an API host, another account in `before`, also as a form: nothing sent, nothing read, one alarm
- refused when sent: one sign more, less or in other case; the key of another file; `uploadOf` with a secret, or on an API host, where the row does not allow it; an API request to an upload host; 302 to a private address is answered, not followed
- 6,291,456 bytes pass, one more does not; without `bodyOf` 262,145 are refused; `max-request-bytes.test.ts` finds the three new offenders
- 401 to an upload without a token: `address_gone` at `prepare`, `lost` at `publish`, the channel stays `active`, no renewal, `tokenSince` null; with the token, at both: `tokenSince` of the token that went out; keys missing: `not_available`, no alarm, nothing at the gate
- every `EgressErrorCode` with a marked `call.path`: the mark is in no error (`cause`, `showHidden`), log or report

## Out of scope

- Storing `prepared`, choosing files, making shapes (TPO2).
