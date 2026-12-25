# TADT2S09 · The order of requests

- Mark: after TADM, TADR. They must be in `origin/main`, and `main` merged into this branch, before this step starts (`needs`). Read "TADT2: names
  that differ from the specs" in `docs/DECISIONS.md` first: names below are "as merged".
- Requirements: Q41.1574, Q41.1575, Q41.1576, Q41.1508, Q41.1519. Print them in full: `node autobuild/steps/tadt2-checks.mjs req Q41.1574 Q41.1575
  Q41.1576 Q41.1508 Q41.1519`.

## Outcome

For every change the binding says the next request, and only that, from the journal alone. A start goes out only after TikTok itself said that the
campaign is paused, has its budget and its end.

## Read

- `node autobuild/steps/tadt2-checks.mjs part 1 2 4 5 6 7` (the contract file: short names, gate, rules, what the plan settled)
- `packages/server/src/advertising/binding.ts`, `packages/server/src/advertising/core/{steps,facts,assets}.ts` (as merged): `defaultStep` and how it
  builds the input of an ad, `refuse`, `assertOrder`; `packages/server/src/advertising/platforms/tiktok/{index,raising}.ts`; `portfolioKey` (TADT2S07)
- `packages/server/test/advertising/platforms/tiktok/order/*.json`, `packages/server/test/advertising/platforms/tiktok/errors/media.json`,
  `packages/server/test/advertising/platforms/tiktok/cases.ts`
- `packages/ads-wire-tiktok/src/call-to-action.ts`, `packages/ads-wire-tiktok/src/media.ts`; the behaviours 2 and 3 in the report of TADT2S05

## Owns

- `packages/server/src/advertising/platforms/tiktok/{steps,media,checks,index}.ts`
- `packages/server/test/advertising/platforms/tiktok/{steps,steps-ad,starts,places}.test.ts`
- `packages/server/test/advertising/platforms/tiktok/order/change.json` (one added case, named below)

## Do not change

- `packages/server/src/advertising/core/**`, `packages/server/test/advertising/platforms/tiktok/{order,errors,attacks}/*.json` but for that one case
- `autobuild/` but for your report and `FINDINGS.md`; `docs/design/`, `docs/plan/`; what "Owns" does not name, unless it had to change and the report
  says so (`Also changed:`).

## Interfaces and what is settled

- `steps.ts`: `nextStep(ctx, action, facts, done)`, **pure**: no clock but `ctx.now`, no memory. The table of contract section 6 is the specification;
  a kind that is not in it goes to `defaultStep`. The same `done` gives the same next step. A raising request is the last step of its change; only
  `end_day:…` may repeat.
- `create_ad`, one request each, in this order: missing videos, missing covers, waits, words, portfolio, ad. What `facts.assets` holds is not made
  again. No video: `refuse('video_missing')`; no cover: `refuse('cover_missing')`; goal `leads` without a form: `refuse('lead_form_missing')`: all
  three before anything is sent.
- `media.ts`: the file name is `erp-` + the first 24 hex digits of SHA-256 over `requestId`, file id, ratio and `k` + the ending of the type; nothing
  of the tenant. `k` 1 and 2 have `fineWhen: ['conflict']`: the entry is recorded with null, and the next name is sent; at 3 a conflict ends the
  change `failed`. SHA-256: `@noble/hashes` as the wire uses it, or `node:crypto`.
- Waiting for a video: `waitWhen` answers by the age of the upload (its `StepDone.at` against `ctx.now`): 15 s in the first minute, 60 s in the first
  ten, then 120 s. From 2 hours on the step has no `waitWhen`. `expect` is `state === 'ready'` always. The video's row in `ads_assets` is written at
  `video_state`, with `platformId`, never at the upload.
- `words`: `keep` holds at most 20 words with their ids, under 4 KiB; `portfolio` is built from `done`. Language: `facts.language`, else the first of
  the campaign's languages, else `en`; two small letters. `ad`: `cost` 2, `after: 'marker'`; `name` is given for all four `tiktokAds` operations,
  `raises: false` for the two that change. `objectIds` of `ad`: the ad group, each video, each cover, the form, the stored identity, the portfolio;
  the campaign is not in the request and not in the list. `words` and `portfolio` have `objectIds` `[]`: the `asset_ids` are TikTok's own words and
  belong to nobody (TADT2S06). Every step gives `objectIds`, also an empty list.
