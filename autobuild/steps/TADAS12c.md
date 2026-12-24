# TADAS12c · A claim that is no longer true

- Mark: after TADK, TADS and TADW (contract file, section 2: `needs` first).
- Requirements: `node autobuild/steps/tada-checks.mjs req Q41.1433 Q41.1413 Q41.1424 Q41.1426`

## Outcome

When the fact behind a price, a year or an offer is archived or changed, every ad that states it stops within about an hour, in
every mode and whatever a run waits for, and a true one takes its place.

## Read

- autobuild/steps/TADA-contract.md
- packages/server/src/advertising/planner/{proven,state,wake,causes,run,stages,texts,launch,again,refresh}.ts;
  packages/ads/src/{change,diff}.ts (`markerOf`, `adContentHash`, `ChangeBasis`, what is not in the plan is paused)
- packages/server/src/advertising/changes/ (`proposeChanges`), sync/structure.ts (`mirrorOf`); TADAS01's answers under "Stopping
  one ad"
- packages/server/test/advertising/planner/money-runs.ts; tools/kpi/ads-planner.mjs

## Owns

- packages/server/src/advertising/planner/claims.ts, packages/server/src/advertising/planner/stop.ts;
  packages/server/test/advertising/planner/claims.test.ts, packages/server/test/advertising/planner/stop.test.ts
- added lines: packages/server/src/advertising/planner/launch.ts (what is written before a launch, and the look before each),
  packages/server/src/advertising/planner/run.ts (the stop in each slice), packages/server/src/advertising/planner/wake.ts (the
  daily look), packages/server/src/advertising/planner/causes.ts (the cause `stop`),
  packages/server/src/advertising/planner/again.ts and packages/server/src/advertising/planner/stages.ts (ads that are
  replaced), packages/server/test/advertising/planner/imports.test.ts (one exception),
  packages/server/test/advertising/planner/money-runs.ts, tools/kpi/ads-planner.mjs and its test (the last count of KAD8a)
- docs/DECISIONS.md: the lines below

## Do not change

