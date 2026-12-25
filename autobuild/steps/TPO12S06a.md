# TPO12S06a: The whole wire on the pretended network

## Gate

As `TPO12-COMMON.md` section 4, with step `TPO12S06a`; besides `node autobuild/steps/tpo12-checks.mjs kpi` and `… facts`.

## Outcome

An independent pretended Google that loses, repeats and delays answers ends with no post doubled and none of ours given up (Q58.1204), for one company and for two.

## Read, in this order

0. **First compare** the contract with TPO9's head: `git fetch -q origin claude/final-build-tpo9-e; git diff HEAD origin/claude/final-build-tpo9-e -- packages/posts/src/stand-in/sending.ts packages/posts/src/stand-in/contract-beside.ts`. Only our `removedIsEmpty` and `someId` may differ; anything else goes into the report under `Finding for the keeper:`, and you work with the files as they are here.
1. `autobuild/steps/TPO12-COMMON.md`; `docs/research/posting-google.md`; `packages/posts-wire-google/test/recorded/*/{request,answer}.json`
2. `packages/posts/src/stand-in/{contract,contract-beside,sending,form}.ts`; of `network.ts` (1,000 lines) only `PretendedOptions` and, in `PretendedNetwork`, `handle` and `standing`; `packages/posts/test/stand-in/{sample,sending.test}.ts` lines 1 to 60; `packages/posts/src/wire.ts`; `docs/design/part-58.md`, section 6
3. **Only when `test/pretended/google.ts` is written:** `packages/posts-wire-google/src/**` and its tests

## Owns

`packages/posts-wire-google/**`; `docs/research/posting-google.md` (corrections with page and day); `docs/DECISIONS.md`. This step and TPO12S06b alone may change the run over recorded answers after TPO12S02, and only to make it stricter.

## Do not change

The paths under `protect` of this step. A fault of the pretended networks goes under `For TPO9:` with the smallest example; the case is then written by hand here, never skipped.

## What is built

- `test/pretended/google.ts`: a small Google in front of `createPretendedNetwork(rulesOf('google_business'), …)`. It reads a request in Google's form, hands the pretended network the same act in *its* form (`pretendedWire('google_business')` writes those requests) by **one** `handle`, so that a fault meets it once, and answers in Google's form. Written from the research page and the recorded files, importing nothing of `src/`: else both sides share one mistake.
- **Our own rule about headers is no answer of Google's:** a request without `x-goog-api-format-version: 2`, or with a body and no `content-type: application/json`, makes the small Google throw an `Error` with a sentence, so that the test fails; it is never turned into a 400.
- **It is strict:** an unknown host, path, method, query name, `updateMask`, member of a body, `CALL` with an address, an offer with `callToAction`, an offer or event without `event` or with fewer than the four fields of `schedule`, `STANDARD` with `event` or `offer`: 400 `INVALID_ARGUMENT`. A parent that is not the place's: 404. What the pretended network refuses with 403 becomes 403 `PERMISSION_DENIED`, 401, 404, 429 and 500 Google's tidy `error` object, half a body half of Google's.
- What has to be translated: ids `post-<n>` to `accounts/…/locations/…/localPosts/<n>` and back, also in `standing`; two levels of accounts from the flat list with parents; one place by its name (`GET /v1/locations/<Id>`, `readMask` required) to the `facts` of the pretended network, answered as a `Location` with the name and title of the place asked for; the numbers of a picture, which Google's request does not carry, from a table by address; `working` to `PROCESSING`; pages by token; a removal to `{}`; an empty list to `localPosts: []` (the form is not documented).
- `test/pretended.test.ts`:
  - `wireCases` for `google`, all of them, in two stages: at once, and with `worksForMs` 7 minutes and `listedAfterMs` 1 minute. The stage sets `removedIsEmpty` and `someId` (TPO12S01b): the first because Google documents `{}` for a removal that was done, the second because our wire refuses the id `p`. No case is left out, those of `facts` among them.
  - What the pretended network hides, for `wireCases` compares texts only: `standing()` shows link, picture, topic, heading, days, code and terms as planned, for each kind of post; ours found behind the first page; every place found when accounts and places take two pages each.
  - A caller in short: `publish` once; on `unclear` a look at 1, 5, 15 and 60 minutes; an error in answer to a look is no move; nothing is sent again by itself. A candidate `working` or `refused` whose link holds our `linkCode` is ours: its id is kept and asked by from then on, and `refused` ends the target. Words, words with a picture, and a picture without words, through every kind of fault at every call, with what is kept passed through JSON after every call. **Doubled posts: 0**, and every end agrees with `standing`: published and there, refused and not there, or unsure. Besides: a stage with `worksForMs` of 90 minutes (the id is kept, the post is never offered again), and one in which Google refuses (`REJECTED`): the pretended network has no such state, so the small Google holds it itself, by an option that names the text it refuses, and `standing` leaves that post out.
  - Two companies with two places and two tokens: everything one does, with every id of the other put in, leaves the other's place as it was.

## Three facts for the research page

You are the first step after TPO12S01 that owns `docs/research/posting-google.md`. Open the pages with the mode `page`, then add, with quote, page and day:

- under `### places`, from `https://developers.google.com/my-business/reference/businessinformation/rest/v1/accounts.locations/list`: "If the account is of type AccountType.PERSONAL, the response returns only locations directly owned by that account." Not said by any page: whether a place shared with a person as a manager appears; under `## For the live check` the question `- managed_places: is a place shared with a person as a manager in the list of that person's own account? (by hand)`.
- `### place`, a section of its own directly behind `### places`, in the form of the others, and a row in `## Pages`, from `https://developers.google.com/my-business/reference/businessinformation/rest/v1/locations/get` (its sentences stand in the brief of TPO12S03; read the page again). `Confirmed: yes` for request and answer; then `request.json` and `answer.json` of the key become `true` with this page and day. In `## Errors`, behind `404 NOT_FOUND at create`, the row `404 NOT_FOUND of a place`: `not_found`, `gone`, this page, the day, `no`, for the page names no error; so `error-404.json` stays `false`. Under `## For the live check`: `- place_by_name: is a place that no longer exists answered with 404 `NOT_FOUND` by its name? (by hand)` and `- place_no_right: is a place we lost the right to answered by its name with 403, not 404? (by hand)`.
- under `## Rules of use`, from `https://developers.google.com/my-business/content/basic-setup` and `…/content/faq`: the APIs must be enabled in our Cloud project; we call three of the seven (Google My Business API, My Business Account Management API, My Business Business Information API); a made-up profile cannot be used for a test.

## Done when

- The gate's commands exit 0; `kpi` prints `11 of 11 (100 %)`; the package's tests stay under 30 s.
- A planted fault in `src` for each of: a 500 read as `later`; `REJECTED` read as `published`; the link dropped; the second page of the list dropped; the second page of accounts dropped; a missing `summary` read as null: each is found by a test of this step (tried and restored; the report says which case fell).
- `facts` passes with the three additions (it fails until `### place` and its row are there). The report counts cases, histories and doubled posts.

## Out of scope

Every builder with foreign ids, broken answers, seams (TPO12S06b); the sender, the database, two workers at once (TPO2); a change of `packages/posts`.

## Review

As section 5 of the common file. Is the small Google kinder than the research page? Take five of its statements and see. Then play the caller of design section 6 with three histories the tests do not have.
