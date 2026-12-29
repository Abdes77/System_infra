# Review of TADKS06

Checks: exit 0

`pnpm test packages/ads/` (9 files, 1,213 tests), `node tools/verify.mjs --only typecheck`, `--only lint` and `--only check`, and `tadk-checks.mjs signatures planChanges`, `exports TADKS06` and `time 30` (2.8 s) all pass after the changes. The full verify was not run: only `packages/ads` changed (TADK-common.md, "For the reviewer").

## Found and changed

1. **Medium, `packages/ads/src/diff.ts`, `endDayFor`:** the entry of `endDays` was checked by its form only. `2027-99-99` or `2027-02-31` was taken as an end day, and the campaign was created and started with a day that does not exist. Now only a real day counts, by the same check a plan's days get (`z.iso.date()`); anything else is `dates`, `no_end_day`, and nothing of the campaign is created. Two cases added; both failed before.
2. **Low, `packages/ads/src/diff.ts`, `finder`:** an own object of this plan with `planKey: null` was filed under the text `null`, which the key pattern allows. A plan whose campaign has the key `null` was then taken as existing: no campaign and no start, and no problem. Objects without a path are now skipped. One case added; it failed before.
3. **Low, the property test:** it compared the starts with the campaigns created, but not the campaigns created with the plan, so an answer that left campaigns out would have passed. It now also asserts that exactly the campaigns that have an end day and are not there are created, and that `dates` names exactly the held-back ones. The code held without a change.

## Worked out from the spec's text, apart from the code

With a separate Python script (SHA-256 and RFC 4648 base 32 of the canonical JSON) for the smallest plan, `plan-1` version 3; all equal to the code:

- `create_campaign c1`: marker `wdyn2eyf7ait`, key `fceb1a8d6771...`
- `create_ad_group c1/g1`: marker `q7qxal6x55td`, key `c11ef36b20c3...`
- `create_keywords c1/g1`: key `528fa7edd17b...`
- `create_ad c1/g1/a1`: marker with the hash of the whole ad `bz6as6muqmcc`, key `2f46132716ec...`
- `set_status c1 active`: key over the whole basis with the version `5a90b6bfb934...`

## Also checked

- Read against Q41.107, Q41.108 and design 14.5: the order of the changes, matching by kind, plan and path among `ours`, the earlier of the two end days, lists of 100 keywords, no second ad group at LinkedIn, the reason codes, no dependence on the order of `live`.
- The five decision lines of the step: each is the stricter reading or fills a gap of the spec.
- The report's `Left to TADKS07:` list agrees with the code. No `Mended:`, `Fixture corrected:` or `Reference corrected:` lines. No file was copied, no dependency added, no secret in the change, no frozen contract file touched.

## For TADKS07

- A new ad group of a running campaign gets the campaign's present end day when that is the earliest. If the same answer moves the campaign's end day later, the group keeps the earlier one, and `set_end_day` can only name the campaign. This errs on the safe side, but TADKS07 has to decide it knowingly.
