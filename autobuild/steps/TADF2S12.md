# TADF2S12 · [after TADR] The conformance run, and the limits with the real wire

Brief to be corrected from TADF2S05.

## Outcome

KAD26 and KAD28 pass for Meta: in 200 histories our tables equal the simulated Meta to the last cent, no limit is passed, and each planted fault is found.

## Read

- `autobuild/steps/TADF2-common.md`; `docs/DECISIONS.md`, "TADF2: names that differ from the specs"
- `node autobuild/steps/tadf2-checks.mjs req Q41.1507 Q41.1508 Q41.1546 Q41.1554 Q41.1555`; the spec's section "B4. KPIs only this track has"
- `tools/kpi/ads-bindings.mjs`, `tools/kpi/ads-bindings/`; `packages/server/test/advertising/platforms/shared/run.ts`; `packages/server/test/advertising/platforms/meta/{faults.ts,run/*.ts}`

## Owns

- `PT/faults.ts`, `PT/conformance.test.ts`, `PT/figures.test.ts`, `PT/run/*.ts`, `PT/cases-run/*.json`, `PT/histories/*.json`
- `P/*.ts` and `PT/speaker/*.ts` (repairs of what the run finds, named in the report)
- `autobuild/kpi.json`, `docs/KPI_LOG.md`

## Settled

- The nine faults of B4 that belong here: `one_ad_set_ends`, `end_day_by_position`, `stop_time_believed`, `old_cap_sent`, `cap_not_read_back`, `cap_null_as_zero`, `page_token_missing`, `category_left_out`, `object_rate_holds_account`, besides the shared ones of A3. `dsa_swapped`,
  `dsa_of_other_tenant` and `wrong_page_token` are S13's.
- Figures: a campaign deleted by hand with 40.00 spent still counts; `100/1487534` and `100/1504018` halve; a correction of 27 days ago is taken in; a day without a row is no proof of 0; more than 37 months ago is never asked for.
- `checkPlan` and the wire agree: a plan that passes it is refused by no `build`, but for the codes of Q41.1547 to Q41.1550.
- A repair of the binding needs a case that failed before it. A mistake in the core is `STATUS: BLOCKED` with the history that shows it.

## Done when

- `node tools/kpi/ads-bindings.mjs --platform meta --only KAD26 --gate` and `--only KAD28 --gate` pass; each with `--plant all --gate` finds every fault listed here
- the seven cases of Q41.1507, both orders of case 3 and the second tenant are in the run; what is left out is listed with its reason
- `T` passes, and `node autobuild/steps/tadf2-checks.mjs tests` with `conformance.test.ts` and `figures.test.ts`
- `node autobuild/steps/tadf2-checks.mjs needs`, `untouched`, `types`, `scope TADF2S12` pass
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check` exit 0; the full `pnpm verify` ended with exit 0
- the report has `Verify: exit 0`, `Rule 14:`, `KAD26:`, `KAD28:`, `Left out:`, `Repairs:`, `Plan changes needed:`

## Out of scope

- Attacks (S13), leads and results (S14), kills, pace and switches (S15a, S15b).

## Review

By an agent that did not see the work: plant two faults of your own and see them found.
