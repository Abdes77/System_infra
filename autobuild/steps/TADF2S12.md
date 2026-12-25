# TADF2S12 · [after TADR] The conformance run, and the limits with the real wire

Brief to be corrected from TADF2S05a.

## Outcome

KAD26 and KAD28 pass for Meta: in 200 histories our tables equal the simulated Meta to the last cent, no limit is passed, and each planted fault is found.

## Read

- `autobuild/steps/TADF2-common.md`; `docs/DECISIONS.md`, "TADF2: names that differ from the specs"
- `node autobuild/steps/tadf2-checks.mjs req Q41.1507 Q41.1546.3 Q41.1546.6 Q41.1550.4 Q41.1554 Q41.1555`; the spec's section "B4. KPIs only this track has"
- `tools/kpi/ads-bindings.mjs`, `tools/kpi/ads-bindings/`; `packages/server/test/advertising/platforms/shared/run.ts`; `packages/server/test/advertising/platforms/meta/{faults.ts,run/*.ts}`

## Owns

- `PT/faults.ts`, `PT/faults.test.ts`, `PT/conformance.test.ts`, `PT/figures.test.ts`, `PT/run/*.ts`, `PT/cases-run/*.json`, `PT/histories/*.json`
- the file that registers this platform's faults with TADR's tool, under the name S05a gives: `tools/kpi/ads-bindings/meta*.mjs`
- `P/*.ts`, `PT/speaker/*.ts`, `PT/fixtures.ts` (repairs only)
- `autobuild/kpi.json`, `docs/KPI_LOG.md`

## Settled

- The nine faults of B4 that belong here: `one_ad_set_ends`, `end_day_by_position`, `stop_time_believed`, `old_cap_sent` (Meta's live count plus `moreMinor` in place of the count of the reading), `cap_not_read_back`, `cap_null_as_zero` (no count read as 0, and "no limit" as "nothing may leave"), `page_token_missing`, `category_left_out`, `object_rate_holds_account`, besides the shared ones of A3; and three of our own: `marker_not_compared` (the wire's `findByMarker` takes the first object it gets; the speaker's check cannot see it, review of TADF2S03a, so the history needs objects of other markers in the answer) `places_unchecked` (once our binding registered past the shared wrapper, once with an `isUsPlace` that says yes to everything) and its opposite `places_asked_always` (the shared rule asks for places at every change, so a pause or a cut abroad is refused and the campaign spends on). `dsa_swapped`,
  `dsa_of_other_tenant` and `wrong_page_token` are S13's.
- **Where a fault is planted.** `faultyWire` (S04b) holds the four of the wire; `marker_not_compared` joins them here; `write_without_read` is TADF2S04h's. `faultyBinding(binding, fault): AdsBinding`, here, wraps a copy of the binding for `one_ad_set_ends`, `end_day_by_position`, `old_cap_sent`, `cap_not_read_back`, `cap_null_as_zero`, `page_token_missing`, `category_left_out`, `places_unchecked` (and S13's three). `stop_time_believed`,
  `object_rate_holds_account` and `places_asked_always` are mistakes of the **core** and the shared ground: they need a seam in tests alone, a mock of `campaignEndDay`, of `perObjectRate` and of the shared question whether a change raises in the test process (`vi.mock`), or what TADR's tool offers. No product file gets a switch for a fault.
- Managed campaigns of the histories name places in the United States, planned and found; about one in ten names another one and is refused without a request. Some histories start with a managed campaign that runs abroad already, with and without a plan: it is cut, paused and ended like any other, and never raised. The rules for Europe run in connected accounts. The first limit needs the true sum of the account from the simulated Meta: a limit is only heard as one amount (report of TADF2S03a). In about one history in five Meta's count runs up to 60 minutes ahead of the figures, and in one in ten it starts anew: after a first limit, late, on the 1st, between two looks.
- Figures: a campaign deleted by hand with 40.00 spent still counts; `100/1487534` and `100/1504018` halve; a correction of 27 days ago is taken in; a day without a row is no proof of 0; more than 37 months ago is never asked for.
- A lead ad reads back `https://fb.me/` as its address: no change by a person, in a managed and in a connected account (Q41.1550, 4). An ad set without an end that a person added stops the next start, and staff see its id (Q41.1546, 6).
- `checkPlan` and the wire agree: a plan that passes it is refused by no `build`, but for the codes of Q41.1547 to Q41.1550, `place_not_allowed` and `text_too_long`. Some plans of the histories have a main text between 1,025 and 2,200 characters: `checkPlan` lets them pass, no picture is uploaded and no ad is made. When TADS's own check refuses them earlier, the case goes round it.
- A repair of the binding needs a case that failed before it. A mistake in the core is `STATUS: BLOCKED` with the history that shows it.

## Done when

- **Paper, asked for by the gate word for word.** The full verify is made with the command of `TADF2-common.md`, section 3, and no other: its log is `.tmp/tadf2-verify-TADF2S12.log` and ends `TADF2-EXIT 0`. Before you hand in, `node autobuild/steps/tadf2-checks.mjs paper TADF2S12 <a copy of the report>` says `ok`. Each of these stands at the start of a line of the report, with an answer or "none": `Verify: exit 0` (alone on its line), `For the screens:`, `Rule 14:`, `KAD26:`, `KAD28:`, `Left out:`, `Repairs:`, `Plan changes needed:`
- `node tools/kpi/ads-bindings.mjs --platform meta --only KAD26 --gate` and `--only KAD28 --gate` pass; each with `--plant all --gate` finds every fault listed here; `faults.test.ts`: each planted fault really changes what leaves or what is stored
- the seven cases of Q41.1507, both orders of case 3 and the second tenant are in the run; what is left out is listed with its reason
- `T` passes, and `node autobuild/steps/tadf2-checks.mjs tests` with `faults.test.ts`, `conformance.test.ts` and `figures.test.ts`
- `node autobuild/steps/tadf2-checks.mjs needs`, `untouched`, `types`, `scope TADF2S12` pass
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check` exit 0; the full `pnpm verify` ended with exit 0

## Out of scope

- Attacks (S13), leads and results (S14), kills, pace and switches (S15).

## Review

By an agent that did not see the work: plant two faults of your own and see them found.
