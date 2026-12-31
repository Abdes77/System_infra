STATUS: DONE

Done when:
- the named cases, all in `packages/ads/test/diff-create.test.ts`: `pnpm test packages/ads/`: pass
  - an empty list: "creates the whole plan, in order, and starts it last" compares the whole answer (15 changes: order, keys, markers, bases, reasons); "hashes what Q41.107 says" works keys out again with `node:crypto`
  - every single object already there: all 13 together (nothing changes), each one alone (only its own create is left out), and each one missing (only it is created)
  - a stranger's object (`ours: false`) and objects of another plan: "counts neither a stranger's objects nor those of another plan"
  - 250 keywords: lists of 100, 100 and 50 in plan order, in one ad group and over three
  - no entry in `endDays`: nothing of that campaign, the others unchanged, one problem `dates`
  - the earlier of the two end days: four rows
  - lead forms for two accounts, a LinkedIn plan and a Performance Max plan
- no created campaign lacks an end day, only the last block switches anything on, no two changes have the same key: property over 600 generated plans (3 seeds of 200), each first accepted by `checkPlan`: pass
- `node autobuild/steps/tadk-checks.mjs signatures planChanges`: "1 signatures"
- `node autobuild/steps/tadk-checks.mjs exports TADKS06`: "8 values and every type"
- `pnpm test packages/ads/`: 9 files, 1,211 tests passed (`tadk-checks.mjs time 30` passes too)
- typecheck, lint and check (`node tools/verify.mjs --only ...`): exit 0 each
- beyond the brief: ten small faults put into `src/diff.ts` one at a time. Nine were caught at once; the tenth (which copy of an object counts) was not, so a test was added that catches it

Verify: exit 0
Verify time: 1544 s
Rule 14: nothing was searched for on the registry: comparing a plan with our own `LiveObject` list is platform-specific. Used what is there: `planPath`, `adContentHash`, `changeKey`, `objectMarker`, `CAPABILITIES`, and `fast-check` for the properties.
Settled details: in docs/DECISIONS.md under TADKS06. (1) An entry in `endDays` is needed for a new campaign and for a new ad group of a running one; if it is missing, nothing is created in that campaign (`params.reason: 'no_end_day'`). (2) A new campaign that would end before its `startDay` is held back with `dates`, `params.reason: 'ends_before_start'`; Q41.108 does not name this case. (3) A new ad group of a running campaign never gets a later end day than the campaign has now. (4) Of several copies one that still exists counts before a removed one, then the smallest id. (5) A lead form is created even when its campaign is held back; when no campaign of the plan is in its account the platform is unknown, and it gives the warning `lead_form_unknown`, `params.reason: 'no_campaign'`.
Provides: in `test/plans.ts`, for TADKS07: `aLiveObject(change)`, `liveOf(plan, planId?, endDay?)` (every object of a plan as it stands when it runs) and `generatedPlan` (fast-check, plans `checkPlan` accepts).
Left to TADKS07: these give no change and no problem yet:
- an object that is `removed` (`gone_at_platform`) or in another `accountId` (`changed_in_place`): it is not created again, nor anything under it
- a second ad group key under a running campaign with `budgetOn: 'ad_group'` (`changed_in_place`): it is not created
- an ad whose text changed: it is found by its path, so the new ad is not created yet; the marker has to be compared
- a daily budget or a plan end day that differs from the live one
- a running object that is no longer in the plan, and further active copies of one path
- what is `paused`: also a campaign that was created but never started (`pausedBy: null`), which gets no start here
- an ad that uses a lead form that is `removed` at the platform: the ad is still created
- where to add it: the changing half goes between `creates` and `starts` in the last line of `planChanges`; problems of campaigns are collected before those of forms, which is the order of the plan
Deviations: the `ends_before_start` problem and the `no_campaign` warning are additions to Q41.108, for the reasons above
Skipped: none
