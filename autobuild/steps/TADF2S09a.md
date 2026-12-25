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

- `PT/cases/**`; `P/cap.ts`, `P/countries.ts`, `P/names.ts`, `P/fresh.ts`, `P/person.ts`, `P/pages.ts`, `P/us-only.ts`.

## Settled

- **Places of a managed row** (board orders 484, 517 and 529): `raisesSpending` and `refusePlanned` stay the first questions, as S08 put them. New: `refuseFound` over the places **as the wire gets them**, after `findTargets` and directly before `createCampaign`; `place_not_allowed` when Meta's own place data names another country. No change that only lowers, ends or pauses is ever held by it, with a plan abroad or none; a higher budget and a later end day are. The end days come from the rows of the mirror, not from `fromDay` of the change. The cases
  `create_campaign.managed_*`, `set_status.*_managed_*`, `set_budget.*_managed_*` and `set_end_day.*_managed_*` say it. The test that runs `order.json` fills in the United States where a case leaves the places out, as `FACTS` says, and hands over null as unknown; a list of the kinds of change that carry places, compared with the kernel's type, fails when a new kind appears.
- What `checkPlan` lets pass and the wire would throw on (an amount that rounds to 0 in TWD, CRC, BHD or JOD; an ad with a form and a phone) is refused with a code before anything is sent; which code: `TADF2S05a`, point 15.
- This step's kinds: `create_campaign`, `create_ad`, `create_lead_form`, `set_status` (without the check of the limit), `set_budget`, `set_end_day`, and the refusals of keywords. `create_ad_group`, `set_bid` (S09b) and `set_account_cap` (S10) stay
  with `defaultStep`, as S08 left them; nothing is live meanwhile, and `OPEN` names their cases. The place rule holds for them already.
- One entry for each ad set, by our id; no position. `P/end-days.ts` also gives the end day of a new ad set for S09b: the earliest known one of its neighbours in the mirror, or the change's own when that is earlier or there is no neighbour. `end_day_unknown` when no day is known at all, **and when there are neighbours and none of them has a day, also if the change names one**: then nobody can say how long the campaign runs. Days are compared as text.
- `check_end_days` (Q41.1546, 4) is this step's; `check_cap` is S10's. Its `keep` holds the ids of the ad sets without an end or with a later one, so that staff see which (Q41.1546, 6).
- The note of a change for staff, where S05a says it is written: `businessName` is not sent, `sales` runs as `visits` (Q41.1550, 5).
- A video: `waitWhen` 60 seconds while `running`; from 3 hours after the upload the `expect` refuses; `failed` once gives `upload_video:2` and `video_state:2`, then `video_refused`.
- `set_budget` and `set_end_day` raise by their operation, also when they lower. `objectIds` as Q41.1552, 1; the Page's operations carry `pageId`.

## Done when

- `order.test.ts` runs every case of `order.json` of these changes; a list `OPEN` names those of S09b and S10, exactly true
- three ad sets with one archived, one added between two runs; no ad set; an end day unknown; 0, null and a missing value never become a request
- an ad set without an end that a person added: the start ends `not_confirmed` and staff can read its id; the two notes of Q41.1550, 5 stand in the change
- pictures at 4,718,000 bytes and one more; a GIF; two headlines before any upload
- `T` passes, and `node autobuild/steps/tadf2-checks.mjs tests` with the three test files
- `node autobuild/steps/tadf2-checks.mjs needs`, `untouched`, `types`, `scope TADF2S09a` pass
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check` exit 0; the full `pnpm verify` ended with exit 0
- the report has `Verify: exit 0`, `Rule 14:`, `Provides:`

## Out of scope

- S09b: names, bids, the 2,000 states. S10: the limit.