- **`createAd` is named by no step.** A test reads every step of every generated state.
- `checks.ts`: `checksBeforeStart`: `check_campaign`: `status` `paused`, `dailyMinor` not null and not above the mirror's (contract 5.3); then
  `check_ad_group:<our id>` for each ad group that is not removed: `endDay` not null and not later than the mirror's. A mirror value that is null
  fails. `getObject` that answers null fails.
- `set_budget` (contract 5.4): first `check_budget`: `tiktokAds.readFixedBudget`, `after: 'repeat'`, `keep` the amount or null; null:
  `refuse('budget_raises_itself')`, so nothing is sent, whether the guard called the change raising or lowering; else `budget`: kind `campaign`,
  `confirm`, `readBack.expect`: exactly the amount asked. The core shows only this run's reads, so every run asks again. **A budget that reads
  back higher than asked** is not the amount asked either, so the step is not done. No case has this yet: add it to `order/change.json` before your
  code, with the next free number (`order-71` on 24 December 2026): asked 200.00, 250.00 reads back each time; the end is that of `order-59`. TADS
  calls such a budget `changed_outside` when its own structure read finds it: that is TADS's, and the case does not name it. `set_status` `paused` and
  `removed`: one step, no read in front. `set_end_day`: every ad group that is **now** not removed, ours or added by a person, one request each, our
  id in the key. `set_bid`: one request, the ad group with the lowest id.
- Four kinds TikTok cannot do: `refuse('not_supported')`, before any read.
- **Managed: places in the United States only** (contract 5.27), as a pure function `placesAllowed` in `steps.ts`, asked before the first step. Whether
  the account is managed comes from the facts, by the name the report of TADT2S05 gives; when the facts do not say it, or do not hold the places of
  every ad group for a start: `STATUS: BLOCKED` with the exact need, never a guess. The id of a place in `facts.assets` is taken for a managed row only
  when the lookup that found it says `US` by TikTok's own `region_code`; where the core keeps that (or our own `findPlace` of Q41.1519 can refuse the
  rest) is in the report of TADT2S05.

## Done when

- `cases --step TADT2S09` passes: every case of `order/` and of `errors/media.json`
- `steps.test.ts`: every action kind with 2,000 generated states of `done` (Q41.1508 point 2): a raising step is last, keys have the right form and
  are unique, `keep` stays under 4 KiB, `objectIds` equal the ids the speaker hears besides the account
- `steps-ad.test.ts`: the whole of a create with two videos, stopped after each step and gone on with; 60 waits; the end of each wait
- `starts.test.ts`: every way a check can fail, one by one; a budget that raises itself: 0 `setBudget` requests over 500 generated states with a
  raising, a missing and an unknown strategy; a stop has nothing in front of it
- `places.test.ts`: a managed row with US, with CA, with US and CA in one group, with CA in the second ad group, `PR`, `us`, no country, no place, a
  radius in Texas, a plan that says US whose place TikTok lists under `CA`: only
  the first passes, the others with 0 requests; a stop, a removal and a cut pass for each; a connected row with CA passes; with the rule taken out
  `startAdsBindings()` fails
- `assertOrder` of the core accepts every sequence; the planted `createAd`, a raise in the middle and a step without `raises` are each found
- these pass: `node autobuild/steps/tadt2-checks.mjs needs tads tadh tadk tadm tadr`, `node autobuild/steps/tadt2-checks.mjs contract`, `node
  autobuild/steps/tadt2-checks.mjs types`, `node autobuild/steps/tadt2-checks.mjs tests
  packages/server/test/advertising/platforms/tiktok/steps.test.ts packages/server/test/advertising/platforms/tiktok/steps-ad.test.ts packages/server/test/advertising/platforms/tiktok/places.test.ts
  packages/server/test/advertising/platforms/tiktok/starts.test.ts`, `node autobuild/steps/tadt2-checks.mjs cases --step TADT2S09`
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check` and `node autobuild/steps/tadt2-checks.mjs scope TADT2S09` exit 0; last,
  **builder only**, `node autobuild/steps/tadt2-checks.mjs save TADT2S09` ends with exit 0, and the report has its line `Verify: exit 0 in <s> s` and
  the lines `Rule 14:`, `Provides:`, `Size:`

## Out of scope

- What an error means (10); who may use an identity (12); the run against the simulated platform (14).

## Review

By an agent that did not see the work, on Opus at high effort. Write five states of `done` by hand, among them one with a removed ad group and one
after a crash between upload and record, and work out the next step before you ask the code. Look for a raise that is not last. A reviewer does not
run the full `pnpm verify` (contract section 1).
