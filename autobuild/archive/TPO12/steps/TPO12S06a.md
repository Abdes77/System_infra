# TPO12S06a: A small Google, and the shared cases

## Gate

As `TPO12-COMMON.md` section 4, with step `TPO12S06a`; besides `node autobuild/steps/tpo12-checks.mjs kpi` and `… facts`.

## Outcome

An independent, strict pretended Google that loses, repeats and delays answers stands, and the whole wire passes every shared case against it, for one company and for two. The caller that sends, looks and sends again plays against it in TPO12S06a2.

## Read, in this order

0. **First compare** the contract with TPO9's head: `git diff ec29d6a12 HEAD -- packages/posts` (the last merged state of TPO9) shows only what belongs to `removedIsEmpty` and `someId`; `git fetch -q origin claude/final-build-tpo9-e; git diff ec29d6a12 origin/claude/final-build-tpo9-e -- packages/posts/src` shows what TPO9 changed since. Anything else in the first, and all of the second that a wire has to follow, goes into the report under `Finding for the keeper:`, and you work with the files as they are here. A later merge of TPO9 named in `docs/DECISIONS.md` takes the place of `ec29d6a12`.
1. `autobuild/steps/TPO12-COMMON.md`; `docs/research/posting-google.md`; `packages/posts-wire-google/test/recorded/*/{request,answer}.json`
2. `packages/posts/src/stand-in/{contract,contract-whole,contract-beside,codes,sending,form}.ts`; of `network.ts` (1,000 lines) only `PretendedOptions` and, in `PretendedNetwork`, `handle` and `standing`; `packages/posts/test/stand-in/{sample,sending.test}.ts` lines 1 to 60; `packages/posts/src/wire.ts`
3. **Only when `test/pretended/google.ts` is written:** `packages/posts-wire-google/src/**` and its tests

## Owns

`packages/posts-wire-google/**`; `docs/research/posting-google.md` (corrections with page and day); `docs/DECISIONS.md`. This step and TPO12S06b alone may change the run over recorded answers after TPO12S02, and only to make it stricter.

## Do not change

The paths under `protect` of this step. A fault of the pretended networks goes under `For TPO9:` with the smallest example; the case is then written by hand here, never skipped.

## What is built

- `test/pretended/google.ts`: a small Google in front of `createPretendedNetwork(rulesOf('google_business'), …)`. It reads a request in Google's form, hands the pretended network the same act in *its* form (`pretendedWire('google_business')` writes those requests, but for `facts`, which it does not have: `GET https://<its hosts[0]>/facts?account=<place>` with its `authorization` header, written by hand, op `accounts`) by **one** `handle`, so that a fault meets it once, and answers in Google's form. Written from the research page and the recorded files, importing nothing of `src/`: else both sides share one mistake.
- **Our own rule about headers is no answer of Google's:** a request without `x-goog-api-format-version: 2`, or with a body and no `content-type: application/json`, makes the small Google throw an `Error` with a sentence, so that the test fails; it is never turned into a 400.
- **It is strict:** 400 `INVALID_ARGUMENT` for each of these, before anything is handed on (a fault that waits is then not used up). One test each, its name with `[strict]`, twelve in all: an unknown host; path; method; query name; another `updateMask`; an unknown member of a body; `CALL` with an address; an offer with `callToAction` (Google only ignores it; our wire may not send it); an offer or event without `event`; one of the four fields of `schedule` missing; `STANDARD` with `event` or `offer`; and a parent that is not the place's, which is 404. What the pretended network refuses with 403 becomes 403 `PERMISSION_DENIED`, 401, 404, 429 and 500 Google's tidy `error` object with its `retry-after`, half a body half of a right answer of Google's.
- What has to be translated: ids `post-<n>` to `accounts/…/locations/…/localPosts/<n>` and back, also in `standing`; two levels of accounts, each request for either through one `handle` of the flat list, which says how the token and a fault stand, while accounts and places themselves come from a table of the small Google by token; one place by its name (`GET /v1/locations/<Id>`, `readMask` required) to the `facts` of the pretended network, answered as a `Location` with the name and title of the place asked for; the numbers of a picture and its `mediaId`, which Google's request does not carry, from a table by address; an offer's `redeemOnlineUrl` to `options.redeem_at`, never to the link, and back in the list and in `look.one` (**which kind a post is, its topic, answers and button, is read by its id from `standing` of the pretended network at an instant years ahead, never remembered from the answer to the create**: after `lost_after`, `server_after`, `unreadable_after` and `acts_late` that answer has no id, and `standing` of now hides a post that is still working; tried: with kinds remembered, a wire that never reads `redeemOnlineUrl` still finds every lost offer); `working` to `PROCESSING`; pages by token: the pretended network gives 3 posts a page however many are asked for, and is asked with a `since` far back, for Google's list has none; a removal to `{}`; an empty list to `localPosts: []` (the form is not documented).
- Two options, which TPO12S06a2 needs:
  - `refuses`: the text of a post Google refuses. The pretended network has no such state, so the small Google holds it itself: the create, `look.one` and the list say `REJECTED`, and `standing` leaves that post out.
  - `isOldestFirst`: the list the other way round, for no page names its order (`look_order`) and the pretended network always names the newest first. One `handle` of the list says how the token and a fault stand; the posts come from `standing` years ahead, three a page: a post was made at its `at` less `worksForMs`, and is listed `listedAfterMs` later.