- packages/server/test/advertising/planner/cases/**; `advertising/changes/` and the kernel.
- The contract file, section 3, "Never edited".

## Interfaces and what is settled

- **What each ad rests on.** `claims` of `ads_planner_state` is
  `{ seen: string[], texts: { path, marker, accountId, claims: { phrase, factIds }[] }[] }`: `claimsIn` over all lines of the
  text, with the proven phrases and the offer it was written from. An ad is known by its **marker** (its content is in it),
  because during a `swap` two texts stand under one key. Written with the save, **before** any launch, in one transaction with
  it or before it: no text runs unrecorded. An entry goes when neither the mirror holds a living object with its marker nor the
  last saved version its text.
- **Gone** is a claim whose phrase no longer `stillStands` in what may be said today: all of `provenIn` without the limit of
  100, all of `offersIn` (not the first offer only), both with the same `names` as in `gather`, and what staff set. So archived, changed ("$49" is "$59" now) and a new
  condition count the same, and a phrase another fact also holds is not gone. A text with one claim gone is a **false text**.
- **The stop does not wait for a run.** `stopFalseTexts(db, { now })` runs in each slice before a run is taken, when an entry
  `facts` or `brief` is due whose mark is not in `seen`, and in every daily look. It asks no AI, needs no budget, no allowance
  and no approval. The objects of the mirror with a false text's marker that are active, also while the platform still reviews
  them, get `set_status` `paused` through `proposeChanges`, basis `{ kind: 'runner', day }`, reason `claim_gone`: a pause only
  lowers, and the guard asks no approval for that basis, so it holds in `approve` and `suggest` too. Then the state is written:
  the marks into `seen` and, when something was stopped, the cause `facts`. A stop in between repeats the same change under the
  same key.
- **`stop.ts` is the one file of the planner that may import `proposeChanges`**; it builds `set_status` `paused` on objects of
  kind `ad` and has no parameter for anything else. `imports.test.ts` holds the exception by path.
- **An ad that is only being made** when its claim goes. TADS cancels an open `create_ad` in the **launch** of a version that
  does not hold the ad, not in its save. In `automatic` the next run launches and it is gone. But in `approve` and `suggest`
  nobody launches for days, and in every mode a run may wait. So the stop does not count on a launch: while a false text of ours
  has an open `create_ad` (ready, waiting, proposed, sending, unknown), or stands in the last saved version, the cause `stop` (a
  new row of the table; it starts no run and ends no wait) looks again **every 15 minutes, without an end**, and pauses the ad
  in the first look that finds it at the platform, in review or live. A look is one small query and asks no AI. It ends when
  each such text is paused, its create is cancelled or failed, and no current version holds it; after 8 looks staff get the
  alarm `plan_waiting` with `claim_gone` once.
- In `approve` and `suggest` the next run also **saves** a version without the false text at once, so that staff cannot launch
  the old one through any procedure (`launchPlan` takes the current version only); when that version is launched, TADS cancels
  what is still open.
- **The old ad does not wait for the new one.** A refresh (Q41.1426) keeps the ad key, so the kernel lets the old text run until
  the platform approved the new one, up to 14 days. A false text is replaced otherwise: the next version leaves its **ad key**
  out and holds a **new ad under a key never used**; the old one is already paused, there is no `swap`, and until the approval
  the group may show nothing. That is the price of not saying what is untrue. **Performance Max**: a new ad **group** key with
  its ad, and the old group left out in the same version (`exchangeOf`, TADAS12b); there the stop of the ad pauses its group,
  because both are one object, and `claims` finds the text by its marker as anywhere, under the new path too. A `swap` or
  `refresh` that is open for that ad ends.
- **The next run** (cause `facts`) writes one text for the group with today's brief; the false one is not put into `earlier`. In
  `automatic` it is launched; in `approve` and `suggest` the version waits for staff (`plan_waiting`) while the old ad stands
  still. `not_valid` or `refused`: the ad is left out (with its group and campaign when they are empty then; `endPlan` when
  nothing is left), alarm `plan_waiting` with `claim_gone`, the campaign and the fact's id. That is staff's task; the next run
  with another cause tries again. Nothing is deleted.
- **Before every launch of ours** (a run, `launchProposed`, a `swap`) the version is looked at with today's facts: a false text
  in it: no launch, `facts_changed`, the cause `facts`.
- **A plan staff saved last**: texts of ours in it are stopped the same way and staff get the alarm; no version is made. Texts
  staff wrote are staff's and are not judged. With the planner switched off nothing is stopped (the runbook says so).
- **KAD8a, last count**: a text whose claim is gone still running a day after the correction; `--plant claim_runs_on` must be
  found.
- DECISIONS, one line each: "a running ad is replaced when the fact behind a claim in its text is archived or changed so that
  the claim no longer stands word for word (decision of the chain session, 23 December 2026)"; the old ad stops at once and in
  every mode; staff's texts; the planner switched off.

## Done when

- `claims.test.ts`: archived, changed, a condition added, the same phrase in a second fact, 101 phrases, staff's offer changed;
  64 texts of the longest kind fit the column
- **`stop.test.ts`, the attack**: a price is archived, on the simulated platform, whose own list of active ads is the witness:
  the old text is off after the next look in `automatic`, `approve` and `suggest`; while a run waits for the allowance, for the
  budget, for staff; during a `swap`; while the platform reviews it; in `approve` and `suggest` with its create ready, waiting,
  sending and unknown and nobody launching for 20 days: the ad that comes up is off after the next look and shown to nobody
  longer than 15 minutes; staff launch the old version by TADS's own procedure; in Performance Max; with the AI off; when the
  event was lost (within a day); and no later launch, `swap` or return of a key brings it back
- a text that passes takes its place under a new key; no text passes: left out, one alarm, nothing deleted; the last ad of the
  plan
- nothing else is paused: 200 generated plans with one fact archived, only its texts stop; a crawl that archives nothing stops
  nothing; a kill between the pause and the state
- `node autobuild/steps/tada-checks.mjs proof KAD8a` passes with nothing left `not counted yet`
- every command of `node autobuild/steps/tada-checks.mjs gate TADAS12c` passes, last of all your `save TADAS12c` (contract file,
  section 1); the report has `Rule 14:`, `Provides:`, `KAD8a:`, `Size:` and the line `Verify: exit 0 in <s> s`

## Out of scope

- A text that is tired (TADAS12b). A service or a place that is gone: whole campaigns (TADAS12a).

## Review

By an agent that did not see the work, on Opus at high effort. Archive a price at each moment of a run, a `swap` and a waiting
proposal: is there one after which the text runs or comes back? Can `stop.ts` do anything but pause an ad of this tenant? Can a
true text be stopped?
