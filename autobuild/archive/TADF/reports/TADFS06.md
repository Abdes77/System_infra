STATUS: DONE

# TADFS06: Targets, campaign, ad set, categories

In `packages/ads-wire-meta/src`: `targeting.ts` (`findTargets`, `splitPlaceId`, `targetingOf`, `categoriesOf`), `campaign.ts` (`createCampaign`),
`ad-group.ts` (`createAdGroup`), `bid.ts` (`bidOf` for TADFS08, `bidForGoal` for creating) and `create.ts` (what every creation shares: name and
marker, kind, days, the id as proof). Entered in `src/registry.ts`; the three names left `code` in `test/conformance/open.json`.

## Done when

- `node autobuild/steps/tadf-checks.mjs cases s06` -> `tadf-checks cases s06: ok`
- `node autobuild/steps/tadf-checks.mjs open s06` -> `tadf-checks open s06: ok`
- `node autobuild/steps/tadf-checks.mjs fixtures all` -> `tadf-checks fixtures all: ok`
- All fixtures of the three operations pass: `KAD14 meta: 10 of 31 operations complete (32 %)`
- The full verify, run once on the finished code: `verify: ok in 1545.8 s`, `TADF-EXIT 0`

Verify: exit 0

- Also run: `tadf-checks.mjs scope TADFS06`, `drift TADFS06` and `package` -> `ok`; the new test files through `tsc` -> no error.

Rule 14: nothing generic in this step; design 13.2 holds the search

Copied files: none

Fixture corrections: none

Shared ground changed: none

The conformance runner was not touched.

Deviations:
- `src/create.ts` and `test/create-inputs.ts` are not under "Owns". Campaign and ad set, and in TADFS07 the ad, need the same checks of name
  and marker and the same reading of the id. `checkMarker` in `src/objects.ts` is exported for it; nothing else changed there.
- With a category, a radius place beside other places adds the time zone's country to theirs. Q41.717 only speaks of "radius places only".
- `createCampaign` also checks its days (empty, impossible, past, before the start), although it does not send them.
- A place whose key or country does not fit our ids makes the search's answer an error; only unknown types are left out.
  A search for interests ignores `country`, because interests are the same everywhere.
- The last three are in `docs/DECISIONS.md`.

For the reviewer and later steps:
- Known limit: a point on the map names no country. With a category and only a radius abroad, the zone's country goes out, as the spec says,
  so it can differ from where the point lies.
- Without a category, `createCampaign` does not check the targeting; the ad set does.
- With a category Meta allows only interests of its approved list. No list is on a page, so the wire sends the interest and Meta refuses it.
- `target_cost` with `sales` or `visits` is sent as the most for one click, because Meta optimises for link clicks there. A target meant
  "per sale" would be far too high as a price per click. The spec allows the pair; TADC should offer it knowingly.
- A city goes out by its key alone. That Meta takes it without `radius` is not confirmed on a page (fixture `createAdGroup/build-places.json`).
- Meta's greatest numbers of places in one ad set (200 regions, 250 cities, 200 points) are left to Meta to refuse.

Skipped: none
