STATUS: DONE

# TADBS06b: Creating campaigns, ad groups, ads and images

The saved work of TADBS06 was put back with `git apply autobuild/failed/TADBS06.patch` (it applied cleanly) and read line by line against
this brief, the contract, the research document and the notes of TADBS08 (`src/targeting.ts`). Nothing had to be corrected, so the four files are
those of the patch: `packages/ads-wire-microsoft/src/create.ts`, `src/media.ts`, `test/create.test.ts`, `test/media.test.ts`.
No fixture, no earlier file and no line of `docs/DECISIONS.md` was changed.

## Done when

| Item | Command or test | Result |
| --- | --- | --- |
| `runFixtures` with `accountOf` for all four operations | `npx vitest run packages/ads-wire-microsoft` | 17 files, 1935 tests passed |
| every member of the three create inputs is sent, refused or noted | `create.test.ts`, "every member of the input" (typed by the inputs' keys, so a new member does not compile without a line) | passed |
| amounts, last day, `TimeZone`, `Languages`, `AudienceAdsBidAdjustment: -100` in the request | `create.test.ts`, "a campaign", "an ad group" | passed |
| tests | `tadb-checks.mjs tests create.test.ts:18 media.test.ts:6` | `tadb tests ok` |
| fixtures | `tadb-checks.mjs fixtures createCampaign createAdGroup createAd uploadImage` | `tadb fixtures ok` |
| changed, wire | `tadb-checks.mjs changed`, `wire` | `tadb changed ok`, `tadb wire ok` |
| scope | `tadb-checks.mjs scope`, `scope frozen` | `tadb scope ok`, twice |
| phases | `tools/verify.mjs --only typecheck`, `lint`, `check` | exit 0 each |
| full verify | `pnpm verify` (in the background) | exit 0 at the first run of this step |

Verify: exit 0
Verify time: 1534 s

There was no red run in this step. The red runs of TADBS06 before it, all in tests outside this package, are listed in
`autobuild/reports/TADBS06.md`.

Rule 14: nothing was copied and no dependency was added. The step is this product's own request building on the package's helpers
(`request`, `errors`, `money`, `time-zones`, `languages`, `objects`); base64 is the built-in `btoa`. No search was made.

Deviations:
- Braces are refused in headlines, descriptions, paths and the address, not in the name of a campaign or an ad group. The brief's "any
  of these texts" can be read to include names; Microsoft replaces braces in ads and addresses only (line in `docs/DECISIONS.md`).
- An ad's `name` without its marker is not refused: it is not sent, and the marker is demanded in `finalUrl`, where the ad is found again.

Skipped:
- Every live check: there is no Microsoft account and the brief allows no call. The open points are in `CREATE_NOTES` and
  `MEDIA_NOTES`: read `BiddingScheme` and `ResponsiveSearchAdsSetting` back, an end on the day of the start, the image size. No
  `docs/HUMAN_TODO.md` line, because the brief names none.
