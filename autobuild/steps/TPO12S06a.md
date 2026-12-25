# TPO12S06a: The whole wire on the pretended network

## Gate

As `TPO12-COMMON.md` section 4, with step `TPO12S06a`; besides `node autobuild/steps/tpo12-checks.mjs kpi` and `… facts`.

## Outcome

An independent pretended Google that loses, repeats and delays answers ends with no post doubled and none of ours given up (Q58.1204), for one company and for two.

## Read, in this order

0. **First compare** the contract with TPO9's head: `git diff ec29d6a12 HEAD -- packages/posts` (the last merged state of TPO9) shows only what belongs to `removedIsEmpty` and `someId`; `git fetch -q origin claude/final-build-tpo9-e; git diff ec29d6a12 origin/claude/final-build-tpo9-e -- packages/posts/src` shows what TPO9 changed since. Anything else in the first, and all of the second that a wire has to follow, goes into the report under `Finding for the keeper:`, and you work with the files as they are here. A later merge of TPO9 named in `docs/DECISIONS.md` takes the place of `ec29d6a12`.
1. `autobuild/steps/TPO12-COMMON.md`; `docs/research/posting-google.md`; `packages/posts-wire-google/test/recorded/*/{request,answer}.json`
2. `packages/posts/src/stand-in/{contract,contract-whole,contract-beside,codes,sending,form}.ts`; of `network.ts` (1,000 lines) only `PretendedOptions` and, in `PretendedNetwork`, `handle` and `standing`; `packages/posts/test/stand-in/{sample,sending.test}.ts` lines 1 to 60; `packages/posts/src/wire.ts`; `docs/design/part-58.md`, section 6
3. **Only when `test/pretended/google.ts` is written:** `packages/posts-wire-google/src/**` and its tests

## Owns

`packages/posts-wire-google/**`; `docs/research/posting-google.md` (corrections with page and day); `docs/DECISIONS.md`. This step and TPO12S06b alone may change the run over recorded answers after TPO12S02, and only to make it stricter.

## Do not change

The paths under `protect` of this step. A fault of the pretended networks goes under `For TPO9:` with the smallest example; the case is then written by hand here, never skipped.

## What is built

- `test/pretended/google.ts`: a small Google in front of `createPretendedNetwork(rulesOf('google_business'), …)`. It reads a request in Google's form, hands the pretended network the same act in *its* form (`pretendedWire('google_business')` writes those requests) by **one** `handle`, so that a fault meets it once, and answers in Google's form. Written from the research page and the recorded files, importing nothing of `src/`: else both sides share one mistake.
- **Our own rule about headers is no answer of Google's:** a request without `x-goog-api-format-version: 2`, or with a body and no `content-type: application/json`, makes the small Google throw an `Error` with a sentence, so that the test fails; it is never turned into a 400.
- **It is strict:** an unknown host, path, method, query name, `updateMask`, member of a body, `CALL` with an address, an offer with `callToAction` (Google only ignores it; our wire may not send it), an offer or event without `event` or with fewer than the four fields of `schedule`, `STANDARD` with `event` or `offer`: 400 `INVALID_ARGUMENT`. A parent that is not the place's: 404. What the pretended network refuses with 403 becomes 403 `PERMISSION_DENIED`, 401, 404, 429 and 500 Google's tidy `error` object, half a body half of Google's.
- What has to be translated: ids `post-<n>` to `accounts/…/locations/…/localPosts/<n>` and back, also in `standing`; two levels of accounts, each request for either through one `handle` of the flat list, which says how the token and a fault stand, while accounts and places themselves come from a table of the small Google by token; one place by its name (`GET /v1/locations/<Id>`, `readMask` required) to the `facts` of the pretended network, answered as a `Location` with the name and title of the place asked for; the numbers of a picture and its `mediaId`, which Google's request does not carry, from a table by address; an offer's `redeemOnlineUrl` to `options.redeem_at`, never to the link, and back in the list and in `look.one` (which kind a post is the small Google remembers by its id); `working` to `PROCESSING`; pages by token: the pretended network gives 3 posts a page however many are asked for, and is asked with a `since` far back, for Google's list has none; a removal to `{}`; an empty list to `localPosts: []` (the form is not documented).
- `test/pretended.test.ts`:
  - `wireCases` for `google`, all of them, in two stages: at once, and with `worksForMs` 7 minutes and `listedAfterMs` 1 minute. Each case is a test of its own under its own name (86 a stage on 25 December 2026). The stage sets
    - `removedIsEmpty` and `someId` (`accounts/…/locations/…/localPosts/1`; TPO12S01b): the first because Google documents `{}` for a removal that was done, the second because our wire refuses to build with the id `p`;
    - `accounts`: the ids of **all** places its token reaches: two Google accounts on two pages of accounts, one of them with two pages of places. No place stands under both, for the contract refuses an account that comes twice (that the wire hands out both is tested in TPO12S03). A second company, with a token, an account and places of its own, stands in the same network and not in `accounts`: the case counts, so a place of the other company would show.
    - No case is left out, those of `facts` and of `accounts` among them.
  - What `wireCases` does not compare. They hold the text, the link, the files by `mediaId` and an offer's answers against what was sent, and follow every list to a second page; `standing` of the stage has to tell all of that. By hand here: the button (`learn_more` by itself, `book`, `call`), an event with heading and days, the language, `LookPost.link` of a post and of an offer, name, address and `blocked` of the places.
  - A caller in short: `publish` once; on `unclear` a look at 1, 5, 15 and 60 minutes; an error in answer to a look is no move; nothing is sent again by itself. A candidate `working` or `refused` whose link holds our `linkCode` is ours: its id is kept and asked by from then on, and `refused` ends the target. Words, words with a picture, a picture without words, an offer whose `redeem_at` holds the code, and an offer without an address (found by its text alone), through every kind of fault at every call, with what is kept passed through JSON after every call. **Doubled posts: 0**, and every end agrees with `standing`: published and there, refused and not there, or unsure. Besides: a stage with `worksForMs` of 90 minutes (the id is kept, the post is never offered again), and one in which Google refuses (`REJECTED`): the pretended network has no such state, so the small Google holds it itself, by an option that names the text it refuses, and `standing` leaves that post out.
  - Two companies with two places and two tokens: everything one does, with every id of the other put in, leaves the other's place as it was.

