# TADF2S09a · [after TADR] The order of requests: campaigns, ads, status, budget, end days

Brief to be corrected from TADF2S05a.

## Outcome

`nextStep` gives the next request of every change that needs neither the European names, a bid nor the account's limit, and refuses beforehand what Meta would take as "without limit" or what we may not choose for the plan.

## Read

- `autobuild/steps/TADF2-common.md`; `docs/DECISIONS.md`, "TADF2: names that differ from the specs"
- `node autobuild/steps/tadf2-checks.mjs req Q41.1508 Q41.1545 Q41.1546 Q41.1550 Q41.1551 Q41.1552 Q41.1554`
- `packages/server/src/advertising/binding.ts`, `core/steps.ts`; `platforms/meta/{index,steps,raising,pages}.ts`
- `packages/server/test/advertising/platforms/meta/cases/{order.ts,order.json}`

## Owns

- `P/steps.ts`, `P/index.ts`, `P/media.ts`, `P/end-days.ts`
- `PT/order.test.ts`, `PT/media.test.ts`, `PT/end-days.test.ts`

## Do not change

- `PT/cases/**`; `P/cap.ts`, `P/countries.ts`, `P/names.ts`, `P/fresh.ts`, `P/person.ts`, `P/pages.ts`, `P/texts.ts`; the shared rule of the places.

## Settled

- **Places of a managed row are judged by the shared wrapper** (order 616), not here. What we owe it: every step that names places carries them in the input at the place S05a found, as Meta's data gave them, so that `isUsPlace` is asked for each; and no step of ours turns a found id into a circle or a country. `nextStep` itself knows no such rule.
- **How `order.test.ts` plays the cases:** through `withPlaces(entry)`; the cases with `managedPlaces` `any` after `setPlacesRuleForTests('any')`, as on the day the rule is lifted. "No step" in a case means that nothing leaves: the refused step keeps its key, and its `build` throws `place_not_allowed`. It fills in the United States where a case leaves the places out, as `FACTS` says, and hands over null as unknown. `create_campaign.managed_*`, `set_status.*_managed_*`, `set_budget.*_managed_*` and `set_end_day.*_managed_*` thus prove the shared rule at Meta.
- **No text that either of the two text checks refuses** (board order 577): `refuseTexts` of `P/texts.ts` is asked before any upload, for every `create_ad`; `text_too_long`. TADF2S05a, point 16 says which number TADS settled; then `P/texts.ts` is corrected in this step, with its test.
- `objectIds` holds every id of the table in `merged.test.ts` (TADF2S04g) with its kind, by TADS's words, the lead ids of `sendResults` as text among them, and the campaign of a new ad set too, which the door does not ask for.
- What `checkPlan` lets pass and the wire would throw on (an amount that rounds to 0 in TWD, CRC, BHD or JOD; an ad with a form and a phone) is refused by `refuse` of `core/refuse.ts` with a code of its own before anything is sent; which code: `TADF2S05a`, point 15.
- This step's kinds: `create_campaign`, `create_ad`, `create_lead_form`, `set_status` (without the check of the limit), `set_budget`, `set_end_day`, and the refusals of keywords. `create_ad_group`, `set_bid` (S09b) and `set_account_cap` (S10) stay
  with `defaultStep`, as S08 left them; nothing is live meanwhile, and `OPEN` names their cases. The shared rule of the places holds for them already.
- One entry for each ad set, by our id; no position. `P/end-days.ts` also gives the end day of a new ad set for S09b: the earliest known one of its neighbours in the mirror, or the change's own when that is earlier or there is no neighbour. `end_day_unknown` when no day is known at all, **and when there are neighbours and none of them has a day, also if the change names one**: then nobody can say how long the campaign runs. Days are compared as text.
- `check_end_days` (Q41.1546, 4) is this step's; `check_cap` is S10's. Its `keep` holds the ids of the ad sets without an end or with a later one, so that staff see which (Q41.1546, 6).
- The note of a change for staff, where S05a says it is written: `businessName` is not sent, `sales` runs as `visits` (Q41.1550, 5).
- A video: `waitWhen` 60 seconds while `running`; from 3 hours after the upload the `expect` refuses; `failed` once gives `upload_video:2` and `video_state:2`, then `video_refused`.
- `set_budget` and `set_end_day` raise by their operation, also when they lower. `objectIds` as Q41.1552, 1; the Page's operations carry `pageId`.

## Done when

- **Paper, asked for by the gate word for word.** The full verify is made with the command of `TADF2-common.md`, section 3, and no other: its log is `.tmp/tadf2-verify-TADF2S09a.log` and ends `TADF2-EXIT 0`. Before you hand in, `node autobuild/steps/tadf2-checks.mjs paper TADF2S09a <a copy of the report>` says `ok`. Each of these stands at the start of a line of the report, with an answer or "none": `Verify: exit 0` (alone on its line), `For the screens:`, `Rule 14:`, `Provides:`
- `order.test.ts` runs every case of `order.json` of these changes; a list `OPEN` names those of S09b and S10, exactly true
- three ad sets with one archived, one added between two runs; no ad set; an end day unknown; 0, null and a missing value never become a request
- an ad set without an end that a person added: the start ends `not_confirmed` and staff can read its id; the two notes of Q41.1550, 5 stand in the change
- pictures at 4,718,000 bytes and one more; a GIF; two headlines before any upload; a main text of 1,500 characters before any upload
- `T` passes, and `node autobuild/steps/tadf2-checks.mjs tests` with the three test files
- `node autobuild/steps/tadf2-checks.mjs needs`, `untouched`, `types`, `scope TADF2S09a` pass
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check` exit 0; the full `pnpm verify` ended with exit 0

## Out of scope

- S09b: names, bids, the 2,000 states. S10: the limit.
