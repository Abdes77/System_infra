STATUS: DONE

# TADOS06 · Version ends and error codes

## Done when

- `versions.test.ts` (7 tests) and `error-codes.test.ts` (17 tests).
  `node autobuild/steps/tado-checks.mjs tests packages/server-admin/test/advertising/overview/versions.test.ts packages/server-admin/test/advertising/overview/error-codes.test.ts`: `Test Files 2 passed (2)`, `Tests 24 passed (24)`.
  - Versions: the five equal the packages'; an end entered for another version does not count; the earlier end wins; days left over a year's end, on the day, after it and over a leap year; every wire is wrapped so that each read is noted and each function is replaced: only `apiVersion` and `apiVersionSunset` are read and no function is called.
  - Codes: the source files of the five wires are read and every literal code and table row is covered; Meta's two sets are compared for equality with the source; phone numbers of 7 to 15 digits with and without `+`, a 15-digit id, a word with a space, 101 characters and an empty text give `other` on every platform.
- `pnpm check:licences`: `licences ok: 902 packages`. `node tools/verify.mjs --only check`: `check ok: layout, pins, licences, imports, ...`. No new third-party package.
- Client bundle unchanged: nothing under `apps/client` imports `@erp/server-admin`; its only importers in apps are `apps/admin/server/index.ts` and `worker.ts`.
- `node tools/verify.mjs --only typecheck`: `Tasks: 51 successful, 51 total`. `--only lint`: `verify: pnpm lint ok`. `node autobuild/steps/tado-checks.mjs scope`: `scope: 32 files read`, no complaint.
- Full run, `node autobuild/steps/tado-checks.mjs save TADOS06` (second run):


  The first run failed once after 3264 s in `packages/server/test/isolation/schedule.test.ts`, "TSCH2 attack 13", a file this step does not touch; it passes alone (43 of 43). Written to `autobuild/FINDINGS.md` as TADOS06-1. No test was changed for it.

## Rule 14

Nothing to search: constants of our own packages and our own closed lists (platform-specific).

## Provides

- `packages/server-admin/src/advertising/versions.ts`: `AdsOverviewPlatform`, `AdsVersion`, `ADS_VERSIONS`, `AdsVersionFacts` (`versionFor`, `versionEndsOn` as `YYYY-MM-DD`, `versionCheckedAt`; or `null` for no row), `AdsVersionEnd`, `versionEnd(platform, facts, today)`.
- `packages/server-admin/src/advertising/error-codes.ts`: `indexErrorCode(platform, code)` returns the code or `other`; `META_CODES`, `META_PAIRS`.

## What the review should know

- LinkedIn: a closed word list (research document, two words of its fixtures, the wire's literals), `10007` and any status `4xx`/`5xx`.
- Google's form is that of Q41.1910 (`<name>Error.<CAPITALS>`), so a text in that shape, such as `quotaError.JOHN_SMITH`, passes. Both halves come from member names and enum values of Google's answer. A narrower form would need a list of Google's words, which the wire does not have.
- Microsoft (`[0-9]{1,5}`) and TikTok (`[0-9]{5}`) take any short number, as the spec says. Meta's table holds seven-digit codes, which are copied as they are.

## Deviations

- Added to the lists beyond the forms of Q41.1910: Google's gRPC status names, `grpc_<n>` and Data Manager's reasons; Microsoft's kinds of fault and its six-digit code 611274 (the form says at most five digits, but it is in the wire's table).
- Meta: `<code>/<subcode>` passes only as a pair the tables name or with a listed long subcode. A common answer such as `190/463` is therefore `other`.
- TADS is not in `main`: its own words come from its spec.
- `checkedAt` is returned as stored, whatever version it was entered for.
- These three choices are also new lines at the end of `docs/DECISIONS.md`.
- `autobuild/PLAN_REVIEW.md` changed in the working tree during the run (a section "Asked for the staff screens"); this step did not write it and left it as it is.

## For the chain session

Nothing to do in another track.

## For the screens

Per platform: the version's name, its end day, the days left (below 0: ended) and when staff last looked. "No end named" and "not checked" are `null`, never 0. An error code of `other` means the vendor's word was not safe to copy.

## Hand-over

TADOS09 adds to `OWN_WORDS` any code the merged TADS code writes that the list does not have.

## Skipped

None.

Verify: exit 0 in 2684 s (2496 test files, 108117 tests)