## Four facts for the research page

You are the first step after TPO12S01 that owns `docs/research/posting-google.md`. Open the pages with the mode `page`, then add, with quote, page and day:

- under `### places`, from `https://developers.google.com/my-business/reference/businessinformation/rest/v1/accounts.locations/list`: "If the account is of type AccountType.PERSONAL, the response returns only locations directly owned by that account." Not said by any page: whether a place shared with a person as a manager appears; under `## For the live check` the question `- managed_places: is a place shared with a person as a manager in the list of that person's own account? (by hand)`.
- `### place`, a section of its own directly behind `### places`, in the form of the others, and a row in `## Pages`, from `https://developers.google.com/my-business/reference/businessinformation/rest/v1/locations/get` (its sentences stand in the brief of TPO12S03; read the page again). `Confirmed: yes` for request and answer; then `request.json` and `answer.json` of the key become `true` with this page and day. In `## Errors`, behind `404 NOT_FOUND at create`, the row `404 NOT_FOUND of a place`: `not_found`, `gone`, this page, the day, `no`, for the page names no error; so `error-404.json` stays `false`. Under `## For the live check`: `- place_by_name: is a place that no longer exists answered with 404 `NOT_FOUND` by its name? (by hand)` and `- place_no_right: is a place we lost the right to answered by its name with 403, not 404? (by hand)`.
- under `## Pages that differ`, at the line of the guide's "Call to action" example (an `OFFER` with a `callToAction`, `https://developers.google.com/my-business/content/posts-data`, against the reference): that `@erp/posts` and the wire follow the reference, and what changes if a button is shown on an offer after all: `choices.0.link` and `choices.1.unless` with their two `sources` leave `packages/posts/src/rules/google_business.json` (TPO9's file: chain E), and the refusals of an offer leave `src/post.ts`; the address then stands in the button **and** in `redeemOnlineUrl`. Under `## For the live check`, before the first line `(by hand)`: `- offer_button: does an offer keep the button `callToAction` that was sent with it? (live tool)`; at the end: `- offer_button_shown: is that button shown to a customer on the profile? (by hand)`. Only the second one changes the rule file: a field Google keeps may still be ignored.
- under `## Rules of use`, from `https://developers.google.com/my-business/content/basic-setup` and `…/content/faq`: the APIs must be enabled in our Cloud project; we call three of the seven (Google My Business API, My Business Account Management API, My Business Business Information API); a made-up profile cannot be used for a test.

## Done when

- The gate's commands exit 0; `kpi` prints `11 of 11 (100 %)`; the package's tests stay under 30 s.
- A planted fault in `src` for each of: a 500 read as `later`; `redeem_at` not sent; `REJECTED` read as `published`; the link dropped; the second page of the list dropped; the second page of accounts dropped; a missing `summary` read as null: each is found by a test of this step (tried and restored; the report says which case fell).
- `facts` passes with the four additions (it fails until `### place`, its row and the questions are there). The report counts cases, histories and doubled posts.

## Out of scope

Every builder with foreign ids, broken answers, seams (TPO12S06b); the sender, the database, two workers at once (TPO2); a change of `packages/posts`.

## Review

As section 5 of the common file. Is the small Google kinder than the research page? Take five of its statements and see. Then play the caller of design section 6 with three histories the tests do not have.