- `test/pretended.test.ts`. **Words in square brackets stand in the names of the tests exactly so: mode `step` looks for each.**
  - `wireCases` for `google`, all of them, in two stages: `[at once]`, and `[7 minutes]` with `worksForMs` 7 minutes and `listedAfterMs` 1 minute. Each case is a test of its own under its own name behind that of its stage (86 a stage, counted on 25 December 2026 with a wire made for the trial, all green and under a second). The stage sets
    - `removedIsEmpty` and `someId` (`accounts/…/locations/…/localPosts/1`; TPO12S01b): the first because Google documents `{}` for a removal that was done, the second because our wire refuses to build with the id `p`;
    - `accounts`: the ids of **all** places its token reaches: two Google accounts on two pages of accounts, one of them with two pages of places. No place stands under both, for the contract refuses an account that comes twice (that the wire hands out both is tested in TPO12S03). A second company, with a token, an account and places of its own, stands in the same network and not in `accounts`: the case counts, so a place of the other company would show.
    - No case is left out, those of `facts` and of `accounts` among them.
  - What `wireCases` does not compare. They hold the text, the link, the files by `mediaId` and an offer's answers against what was sent, and follow every list to a second page; `standing` of the stage has to tell all of that. By hand here: `[button learn_more]` (by itself, with a link), `[button book]`, `[button call]`; `[event]` with heading and days; `[language]` (the pretended form has none: the small Google keeps the `languageCode` of each create by the post's number, the id that `standing` years ahead newly names after that `handle`, and gives it back in the look by id and in the list); `LookPost.link` `[link of a post]` and `[link of an offer]`, **both read from the list after a lost answer** and once more from the list after an answer that came (`externalId` null: a look by id names no link); `[places]`: name, address and `blocked`.
  - The small Google itself: `[headers]` (our own rule throws); `[refused text]`: by id and in the list `refused`, and not in `standing`; `[oldest first]`: the wire reads the same seven posts in both orders, ours on the last page.
  - `[two companies]` with two places and two tokens: everything one does, with every id of the other put in, leaves the other's place as it was.

## Four facts for the research page

You are the first step after TPO12S01 that owns `docs/research/posting-google.md`. Open the pages with the mode `page`, then add, with quote, page and day:

- under `### places`, from `https://developers.google.com/my-business/reference/businessinformation/rest/v1/accounts.locations/list`: "If the account is of type AccountType.PERSONAL, the response returns only locations directly owned by that account." Not said by any page: whether a place shared with a person as a manager appears; under `## For the live check` the question `- managed_places: is a place shared with a person as a manager in the list of that person's own account? (by hand)`.
- `### place`, a section of its own directly behind `### places`, in the form of the others, and a row in `## Pages`, from `https://developers.google.com/my-business/reference/businessinformation/rest/v1/locations/get` (its sentences stand in the brief of TPO12S03; read the page again). `Confirmed: yes` for request and answer; then `request.json` and `answer.json` of the key become `true` with this page and day. In `## Errors`, behind `404 NOT_FOUND at create`, the row `404 NOT_FOUND of a place`: `not_found`, `gone`, this page, the day, `no`, for the page names no error; so `error-404.json` stays `false`. Under `## For the live check`: `- place_by_name: is a place that no longer exists answered with 404 `NOT_FOUND` by its name? (by hand)` and `- place_no_right: is a place we lost the right to answered by its name with 403, not 404? (by hand)`.
- under `## Pages that differ`, at the line of the guide's "Call to action" example (an `OFFER` with a `callToAction`, `https://developers.google.com/my-business/content/posts-data`, against the reference): that `@erp/posts` and the wire follow the reference, and what changes if a button is shown on an offer after all: `choices.0.link` and `choices.1.unless` with their two `sources` leave `packages/posts/src/rules/google_business.json` (TPO9's file: chain E), and the refusals of an offer leave `src/post.ts`; the address then stands in the button **and** in `redeemOnlineUrl`. Under `## For the live check`, before the first line `(by hand)`: `- offer_button: does an offer keep the button `callToAction` that was sent with it? (live tool)`; at the end: `- offer_button_shown: is that button shown to a customer on the profile? (by hand)`. Only the second one changes the rule file: a field Google keeps may still be ignored.
- under `## Rules of use`, from `https://developers.google.com/my-business/content/basic-setup` and `…/content/faq`: the APIs must be enabled in our Cloud project; we call three of the seven (Google My Business API, My Business Account Management API, My Business Business Information API); a made-up profile cannot be used for a test.

## Done when

- The gate's commands exit 0; `kpi` prints `11 of 11 (100 %)`; the package's tests stay under 30 s.
- A planted fault in `src` for each of: a 500 read as `later`; `redeem_at` not sent; `redeemOnlineUrl` not read; `REJECTED` read as `published`; the second page of the list dropped; the second page of accounts dropped: each is found by a test of this step (tried and restored; the report says which case fell).
- `facts` passes with the four additions (it looks for `### place`, its row, the questions, the sentence on `AccountType.PERSONAL`, the two members of the rule file and the names of the three APIs), and `step` asks that the files of `place` say `true` now. The report counts the cases of each stage.
- `test/pretended.test.ts` has at least 196 tests: 172 cases, 12 `[strict]`, 12 by hand.

## Out of scope

The caller and its histories (TPO12S06a2); every builder with foreign ids, broken answers, seams (TPO12S06b); a change of `packages/posts`.

## Review

As section 5 of the common file. Is the small Google kinder than the research page? Take five of its statements and see. Does it import anything of `src`, or tell more after a lost answer than Google could?
