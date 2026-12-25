STATUS: DONE

# TADGS16b · Documents describe the wire package as built

Attempt 2. The documents of attempt 1 were kept. Its one failed check was that the BUILD_REPORT section did not name `pnpm kpi:k6 --gate`; the K6 command row now does. All statements were then read against the code again and the wrong or overstated ones corrected (see "Corrected in this attempt").

## Done when

- **Every section stands, once, with names that exist in the code.** Every gate command of the step, run from `autobuild/plan.json`, exit 0: ARCHITECTURE has one `## 6j. Google Ads wire (track TADG)` and `ads-wire-google -> (none)` in section 2, and the section holds `accountOf createAssetGroup linkCampaignAssets accountCapFor readAccountBudget WIRE_NOTES IMAGE_LIMITS KAD14 not_applied`; HOWTO has one `## Raise the Google Ads API version` with `extract-fields.mjs`, `apiVersionSunset`, `pnpm test packages/ads-wire-google`; HUMAN_TODO section holds TADG-1, TADG-2, TADG-3, `node tools/ads/live-google.mjs`, `November 2027`; BUILD_REPORT section holds `KAD14 K6 K1 K2 'pnpm verify' 'pnpm kpi:k6 --gate' 'Not verified' TADGS01a TADGS16b`; DECISIONS has at least 9 `- TADGS16b:` lines (10). A `git grep` of every backticked identifier in the added lines found none missing.
- **No removed line in the five shared documents.** `git diff --numstat`: ARCHITECTURE 48 0, BUILD_REPORT 97 0, DECISIONS 10 0, HOWTO 26 0, HUMAN_TODO 14 0 (research document 9 0).
- **`node tools/checks/findings.mjs --report`:** exit 0.
- **`--only lint` and `--only check`:** `node tools/verify.mjs --only lint` gives `verify: ok in 5.4 s` (the 93 warnings are lint's standing ones); `node tools/verify.mjs --only check` gives `selftest ok: 203 fixtures of 37 checks`, `verify: ok in 102.8 s`.
- `pnpm test packages/ads-wire-google`: `Test Files 35 passed (35)`, `Tests 3020 passed (3020)`.

No full `pnpm verify` (the brief: documents only; the plan has `skip_verify`).

## Corrected in this attempt

- DECISIONS and ARCHITECTURE said or implied that the gate takes the request's size limits. It does not: it reads `maxResponseBytes` from its policy, and it has no `maxRequestBytes`, so a body over 262,144 bytes is refused today. Both are TADH's to hand over (design `docs/design/part-41.md`), and the BUILD_REPORT line for TADH now says so.
- ARCHITECTURE: an unreadable error answer gets the class of its HTTP status, not `unknown`; `accountCapFor` proposes a first budget or a new limit for the running one, not only a new budget; the refused targets are every entry of `targeting.targets`, not only interests; the sentence that no code outside the gate reaches Google was removed as wider than this track can show.
- HUMAN_TODO: one unclear phrase about asking for leads by time was reworded.

## Deviations

- `docs/research/advertising-wire-google.md` got a section 8, "Found while building" (the brief allows corrections there).
- BUILD_REPORT names the K6 command as `pnpm kpi:k6`, as the TADGS16a report does, and says that the target's command is `pnpm kpi:k6 --gate`, which only adds the exit code on a missed target. No new reading was taken (readings are out of scope; `docs/KPI_LOG.md` and `autobuild/kpi.json` are frozen for this step).
- For TADH, beyond the spec's list: the two size limits above.
- Existing code (rule 14): nothing searched; the step writes documents only.
- Screens (rule 16): none; nothing to add to `autobuild/UI_DEFERRED.md`.

## Skipped

- No live check. The live checks of the wire are `docs/HUMAN_TODO.md`, TADG-1 to TADG-3.
