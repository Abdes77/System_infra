# Review of TADF2S04c

One gap in a test, repaired. No mistake found in the four source files or in `order.json`.

## Found and changed

1. **Low: two gaps in the test "managed places"** (`packages/server/test/advertising/platforms/meta/cases/order.test.ts`). The cases themselves were right; the test would not have noticed if one of them were wrong.
   - A case that ends `place_not_allowed` was accepted for every kind of change, so a pause, a cut or an earlier end that is held up would have passed. Now such a case must be one that raises.
   - `create_campaign.managed_circle_abroad` and `.managed_circle_81` name the country `US`, so the rule took them for places in the United States and did not look at how they end. Both now have a test: no step, `failed`, `place_not_allowed`.

   To check the new lines, `order.json` was changed for a moment, four times: the circle abroad goes out, a pause held up, an earlier end held up, a raise with unknown places goes out. Each made the test fail; the file was put back.

## The two questions of the brief

- **A place outside the United States that `isUsPlace` takes:** none by the form of the id. On 600,000 generated ids it agreed every time with `splitPlaceId` of the wire asked for the country `US`.
  - Left open, not settled here: the country in the id is the one Meta puts there. Should Meta ever answer a zip of Puerto Rico as `US:00901` and not `PR:...`, `isUsPlace` would take it. The brief settles the form `zip:US:<rest>`, and neither our research document nor a fixture shows such a zip. Worth one look in the live check of the search.
- **A case where something that lowers is held up, or a raise abroad goes out:** none. All 23 new managed cases with a place abroad, a circle or unknown places were listed with their ends and compared with the table of the brief, and so was `managed_found_abroad`.

## Checked besides

- `order.json`, compared by a script between the two commits: 143 cases before, 173 after; exactly the 25 named cases got `"managedPlaces": "any"`, nothing else in an old case changed, 30 cases are new.
- `names.ts`, `person.ts` and `fresh.ts` against Q41.1547, Q41.1553 point 4, `names.json`, `errors.json` and what `setDsaDefaults` refuses. No name stands in an error.
- 11 faults planted in the four source files, one at a time: all caught by the tests of the track.
- The two deviations (a control character inside a name of ours counts as missing; `isFresh` reads only instants with `Z`) are reasonable and stand in `docs/DECISIONS.md`.
- For S08, no change made: our own payer name of more than 512 characters gives `dsa_name_too_long`, and the table of Q41.1553 sends that to the tenant as `legal_name`, though only staff can shorten our name. The frozen `names.json` and `errors.json` both ask for it.
- No frozen contract file changed, no copied file, no secret, nothing outside "Owns".

## Commands, after the last change

- `tadf2-checks.mjs tests` with the four files of the brief: 1717 passed, ok
- `pnpm test packages/server/test/advertising/platforms/meta`: 17 files, 4235 passed
- `tadf2-checks.mjs free`, `untouched`, `types`, `scope TADF2S04c`: ok
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: exit 0 each
- The full `pnpm verify` was not run again: `TADF2-common.md`, section 3, asks a reviewer for it only after a change outside `P`, `PT` and `packages/ads-wire-meta`, and the one changed file is in `PT`. The builder's log ends `TADF2-EXIT 0` and is older than this change, so `paper` said "code changed after" the log when it was run before this file existed; `verified` skips that comparison once a step is reviewed.
